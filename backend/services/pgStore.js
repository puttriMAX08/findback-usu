import { createHash, randomUUID } from 'node:crypto'
import pg from 'pg'
import { readServerConfig } from '../config/env.js'
import { reportFields, image } from '../schema/report.js'
import { chatImage } from '../schema/chatImage.js'
import { allow, check, field } from '../utils/validation.js'
import { digits } from '../utils/transaction.js'
import { selfUser } from './accounts.js'
import { services, personal, inArchive, hasTransaction, matching, canReadClaimChat } from './lifecycle.js'
import { createReportQueries, matchKey, matchNoticeScore } from './reportQueries.js'
import { requirePhotoAdmin, checkPhotoRevision, photoBytes, photoDataUrl, validPhotoAreas, moderatePhoto, photoModeratedNotice } from './reportPhotos.js'
import {
  ACCOUNT_STATUS,
  LOGIN_LOCK_MS,
  LOGIN_MAX_ATTEMPTS,
  MAX_RESUBMITS,
  OTP_HOURLY_LIMIT,
  OTP_MAX_ATTEMPTS,
  OTP_PURPOSE_PASSWORD_RESET,
  OTP_PURPOSE_REGISTRATION,
  OTP_PURPOSE_WA_CHANGE,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  SESSION_TTL_MS,
  accountStatus,
  deliverWhatsAppOtp,
  hashPassword,
  hmacOtp,
  isAccountActive,
  maskWhatsApp,
  normalizeIdentity,
  normalizeWhatsApp,
  parseRegistrationInput,
  statusBlockedMessage,
  tryNormalizeWhatsApp,
  verifyOtpCode,
  verifyPassword,
} from '../utils/registration.js'
import { WA_TEMPLATES, isKtmReport } from '../config/waTemplates.js'
import { createPgWaOutbox } from './waOutbox.js'

const APPEAL_WINDOW_MS = 2 * 60_000
const DAY = 86_400_000
const limitedFields = ['loc', 'desc']

const sha256 = value => createHash('sha256').update(value).digest()
const formatWib = date => new Date(date).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB'
const encodeCode = code => Buffer.from(code, 'utf8')
const decodeCode = buf => (buf ? Buffer.from(buf).toString('utf8') : null)

function createPool(connectionString) {
  readServerConfig()
  const url = connectionString || process.env.DATABASE_URL
  if (!url) {
    throw new Error('DATABASE_URL belum diatur. Isi DATABASE_URL di backend/.env atau Environment Variables Vercel.')
  }
  return new pg.Pool({
    connectionString: url,
    max: process.env.VERCEL ? 5 : 10,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  })
}

export function createPgStore({ pool: providedPool, connectionString, whatsappProvider } = {}) {
  const pool = providedPool || createPool(connectionString)
  const outbox = createPgWaOutbox(pool, whatsappProvider)

  async function withTransaction(fn) {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const result = await fn(client)
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  }

  async function loadState(db = pool) {
    const [
      accountsRes,
      servicesRes,
      reportsRes,
      depositsRes,
      claimsRes,
      claimMessagesRes,
      claimReadsRes,
      handoversRes,
      complaintsRes,
      logsRes,
      noticesRes,
      directChatsRes,
      directMessagesRes,
      duplicateSignalsRes,
      identityDisputesRes,
      prefsRes,
    ] = await Promise.all([
      db.query(`
        SELECT id, name, email, nim, password_hash, role, active, status,
               identity_type, identity_number, whatsapp, pending_whatsapp, requested_role,
               review_reason, reviewed_by, reviewed_at, resubmit_count, proof_attachment
        FROM accounts
      `),
      db.query('SELECT account_id, name, storage_location FROM campus_services'),
      db.query(`
        SELECT id, author_id, custodian_id, linked_lost_id, type, name, category, color, location,
               to_char(incident_date, 'YYYY-MM-DD') AS incident_date,
               description, secret_description, photo_ref, storage_location, photo_revision, photo_review_required,
               (moderated_photo IS NOT NULL) AS has_moderated_photo,
               report_version, last_activity_at, reminded_days, in_arbitration,
               returned, inactive, cancelled, archived, archive_reason
        FROM reports
        ORDER BY id DESC
      `),
      db.query(`SELECT id, report_id, sender_id, target_id, code_ciphertext, attempts, state FROM deposits WHERE state = 'pending'`),
      db.query(`
        SELECT id, report_id, claimant_id, state, version, evidence, attachment_ref,
               decision_reason, appeal_reason, waiting_since, reminder_hours, appeal_until
        FROM claims
        ORDER BY waiting_since ASC, id ASC
      `),
      db.query('SELECT id, claim_id, author_id, author_label, message, sent_at, (image_bytes IS NOT NULL) AS has_image FROM claim_messages ORDER BY id ASC'),
      db.query('SELECT claim_id, account_id, read_count FROM claim_reads'),
      db.query('SELECT claim_id, pickup_code_ciphertext, attempts, confirmed_at FROM handovers'),
      db.query('SELECT id, report_id, author_id, complaint, resolution FROM complaints ORDER BY id ASC'),
      db.query('SELECT report_id, message, recorded_at FROM report_logs ORDER BY id ASC'),
      db.query('SELECT id, recipient_id, report_id, matched_lost_id, message, sent_at, event_type, internal_path, read_at FROM notifications ORDER BY id DESC'),
      db.query('SELECT id, participant_a, participant_b, item_id, last_read_a, last_read_b FROM direct_chats ORDER BY created_at DESC'),
      db.query('SELECT id, chat_id, sender_id, message, attachment_ref, sent_at FROM direct_messages ORDER BY sent_at ASC, id ASC'),
      db.query('SELECT id, matched_account_id, attempted_name, identity_type, identity_number, whatsapp, signal_type, client_ip, created_at FROM registration_duplicate_signals ORDER BY created_at DESC LIMIT 200'),
      db.query('SELECT id, matched_account_id, reporter_name, identity_type, identity_number, contact_whatsapp, description, status, resolution, resolved_by, created_at, resolved_at FROM identity_disputes ORDER BY created_at DESC LIMIT 200'),
      db.query('SELECT account_id, event_type, wa_enabled, in_app_enabled FROM notification_preferences'),
    ])

    const accounts = new Map(
      accountsRes.rows.map(row => [
        row.id,
        {
          id: row.id,
          name: row.name,
          email: row.email,
          nim: row.nim,
          role: row.role,
          active: row.active,
          status: row.status || (row.active ? ACCOUNT_STATUS.ACTIVE : ACCOUNT_STATUS.PENDING_APPROVAL),
          identityType: row.identity_type || (row.nim ? 'NIM' : null),
          identityNumber: row.identity_number || row.nim || null,
          whatsapp: row.whatsapp || null,
          pendingWhatsapp: row.pending_whatsapp || null,
          requestedRole: row.requested_role || row.role,
          reviewReason: row.review_reason || '',
          reviewedBy: row.reviewed_by || null,
          reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).getTime() : null,
          resubmitCount: row.resubmit_count || 0,
          proofAttachment: row.proof_attachment || null,
          hash: row.password_hash,
        },
      ]),
    )

    const serviceMap = new Map(
      servicesRes.rows.map(row => [row.account_id, { name: row.name, location: row.storage_location }]),
    )

    const pendingDeposits = new Map(depositsRes.rows.map(row => [row.report_id, row]))

    const handoverMap = new Map(
      handoversRes.rows.map(row => [
        row.claim_id,
        row.confirmed_at
          ? null
          : { code: decodeCode(row.pickup_code_ciphertext), attempts: row.attempts },
      ]),
    )

    const claimReadsMap = new Map()
    for (const row of claimReadsRes.rows) {
      if (!claimReadsMap.has(row.claim_id)) claimReadsMap.set(row.claim_id, {})
      claimReadsMap.get(row.claim_id)[row.account_id] = row.read_count
    }

    const claimMessagesMap = new Map()
    for (const row of claimMessagesRes.rows) {
      if (!claimMessagesMap.has(row.claim_id)) claimMessagesMap.set(row.claim_id, [])
      claimMessagesMap.get(row.claim_id).push({
        id: String(row.id),
        by: row.author_label,
        actor: row.author_id,
        sender: row.author_id,
        text: row.message,
        time: formatWib(row.sent_at),
        image: row.has_image ? true : undefined,
      })
    }

    const claimsByReport = new Map()
    for (const row of claimsRes.rows) {
      if (!claimsByReport.has(row.report_id)) claimsByReport.set(row.report_id, [])
      claimsByReport.get(row.report_id).push({
        id: row.id,
        actor: row.claimant_id,
        state: row.state,
        version: row.version,
        evidence: row.evidence,
        attachment: row.attachment_ref || undefined,
        reason: row.decision_reason || '',
        appeal: row.appeal_reason || '',
        waitSince: new Date(row.waiting_since).getTime(),
        reminder: row.reminder_hours,
        waitUntil: row.appeal_until ? new Date(row.appeal_until).getTime() : 0,
        messages: claimMessagesMap.get(row.id) || [],
        lastRead: claimReadsMap.get(row.id) || {},
        pickup: handoverMap.get(row.id) || null,
      })
    }

    const complaintsByReport = new Map()
    for (const row of complaintsRes.rows) {
      if (!complaintsByReport.has(row.report_id)) complaintsByReport.set(row.report_id, [])
      complaintsByReport.get(row.report_id).push({
        id: row.id,
        actor: row.author_id,
        text: row.complaint,
        result: row.resolution || '',
      })
    }

    const logsByReport = new Map()
    for (const row of logsRes.rows) {
      if (!logsByReport.has(row.report_id)) logsByReport.set(row.report_id, [])
      logsByReport.get(row.report_id).push(`${formatWib(row.recorded_at)} — ${row.message}`)
    }

    const items = reportsRes.rows.map(row => {
      const pending = pendingDeposits.get(row.id)
      return {
        id: row.id,
        type: row.type,
        name: row.name,
        cat: row.category,
        color: row.color,
        loc: row.location,
        date: row.incident_date,
        desc: row.description,
        secret: row.secret_description,
        photo: row.photo_ref || undefined,
        photoRevision: row.photo_revision,
        photoReviewRequired: row.photo_review_required,
        hasModeratedPhoto: row.has_moderated_photo,
        storage: row.storage_location || null,
        linkedLost: row.linked_lost_id || undefined,
        author: row.author_id,
        custodian: row.custodian_id || null,
        target: pending?.target_id || null,
        deposit: pending ? decodeCode(pending.code_ciphertext) : null,
        depositAttempts: pending?.attempts || 0,
        reportVersion: row.report_version,
        lastActivity: new Date(row.last_activity_at).getTime(),
        reminded: row.reminded_days,
        arbitration: row.in_arbitration,
        returned: row.returned,
        inactive: row.inactive,
        cancelled: row.cancelled,
        archived: row.archived,
        archiveReason: row.archive_reason || undefined,
        claims: claimsByReport.get(row.id) || [],
        complaints: complaintsByReport.get(row.id) || [],
        log: logsByReport.get(row.id) || [],
      }
    })

    const notices = noticesRes.rows.map(row => ({
      id: row.recipient_id,
      item: row.report_id,
      eventType: row.event_type || 'general',
      internalPath: row.internal_path || (row.report_id ? `/barang/${row.report_id}` : '/notifikasi'),
      text: row.message,
      time: formatWib(row.sent_at),
      read: Boolean(row.read_at),
      matchKey: row.matched_lost_id ? matchKey(row.matched_lost_id, row.report_id) : undefined,
    }))

    const messagesByChat = new Map()
    for (const row of directMessagesRes.rows) {
      const sender = accounts.get(row.sender_id)
      if (!messagesByChat.has(row.chat_id)) messagesByChat.set(row.chat_id, [])
      messagesByChat.get(row.chat_id).push({
        id: row.id,
        from: row.sender_id,
        byName: sender?.name || row.sender_id,
        role: sender?.role || 'user',
        text: row.message,
        attachment: row.attachment_ref || undefined,
        time: formatWib(row.sent_at),
      })
    }

    const directChats = directChatsRes.rows.map(row => ({
      id: row.id,
      participants: [row.participant_a, row.participant_b],
      itemId: row.item_id || null,
      lastRead: {
        [row.participant_a]: row.last_read_a,
        [row.participant_b]: row.last_read_b,
      },
      messages: messagesByChat.get(row.id) || [],
    }))

    const duplicateSignals = duplicateSignalsRes.rows.map(row => ({
      id: row.id,
      matchedAccountId: row.matched_account_id,
      attemptedName: row.attempted_name,
      identityType: row.identity_type,
      identityNumber: row.identity_number,
      whatsapp: row.whatsapp,
      signalType: row.signal_type,
      clientIp: row.client_ip,
      createdAt: new Date(row.created_at).getTime(),
    }))

    const identityDisputes = identityDisputesRes.rows.map(row => ({
      id: row.id,
      matchedAccountId: row.matched_account_id,
      reporterName: row.reporter_name,
      identityType: row.identity_type,
      identityNumber: row.identity_number,
      contactWhatsapp: row.contact_whatsapp,
      description: row.description,
      status: row.status,
      resolution: row.resolution || '',
      resolvedBy: row.resolved_by || null,
      createdAt: new Date(row.created_at).getTime(),
      resolvedAt: row.resolved_at ? new Date(row.resolved_at).getTime() : null,
    }))

    const notificationPrefs = new Map(
      prefsRes.rows.map(row => [
        `${row.account_id}:${row.event_type}`,
        { waEnabled: row.wa_enabled, inAppEnabled: row.in_app_enabled },
      ]),
    )

    return { accounts, serviceMap, items, notices, directChats, duplicateSignals, identityDisputes, notificationPrefs }
  }

  async function addLog(db, reportId, message) {
    await db.query('UPDATE reports SET last_activity_at = now() WHERE id = $1', [reportId])
    await db.query('INSERT INTO report_logs (report_id, message) VALUES ($1, $2)', [reportId, message])
  }

  function inferWaEvent(message, matchedLostId) {
    if (matchedLostId) return { eventType: 'match_found', extraParams: [] }
    const t = String(message || '').toLowerCase()
    if (t.includes('klaim baru')) return { eventType: 'claim_new', extraParams: [] }
    if (t.includes('klaim disetujui')) return { eventType: 'pickup_ready', extraParams: [] }
    if (t.includes('klaim ditolak')) return { eventType: 'claim_decision', extraParams: ['Ditolak'] }
    if (t.includes('pesaing') || t.includes('keberatan') || t.includes('mediasi')) return { eventType: 'claim_dispute', extraParams: [] }
    if (t.includes('serah terima selesai') || t.includes('telah menerima barang')) return { eventType: 'handover_done', extraParams: [] }
    if (t.includes('titipan')) return { eventType: 'deposit_reminder', extraParams: [] }
    if (t.includes('jam') || t.includes('hari') || t.includes('arsip')) return { eventType: 'sla_reminder', extraParams: [message] }
    return null
  }

  async function addNotice(db, recipientId, reportId, message, matchedLostId = null, opts = {}) {
    if (!recipientId) return
    const inferred = opts.eventType ? { eventType: opts.eventType, extraParams: opts.waParams || [] } : inferWaEvent(message, matchedLostId)
    const eventType = inferred?.eventType || 'general'
    const internalPath = opts.internalPath || (reportId ? `/barang/${reportId}` : '/notifikasi')

    const recipientRows = recipientId === 'admin'
      ? (await db.query(`SELECT id, whatsapp FROM accounts WHERE role = 'admin' AND status = 'ACTIVE' AND active = true`)).rows
      : (await db.query('SELECT id, whatsapp FROM accounts WHERE id = $1', [recipientId])).rows

    let reportName = opts.itemName || ''
    if (reportId && !reportName && inferred) {
      const repRes = await db.query('SELECT name FROM reports WHERE id = $1', [reportId])
      reportName = repRes.rows[0]?.name || `Laporan #${reportId}`
    }

    for (const row of recipientRows) {
      const pref = await outbox.getPreference(db, row.id, eventType)
      if (pref.inAppEnabled) {
        if (matchedLostId) {
          await db.query(
            `INSERT INTO notifications (recipient_id, report_id, matched_lost_id, message, event_type, internal_path)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (matched_lost_id, report_id) DO NOTHING`,
            [row.id, reportId, matchedLostId, message, eventType, internalPath],
          )
        } else {
          await db.query(
            `INSERT INTO notifications (recipient_id, report_id, message, event_type, internal_path)
             VALUES ($1, $2, $3, $4, $5)`,
            [row.id, reportId, message, eventType, internalPath],
          )
        }
      }
      if (inferred && row.whatsapp) {
        const params = opts.waParams ? opts.waParams : [reportName, ...inferred.extraParams]
        await outbox.enqueue({
          recipientId: row.id,
          whatsapp: row.whatsapp,
          eventType,
          params,
          internalPath,
        }, db)
      }
    }
  }

  async function sweepDeadlines(db, state) {
    const now = Date.now()
    let changed = false
    for (const i of state.items) {
      if (i.archived || inArchive(i)) continue
      if (i.type === 'hilang') {
        if (hasTransaction(state.items, i)) continue
        const age = (now - i.lastActivity) / DAY
        if (age >= 30) {
          await db.query('UPDATE reports SET inactive = true WHERE id = $1', [i.id])
          await addLog(db, i.id, 'Laporan kehilangan diarsipkan setelah 30 hari tanpa pembaruan')
          await addNotice(db, i.author, i.id, 'Laporan kehilangan masuk arsip. Aktifkan kembali jika barang masih dicari.')
          changed = true
        } else {
          const day = age >= 14 ? 14 : age >= 7 ? 7 : 0
          if (day > (i.reminded || 0)) {
            await db.query('UPDATE reports SET reminded_days = $2 WHERE id = $1', [i.id, day])
            await addNotice(db, i.author, i.id, 'Sudah ' + day + ' hari. Konfirmasi apakah barang masih dicari.')
            changed = true
          }
        }
      } else {
        for (const c of i.claims) {
          if (c.state !== 'Menunggu') continue
          const hours = (now - c.waitSince) / (DAY / 24)
          const threshold = hours >= 72 ? 72 : hours >= 48 ? 48 : hours >= 24 ? 24 : 0
          if (threshold <= (c.reminder || 0)) continue
          await db.query('UPDATE claims SET reminder_hours = $2 WHERE id = $1', [c.id, threshold])
          if (threshold === 72) {
            await db.query('UPDATE reports SET in_arbitration = true WHERE id = $1', [i.id])
            await addLog(db, i.id, 'Klaim tertunda diteruskan ke admin')
            await addNotice(db, 'admin', i.id, 'Klaim belum diputus setelah 72 jam.')
            await addNotice(db, c.actor, i.id, 'Klaimmu diteruskan ke admin.')
          } else {
            await addNotice(db, i.arbitration ? 'admin' : i.custodian, i.id, 'Klaim menunggu pemeriksaan selama ' + threshold + ' jam.')
          }
          changed = true
        }
      }
    }
    return changed
  }

  async function notifyMatches(db, state, report) {
    const foundReport = report.type === 'temuan'
    for (const candidate of state.items) {
      if (candidate.id === report.id) continue
      const lost = foundReport ? candidate : report
      const found = foundReport ? report : candidate
      const result = matching(lost, found)
      if (!result || result.score < matchNoticeScore || found.linkedLost === lost.id) continue
      await addNotice(db, lost.author, found.id, 'Ada kemungkinan cocok untuk ' + lost.name + '.', lost.id)
    }
  }

  async function user(token) {
    if (!token) return undefined
    const res = await pool.query(
      `SELECT a.id, a.name, a.email, a.nim, a.role, a.active, a.status,
              a.identity_type, a.identity_number, a.whatsapp, a.pending_whatsapp
       FROM sessions s
       JOIN accounts a ON a.id = s.account_id
       WHERE s.token_digest = $1 AND (s.expires_at IS NULL OR s.expires_at > now())`,
      [sha256(token)],
    )
    const row = res.rows[0]
    if (!row) return undefined
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      nim: row.nim,
      role: row.role,
      active: row.active,
      status: row.status,
      identityType: row.identity_type || (row.nim ? 'NIM' : null),
      identityNumber: row.identity_number || row.nim || null,
      whatsapp: row.whatsapp || null,
      pendingWhatsapp: row.pending_whatsapp || null,
    }
  }

  async function createSession(db, account) {
    const status = accountStatus(account)
    check(status === ACCOUNT_STATUS.ACTIVE, statusBlockedMessage(status), 403)
    const token = randomUUID()
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS)
    await db.query(
      'INSERT INTO sessions (token_digest, account_id, expires_at) VALUES ($1, $2, $3)',
      [sha256(token), account.id, expiresAt],
    )
    return { token, expiresAt: expiresAt.getTime(), user: selfUser(account) }
  }

  async function assertOtpRateLimits(client, whatsapp, ip) {
    const numRes = await client.query(
      `SELECT sent_at FROM otp_challenges
       WHERE whatsapp = $1 AND sent_at > now() - interval '1 hour'
       ORDER BY sent_at DESC`,
      [whatsapp],
    )
    if (numRes.rowCount > 0) {
      const elapsedMs = Date.now() - new Date(numRes.rows[0].sent_at).getTime()
      if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000)
        check(false, `Tunggu ${waitSec} detik sebelum mengirim ulang OTP.`, 429)
      }
    }
    check(numRes.rowCount < OTP_HOURLY_LIMIT, 'Batas kirim OTP per jam untuk nomor ini tercapai (maksimal 3 kali/jam).', 429)

    const ipRes = await client.query(
      `SELECT count(*)::int AS total FROM otp_challenges
       WHERE client_ip = $1 AND sent_at > now() - interval '1 hour'`,
      [ip],
    )
    check(ipRes.rows[0].total < OTP_HOURLY_LIMIT, 'Batas kirim OTP per jam dari perangkat/IP ini tercapai (maksimal 3 kali/jam).', 429)
  }

  async function issueOtp(client, accountId, whatsapp, ip, purpose = OTP_PURPOSE_REGISTRATION) {
    await assertOtpRateLimits(client, whatsapp, ip)
    await client.query(
      `UPDATE otp_challenges SET consumed_at = now()
       WHERE account_id = $1 AND purpose = $2 AND consumed_at IS NULL`,
      [accountId, purpose],
    )
    const code = digits()
    const codeHmac = hmacOtp({ purpose, whatsapp, code })
    const otpId = randomUUID()
    const expiresAt = new Date(Date.now() + OTP_TTL_MS)
    await client.query(
      `INSERT INTO otp_challenges (id, account_id, purpose, whatsapp, code_hmac, expires_at, client_ip)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [otpId, accountId, purpose, whatsapp, codeHmac, expiresAt, ip],
    )
    const purposeLabel = purpose === OTP_PURPOSE_PASSWORD_RESET ? 'pemulihan kata sandi' : purpose === OTP_PURPOSE_WA_CHANGE ? 'ganti nomor WhatsApp' : 'pendaftaran akun'
    await outbox.enqueue({
      recipientId: accountId,
      whatsapp,
      eventType: 'otp',
      params: [code, purposeLabel],
      internalPath: '/masuk',
      idempotencyKey: `otp:${otpId}`,
    }, client)
    await deliverWhatsAppOtp({ whatsapp, code, purpose })
    return {
      accountId,
      whatsapp,
      maskedWhatsapp: maskWhatsApp(whatsapp),
      expiresInSeconds: OTP_TTL_MS / 1000,
      cooldownSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
    }
  }

  async function consumeOtp(client, whatsapp, purpose, code) {
    const res = await client.query(
      `SELECT id, account_id, code_hmac, attempts, expires_at
       FROM otp_challenges
       WHERE whatsapp = $1 AND purpose = $2 AND consumed_at IS NULL
       ORDER BY sent_at DESC
       LIMIT 1
       FOR UPDATE`,
      [whatsapp, purpose],
    )
    const challenge = res.rows[0]
    check(challenge, 'Kode OTP tidak ditemukan atau sudah digunakan. Kirim ulang OTP.', 400)
    check(Date.now() <= new Date(challenge.expires_at).getTime(), 'Kode OTP sudah kedaluwarsa (lebih dari 5 menit). Kirim ulang OTP.', 400)
    check(challenge.attempts < OTP_MAX_ATTEMPTS, 'Terlalu banyak percobaan salah (maksimal 5 kali). Kirim ulang OTP baru.', 429)

    const nextAttempts = challenge.attempts + 1
    await client.query('UPDATE otp_challenges SET attempts = $2 WHERE id = $1', [challenge.id, nextAttempts])

    const valid = verifyOtpCode({ expectedHmac: challenge.code_hmac, purpose, whatsapp, code })
    if (!valid) {
      const remaining = OTP_MAX_ATTEMPTS - nextAttempts
      return {
        error: Object.assign(
          new Error(remaining > 0 ? `Kode OTP salah. Sisa percobaan: ${remaining}.` : 'Kode OTP terkunci setelah 5 kali salah. Kirim ulang OTP baru.'),
          { status: 400 },
        ),
      }
    }

    await client.query('UPDATE otp_challenges SET consumed_at = now() WHERE id = $1', [challenge.id])
    return { challenge }
  }

  async function auth(action, b, ctx = {}) {
    const ip = ctx.ip || '127.0.0.1'
    if (action === 'register') {
      const input = parseRegistrationInput(b)
      let duplicateError = null

      const result = await withTransaction(async client => {
        const dupRes = await client.query(
          `SELECT id, status, identity_number, nim, whatsapp, email, resubmit_count
           FROM accounts
           WHERE identity_number = $1 OR nim = $1 OR whatsapp = $2 OR email = $3`,
          [input.identityNumber, input.whatsapp, input.email],
        )

        const byIdentity = dupRes.rows.find(r => (r.identity_number || r.nim) === input.identityNumber)
        const byWhatsapp = dupRes.rows.find(r => r.whatsapp === input.whatsapp)
        const byEmail = dupRes.rows.find(r => r.email === input.email)

        // Lanjutkan pendaftaran yang masih PENDING_OTP (belum verifikasi OTP) tanpa dianggap duplikat
        const pendingCandidate = byIdentity || byWhatsapp
        const pendingOtpMatch = pendingCandidate &&
          pendingCandidate.status === ACCOUNT_STATUS.PENDING_OTP &&
          (!byIdentity || !byWhatsapp || byIdentity.id === byWhatsapp.id) &&
          (!byEmail || byEmail.id === pendingCandidate.id)
            ? pendingCandidate
            : null

        if (pendingOtpMatch) {
          const hash = hashPassword(input.password)
          await client.query(
            `UPDATE accounts
             SET name = $2, email = $3, nim = $4, identity_type = $5, identity_number = $6,
                 whatsapp = $7, requested_role = $8, role = $8, password_hash = $9,
                 privacy_consent_at = now(), wa_opt_in_at = now(), honesty_pledge_at = now(),
                 proof_attachment = $10
             WHERE id = $1`,
            [
              pendingOtpMatch.id, input.name, input.email, input.nim, input.identityType,
              input.identityNumber, input.whatsapp, input.requestedRole, hash, input.proofAttachment,
            ],
          )
          const recentRes = await client.query(
            `SELECT sent_at, expires_at FROM otp_challenges
             WHERE account_id = $1 AND purpose = $2 AND consumed_at IS NULL AND expires_at > now()
             ORDER BY sent_at DESC LIMIT 1`,
            [pendingOtpMatch.id, OTP_PURPOSE_REGISTRATION],
          )
          const recent = recentRes.rows[0]
          if (recent) {
            const elapsedMs = Date.now() - new Date(recent.sent_at).getTime()
            if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
              return {
                status: ACCOUNT_STATUS.PENDING_OTP,
                accountId: pendingOtpMatch.id,
                whatsapp: input.whatsapp,
                maskedWhatsapp: maskWhatsApp(input.whatsapp),
                expiresInSeconds: Math.max(1, Math.ceil((new Date(recent.expires_at).getTime() - Date.now()) / 1000)),
                cooldownSeconds: Math.max(1, Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000)),
              }
            }
          }
          return { status: ACCOUNT_STATUS.PENDING_OTP, ...(await issueOtp(client, pendingOtpMatch.id, input.whatsapp, ip, OTP_PURPOSE_REGISTRATION)) }
        }

        const rejectedMatch = byIdentity && byIdentity.status === ACCOUNT_STATUS.REJECTED &&
          (!byWhatsapp || byWhatsapp.id === byIdentity.id) &&
          (!byEmail || byEmail.id === byIdentity.id) &&
          byIdentity.whatsapp === input.whatsapp
            ? byIdentity
            : null

        if (rejectedMatch) {
          const count = rejectedMatch.resubmit_count || 0
          check(count < MAX_RESUBMITS, `Batas pengajuan ulang (${MAX_RESUBMITS} kali) telah tercapai. Hubungi admin kampus.`, 403)
          const hash = hashPassword(input.password)
          await client.query(
            `UPDATE accounts
             SET name = $2, email = $3, nim = $4, identity_type = $5, identity_number = $6,
                 whatsapp = $7, requested_role = $8, role = $8, password_hash = $9,
                 status = 'PENDING_OTP', active = false, review_reason = NULL,
                 reviewed_by = NULL, reviewed_at = NULL, resubmit_count = resubmit_count + 1,
                 privacy_consent_at = now(), wa_opt_in_at = now(), honesty_pledge_at = now(),
                 proof_attachment = $10
             WHERE id = $1`,
            [
              rejectedMatch.id, input.name, input.email, input.nim, input.identityType,
              input.identityNumber, input.whatsapp, input.requestedRole, hash, input.proofAttachment,
            ],
          )
          return { status: ACCOUNT_STATUS.PENDING_OTP, ...(await issueOtp(client, rejectedMatch.id, input.whatsapp, ip, OTP_PURPOSE_REGISTRATION)) }
        }

        if (dupRes.rowCount > 0) {
          const matched = byIdentity || byWhatsapp || byEmail || dupRes.rows[0]
          const signalType = [
            byIdentity ? 'identity' : null,
            byWhatsapp ? 'whatsapp' : null,
            byEmail ? 'email' : null,
          ].filter(Boolean).join('+')
          await client.query(
            `INSERT INTO registration_duplicate_signals
               (matched_account_id, attempted_name, identity_type, identity_number, whatsapp, signal_type, client_ip)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [matched.id, input.name, input.identityType, input.identityNumber, input.whatsapp, signalType, ip],
          )
          duplicateError = Object.assign(
            new Error('Nomor identitas, WhatsApp, atau email sudah terdaftar. Percobaan ini dicatat untuk tinjauan admin.'),
            { status: 409 },
          )
          return null
        }

        const id = randomUUID()
        const hash = hashPassword(input.password)
        await client.query(
          `INSERT INTO accounts (
             id, name, email, nim, identity_type, identity_number, whatsapp,
             requested_role, role, password_hash, status, active,
             privacy_consent_at, wa_opt_in_at, honesty_pledge_at, proof_attachment
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,$9,'PENDING_OTP',false,now(),now(),now(),$10)`,
          [
            id, input.name, input.email, input.nim, input.identityType, input.identityNumber,
            input.whatsapp, input.requestedRole, hash, input.proofAttachment,
          ],
        )
        return { status: ACCOUNT_STATUS.PENDING_OTP, ...(await issueOtp(client, id, input.whatsapp, ip, OTP_PURPOSE_REGISTRATION)) }
      })

      if (duplicateError) throw duplicateError
      return result
    }

    const login = field(b.login, 'identitas, WhatsApp, atau email', 120)
    const loginLower = login.toLowerCase()
    const normalizedWa = tryNormalizeWhatsApp(login)
    const password = field(b.password, 'kata sandi', 128)
    const attemptKey = `${normalizedWa || loginLower}|${ip}`

    let loginFailure = null
    const sessionResult = await withTransaction(async client => {
      const lockRes = await client.query(
        'SELECT attempts, locked_until, updated_at FROM login_attempts WHERE attempt_key = $1 FOR UPDATE',
        [attemptKey],
      )
      const tracker = lockRes.rows[0]
      const now = Date.now()
      if (tracker?.locked_until && now < new Date(tracker.locked_until).getTime()) {
        const waitMin = Math.ceil((new Date(tracker.locked_until).getTime() - now) / 60_000)
        check(false, `Terlalu banyak percobaan login gagal. Coba lagi dalam ${waitMin} menit.`, 429)
      }

      const res = await client.query(
        `SELECT id, name, email, nim, password_hash, role, active, status,
                identity_type, identity_number, whatsapp, pending_whatsapp
         FROM accounts
         WHERE email = $1 OR nim = $2 OR lower(identity_number) = $1 OR ($3::text IS NOT NULL AND whatsapp = $3)
         LIMIT 1`,
        [loginLower, login, normalizedWa],
      )
      const row = res.rows[0]
      const verified = row ? verifyPassword(password, row.id, row.password_hash) : { valid: false, needsMigration: false }
      if (!verified.valid) {
        const prevCount = tracker &&
          (!tracker.locked_until || now >= new Date(tracker.locked_until).getTime()) &&
          (now - new Date(tracker.updated_at).getTime() < LOGIN_LOCK_MS)
          ? tracker.attempts
          : 0
        const nextCount = prevCount + 1
        const lockedUntil = nextCount >= LOGIN_MAX_ATTEMPTS ? new Date(now + LOGIN_LOCK_MS) : null
        await client.query(
          `INSERT INTO login_attempts (attempt_key, attempts, locked_until, updated_at)
           VALUES ($1, $2, $3, now())
           ON CONFLICT (attempt_key) DO UPDATE SET attempts = EXCLUDED.attempts, locked_until = EXCLUDED.locked_until, updated_at = now()`,
          [attemptKey, nextCount, lockedUntil],
        )
        loginFailure = lockedUntil
          ? Object.assign(new Error('Terlalu banyak percobaan login gagal (5 kali). Akun dikunci sementara selama 15 menit.'), { status: 429 })
          : Object.assign(new Error('Identitas/email/WA atau kata sandi salah.'), { status: 401 })
        return null
      }

      await client.query('DELETE FROM login_attempts WHERE attempt_key = $1', [attemptKey])
      if (verified.needsMigration) {
        await client.query('UPDATE accounts SET password_hash = $2 WHERE id = $1', [row.id, hashPassword(password)])
      }
      const account = {
        id: row.id,
        name: row.name,
        email: row.email,
        nim: row.nim,
        role: row.role,
        active: row.active,
        status: row.status,
        identityType: row.identity_type || (row.nim ? 'NIM' : null),
        identityNumber: row.identity_number || row.nim || null,
        whatsapp: row.whatsapp || null,
        pendingWhatsapp: row.pending_whatsapp || null,
      }
      return createSession(client, account)
    })

    if (loginFailure) throw loginFailure
    return sessionResult
  }

  async function verifyOtp(b) {
    const whatsapp = normalizeWhatsApp(b.whatsapp)
    const purpose = b.purpose || OTP_PURPOSE_REGISTRATION
    check(purpose === OTP_PURPOSE_REGISTRATION, 'Tujuan OTP tidak valid.', 400)
    const code = field(b.code, 'kode OTP', 12)
    let failedError = null

    const result = await withTransaction(async client => {
      const outcome = await consumeOtp(client, whatsapp, purpose, code)
      if (outcome.error) {
        failedError = outcome.error
        return null
      }
      const accRes = await client.query(
        `UPDATE accounts SET status = 'PENDING_APPROVAL', active = false WHERE id = $1 RETURNING name`,
        [outcome.challenge.account_id],
      )
      const applicantName = accRes.rows[0]?.name || 'Pendaftar'
      await addNotice(client, 'admin', null, `Pendaftaran baru dari ${applicantName} menunggu persetujuan.`, null, {
        eventType: 'admin_registration_queue',
        internalPath: '/admin',
        waParams: [applicantName],
      })
      return {
        status: ACCOUNT_STATUS.PENDING_APPROVAL,
        message: 'OTP terverifikasi. Pendaftaran Anda sedang menunggu persetujuan admin.',
      }
    })

    if (failedError) throw failedError
    return result
  }

  async function resendOtp(b, ctx = {}) {
    const ip = ctx.ip || '127.0.0.1'
    const whatsapp = normalizeWhatsApp(b.whatsapp)
    const purpose = b.purpose || OTP_PURPOSE_REGISTRATION
    check(purpose === OTP_PURPOSE_REGISTRATION, 'Tujuan OTP tidak valid.', 400)
    return withTransaction(async client => {
      const res = await client.query(
        'SELECT id, status FROM accounts WHERE whatsapp = $1 FOR UPDATE',
        [whatsapp],
      )
      const account = res.rows[0]
      check(account && account.status === ACCOUNT_STATUS.PENDING_OTP, 'Akun tidak berada dalam tahap verifikasi OTP.', 400)
      return { status: ACCOUNT_STATUS.PENDING_OTP, ...(await issueOtp(client, account.id, whatsapp, ip, purpose)) }
    })
  }

  async function forgotPassword(b, ctx = {}) {
    const ip = ctx.ip || '127.0.0.1'
    const login = field(b.login, 'identitas, WhatsApp, atau email', 120)
    const loginLower = login.toLowerCase()
    const normalizedWa = tryNormalizeWhatsApp(login)
    return withTransaction(async client => {
      const res = await client.query(
        `SELECT id, whatsapp, status, active
         FROM accounts
         WHERE email = $1 OR nim = $2 OR lower(identity_number) = $1 OR ($3::text IS NOT NULL AND whatsapp = $3)
         LIMIT 1`,
        [loginLower, login, normalizedWa],
      )
      const account = res.rows[0]
      check(account && isAccountActive(account), 'Akun aktif tidak ditemukan untuk pemulihan sandi.', 404)
      check(account.whatsapp, 'Akun ini belum memiliki nomor WhatsApp terdaftar. Hubungi admin kampus.', 400)
      const otp = await issueOtp(client, account.id, account.whatsapp, ip, OTP_PURPOSE_PASSWORD_RESET)
      return {
        maskedWhatsapp: otp.maskedWhatsapp,
        expiresInSeconds: otp.expiresInSeconds,
        cooldownSeconds: otp.cooldownSeconds,
        message: `Kode OTP pemulihan sandi dikirim ke WhatsApp ${otp.maskedWhatsapp}.`,
      }
    })
  }

  async function resetPassword(b) {
    const login = field(b.login, 'identitas, WhatsApp, atau email', 120)
    const loginLower = login.toLowerCase()
    const normalizedWa = tryNormalizeWhatsApp(login)
    const code = field(b.code, 'kode OTP', 12)
    const newPassword = field(b.newPassword, 'kata sandi baru', 128)
    check(newPassword.length >= 8, 'Kata sandi baru minimal 8 karakter.', 400)

    let failedError = null
    const result = await withTransaction(async client => {
      const res = await client.query(
        `SELECT id, whatsapp, status, active
         FROM accounts
         WHERE email = $1 OR nim = $2 OR lower(identity_number) = $1 OR ($3::text IS NOT NULL AND whatsapp = $3)
         LIMIT 1 FOR UPDATE`,
        [loginLower, login, normalizedWa],
      )
      const account = res.rows[0]
      check(account && isAccountActive(account) && account.whatsapp, 'Akun aktif dengan WhatsApp tidak ditemukan.', 404)
      const outcome = await consumeOtp(client, account.whatsapp, OTP_PURPOSE_PASSWORD_RESET, code)
      if (outcome.error) {
        failedError = outcome.error
        return null
      }
      await client.query('UPDATE accounts SET password_hash = $2 WHERE id = $1', [account.id, hashPassword(newPassword)])
      await client.query('DELETE FROM sessions WHERE account_id = $1', [account.id])
      return { message: 'Kata sandi berhasil diperbarui. Semua sesi lama telah dicabut, silakan masuk kembali.' }
    })

    if (failedError) throw failedError
    return result
  }

  async function completeProfile(u, b) {
    allow(isAccountActive(u))
    return withTransaction(async client => {
      const res = await client.query(
        'SELECT id, name, email, nim, role, active, status, identity_type, identity_number, whatsapp, pending_whatsapp FROM accounts WHERE id = $1 FOR UPDATE',
        [u.id],
      )
      const row = res.rows[0]
      check(row, 'Akun tidak ditemukan.', 404)
      const hasIdentity = Boolean(row.identity_number || row.nim)
      const identity = hasIdentity
        ? { identityType: row.identity_type || 'NIM', identityNumber: row.identity_number || row.nim }
        : normalizeIdentity(b.identityType || 'NIM', b.identityNumber)
      const whatsapp = row.whatsapp || normalizeWhatsApp(b.whatsapp)

      const dup = await client.query(
        'SELECT 1 FROM accounts WHERE id <> $1 AND (identity_number = $2 OR nim = $2 OR whatsapp = $3) LIMIT 1',
        [row.id, identity.identityNumber, whatsapp],
      )
      check(dup.rowCount === 0, 'Nomor identitas atau WhatsApp sudah digunakan akun lain.', 409)

      const nextNim = identity.identityType === 'NIM' ? identity.identityNumber : row.nim
      await client.query(
        'UPDATE accounts SET identity_type = $2, identity_number = $3, nim = $4, whatsapp = $5 WHERE id = $1',
        [row.id, identity.identityType, identity.identityNumber, nextNim, whatsapp],
      )
      return {
        user: selfUser({
          ...row,
          identityType: identity.identityType,
          identityNumber: identity.identityNumber,
          nim: nextNim,
          whatsapp,
          pendingWhatsapp: row.pending_whatsapp,
        }),
      }
    })
  }

  async function requestWhatsappChange(u, b, ctx = {}) {
    allow(isAccountActive(u))
    const ip = ctx.ip || '127.0.0.1'
    const newWhatsapp = normalizeWhatsApp(b.newWhatsapp)
    let dupError = null

    const result = await withTransaction(async client => {
      const res = await client.query(
        'SELECT id, name, identity_type, identity_number, whatsapp FROM accounts WHERE id = $1 FOR UPDATE',
        [u.id],
      )
      const row = res.rows[0]
      check(row, 'Akun tidak ditemukan.', 404)
      check(newWhatsapp !== row.whatsapp, 'Nomor WhatsApp baru harus berbeda dari nomor saat ini.', 400)
      const dup = await client.query('SELECT id FROM accounts WHERE id <> $1 AND whatsapp = $2 LIMIT 1', [row.id, newWhatsapp])
      if (dup.rowCount > 0) {
        await client.query(
          `INSERT INTO registration_duplicate_signals (matched_account_id, attempted_name, identity_type, identity_number, whatsapp, signal_type, client_ip)
           VALUES ($1, $2, $3, $4, $5, 'whatsapp', $6)`,
          [dup.rows[0].id, row.name, row.identity_type, row.identity_number, newWhatsapp, ip],
        )
        dupError = Object.assign(new Error('Nomor WhatsApp sudah digunakan akun lain.'), { status: 409 })
        return null
      }
      const otp = await issueOtp(client, row.id, newWhatsapp, ip, OTP_PURPOSE_WA_CHANGE)
      await client.query('UPDATE accounts SET pending_whatsapp = $2 WHERE id = $1', [row.id, newWhatsapp])
      return {
        maskedWhatsapp: otp.maskedWhatsapp,
        expiresInSeconds: otp.expiresInSeconds,
        cooldownSeconds: otp.cooldownSeconds,
        message: `Kode OTP verifikasi dikirim ke nomor baru ${otp.maskedWhatsapp}. Setelah terverifikasi, akun akan masuk antrean persetujuan ulang admin.`,
      }
    })

    if (dupError) throw dupError
    return result
  }

  async function verifyWhatsappChange(u, b) {
    allow(isAccountActive(u))
    const code = field(b.code, 'kode OTP', 12)
    let failedError = null

    const result = await withTransaction(async client => {
      const res = await client.query('SELECT id, pending_whatsapp FROM accounts WHERE id = $1 FOR UPDATE', [u.id])
      const row = res.rows[0]
      check(row && row.pending_whatsapp, 'Tidak ada permintaan ganti nomor WhatsApp yang aktif.', 400)
      const outcome = await consumeOtp(client, row.pending_whatsapp, OTP_PURPOSE_WA_CHANGE, code)
      if (outcome.error) {
        failedError = outcome.error
        return null
      }
      const accRes = await client.query(
        `UPDATE accounts
         SET whatsapp = pending_whatsapp, pending_whatsapp = NULL, status = 'PENDING_APPROVAL', active = false
         WHERE id = $1 RETURNING name`,
        [row.id],
      )
      await client.query('DELETE FROM sessions WHERE account_id = $1', [row.id])
      const accName = accRes.rows[0]?.name || 'Pengguna'
      await addNotice(client, 'admin', null, `${accName} mengganti nomor WhatsApp dan menunggu persetujuan ulang.`, null, {
        eventType: 'admin_registration_queue',
        internalPath: '/admin',
        waParams: [accName],
      })
      return {
        status: ACCOUNT_STATUS.PENDING_APPROVAL,
        message: 'Nomor WhatsApp berhasil diperbarui. Sesi dicabut dan akun menunggu persetujuan ulang admin.',
      }
    })

    if (failedError) throw failedError
    return result
  }

  async function reportIdentityDispute(b) {
    const reporterName = field(b.reporterName, 'nama pelapor', 80)
    const { identityType, identityNumber } = normalizeIdentity(b.identityType || 'NIM', b.identityNumber)
    const contactWhatsapp = normalizeWhatsApp(b.contactWhatsapp)
    const description = field(b.description, 'kronologi/keterangan', 1000)
    const matched = await pool.query(
      'SELECT id FROM accounts WHERE identity_number = $1 OR nim = $1 LIMIT 1',
      [identityNumber],
    )
    const id = randomUUID()
    await pool.query(
      `INSERT INTO identity_disputes (id, matched_account_id, reporter_name, identity_type, identity_number, contact_whatsapp, description)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, matched.rows[0]?.id || null, reporterName, identityType, identityNumber, contactWhatsapp, description],
    )
    await addNotice(pool, 'admin', null, `Laporan sengketa identitas (${identityType} ${identityNumber}) dari ${reporterName}.`, null, {
      eventType: 'account_security',
      internalPath: '/admin',
      waParams: [`Laporan sengketa identitas dari ${reporterName}`],
    })
    return {
      id,
      status: 'OPEN',
      message: 'Laporan penyalahgunaan identitas diterima dan diteruskan ke antrean admin.',
    }
  }

  async function resolveIdentityDispute(u, disputeId, b) {
    allow(u?.role === 'admin' && isAccountActive(u))
    const resolution = field(b.resolution, 'hasil pemeriksaan admin', 500)
    return withTransaction(async client => {
      const res = await client.query(
        'SELECT id, matched_account_id, status FROM identity_disputes WHERE id = $1 FOR UPDATE',
        [disputeId],
      )
      const dispute = res.rows[0]
      check(dispute && dispute.status === 'OPEN', 'Laporan sengketa identitas tidak ditemukan atau sudah diselesaikan.', 404)
      await client.query(
        `UPDATE identity_disputes SET status = 'RESOLVED', resolution = $2, resolved_by = $3, resolved_at = now() WHERE id = $1`,
        [dispute.id, resolution, u.id],
      )
      if (b.suspendAccount && dispute.matched_account_id) {
        await client.query(
          `UPDATE accounts
           SET status = 'SUSPENDED', active = false, review_reason = $2, reviewed_by = $3, reviewed_at = now()
           WHERE id = $1 AND role <> 'admin'`,
          [dispute.matched_account_id, 'Ditangguhkan terkait sengketa identitas: ' + resolution, u.id],
        )
        await client.query('DELETE FROM sessions WHERE account_id = $1', [dispute.matched_account_id])
      }
      return { id: dispute.id, status: 'RESOLVED' }
    })
  }

  async function logout(token) {
    if (!token) return
    await pool.query('DELETE FROM sessions WHERE token_digest = $1', [sha256(token)])
  }

  async function logoutAll(u) {
    allow(isAccountActive(u))
    await pool.query('DELETE FROM sessions WHERE account_id = $1', [u.id])
  }

  async function reviewRegistration(u, id, b) {
    allow(u?.role === 'admin' && isAccountActive(u))
    const decision = field(b.decision, 'keputusan', 20).toLowerCase()
    check(['approve', 'reject', 'suspend'].includes(decision), 'Keputusan harus approve, reject, atau suspend.', 400)
    const reason = field(b.reason, 'alasan keputusan', 500)

    return withTransaction(async client => {
      const res = await client.query(
        'SELECT id, role, requested_role, status, active FROM accounts WHERE id = $1 FOR UPDATE',
        [id],
      )
      const target = res.rows[0]
      check(target && target.role !== 'admin', 'Akun pendaftar tidak ditemukan.', 404)
      const current = accountStatus(target)

      let nextStatus
      let nextActive
      let nextRole = target.role

      if (decision === 'approve') {
        check([ACCOUNT_STATUS.PENDING_APPROVAL, ACCOUNT_STATUS.SUSPENDED, ACCOUNT_STATUS.REJECTED].includes(current), 'Akun belum menyelesaikan verifikasi OTP atau sudah aktif.', 409)
        nextStatus = ACCOUNT_STATUS.ACTIVE
        nextActive = true
        if (target.requested_role && ['user', 'staff'].includes(target.requested_role)) {
          nextRole = target.requested_role
        }
      } else if (decision === 'reject') {
        check(current === ACCOUNT_STATUS.PENDING_APPROVAL, 'Hanya pendaftaran yang menunggu persetujuan yang dapat ditolak.', 409)
        nextStatus = ACCOUNT_STATUS.REJECTED
        nextActive = false
      } else {
        check(current === ACCOUNT_STATUS.ACTIVE, 'Hanya akun aktif yang dapat ditangguhkan.', 409)
        nextStatus = ACCOUNT_STATUS.SUSPENDED
        nextActive = false
        await client.query('DELETE FROM sessions WHERE account_id = $1', [target.id])
      }

      const updated = await client.query(
        `UPDATE accounts
         SET status = $2, active = $3, role = $4, review_reason = $5,
             reviewed_by = $6, reviewed_at = now(), proof_attachment = NULL
         WHERE id = $1 RETURNING name`,
        [target.id, nextStatus, nextActive, nextRole, reason, u.id],
      )
      const targetName = updated.rows[0]?.name || 'Pengguna'
      if (decision === 'approve') {
        await addNotice(client, target.id, null, 'Pendaftaran akun Anda telah disetujui admin.', null, {
          eventType: 'account_approved', internalPath: '/profil', waParams: [targetName],
        })
      } else if (decision === 'reject') {
        await addNotice(client, target.id, null, 'Pendaftaran akun Anda ditolak admin. Lihat catatan untuk pengajuan ulang.', null, {
          eventType: 'account_rejected', internalPath: '/daftar', waParams: [targetName],
        })
      } else {
        await addNotice(client, target.id, null, 'Akun Anda ditangguhkan oleh admin dan seluruh sesi telah dicabut.', null, {
          eventType: 'account_security', internalPath: '/masuk', waParams: ['Akun Anda ditangguhkan oleh admin'],
        })
      }
      return { id: target.id, status: nextStatus, role: nextRole }
    })
  }

  async function snapshot(actor) {
    let state = await loadState(pool)
    if (await sweepDeadlines(pool, state)) {
      state = await loadState(pool)
    }
    return createReportQueries(state).snapshot(actor)
  }

  async function search(actor, filters) {
    let state = await loadState(pool)
    if (await sweepDeadlines(pool, state)) {
      state = await loadState(pool)
    }
    return createReportQueries(state).search(actor, filters)
  }

  async function create(u, b) {
    allow(['user', 'staff'].includes(u.role))
    return withTransaction(async client => {
      const requestId = b.requestId ? field(b.requestId, 'ID pengiriman', 80) : null
      if (requestId) {
        const existing = await client.query(
          `SELECT rs.report_id, d.code_ciphertext
           FROM report_submissions rs
           LEFT JOIN deposits d ON d.id = rs.initial_deposit_id
           WHERE rs.account_id = $1 AND rs.request_id = $2`,
          [u.id, requestId],
        )
        if (existing.rowCount > 0) {
          return {
            id: existing.rows[0].report_id,
            code: decodeCode(existing.rows[0].code_ciphertext),
          }
        }
      }

      const type = b.type
      const found = type === 'temuan'
      check(found || type === 'hilang', 'Jenis laporan tidak sesuai.', 400)
      const fields = Object.fromEntries(Object.entries(reportFields).map(([key, [, parse]]) => [key, parse(b[key], type)]))
      const target = found && b.titip && u.role !== 'staff' ? field(b.to, 'tujuan penitipan', 40) : null

      const state = await loadState(client)
      await sweepDeadlines(client, state)

      if (target) {
        const targetAcc = state.accounts.get(target)
        check(targetAcc?.role === 'staff' && targetAcc.active, 'Petugas belum aktif.')
      }

      const linkedLost = b.linkedLost
        ? state.items.find(entry => entry.id === Number(b.linkedLost) && entry.type === 'hilang' && !inArchive(entry) && !entry.archived)
        : null
      check(!b.linkedLost || (found && linkedLost), 'Laporan kehilangan terkait tidak tersedia.', 400)

      const storageLocation = found && u.role === 'staff'
        ? (state.serviceMap.get(u.id)?.location || services[u.id]?.location || null)
        : null

      const inserted = await client.query(
        `INSERT INTO reports (
           author_id, custodian_id, linked_lost_id, type, name, category, color,
           location, incident_date, description, secret_description, photo_ref, storage_location
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING id`,
        [
          u.id,
          found ? u.id : null,
          linkedLost?.id || null,
          type,
          fields.name,
          fields.cat,
          fields.color,
          fields.loc,
          fields.date,
          fields.desc || '',
          fields.secret || '',
          fields.photo || null,
          storageLocation,
        ],
      )
      const reportId = inserted.rows[0].id
      await addLog(client, reportId, 'Laporan dibuat')

      let depositCode = null
      let depositId = null
      if (target) {
        depositCode = digits()
        const dep = await client.query(
          `INSERT INTO deposits (report_id, sender_id, target_id, code_ciphertext)
           VALUES ($1, $2, $3, $4)
           RETURNING id`,
          [reportId, u.id, target, encodeCode(depositCode)],
        )
        depositId = dep.rows[0].id
      }

      if (requestId) {
        await client.query(
          `INSERT INTO report_submissions (account_id, request_id, report_id, initial_deposit_id)
           VALUES ($1, $2, $3, $4)`,
          [u.id, requestId, reportId, depositId],
        )
      }

      const createdReport = {
        id: reportId,
        type,
        author: u.id,
        linkedLost: linkedLost?.id,
        ...fields,
        returned: false,
        inactive: false,
        cancelled: false,
        archived: false,
      }
      await notifyMatches(client, state, createdReport)

      if (isKtmReport(createdReport)) {
        const authorAcc = state.accounts.get(u.id)
        if (authorAcc?.whatsapp) {
          await outbox.enqueue({
            recipientId: u.id,
            whatsapp: authorAcc.whatsapp,
            eventType: 'ktm_hint',
            params: [createdReport.name],
            internalPath: `/barang/${reportId}`,
            idempotencyKey: `ktm:${reportId}`,
          }, client)
        }
      }
      if (target) {
        const targetAcc = state.accounts.get(target)
        if (targetAcc?.whatsapp) {
          await outbox.enqueue({
            recipientId: target,
            whatsapp: targetAcc.whatsapp,
            eventType: 'deposit_reminder',
            params: [createdReport.name],
            internalPath: '/petugas',
            idempotencyKey: `deposit:${reportId}:${target}`,
          }, client)
        }
      }

      if (linkedLost) {
        await client.query('UPDATE reports SET reminded_days = 0 WHERE id = $1', [linkedLost.id])
        await addLog(client, linkedLost.id, 'Laporan temuan terkait ditambahkan')
        await addNotice(client, linkedLost.author, reportId, 'Ada temuan yang dihubungkan ke laporan kehilanganmu.')
      }

      return { id: reportId, code: depositCode }
    })
  }

  async function act(u, id, action, b) {
    if (action === 'moderate-photo') return savePhotoModeration(u, id, b)
    const reportId = Number(id)
    check(Number.isInteger(reportId) && reportId > 0, 'Laporan tidak ditemukan.', 404)

    // Penanganan percobaan kode salah perlu tersimpan walau transaksi melempar error
    let failedAttemptError = null

    await withTransaction(async client => {
      await client.query('SELECT id FROM reports WHERE id = $1 FOR UPDATE', [reportId])
      const state = await loadState(client)
      await sweepDeadlines(client, state)
      const queries = createReportQueries(state)

      const i = state.items.find(item => item.id === reportId && !item.archived && !item.cancelled)
      check(i, 'Laporan tidak ditemukan.', 404)

      if (action === 'edit-report' || action === 'cancel-report') {
        allow(personal(u) && i.author === u.id)
        const mode = queries.editMode(i, u)
        if (action === 'edit-report') {
          check(mode, 'Laporan tidak dapat diedit pada tahap ini.')
          check(b.version === (i.reportVersion || 0), 'Laporan sudah diperbarui. Buka kembali formulir edit.')
          const keys = Object.keys(b).filter(key => key !== 'version')
          check(keys.every(key => Object.hasOwn(reportFields, key)), 'Ada isian yang tidak dapat diedit.', 400)
          check(mode === 'full' || keys.every(key => limitedFields.includes(key)), 'Pada tahap ini hanya lokasi dan deskripsi publik yang dapat diedit.')
          const changes = keys.map(key => [key, reportFields[key][1](b[key], i.type)]).filter(([key, value]) => i[key] !== value)
          if (!changes.length) return

          const colMap = {
            name: 'name',
            cat: 'category',
            color: 'color',
            loc: 'location',
            date: 'incident_date',
            desc: 'description',
            secret: 'secret_description',
            photo: 'photo_ref',
          }
          const sets = []
          const values = [i.id]
          for (const [key, value] of changes) {
            values.push(value ?? null)
            sets.push(`${colMap[key]} = $${values.length}`)
            i[key] = value
          }
          sets.push('report_version = report_version + 1', 'reminded_days = 0')
          if (changes.some(([key]) => key === 'photo')) sets.push('photo_revision = photo_revision + 1', 'moderated_photo = NULL')
          await client.query(`UPDATE reports SET ${sets.join(', ')} WHERE id = $1`, values)
          await addLog(client, i.id, 'Pelapor memperbarui laporan (' + changes.map(([key]) => reportFields[key][0]).join(', ') + ')')

          const recipients = new Set([i.target, i.custodian, ...(i.arbitration ? ['admin'] : [])])
          await client.query(`UPDATE claims SET version = version + 1 WHERE report_id = $1 AND state = 'Menunggu'`, [i.id])
          for (const c of i.claims) recipients.add(c.actor)
          recipients.delete(i.author)
          for (const recipient of recipients) {
            await addNotice(client, recipient, i.id, 'Pelapor memperbarui informasi barang.')
          }
          await notifyMatches(client, state, i)
          return
        }

        check(mode === 'full', 'Laporan tidak dapat dibatalkan pada tahap ini.')
        await client.query('UPDATE reports SET cancelled = true WHERE id = $1', [i.id])
        await addLog(client, i.id, 'Laporan dibatalkan oleh pelapor')
        return
      }

      if (action === 'complain') {
        allow(personal(u))
        check(i.returned && i.type === 'temuan', 'Pengaduan ini untuk barang yang telah dikembalikan.')
        check(!i.complaints.some(c => c.actor === u.id), 'Pengaduan Anda sudah tercatat.')
        const text = field(b.text, 'dasar pengaduan')
        await client.query(
          'INSERT INTO complaints (id, report_id, author_id, complaint) VALUES ($1, $2, $3, $4)',
          [randomUUID(), i.id, u.id, text],
        )
        await addLog(client, i.id, 'Pengaduan pascapengembalian diterima')
        await addNotice(client, 'admin', i.id, 'Tinjau pengaduan pascapengembalian.')
        return
      }

      if (action === 'resolve-complaint') {
        allow(u.role === 'admin')
        const c = i.complaints.find(entry => entry.id === b.id)
        check(c && !c.result, 'Pengaduan tidak tersedia atau sudah ditangani.')
        const reason = field(b.reason, 'hasil pemeriksaan')
        await client.query('UPDATE complaints SET resolution = $2 WHERE id = $1', [c.id, reason])
        await addLog(client, i.id, 'Admin mencatat hasil pemeriksaan pengaduan')
        await addNotice(client, c.actor, i.id, 'Hasil pemeriksaan pengaduan tersedia.')
        return
      }

      if (action === 'still-lost' || action === 'found-elsewhere') {
        allow(i.author === u.id)
        check(i.type === 'hilang' && !i.returned, 'Laporan kehilangan sudah selesai.')
        if (action === 'found-elsewhere') {
          await client.query('UPDATE reports SET returned = true, inactive = false, reminded_days = 0 WHERE id = $1', [i.id])
          await addLog(client, i.id, 'Pelapor mengonfirmasi barang sudah ditemukan')
        } else {
          await client.query('UPDATE reports SET inactive = false, reminded_days = 0 WHERE id = $1', [i.id])
          await addLog(client, i.id, 'Pelapor mengonfirmasi barang masih dicari')
          i.inactive = false
          await notifyMatches(client, state, i)
        }
        return
      }

      if (action === 'storage') {
        allow(i.custodian === u.id && u.role === 'staff')
        check(!i.returned, 'Barang sudah dikembalikan.')
        const location = field(b.location, 'lokasi penyimpanan', 160)
        await client.query('UPDATE reports SET storage_location = $2 WHERE id = $1', [i.id, location])
        await addLog(client, i.id, 'Petugas memperbarui lokasi penyimpanan')
        return
      }

      if (action === 'archive') {
        allow(u.role === 'admin')
        check(
          !i.complaints.length && !hasTransaction(state.items, i) && !i.claims.length && !i.target && (i.type === 'hilang' || i.returned),
          'Laporan dengan titipan, barang aktif, atau riwayat klaim harus dipertahankan.',
        )
        const reason = field(b.reason, 'alasan moderasi')
        await client.query('UPDATE reports SET archived = true, archive_reason = $2 WHERE id = $1', [i.id, reason])
        await addLog(client, i.id, 'Laporan diarsipkan oleh admin')
        return
      }

      check(!i.returned && i.type === 'temuan', 'Transaksi barang sudah ditutup atau jenis laporan tidak sesuai.')

      if (action === 'deposit') {
        allow(u.id === i.custodian && u.role === 'user')
        check(!i.target && !i.claims.some(c => c.state === 'Disetujui'), 'Penitipan tidak tersedia.')
        const targetAcc = state.accounts.get(b.to)
        check(targetAcc?.role === 'staff' && targetAcc.active, 'Petugas belum aktif.')
        check(!i.claims.some(c => c.actor === b.to), 'Pilih petugas lain. Petugas tujuan terlibat sebagai pengaju klaim.')
        await client.query(
          'INSERT INTO deposits (report_id, sender_id, target_id, code_ciphertext) VALUES ($1, $2, $3, $4)',
          [i.id, u.id, b.to, encodeCode(digits())],
        )
        await addLog(client, i.id, 'Penemu mengajukan penitipan')
        return
      }

      if (action === 'cancel-deposit') {
        allow(u.id === i.custodian && !!i.target)
        await client.query(
          `UPDATE deposits SET state = 'cancelled', resolved_at = now() WHERE report_id = $1 AND state = 'pending'`,
          [i.id],
        )
        await addLog(client, i.id, 'Permintaan penitipan dibatalkan sebelum penerimaan')
        return
      }

      if (action === 'receive') {
        allow(i.target === u.id && u.role === 'staff')
        check((i.depositAttempts || 0) < 5, 'Kode terkunci. Penemu dapat membatalkan dan membuat penitipan baru.')
        await client.query(
          `UPDATE deposits SET attempts = attempts + 1 WHERE report_id = $1 AND state = 'pending'`,
          [i.id],
        )
        if (b.code !== i.deposit) {
          failedAttemptError = Object.assign(new Error('Kode penitipan tidak sesuai.'), { status: 409 })
          return
        }
        await client.query(
          `UPDATE deposits SET state = 'accepted', resolved_at = now() WHERE report_id = $1 AND state = 'pending'`,
          [i.id],
        )
        const storageLoc = state.serviceMap.get(u.id)?.location || services[u.id]?.location || null
        await client.query('UPDATE reports SET custodian_id = $2, storage_location = $3 WHERE id = $1', [i.id, u.id, storageLoc])
        await addLog(client, i.id, 'Titipan diterima oleh ' + u.name)
        await addNotice(client, i.author, i.id, 'Petugas telah menerima titipan.')
        return
      }

      check(!i.target, 'Tunggu konfirmasi penerimaan titipan.')

      if (action === 'claim') {
        allow(personal(u) && i.author !== u.id && i.custodian !== u.id)
        check(!i.claims.some(c => c.actor === u.id || c.pickup), 'Klaim sudah diajukan atau serah terima sedang berlangsung.')
        const evidence = field(b.evidence, 'bukti kepemilikan')
        const attachment = image(b.attachment) || null
        const previous = i.claims.find(c => c.state === 'Disetujui')
        if (previous) {
          await client.query(
            `UPDATE claims SET version = version + 1, state = 'Menunggu', waiting_since = now(), reminder_hours = 0, appeal_until = NULL WHERE id = $1`,
            [previous.id],
          )
          await addNotice(client, previous.actor, i.id, 'Klaim ditinjau kembali karena ada bukti pesaing.')
        }
        await client.query(
          `INSERT INTO claims (id, report_id, claimant_id, evidence, attachment_ref)
           VALUES ($1, $2, $3, $4, $5)`,
          [randomUUID(), i.id, u.id, evidence, attachment],
        )
        const arbitration = i.claims.length >= 1
        if (arbitration) {
          await client.query('UPDATE reports SET in_arbitration = true WHERE id = $1', [i.id])
          await addNotice(client, 'admin', i.id, 'Bandingkan bukti klaim yang bersaing.')
        }
        await addLog(client, i.id, arbitration ? 'Klaim masuk untuk mediasi' : 'Klaim diajukan')
        await addNotice(client, i.custodian, i.id, 'Klaim baru diterima.')
        return
      }

      const c = i.claims.find(entry => entry.id === b.claim)
      check(c, 'Klaim tidak ditemukan.', 404)
      const mine = u.id === c.actor
      const holds = u.id === i.custodian
      const mediator = u.role === 'admin' && i.arbitration

      if (action === 'read-chat') {
        allow(mine || holds || mediator)
        await client.query(
          `INSERT INTO claim_reads (claim_id, account_id, read_count)
           VALUES ($1, $2, $3)
           ON CONFLICT (claim_id, account_id) DO UPDATE SET read_count = EXCLUDED.read_count`,
          [c.id, u.id, c.messages.length],
        )
        return
      }

      if (action === 'message') {
        allow(canReadClaimChat(u, i, c))
        const requestId = b.requestId === undefined ? null : field(b.requestId, 'ID pengiriman', 80)
        if (requestId) {
          const dup = await client.query(
            'SELECT 1 FROM claim_messages WHERE claim_id = $1 AND author_id = $2 AND request_id = $3 LIMIT 1',
            [c.id, u.id, requestId],
          )
          if (dup.rowCount > 0) return
        }
        const attachment = b.image === undefined ? null : chatImage(b.image)
        const text = attachment && (b.text === undefined || (typeof b.text === 'string' && !b.text.trim())) ? '' : field(b.text, 'pesan')
        const label = mine ? 'Pengaju' : holds ? 'Penyimpan' : 'Admin'
        await client.query('UPDATE claims SET version = version + 1 WHERE id = $1', [c.id])
        await client.query(
          `INSERT INTO claim_messages (claim_id, author_id, author_label, message, request_id, image_bytes, image_type)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [c.id, u.id, label, text, requestId, attachment?.bytes || null, attachment?.type || null],
        )
        await client.query(
          `INSERT INTO claim_reads (claim_id, account_id, read_count)
           VALUES ($1, $2, $3)
           ON CONFLICT (claim_id, account_id) DO UPDATE SET read_count = EXCLUDED.read_count`,
          [c.id, u.id, c.messages.length + 1],
        )
        return
      }

      if (action === 'appeal') {
        allow(mine)
        check(c.state === 'Ditolak' && !c.appeal && !i.claims.some(other => other.pickup), 'Keberatan sudah diproses atau serah terima telah dimulai.')
        const reason = field(b.reason, 'alasan keberatan')
        await client.query(
          `UPDATE claims SET appeal_reason = $2, version = version + 1, state = 'Menunggu', waiting_since = now(), reminder_hours = 0 WHERE id = $1`,
          [c.id, reason],
        )
        await client.query('UPDATE reports SET in_arbitration = true WHERE id = $1', [i.id])
        for (const other of i.claims) {
          if (other.state === 'Disetujui') {
            await client.query(
              `UPDATE claims SET version = version + 1, state = 'Menunggu', waiting_since = now(), reminder_hours = 0, appeal_until = NULL WHERE id = $1`,
              [other.id],
            )
            await addNotice(client, other.actor, i.id, 'Persetujuan ditinjau kembali karena keberatan.')
          }
        }
        await addLog(client, i.id, 'Keberatan diteruskan ke admin')
        await addNotice(client, 'admin', i.id, 'Ada keberatan untuk ditinjau.')
        return
      }

      if (action === 'approve' || action === 'reject') {
        allow(!mine && (i.arbitration ? mediator : holds))
        check(c.state === 'Menunggu', 'Keputusan sudah berubah.')
        check(b.version === c.version, 'Berkas klaim berubah. Baca bukti dan pesan terbaru dahulu.')
        if (action === 'approve') {
          check(!i.claims.some(other => other !== c && other.state !== 'Ditolak'), 'Tinjau dan beri alasan pada setiap klaim pesaing sebelum menyetujui satu pemilik.')
        }
        const reason = field(b.reason, 'alasan keputusan')
        const nextState = action === 'approve' ? 'Disetujui' : 'Ditolak'
        const hasRejectedCompetitor = action === 'approve' && i.claims.some(other => other !== c && other.state === 'Ditolak')
        const appealUntil = hasRejectedCompetitor ? new Date(Date.now() + APPEAL_WINDOW_MS) : null
        await client.query(
          `UPDATE claims SET version = version + 1, state = $2, decision_reason = $3, appeal_until = $4 WHERE id = $1`,
          [c.id, nextState, reason, appealUntil],
        )
        await client.query(
          'INSERT INTO claim_messages (claim_id, author_id, author_label, message) VALUES ($1, $2, $3, $4)',
          [c.id, u.id, mediator ? 'Admin' : 'Penyimpan', nextState + ' — ' + reason],
        )
        await addLog(client, i.id, 'Keputusan klaim dicatat')
        await addNotice(client, c.actor, i.id, 'Klaim ' + nextState.toLowerCase() + '. Lihat alasan pada detail.')
        return
      }

      check(c.state === 'Disetujui', 'Hanya klaim yang disetujui dapat masuk ke serah terima.')

      if (action === 'accept') {
        allow(mine)
        check(!c.waitUntil || Date.now() >= c.waitUntil, 'Masa pengajuan keberatan belum selesai.')
        check(!c.pickup, 'Penerimaan sudah dicatat.')
        await client.query(
          'INSERT INTO handovers (claim_id, pickup_code_ciphertext, attempts) VALUES ($1, $2, 0)',
          [c.id, encodeCode(digits())],
        )
        await addLog(client, i.id, 'Pemilik mengonfirmasi pemeriksaan dan penerimaan fisik')
        await addNotice(client, i.custodian, i.id, 'Pemilik telah menerima barang.')
        return
      }

      if (action === 'renew') {
        allow(mine)
        check(c.pickup?.attempts >= 5, 'Kode masih aktif.')
        await client.query(
          'UPDATE handovers SET pickup_code_ciphertext = $2, attempts = 0 WHERE claim_id = $1',
          [c.id, encodeCode(digits())],
        )
        return
      }

      check(action === 'handover', 'Tindakan tidak dikenal.', 400)
      allow(holds && !mine)
      check(c.pickup && c.pickup.attempts < 5, 'Pemilik perlu mengonfirmasi penerimaan atau memperbarui kode.')
      await client.query('UPDATE handovers SET attempts = attempts + 1 WHERE claim_id = $1', [c.id])
      if (c.pickup.code !== b.code) {
        failedAttemptError = Object.assign(new Error('Kode pengambilan salah.'), { status: 409 })
        return
      }
      await client.query('UPDATE handovers SET pickup_code_ciphertext = NULL, confirmed_at = now() WHERE claim_id = $1', [c.id])
      await client.query('UPDATE reports SET returned = true WHERE id = $1', [i.id])
      await addLog(client, i.id, 'Penyimpan mengonfirmasi penyerahan. Barang dikembalikan.')

      const lost = state.items.find(l => l.id === i.linkedLost)
      if (lost && !lost.archived && !lost.cancelled && !lost.returned && lost.author === c.actor) {
        await client.query('UPDATE reports SET returned = true, inactive = false WHERE id = $1', [lost.id])
        await addLog(client, lost.id, 'Barang diterima pelapor melalui serah terima temuan terkait')
      }
      for (const recipient of new Set([c.actor, i.author, i.custodian])) {
        await addNotice(client, recipient, i.id, 'Serah terima selesai.')
      }
    })

    if (failedAttemptError) throw failedAttemptError
  }

  async function sendDirectMessage(u, peerId, b) {
    check(peerId && peerId !== u.id, 'Akun tujuan chat tidak valid.', 400)
    const text = b.text ? field(b.text, 'pesan', 1000) : ''
    const attachment = image(b.attachment) || null
    check(text || attachment, 'Masukkan pesan atau lampirkan foto.', 400)

    return withTransaction(async client => {
      const peerRes = await client.query('SELECT id, active FROM accounts WHERE id = $1', [peerId])
      check(peerRes.rows[0]?.active, 'Akun tujuan tidak tersedia.', 404)

      const [participantA, participantB] = u.id < peerId ? [u.id, peerId] : [peerId, u.id]
      const itemId = b.itemId ? Number(b.itemId) : null

      let chatRes = await client.query(
        'SELECT id, item_id FROM direct_chats WHERE participant_a = $1 AND participant_b = $2 FOR UPDATE',
        [participantA, participantB],
      )
      let chatId
      if (chatRes.rowCount === 0) {
        chatId = randomUUID()
        await client.query(
          'INSERT INTO direct_chats (id, participant_a, participant_b, item_id) VALUES ($1, $2, $3, $4)',
          [chatId, participantA, participantB, itemId],
        )
      } else {
        chatId = chatRes.rows[0].id
        if (itemId && !chatRes.rows[0].item_id) {
          await client.query('UPDATE direct_chats SET item_id = $2 WHERE id = $1', [chatId, itemId])
        }
      }

      const msgId = randomUUID()
      const msgRes = await client.query(
        `INSERT INTO direct_messages (id, chat_id, sender_id, message, attachment_ref)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING sent_at`,
        [msgId, chatId, u.id, text, attachment],
      )
      const countRes = await client.query('SELECT count(*)::int AS total FROM direct_messages WHERE chat_id = $1', [chatId])
      const readCol = u.id === participantA ? 'last_read_a' : 'last_read_b'
      await client.query(`UPDATE direct_chats SET ${readCol} = $2 WHERE id = $1`, [chatId, countRes.rows[0].total])

      const peerWa = await client.query('SELECT whatsapp FROM accounts WHERE id = $1', [peerId])
      if (peerWa.rows[0]?.whatsapp) {
        await outbox.enqueue({
          recipientId: peerId,
          whatsapp: peerWa.rows[0].whatsapp,
          eventType: 'chat_message',
          params: [itemId ? `laporan #${itemId}` : 'percakapan langsung'],
          internalPath: `/chat?akun=${u.id}${itemId ? '&barang=' + itemId : ''}`,
        }, client)
      }

      return {
        id: msgId,
        chatId,
        time: formatWib(msgRes.rows[0].sent_at),
      }
    })
  }

  async function readDirectChat(u, peerId) {
    if (!peerId || peerId === u.id) return
    const [participantA, participantB] = u.id < peerId ? [u.id, peerId] : [peerId, u.id]
    const chatRes = await pool.query(
      'SELECT id FROM direct_chats WHERE participant_a = $1 AND participant_b = $2',
      [participantA, participantB],
    )
    if (chatRes.rowCount === 0) return
    const chatId = chatRes.rows[0].id
    const countRes = await pool.query('SELECT count(*)::int AS total FROM direct_messages WHERE chat_id = $1', [chatId])
    const readCol = u.id === participantA ? 'last_read_a' : 'last_read_b'
    await pool.query(`UPDATE direct_chats SET ${readCol} = $2 WHERE id = $1`, [chatId, countRes.rows[0].total])
  }

  async function messageImage(u, id, claimId, messageId) {
    const reportId = Number(id)
    const msgId = Number(messageId)
    check(Number.isInteger(reportId) && Number.isInteger(msgId), 'Gambar tidak tersedia untuk akun ini.', 404)
    const res = await pool.query(
      `SELECT r.custodian_id, r.in_arbitration, r.archived, r.cancelled,
              c.claimant_id, m.image_bytes, m.image_type
       FROM claim_messages m
       JOIN claims c ON c.id = m.claim_id
       JOIN reports r ON r.id = c.report_id
       WHERE r.id = $1 AND c.id = $2 AND m.id = $3`,
      [reportId, claimId, msgId],
    )
    const row = res.rows[0]
    const allowed = row && !row.archived && !row.cancelled &&
      canReadClaimChat(u, { custodian: row.custodian_id, arbitration: row.in_arbitration }, { actor: row.claimant_id })
    check(allowed && row.image_bytes && row.image_type, 'Gambar tidak tersedia untuk akun ini.', 404)
    return { bytes: Buffer.from(row.image_bytes), type: row.image_type }
  }

  async function reportForPhoto(db, id, lock = false) {
    const reportId = Number(id)
    check(Number.isInteger(reportId) && reportId > 0 && reportId <= 2147483647, 'Foto laporan tidak tersedia.', 404)
    const { rows } = await db.query(
      `SELECT id, author_id, photo_ref, photo_revision, photo_review_required, moderated_photo
       FROM reports WHERE id = $1 AND NOT archived AND NOT cancelled${lock ? ' FOR UPDATE' : ''}`,
      [reportId],
    )
    check(rows[0], 'Foto laporan tidak tersedia.', 404)
    return rows[0]
  }

  async function reportPhoto(id) {
    const report = await reportForPhoto(pool, id)
    if (report.moderated_photo) return Buffer.from(report.moderated_photo)
    check(!report.photo_review_required, 'Foto publik sedang menunggu moderasi.', 404)
    return photoBytes(report.photo_ref)
  }

  async function photoReview(actor, id) {
    requirePhotoAdmin(actor)
    return withTransaction(async client => {
      const report = await reportForPhoto(client, id, true)
      const { rows } = await client.query(
        `SELECT m.id, m.areas, m.reason, m.moderated_at, a.name AS moderator
         FROM report_photo_moderations m JOIN accounts a ON a.id = m.moderator_id
         WHERE m.report_id = $1 ORDER BY m.id DESC`, [report.id],
      )
      const history = rows.map(({ id, areas, reason, moderated_at, moderator }) => ({ id, areas, reason, moderator, time: formatWib(moderated_at) }))
      return {
        original: report.photo_ref ? photoDataUrl(await photoBytes(report.photo_ref)) : undefined,
        revision: report.photo_revision,
        areas: report.moderated_photo ? history[0]?.areas || [] : [],
        history,
      }
    })
  }

  async function previewPhotoModeration(actor, id, body) {
    requirePhotoAdmin(actor)
    const areas = validPhotoAreas(body.areas)
    const report = await reportForPhoto(pool, id)
    checkPhotoRevision(body.revision, report.photo_revision)
    return moderatePhoto(report.photo_ref, areas)
  }

  async function savePhotoModeration(actor, id, body) {
    requirePhotoAdmin(actor)
    const areas = validPhotoAreas(body.areas)
    const reason = field(body.reason, 'alasan moderasi foto', 500)
    await withTransaction(async client => {
      const report = await reportForPhoto(client, id, true)
      checkPhotoRevision(body.revision, report.photo_revision)
      const moderated = await moderatePhoto(report.photo_ref, areas)
      await client.query(
        `UPDATE reports SET moderated_photo = $2, photo_review_required = true, photo_revision = photo_revision + 1
         WHERE id = $1`, [report.id, moderated],
      )
      await client.query(
        `INSERT INTO report_photo_moderations (report_id, moderator_id, original_ref, areas, reason)
         VALUES ($1, $2, $3, $4, $5)`, [report.id, actor.id, report.photo_ref, JSON.stringify(areas), reason],
      )
      await client.query('INSERT INTO report_logs (report_id, message) VALUES ($1, $2)', [report.id, 'Admin memoderasi foto laporan'])
      await addNotice(client, report.author_id, report.id, photoModeratedNotice)
    })
  }

  async function updateNotificationPreferences(u, b) {
    allow(isAccountActive(u))
    const list = Array.isArray(b.preferences) ? b.preferences : []
    await withTransaction(async client => {
      for (const item of list) {
        const tpl = WA_TEMPLATES[item?.eventType]
        if (!tpl) continue
        const waEnabled = tpl.mandatory ? true : Boolean(item.waEnabled)
        const inAppEnabled = tpl.mandatory ? true : Boolean(item.inAppEnabled)
        await client.query(
          `INSERT INTO notification_preferences (account_id, event_type, wa_enabled, in_app_enabled, updated_at)
           VALUES ($1, $2, $3, $4, now())
           ON CONFLICT (account_id, event_type)
           DO UPDATE SET wa_enabled = EXCLUDED.wa_enabled, in_app_enabled = EXCLUDED.in_app_enabled, updated_at = now()`,
          [u.id, item.eventType, waEnabled, inAppEnabled],
        )
      }
    })
    return { ok: true }
  }

  async function markNotificationsRead(u) {
    allow(isAccountActive(u))
    await pool.query('UPDATE notifications SET read_at = now() WHERE recipient_id = $1 AND read_at IS NULL', [u.id])
  }

  return {
    user,
    auth,
    verifyOtp,
    resendOtp,
    forgotPassword,
    resetPassword,
    completeProfile,
    requestWhatsappChange,
    verifyWhatsappChange,
    reportIdentityDispute,
    resolveIdentityDispute,
    updateNotificationPreferences,
    markNotificationsRead,
    devOutboxList: async () => {
      await outbox.processDue().catch(() => {})
      return { provider: outbox.provider.name, entries: await outbox.list() }
    },
    devOutboxProcess: async () => ({ processed: await outbox.processDue(), entries: await outbox.list() }),
    devOutboxDeliver: async id => ({ entry: await outbox.markDelivered(id) }),
    devOutboxRetry: async id => ({ entry: await outbox.retryEntry(id) }),
    logout,
    logoutAll,
    reviewRegistration,
    snapshot,
    search,
    create,
    act,
    reportPhoto,
    photoReview,
    previewPhotoModeration,
    messageImage,
    sendDirectMessage,
    readDirectChat,
    close: () => pool.end(),
  }
}
