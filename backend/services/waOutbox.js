import { randomUUID } from 'node:crypto'
import { WA_TEMPLATES, renderSafeTemplate } from '../config/waTemplates.js'
import { createWhatsAppProvider } from './whatsappProvider.js'

export const WA_UTILITY_HOURLY_LIMIT = Number(process.env.WA_HOURLY_LIMIT) || 10
export const WA_BASE_RETRY_MS = 30_000
export const WA_MAX_ATTEMPTS = 5

export function nextRetryDelayMs(attempts) {
  return WA_BASE_RETRY_MS * Math.pow(2, Math.max(0, attempts - 1))
}

// Outbox in-memory (untuk pengujian unit & store.js)
export function createMemoryWaOutbox(state, provider = createWhatsAppProvider()) {
  if (!state.waOutbox) state.waOutbox = []
  if (!state.notificationPrefs) state.notificationPrefs = new Map()

  function getPreference(accountId, eventType) {
    const tpl = WA_TEMPLATES[eventType]
    if (!tpl) return { waEnabled: true, inAppEnabled: true }
    if (tpl.mandatory) return { waEnabled: true, inAppEnabled: true }
    const saved = state.notificationPrefs.get(`${accountId}:${eventType}`)
    return {
      waEnabled: saved ? saved.waEnabled : true,
      inAppEnabled: saved ? saved.inAppEnabled : true,
    }
  }

  function enqueue({ recipientId, whatsapp, eventType, params = [], internalPath, idempotencyKey }) {
    if (!whatsapp || !WA_TEMPLATES[eventType]) return null
    const tpl = WA_TEMPLATES[eventType]
    if (recipientId && !tpl.mandatory) {
      const pref = getPreference(recipientId, eventType)
      if (!pref.waEnabled) return null
    }
    const key = idempotencyKey || `${eventType}:${recipientId || whatsapp}:${Date.now()}:${randomUUID()}`
    if (state.waOutbox.some(item => item.idempotencyKey === key)) return null

    const now = Date.now()
    if (!tpl.mandatory) {
      const sentLastHour = state.waOutbox.filter(
        item => item.recipientWhatsapp === whatsapp && item.eventType !== 'otp' && now - item.createdAt < 3_600_000,
      ).length
      if (sentLastHour >= WA_UTILITY_HOURLY_LIMIT) return null
    }

    const rendered = renderSafeTemplate(eventType, params, internalPath)
    const entry = {
      id: randomUUID(),
      idempotencyKey: key,
      recipientId: recipientId || null,
      recipientWhatsapp: whatsapp,
      eventType,
      templateName: rendered.templateName,
      templateCategory: rendered.templateCategory,
      templateParams: rendered.templateParams,
      renderedBody: rendered.renderedBody,
      internalPath: rendered.internalPath,
      status: 'queued',
      attempts: 0,
      maxAttempts: WA_MAX_ATTEMPTS,
      nextRetryAt: now,
      lastError: null,
      provider: provider.name,
      providerMessageId: null,
      createdAt: now,
      sentAt: null,
      deliveredAt: null,
    }
    state.waOutbox.unshift(entry)
    void flushOne(entry).catch(() => {})
    return entry
  }

  async function flushOne(entry) {
    const now = Date.now()
    if (entry.status !== 'queued' || now < entry.nextRetryAt) return entry
    entry.attempts += 1
    try {
      const res = await provider.sendTemplate({
        to: entry.recipientWhatsapp,
        templateName: entry.templateName,
        category: entry.templateCategory,
        params: entry.templateParams,
        renderedBody: entry.renderedBody,
      })
      entry.status = res.status || 'sent'
      entry.provider = res.provider || provider.name
      entry.providerMessageId = res.messageId || null
      entry.sentAt = now
      entry.lastError = null
    } catch (error) {
      entry.lastError = error?.message || 'Gagal mengirim pesan WhatsApp.'
      if (entry.attempts >= entry.maxAttempts) {
        entry.status = 'failed'
      } else {
        entry.status = 'queued'
        entry.nextRetryAt = now + nextRetryDelayMs(entry.attempts)
      }
    }
    return entry
  }

  async function processDue() {
    const now = Date.now()
    const due = state.waOutbox.filter(e => e.status === 'queued' && e.nextRetryAt <= now)
    for (const entry of due) await flushOne(entry)
    return due.length
  }

  function list() {
    return state.waOutbox.slice(0, 100)
  }

  function markDelivered(id) {
    const entry = state.waOutbox.find(e => e.id === id)
    if (entry) {
      entry.status = 'delivered'
      entry.deliveredAt = Date.now()
    }
    return entry
  }

  async function retryEntry(id) {
    const entry = state.waOutbox.find(e => e.id === id)
    if (!entry) return null
    entry.status = 'queued'
    entry.nextRetryAt = Date.now()
    if (entry.attempts >= entry.maxAttempts) entry.attempts = 0
    return flushOne(entry)
  }

  return { provider, getPreference, enqueue, processDue, list, markDelivered, retryEntry }
}

// Outbox PostgreSQL tahan restart (untuk pgStore.js & Neon)
export function createPgWaOutbox(pool, provider = createWhatsAppProvider()) {
  async function getPreference(db, accountId, eventType) {
    const tpl = WA_TEMPLATES[eventType]
    if (!tpl || tpl.mandatory || !accountId) return { waEnabled: true, inAppEnabled: true }
    const res = await db.query(
      'SELECT wa_enabled, in_app_enabled FROM notification_preferences WHERE account_id = $1 AND event_type = $2',
      [accountId, eventType],
    )
    if (res.rowCount === 0) return { waEnabled: true, inAppEnabled: true }
    return { waEnabled: res.rows[0].wa_enabled, inAppEnabled: res.rows[0].in_app_enabled }
  }

  async function deliverRow(row) {
    const nextAttempts = (row.attempts || 0) + 1
    try {
      const res = await provider.sendTemplate({
        to: row.recipient_whatsapp,
        templateName: row.template_name,
        category: row.template_category,
        params: Array.isArray(row.template_params) ? row.template_params : [],
        renderedBody: row.rendered_body,
      })
      await pool.query(
        `UPDATE wa_outbox
         SET status = $2, attempts = $3, provider = $4, provider_message_id = $5, sent_at = now(), last_error = NULL
         WHERE id = $1`,
        [row.id, res.status || 'sent', nextAttempts, res.provider || provider.name, res.messageId || null],
      )
    } catch (error) {
      const errMsg = String(error?.message || 'Gagal mengirim pesan WhatsApp.').slice(0, 400)
      if (nextAttempts >= (row.max_attempts || WA_MAX_ATTEMPTS)) {
        await pool.query(
          `UPDATE wa_outbox SET status = 'failed', attempts = $2, last_error = $3 WHERE id = $1`,
          [row.id, nextAttempts, errMsg],
        )
      } else {
        const nextRetry = new Date(Date.now() + nextRetryDelayMs(nextAttempts))
        await pool.query(
          `UPDATE wa_outbox SET status = 'queued', attempts = $2, next_retry_at = $3, last_error = $4 WHERE id = $1`,
          [row.id, nextAttempts, nextRetry, errMsg],
        )
      }
    }
  }

  async function enqueue({ recipientId, whatsapp, eventType, params = [], internalPath, idempotencyKey }, db = pool) {
    try {
      if (!whatsapp || !WA_TEMPLATES[eventType]) return null
      const tpl = WA_TEMPLATES[eventType]
      if (recipientId && !tpl.mandatory) {
        const pref = await getPreference(db, recipientId, eventType)
        if (!pref.waEnabled) return null
      }
      if (!tpl.mandatory) {
        const limitRes = await db.query(
          `SELECT count(*)::int AS total FROM wa_outbox
           WHERE recipient_whatsapp = $1 AND event_type <> 'otp' AND created_at > now() - interval '1 hour'`,
          [whatsapp],
        )
        if (limitRes.rows[0].total >= WA_UTILITY_HOURLY_LIMIT) return null
      }

      const rendered = renderSafeTemplate(eventType, params, internalPath)
      const key = idempotencyKey || `${eventType}:${recipientId || whatsapp}:${Date.now()}:${randomUUID()}`
      const inTx = db !== pool
      if (inTx) await db.query('SAVEPOINT wa_outbox_sp')
      let row = null
      try {
        const inserted = await db.query(
          `INSERT INTO wa_outbox (
             id, idempotency_key, recipient_id, recipient_whatsapp, event_type,
             template_name, template_category, template_params, rendered_body,
             internal_path, status, provider
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,'queued',$11)
           ON CONFLICT (idempotency_key) DO NOTHING
           RETURNING *`,
          [
            randomUUID(),
            key,
            recipientId || null,
            whatsapp,
            eventType,
            rendered.templateName,
            rendered.templateCategory,
            JSON.stringify(rendered.templateParams),
            rendered.renderedBody,
            rendered.internalPath,
            provider.name,
          ],
        )
        row = inserted.rows[0] || null
        if (inTx) await db.query('RELEASE SAVEPOINT wa_outbox_sp')
      } catch (err) {
        if (inTx) await db.query('ROLLBACK TO SAVEPOINT wa_outbox_sp').catch(() => {})
        throw err
      }
      if (!row) return null
      if (inTx) {
        setTimeout(() => { void processDue().catch(() => {}) }, 50)
      } else {
        await deliverRow(row)
      }
      return row
    } catch (error) {
      // Kegagalan kirim/outbox tidak pernah membatalkan transaksi bisnis utama
      if (process.env.NODE_ENV !== 'test') {
        console.error('[WA outbox] Error non-fatal:', error.message)
      }
      return null
    }
  }

  async function processDue() {
    const res = await pool.query(
      `SELECT * FROM wa_outbox WHERE status = 'queued' AND next_retry_at <= now() ORDER BY created_at ASC LIMIT 25`,
    )
    for (const row of res.rows) await deliverRow(row)
    return res.rowCount
  }

  async function list() {
    const res = await pool.query('SELECT * FROM wa_outbox ORDER BY created_at DESC LIMIT 100')
    return res.rows.map(row => ({
      id: row.id,
      idempotencyKey: row.idempotency_key,
      recipientId: row.recipient_id,
      recipientWhatsapp: row.recipient_whatsapp,
      eventType: row.event_type,
      templateName: row.template_name,
      templateCategory: row.template_category,
      templateParams: row.template_params,
      renderedBody: row.rendered_body,
      internalPath: row.internal_path,
      status: row.status,
      attempts: row.attempts,
      maxAttempts: row.max_attempts,
      nextRetryAt: row.next_retry_at ? new Date(row.next_retry_at).getTime() : null,
      lastError: row.last_error,
      provider: row.provider,
      providerMessageId: row.provider_message_id,
      createdAt: new Date(row.created_at).getTime(),
      sentAt: row.sent_at ? new Date(row.sent_at).getTime() : null,
      deliveredAt: row.delivered_at ? new Date(row.delivered_at).getTime() : null,
    }))
  }

  async function markDelivered(id) {
    const res = await pool.query(
      `UPDATE wa_outbox SET status = 'delivered', delivered_at = now() WHERE id = $1 RETURNING id, status`,
      [id],
    )
    return res.rows[0] || null
  }

  async function retryEntry(id) {
    const res = await pool.query(
      `UPDATE wa_outbox
       SET status = 'queued', next_retry_at = now(), attempts = CASE WHEN attempts >= max_attempts THEN 0 ELSE attempts END
       WHERE id = $1
       RETURNING *`,
      [id],
    )
    if (res.rowCount === 0) return null
    await deliverRow(res.rows[0])
    return res.rows[0]
  }

  return { provider, getPreference, enqueue, processDue, list, markDelivered, retryEntry }
}
