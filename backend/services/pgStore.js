import { createHash, randomUUID } from 'node:crypto'
import pg from 'pg'
import { readServerConfig } from '../config/env.js'
import { reportFields, image } from '../schema/report.js'
import { chatImage } from '../schema/chatImage.js'
import { allow, check, field } from '../utils/validation.js'
import { digits } from '../utils/transaction.js'
import { selfUser } from './accounts.js'
import { services, personal, inArchive, hasTransaction, matching, canReadClaimChat, canWriteClaimChat, isItemCustodian, reportContactId, codeExpired } from './lifecycle.js'
import { createReportQueries, matchKey, matchNoticeScore } from './reportQueries.js'
import { requirePhotoAdmin, checkPhotoRevision, photoBytes, photoDataUrl, validPhotoAreas, moderatePhoto, photoModeratedNotice } from './reportPhotos.js'
import { moderationCategory, moderationMessage, revisionMessage } from './moderation.js'
import { COMPLAINT_CATEGORIES, resolveSettings, validateSettingUpdates, sanitizeAuditMetadata } from '../config/settings.js'
import { hasEligibleReturnTransactionForComplaint } from './tracking.js'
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
  RECOVERY_TOKEN_TTL_MS,
  STUDY_PROGRAMS,
  accountStatus,
  deliverWhatsAppOtp,
  hashPassword,
  hashRecoveryToken,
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

const DAY = 86_400_000
const limitedFields = ['loc', 'desc']
const profileChangeColumns = { name: 'name', identityNumber: 'identity_number', studyProgram: 'study_program', whatsapp: 'whatsapp', email: 'email' }

const sha256 = value => createHash('sha256').update(value).digest()
const formatWib = date => new Date(date).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB'
const encodeCode = code => Buffer.from(code, 'utf8')
const decodeCode = buf => (buf ? Buffer.from(buf).toString('utf8') : null)
const codeDeadline = hours => new Date(Date.now() + hours * 3_600_000)
const freshCode = previous => {
  let code = digits()
  while (code === previous) code = digits()
  return code
}

const TRANSIENT_PG_CODES = new Set([
  'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ECONNREFUSED',
  '57P01', '57P02', '57P03', '08000', '08003', '08006', '08P01',
])

function isTransientPgError(err) {
  if (!err) return false
  if (TRANSIENT_PG_CODES.has(err.code)) return true
  const msg = String(err.message || '')
  return /ECONNRESET|Connection terminated|connection timeout|timeout exceeded when trying to connect|Client has encountered a connection error|socket hang up/i.test(msg)
}

async function withPgRetry(fn, retries = 2) {
  let attempt = 0
  while (true) {
    try {
      return await fn()
    } catch (err) {
      if (attempt >= retries || !isTransientPgError(err)) throw err
      attempt += 1
      await new Promise(resolve => setTimeout(resolve, attempt * 400))
    }
  }
}

function cleanPgUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    u.searchParams.delete('sslmode')
    u.searchParams.delete('uselibpqcompat')
    return u.toString()
  } catch {
    return rawUrl
  }
}

function createPool(connectionString) {
  readServerConfig()
  const rawUrl = connectionString || process.env.DATABASE_URL
  if (!rawUrl) {
    throw new Error('DATABASE_URL belum diatur. Isi DATABASE_URL di backend/.env atau Environment Variables Vercel.')
  }
  const url = cleanPgUrl(rawUrl)
  const isLocal = /localhost|127\.0\.0\.1/i.test(url)
  const pool = new pg.Pool({
    connectionString: url,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: process.env.VERCEL ? 5 : 8,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 30_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  })
  pool.on('error', err => {
    console.error('[pg pool idle error]', err?.message || err)
  })
  pool.on('connect', client => {
    client.on('error', err => {
      console.error('[pg client error]', err?.message || err)
    })
  })
  const rawQuery = pool.query.bind(pool)
  pool.query = (...args) => withPgRetry(() => rawQuery(...args))
  return pool
}

export function createPgStore({ pool: providedPool, connectionString, whatsappProvider } = {}) {
  const pool = providedPool || createPool(connectionString)
  const outbox = createPgWaOutbox(pool, whatsappProvider)

  const STATE_CACHE_TTL_MS = 15_000
  const SWEEP_INTERVAL_MS = 60_000
  let stateCache = { value: null, expiresAt: 0, pending: null, lastSweepAt: 0 }
  const invalidateStateCache = () => {
    stateCache.value = null
    stateCache.expiresAt = 0
  }

  async function withTransaction(fn, { skipInvalidate = false } = {}) {
    return withPgRetry(async () => {
      const client = await pool.connect()
      let broken = false
      try {
        await client.query('BEGIN')
        const result = await fn(client)
        await client.query('COMMIT')
        if (!skipInvalidate) invalidateStateCache()
        return result
      } catch (error) {
        if (isTransientPgError(error)) broken = true
        await client.query('ROLLBACK').catch(() => { broken = true })
        throw error
      } finally {
        client.release(broken)
      }
    })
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
      facultyServicesRes,
      warningsRes,
      grantsRes,
      auditLogsRes,
      settingsRes,
      caseMessagesRes,
      dismissedRes,
      changesRes,
      recoveryRes,
    ] = await Promise.all([
      db.query(`
        SELECT id, name, email, nim, password_hash, role, active, status,
               identity_type, identity_number, whatsapp, pending_whatsapp, requested_role,
               review_reason, reviewed_by, reviewed_at, resubmit_count, proof_attachment,
               restricted, restriction_reason, warning_count, service_unit_id, display_name, avatar_ref, user_type, study_program, requested_service_unit
        FROM accounts
      `),
      db.query('SELECT account_id, name, storage_location FROM campus_services'),
      db.query(`
        SELECT id, author_id, custodian_id, linked_lost_id, type, name, category, color, location,
               to_char(incident_date, 'YYYY-MM-DD') AS incident_date,
               description, secret_description, photo_ref, storage_location, photo_revision, photo_review_required,
               (moderated_photo IS NOT NULL) AS has_moderated_photo,
               report_version, last_activity_at, reminded_days, in_arbitration,
               returned, inactive, cancelled, archived, archive_reason,
               hidden_from_public, hidden_reason, claims_restricted, claims_restricted_reason,
               handover_held, handover_hold_reason, physical_check_required, physical_check_note,
               moderation_category, service_unit_id
        FROM reports
        ORDER BY id DESC
      `),
      db.query(`SELECT id, report_id, sender_id, target_id, code_ciphertext, attempts, expires_at FROM deposits WHERE state = 'pending'`),
      db.query(`
        SELECT id, report_id, claimant_id, state, version, evidence, attachment_ref,
               decision_reason, appeal_reason, waiting_since, reminder_hours, appeal_until,
               decided_by, mediation_notes, linked_lost_id
        FROM claims
        ORDER BY waiting_since ASC, id ASC
      `),
      db.query('SELECT id, claim_id, author_id, author_label, message, sent_at, (image_bytes IS NOT NULL) AS has_image FROM claim_messages ORDER BY id ASC'),
      db.query('SELECT claim_id, account_id, read_count FROM claim_reads'),
      db.query('SELECT claim_id, pickup_code_ciphertext, attempts, confirmed_at, expires_at FROM handovers'),
      db.query('SELECT id, report_id, author_id, complaint, resolution, category, status, notes, resolved_by FROM complaints ORDER BY id ASC'),
      db.query('SELECT report_id, message, recorded_at FROM report_logs ORDER BY id ASC'),
      db.query('SELECT id, recipient_id, report_id, matched_lost_id, message, sent_at, event_type, internal_path, read_at FROM notifications ORDER BY id DESC'),
      db.query('SELECT id, participant_a, participant_b, item_id, last_read_a, last_read_b FROM direct_chats ORDER BY created_at DESC'),
      db.query('SELECT id, chat_id, sender_id, message, attachment_ref, sent_at FROM direct_messages ORDER BY sent_at ASC, id ASC'),
      db.query('SELECT id, matched_account_id, attempted_name, identity_type, identity_number, whatsapp, signal_type, client_ip, created_at FROM registration_duplicate_signals ORDER BY created_at DESC LIMIT 200'),
      db.query('SELECT id, matched_account_id, reporter_name, identity_type, identity_number, contact_whatsapp, description, status, resolution, resolved_by, created_at, resolved_at FROM identity_disputes ORDER BY created_at DESC LIMIT 200'),
      db.query('SELECT account_id, event_type, wa_enabled, in_app_enabled FROM notification_preferences'),
      db.query('SELECT id, name, storage_location, description, active, primary_staff_id FROM faculty_services ORDER BY created_at ASC'),
      db.query('SELECT id, account_id, admin_id, action_type, reason, created_at FROM account_warnings ORDER BY created_at DESC LIMIT 300'),
      db.query('SELECT id, admin_id, report_id, claim_id, case_type, reason, granted_at, expires_at, revoked_at, revoked_reason FROM chat_access_grants ORDER BY granted_at DESC LIMIT 200'),
      db.query('SELECT id, actor_id, actor_role, action, target_type, target_id, reason, outcome, metadata, created_at FROM audit_logs ORDER BY id DESC LIMIT 200'),
      db.query('SELECT key, value FROM system_settings'),
      db.query('SELECT id, report_id, party_id, claim_id, sender_id, sender_role, sender_name, kind, message, attachment_ref, deadline_at, request_status, reply_to_id, read_by_admin, read_by_user, created_at FROM case_messages ORDER BY created_at ASC, id ASC'),
      db.query('SELECT lost_id, found_id FROM dismissed_report_matches'),
      db.query('SELECT id, account_id, field_name, old_value, new_value, reason, status, review_reason, created_at FROM account_data_change_requests ORDER BY created_at DESC'),
      db.query('SELECT id, account_id, note, status, review_reason, token_expires_at, created_at FROM account_recovery_requests ORDER BY created_at DESC LIMIT 100'),
    ])

    const accounts = new Map(
      accountsRes.rows.map(row => [
        row.id,
        {
          id: row.id,
          name: row.name,
          displayName: row.display_name,
          avatar: row.avatar_ref,
          userType: row.user_type,
          studyProgram: row.study_program,
          requestedServiceUnit: row.requested_service_unit,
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
          restricted: Boolean(row.restricted),
          restrictionReason: row.restriction_reason || '',
          warningCount: row.warning_count || 0,
          serviceUnitId: row.service_unit_id || null,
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
          : { code: decodeCode(row.pickup_code_ciphertext), attempts: row.attempts, expiresAt: new Date(row.expires_at).getTime() },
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
        decidedBy: row.decided_by || null,
        mediationNotes: Array.isArray(row.mediation_notes) ? row.mediation_notes : [],
        messages: claimMessagesMap.get(row.id) || [],
        lastRead: claimReadsMap.get(row.id) || {},
        pickup: handoverMap.get(row.id) || null,
        linkedLostId: row.linked_lost_id || null,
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
        category: row.category || 'salah_pengembalian',
        status: row.status || (row.resolution ? 'RESOLVED' : 'OPEN'),
        notes: Array.isArray(row.notes) ? row.notes : [],
        resolvedBy: row.resolved_by || null,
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
        depositId: pending?.id,
        depositExpiresAt: pending ? new Date(pending.expires_at).getTime() : null,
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
        hiddenFromPublic: Boolean(row.hidden_from_public),
        hiddenReason: row.hidden_reason || '',
        claimsRestricted: Boolean(row.claims_restricted),
        claimsRestrictedReason: row.claims_restricted_reason || '',
        handoverHeld: Boolean(row.handover_held),
        handoverHoldReason: row.handover_hold_reason || '',
        physicalCheckRequired: Boolean(row.physical_check_required),
        physicalCheckNote: row.physical_check_note || '',
        moderationCategory: row.moderation_category || null,
        serviceUnitId: row.service_unit_id || null,
        claims: claimsByReport.get(row.id) || [],
        complaints: complaintsByReport.get(row.id) || [],
        log: logsByReport.get(row.id) || [],
      }
    })

    const notices = noticesRes.rows.map(row => ({
      noticeId: row.id,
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

    const facultyServices = facultyServicesRes.rows.map(row => ({
      id: row.id,
      name: row.name,
      storageLocation: row.storage_location,
      description: row.description || '',
      active: row.active,
      primaryStaffId: row.primary_staff_id || null,
    }))

    const accountWarnings = warningsRes.rows.map(row => ({
      id: row.id,
      accountId: row.account_id,
      adminId: row.admin_id,
      actionType: row.action_type,
      reason: row.reason,
      createdAt: new Date(row.created_at).getTime(),
    }))

    const chatAccessGrants = grantsRes.rows.map(row => ({
      id: row.id,
      adminId: row.admin_id,
      reportId: row.report_id,
      claimId: row.claim_id,
      caseType: row.case_type,
      reason: row.reason,
      grantedAt: new Date(row.granted_at).getTime(),
      expiresAt: new Date(row.expires_at).getTime(),
      revokedAt: row.revoked_at ? new Date(row.revoked_at).getTime() : null,
      revokedReason: row.revoked_reason || null,
    }))

    const auditLogs = auditLogsRes.rows.map(row => ({
      id: Number(row.id),
      actorId: row.actor_id,
      actorRole: row.actor_role,
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      reason: row.reason || '',
      outcome: row.outcome,
      metadata: row.metadata || {},
      createdAt: new Date(row.created_at).getTime(),
    }))

    const systemSettings = Object.fromEntries(settingsRes.rows.map(row => [row.key, row.value]))
    const dismissedMatches = new Set(dismissedRes.rows.map(row => matchKey(row.lost_id, row.found_id)))
    const dataChangeRequests = changesRes.rows.map(row => ({
      id: row.id, accountId: row.account_id, accountName: accounts.get(row.account_id)?.name,
      fieldName: row.field_name, oldValue: row.old_value, newValue: row.new_value, reason: row.reason,
      status: row.status, reviewReason: row.review_reason, createdAt: new Date(row.created_at).getTime(),
    }))
    const recoveryRequests = recoveryRes.rows.map(row => {
      const account = accounts.get(row.account_id)
      return { id: row.id, accountId: row.account_id, accountName: account?.name, email: account?.email,
        identityNumber: account?.identityNumber, note: row.note, status: row.status, reviewReason: row.review_reason,
        tokenExpiresAt: row.token_expires_at ? new Date(row.token_expires_at).getTime() : null, createdAt: new Date(row.created_at).getTime() }
    })
    const caseMessages = caseMessagesRes.rows.map(row => ({
      id: row.id,
      reportId: row.report_id,
      partyId: row.party_id,
      claimId: row.claim_id || null,
      senderId: row.sender_id,
      senderRole: row.sender_role,
      senderName: row.sender_name,
      kind: row.kind,
      text: row.message || '',
      attachment: row.attachment_ref || null,
      deadlineAt: row.deadline_at ? new Date(row.deadline_at).getTime() : null,
      requestStatus: row.request_status || null,
      replyToId: row.reply_to_id || null,
      readByAdmin: Boolean(row.read_by_admin),
      readByUser: Boolean(row.read_by_user),
      time: formatWib(row.created_at),
      createdAt: new Date(row.created_at).getTime(),
    }))

    return {
      accounts, serviceMap, items, notices, directChats, duplicateSignals,
      identityDisputes, notificationPrefs, facultyServices, accountWarnings,
      chatAccessGrants, auditLogs, systemSettings, dismissedMatches,
      dataChangeRequests, recoveryRequests, caseMessages,
    }
  }

  async function addAudit(db, actor, action, targetType, targetId, reason = '', outcome = 'success', metadata = {}) {
    await db.query(
      `INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, reason, outcome, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [
        actor?.id || null,
        actor?.role || 'system',
        action,
        targetType,
        targetId != null ? String(targetId) : null,
        reason ? String(reason).slice(0, 500) : '',
        outcome,
        JSON.stringify(sanitizeAuditMetadata(metadata)),
      ],
    )
  }

  async function revokeGrantsForReport(db, reportId, reason, claimId = null) {
    if (claimId) {
      await db.query(
        'UPDATE chat_access_grants SET revoked_at = now(), revoked_reason = $3 WHERE report_id = $1 AND claim_id = $2 AND revoked_at IS NULL',
        [reportId, claimId, reason],
      )
    } else {
      await db.query(
        'UPDATE chat_access_grants SET revoked_at = now(), revoked_reason = $2 WHERE report_id = $1 AND revoked_at IS NULL',
        [reportId, reason],
      )
    }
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

  async function finishAdminNotice(db, type, id) {
    const path = '/admin/pengguna?' + type + '=' + encodeURIComponent(id)
    await db.query('UPDATE notifications SET read_at = now() WHERE internal_path = $1 AND read_at IS NULL', [path])
  }

  async function addNotice(db, recipientId, reportId, message, matchedLostId = null, opts = {}) {
    if (!recipientId) return
    const inferred = opts.inAppOnly ? null : opts.eventType ? { eventType: opts.eventType, extraParams: opts.waParams || [] } : inferWaEvent(message, matchedLostId)
    const eventType = opts.eventType || inferred?.eventType || 'general'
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
      if (opts.required || pref.inAppEnabled) {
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
      if (process.env.ENABLE_WHATSAPP_NOTIFICATIONS === 'true' && inferred && row.whatsapp) {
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

  async function upsertChatNotice(db, recipientId, reportId, itemName, senderName, internalPath) {
    if (!recipientId || !reportId) return
    const pref = await outbox.getPreference(db, recipientId, 'chat_message')
    if (!pref.inAppEnabled) return
    const existing = await db.query(
      `SELECT id, message FROM notifications
        WHERE recipient_id = $1 AND event_type = 'chat_message' AND internal_path = $2 AND read_at IS NULL
        ORDER BY id DESC LIMIT 1`,
      [recipientId, internalPath],
    )
    if (existing.rowCount > 0) {
      const m = String(existing.rows[0].message || '').match(/mengirimkan\s+(\d+)\s+pesan\s+baru/i)
      const nextCount = (m ? Number(m[1]) : 1) + 1
      await db.query(
        'UPDATE notifications SET message = $2, sent_at = NOW() WHERE id = $1',
        [existing.rows[0].id, `${senderName} mengirimkan ${nextCount} pesan baru terkait ${itemName}.`],
      )
    } else {
      await db.query(
        `INSERT INTO notifications (recipient_id, report_id, message, event_type, internal_path)
         VALUES ($1, $2, $3, 'chat_message', $4)`,
        [recipientId, reportId, `${senderName} mengirimkan 1 pesan baru terkait ${itemName}.`, internalPath],
      )
    }
  }

  async function markChatNoticesRead(db, recipientId, internalPath) {
    if (!recipientId || !internalPath) return
    await db.query(
      `UPDATE notifications SET read_at = NOW()
        WHERE recipient_id = $1 AND event_type = 'chat_message' AND read_at IS NULL AND internal_path = $2`,
      [recipientId, internalPath],
    )
  }

  async function sweepDeadlines(db, state, onlyReportId) {
    const now = Date.now()
    const settings = resolveSettings(state.systemSettings)
    let changed = false
    const orderedItems = [...state.items.filter(item => item.type === 'temuan'), ...state.items.filter(item => item.type === 'hilang')]
    for (const i of orderedItems) {
      if (onlyReportId && i.id !== onlyReportId) continue
      if (i.archived || inArchive(i)) continue
      if (i.type === 'hilang') {
        if (hasTransaction(state.items, i)) continue
        const age = (now - i.lastActivity) / DAY
        if (age >= settings.lostArchiveDays) {
          const update = await db.query(`UPDATE reports SET inactive = true WHERE id = $1 AND NOT inactive AND NOT archived AND NOT cancelled AND NOT returned
            AND last_activity_at <= $2 RETURNING id`, [i.id, new Date(now - settings.lostArchiveDays * DAY)])
          if (!update.rows.length) continue
          await addLog(db, i.id, `Laporan kehilangan diarsipkan setelah ${settings.lostArchiveDays} hari tanpa pembaruan`)
          await addNotice(db, i.author, i.id, 'Laporan kehilangan masuk arsip. Aktifkan kembali jika barang masih dicari.')
          changed = true
        } else {
          const day = age >= settings.lostReminderSecondDays ? 14 : age >= settings.lostReminderFirstDays ? 7 : 0
          if (day > (i.reminded || 0)) {
            const elapsed = day === 14 ? settings.lostReminderSecondDays : settings.lostReminderFirstDays
            const update = await db.query(`UPDATE reports SET reminded_days = $2 WHERE id = $1 AND reminded_days < $2
              AND NOT archived AND NOT inactive AND NOT cancelled AND NOT returned AND last_activity_at <= $3 RETURNING id`, [i.id, day, new Date(now - elapsed * DAY)])
            if (!update.rows.length) continue
            await addNotice(db, i.author, i.id, `Sudah ${elapsed} hari. Konfirmasi apakah barang masih dicari.`)
            changed = true
          }
        }
      } else {
        for (const c of i.claims) {
          if (c.state !== 'Menunggu') continue
          const hours = (now - c.waitSince) / (DAY / 24)
          const threshold = hours >= settings.claimEscalationHours ? 72 : hours >= settings.claimReminderSecondHours ? 48 : hours >= settings.claimReminderFirstHours ? 24 : 0
          if (threshold <= (c.reminder || 0)) continue
          const elapsed = { 24: settings.claimReminderFirstHours, 48: settings.claimReminderSecondHours, 72: settings.claimEscalationHours }[threshold]
          const report = await db.query('SELECT id, custodian_id, in_arbitration FROM reports WHERE id = $1 AND NOT returned AND NOT cancelled AND NOT archived FOR UPDATE', [i.id])
          if (!report.rows.length) continue
          const update = await db.query(`UPDATE claims SET reminder_hours = $2 WHERE id = $1 AND state = 'Menunggu'
            AND reminder_hours < $2 AND waiting_since <= $3 RETURNING id`, [c.id, threshold, new Date(now - elapsed * 3_600_000)])
          if (!update.rows.length) continue
          if (threshold === 72) {
            await db.query('UPDATE reports SET in_arbitration = true WHERE id = $1', [i.id])
            await addLog(db, i.id, 'Klaim tertunda diteruskan ke admin')
            await addNotice(db, 'admin', i.id, `Klaim belum diputus setelah ${elapsed} jam.`)
            await addNotice(db, c.actor, i.id, 'Klaimmu diteruskan ke admin.')
          } else {
            const { in_arbitration, custodian_id } = report.rows[0]
            await addNotice(db, in_arbitration ? 'admin' : custodian_id, i.id, `Klaim menunggu pemeriksaan selama ${elapsed} jam.`)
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
              a.identity_type, a.identity_number, a.whatsapp, a.pending_whatsapp, a.restricted, a.service_unit_id,
              a.display_name, a.avatar_ref, a.user_type, a.study_program, a.requested_service_unit, a.requested_role, a.review_reason
       FROM sessions s
       JOIN accounts a ON a.id = s.account_id
       WHERE s.token_digest = $1 AND (s.expires_at IS NULL OR s.expires_at > now())`,
      [sha256(token)],
    )
    const row = res.rows[0]
    if (!row || accountStatus(row) === ACCOUNT_STATUS.SUSPENDED) return undefined
    return {
      id: row.id,
      name: row.name,
      displayName: row.display_name,
      avatar: row.avatar_ref,
      userType: row.user_type,
      studyProgram: row.study_program,
      requestedServiceUnit: row.requested_service_unit,
      requestedRole: row.requested_role,
      reviewReason: row.review_reason,
      email: row.email,
      nim: row.nim,
      role: row.role,
      active: row.active,
      status: row.status,
      restricted: Boolean(row.restricted),
      serviceUnitId: row.service_unit_id || null,
      identityType: row.identity_type || (row.nim ? 'NIM' : null),
      identityNumber: row.identity_number || row.nim || null,
      whatsapp: row.whatsapp || null,
      pendingWhatsapp: row.pending_whatsapp || null,
    }
  }

  async function createSession(db, account) {
    const status = accountStatus(account)
    check(status !== ACCOUNT_STATUS.SUSPENDED, statusBlockedMessage(status), 403)
    const token = randomUUID()
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS)
    await db.query(
      'INSERT INTO sessions (token_digest, account_id, expires_at) VALUES ($1, $2, $3)',
      [sha256(token), account.id, expiresAt],
    )
    return { token, expiresAt: expiresAt.getTime(), status, user: selfUser(account) }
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

        const resubmitCandidate = byIdentity && [ACCOUNT_STATUS.REJECTED, ACCOUNT_STATUS.NEEDS_REVISION, ACCOUNT_STATUS.PENDING_OTP].includes(byIdentity.status) &&
          (!byWhatsapp || byWhatsapp.id === byIdentity.id) &&
          (!byEmail || byEmail.id === byIdentity.id)
            ? byIdentity
            : null

        if (resubmitCandidate) {
          const count = resubmitCandidate.resubmit_count || 0
          if (resubmitCandidate.status === ACCOUNT_STATUS.REJECTED) {
            check(count < MAX_RESUBMITS, `Batas pengajuan ulang (${MAX_RESUBMITS} kali) telah tercapai. Hubungi admin kampus.`, 403)
          }
          const hash = hashPassword(input.password)
          await client.query(
            `UPDATE accounts
             SET name = $2, email = $3, nim = $4, identity_type = $5, identity_number = $6,
                 whatsapp = $7, requested_role = $8, role = 'user', password_hash = $9,
                 status = 'PENDING_APPROVAL', active = false, review_reason = NULL,
                 reviewed_by = NULL, reviewed_at = NULL, resubmit_count = resubmit_count + 1,
                 privacy_consent_at = now(), honesty_pledge_at = now(),
                 proof_attachment = $10, user_type = $11, study_program = $12, requested_service_unit = $13
             WHERE id = $1`,
            [
              resubmitCandidate.id, input.name, input.email, input.nim, input.identityType,
              input.identityNumber, input.whatsapp, input.requestedRole, hash, input.proofAttachment, input.userType, input.studyProgram, input.requestedServiceUnit,
            ],
          )
          await addNotice(client, 'admin', null, `Pengajuan ulang pendaftaran dari ${input.name} menunggu verifikasi admin.`, null, {
            eventType: 'admin_registration_queue',
            internalPath: '/admin/pengguna?pendaftaran=' + encodeURIComponent(resubmitCandidate.id),
          })
          return {
            ...await createSession(client, { ...input, id: resubmitCandidate.id, role: 'user', active: false, status: ACCOUNT_STATUS.PENDING_APPROVAL }),
            accountId: resubmitCandidate.id,
            message: 'Pendaftaran ulang berhasil dikirim dan sedang menunggu verifikasi Admin.',
          }
        }

        if (dupRes.rowCount > 0) {
          const matched = byIdentity || byWhatsapp || byEmail || dupRes.rows[0]
          const signalType = [
            byIdentity ? 'identity' : null,
            byWhatsapp ? 'whatsapp' : null,
            byEmail ? 'email' : null,
          ].filter(Boolean).join('+')
          const conflictFields = [
            byIdentity ? 'Nomor identitas' : null,
            byWhatsapp ? 'nomor telepon / WhatsApp' : null,
            byEmail ? 'email' : null,
          ].filter(Boolean)
          const fieldText = conflictFields.length === 1
            ? conflictFields[0]
            : conflictFields.length === 2
              ? `${conflictFields[0]} dan ${conflictFields[1]}`
              : `${conflictFields.slice(0, -1).join(', ')}, serta ${conflictFields[conflictFields.length - 1]}`
          const capitalized = fieldText ? fieldText.charAt(0).toUpperCase() + fieldText.slice(1) : 'Data akun'
          await client.query(
            `INSERT INTO registration_duplicate_signals
               (matched_account_id, attempted_name, identity_type, identity_number, whatsapp, signal_type, client_ip)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [matched.id, input.name, input.identityType, input.identityNumber, input.whatsapp, signalType, ip],
          )
          duplicateError = Object.assign(
            new Error(`${capitalized} sudah terdaftar pada akun lain. Gunakan data yang belum dipakai atau hubungi Admin jika merasa identitas Anda disalahgunakan.`),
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
             privacy_consent_at, honesty_pledge_at, proof_attachment, user_type, study_program, requested_service_unit
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'user',$9,'PENDING_APPROVAL',false,now(),now(),$10,$11,$12,$13)`,
          [
            id, input.name, input.email, input.nim, input.identityType, input.identityNumber,
            input.whatsapp, input.requestedRole, hash, input.proofAttachment, input.userType, input.studyProgram, input.requestedServiceUnit,
          ],
        )
        await addNotice(client, 'admin', null, `Pendaftaran baru dari ${input.name} menunggu verifikasi admin.`, null, {
          eventType: 'admin_registration_queue',
          internalPath: '/admin/pengguna?pendaftaran=' + encodeURIComponent(id),
        })
        await addNotice(client, id, null, 'Pendaftaran diterima dan sedang menunggu verifikasi admin.', null, { internalPath: '/profil', required: true })
        return {
          ...await createSession(client, { ...input, id, role: 'user', active: false, status: ACCOUNT_STATUS.PENDING_APPROVAL }),
          accountId: id,
          message: 'Pendaftaran berhasil dikirim dan sedang menunggu verifikasi Admin. Anda sudah dapat masuk untuk memantau status pendaftaran.',
        }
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
      await client.query('INSERT INTO login_attempts (attempt_key) VALUES ($1) ON CONFLICT DO NOTHING', [attemptKey])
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
                identity_type, identity_number, whatsapp, pending_whatsapp, display_name, avatar_ref,
                user_type, study_program, requested_service_unit, requested_role, review_reason, service_unit_id, restricted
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
        displayName: row.display_name,
        avatar: row.avatar_ref,
        userType: row.user_type,
        studyProgram: row.study_program,
        requestedServiceUnit: row.requested_service_unit,
        requestedRole: row.requested_role,
        reviewReason: row.review_reason,
        serviceUnitId: row.service_unit_id,
        restricted: row.restricted,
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

  async function verifyOtp() {
    check(false, 'Verifikasi OTP WhatsApp sudah dinonaktifkan. Pendaftaran akun diverifikasi oleh Admin melalui website.', 410)
  }

  async function resendOtp() {
    check(false, 'Verifikasi OTP WhatsApp sudah dinonaktifkan. Pendaftaran akun diverifikasi oleh Admin melalui website.', 410)
  }

  async function forgotPassword(b) {
    const login = field(b.login, 'identitas, email, atau nomor telepon', 120)
    const note = b.note ? field(b.note, 'catatan pemulihan', 500) : ''
    const loginLower = login.toLowerCase()
    const normalizedWa = tryNormalizeWhatsApp(login)
    return withTransaction(async client => {
      const res = await client.query(
        `SELECT id, name, role, status
         FROM accounts
         WHERE email = $1 OR nim = $2 OR lower(identity_number) = $1 OR ($3::text IS NOT NULL AND whatsapp = $3)
         LIMIT 1`,
        [loginLower, login, normalizedWa],
      )
      const account = res.rows[0]
      if (account && account.role !== 'admin' && account.status !== ACCOUNT_STATUS.SUSPENDED) {
        const recoveryId = randomUUID()
        await client.query('INSERT INTO account_recovery_requests (id, account_id, note) VALUES ($1,$2,$3)', [recoveryId, account.id, note || ''])
        await addNotice(client, 'admin', null, `Permintaan pemulihan kata sandi dari ${account.name} menunggu verifikasi admin.`, null, {
          eventType: 'account_security', internalPath: '/admin/pengguna?pemulihan=' + encodeURIComponent(recoveryId),
        })
      }
      return {
        message: 'Permintaan pemulihan diterima. Jika data sesuai, Admin akan memverifikasi identitas dan menerbitkan kode sekali pakai.',
      }
    })
  }

  async function resetPassword(b) {
    const token = field(b.token || b.code, 'token pemulihan', 64).trim()
    const newPassword = field(b.newPassword, 'kata sandi baru', 128)
    check(newPassword.length >= 8, 'Kata sandi baru minimal 8 karakter.', 400)

    return withTransaction(async client => {
      const { rows: [rec] } = await client.query(`SELECT id, account_id, token_expires_at FROM account_recovery_requests
        WHERE token_hash = $1 AND status = 'APPROVED' FOR UPDATE`, [hashRecoveryToken(token)])
      check(rec, 'Token pemulihan tidak valid atau belum diterbitkan oleh Admin.', 400)
      check(!codeExpired(new Date(rec.token_expires_at).getTime()), 'Token pemulihan sudah kedaluwarsa. Ajukan permintaan baru.', 400)
      const changed = await client.query("UPDATE accounts SET password_hash = $2 WHERE id = $1 AND status <> 'SUSPENDED' RETURNING id", [rec.account_id, hashPassword(newPassword)])
      check(changed.rows.length, 'Akun tidak tersedia untuk pemulihan.', 404)
      await client.query("UPDATE account_recovery_requests SET status = 'COMPLETED', token_hash = NULL WHERE id = $1", [rec.id])
      await client.query('DELETE FROM sessions WHERE account_id = $1', [rec.account_id])
      await addNotice(client, rec.account_id, null, 'Kata sandi telah diperbarui. Semua sesi lama dicabut.', null, { internalPath: '/masuk', required: true })
      return { message: 'Kata sandi berhasil diperbarui. Semua sesi lama telah dicabut, silakan masuk kembali.' }
    })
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
        internalPath: '/admin/pengguna?pendaftaran=' + encodeURIComponent(row.id),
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
    const decision = field(b.decision, 'keputusan', 24).toLowerCase()
    check(['approve', 'reject', 'request_revision', 'suspend'].includes(decision), 'Keputusan harus approve, reject, request_revision, atau suspend.', 400)
    const reason = field(b.reason, 'alasan keputusan', 500)

    return withTransaction(async client => {
      const res = await client.query(
        'SELECT id, role, requested_role, status, active, service_unit_id FROM accounts WHERE id = $1 FOR UPDATE',
        [id],
      )
      const target = res.rows[0]
      check(target && target.role !== 'admin', 'Akun pendaftar tidak ditemukan.', 404)
      const current = accountStatus(target)

      let nextStatus
      let nextActive
      let nextRole = target.role
      let nextServiceUnit = target.service_unit_id || null

      if (decision === 'approve') {
        check([ACCOUNT_STATUS.PENDING_APPROVAL, ACCOUNT_STATUS.NEEDS_REVISION, ACCOUNT_STATUS.PENDING_OTP, ACCOUNT_STATUS.SUSPENDED, ACCOUNT_STATUS.REJECTED].includes(current), 'Akun sudah aktif atau tidak dalam status yang dapat disetujui.', 409)
        nextStatus = ACCOUNT_STATUS.ACTIVE
        nextActive = true
        if (target.requested_role && ['user', 'staff'].includes(target.requested_role)) {
          nextRole = target.requested_role
        }
        if (nextRole === 'staff' && b.serviceUnitId) {
          nextServiceUnit = field(b.serviceUnitId, 'unit layanan', 60)
          check((await client.query('SELECT id FROM faculty_services WHERE id = $1 AND active', [nextServiceUnit])).rows.length, 'Pilih unit layanan fakultas yang aktif.', 400)
        }
      } else if (decision === 'request_revision') {
        check([ACCOUNT_STATUS.PENDING_APPROVAL, ACCOUNT_STATUS.NEEDS_REVISION, ACCOUNT_STATUS.PENDING_OTP].includes(current), 'Hanya pendaftaran yang menunggu verifikasi yang dapat diminta perbaikan.', 409)
        nextStatus = ACCOUNT_STATUS.NEEDS_REVISION
        nextActive = false
      } else if (decision === 'reject') {
        check([ACCOUNT_STATUS.PENDING_APPROVAL, ACCOUNT_STATUS.NEEDS_REVISION, ACCOUNT_STATUS.PENDING_OTP].includes(current), 'Hanya pendaftaran yang menunggu verifikasi yang dapat ditolak.', 409)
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
             reviewed_by = $6, reviewed_at = now(), proof_attachment = NULL, service_unit_id = $7
         WHERE id = $1 RETURNING name`,
        [target.id, nextStatus, nextActive, nextRole, reason, u.id, nextServiceUnit],
      )
      await finishAdminNotice(client, 'pendaftaran', target.id)
      const targetName = updated.rows[0]?.name || 'Pengguna'
      if (decision === 'approve') {
        await addNotice(client, target.id, null, 'Pendaftaran akun Anda telah disetujui admin.', null, {
          eventType: 'account_approved', internalPath: '/profil', waParams: [targetName],
        })
      } else if (decision === 'request_revision') {
        await addNotice(client, target.id, null, `Pendaftaran akun memerlukan perbaikan: ${reason}`, null, {
          eventType: 'account_revision', internalPath: '/profil',
        })
      } else if (decision === 'reject') {
        await addNotice(client, target.id, null, 'Pendaftaran akun Anda ditolak admin. Lihat catatan untuk pengajuan ulang.', null, {
          eventType: 'account_rejected', internalPath: '/profil', waParams: [targetName],
        })
      } else {
        await addNotice(client, target.id, null, 'Akun Anda ditangguhkan oleh admin dan seluruh sesi telah dicabut.', null, {
          eventType: 'account_security', internalPath: '/masuk', waParams: ['Akun Anda ditangguhkan oleh admin'],
        })
      }
      return { id: target.id, status: nextStatus, role: nextRole }
    })
  }

  async function resubmitRegistration(u, b = {}) {
    allow(Boolean(u))
    return withTransaction(async client => {
      const res = await client.query('SELECT id, name, status, resubmit_count FROM accounts WHERE id = $1 FOR UPDATE', [u.id])
      const acc = res.rows[0]
      check(acc, 'Akun tidak ditemukan.', 404)
      check([ACCOUNT_STATUS.NEEDS_REVISION, ACCOUNT_STATUS.REJECTED, ACCOUNT_STATUS.PENDING_OTP].includes(acc.status), 'Akun tidak berada dalam status yang memerlukan pengajuan ulang.', 409)
      const name = b.name ? field(b.name, 'nama lengkap', 80) : acc.name
      const phone = b.whatsapp ? normalizeWhatsApp(b.whatsapp) : null
      const idNum = b.identityNumber ? field(b.identityNumber, 'nomor identitas', 40) : null
      await client.query(
        `UPDATE accounts
         SET name = $2,
             whatsapp = COALESCE($3, whatsapp),
             identity_number = COALESCE($4, identity_number),
             status = 'PENDING_APPROVAL', active = false, review_reason = NULL,
             resubmit_count = resubmit_count + 1
         WHERE id = $1`,
        [u.id, name, phone, idNum],
      )
      await addNotice(client, 'admin', null, `Perbaikan pendaftaran dari ${name} telah dikirim ulang untuk verifikasi.`, null, {
        eventType: 'admin_registration_queue', internalPath: '/admin/pengguna?pendaftaran=' + encodeURIComponent(u.id),
      })
      return { status: ACCOUNT_STATUS.PENDING_APPROVAL, message: 'Perbaikan pendaftaran berhasil dikirim untuk ditinjau kembali oleh Admin.' }
    })
  }

  async function updateSafeProfile(u, b = {}) {
    allow(isAccountActive(u))
    allow(Object.keys(b).every(key => ['displayName', 'avatar'].includes(key)))
    const displayName = b.displayName === undefined ? null : field(b.displayName, 'nama tampilan', 60)
    const avatar = b.avatar ? image(b.avatar) : null
    await pool.query(`UPDATE accounts SET display_name = COALESCE($2, display_name),
      avatar_ref = CASE WHEN $3 THEN $4 ELSE avatar_ref END WHERE id = $1`, [u.id, displayName, b.avatar !== undefined, avatar])
    return { message: 'Profil tampilan berhasil diperbarui.' }
  }

  async function changePassword(u, b = {}, currentToken = null) {
    allow(Boolean(u))
    const currentPassword = field(b.currentPassword, 'kata sandi saat ini', 128)
    const newPassword = field(b.newPassword, 'kata sandi baru', 128)
    check(newPassword.length >= 8, 'Kata sandi baru minimal 8 karakter.', 400)
    if (b.confirmPassword !== undefined) check(b.confirmPassword === newPassword, 'Konfirmasi kata sandi baru tidak cocok.', 400)
    return withTransaction(async client => {
      const res = await client.query('SELECT id, password_hash FROM accounts WHERE id = $1 FOR UPDATE', [u.id])
      const row = res.rows[0]
      check(row && verifyPassword(currentPassword, row.id, row.password_hash).valid, 'Kata sandi saat ini tidak sesuai.', 401)
      await client.query('UPDATE accounts SET password_hash = $2 WHERE id = $1', [u.id, hashPassword(newPassword)])
      if (b.logoutOtherSessions && currentToken) {
        await client.query('DELETE FROM sessions WHERE account_id = $1 AND token_digest <> $2', [u.id, sha256(currentToken)])
      }
      await addNotice(client, u.id, null, 'Kata sandi akun Anda berhasil diubah.', null, { internalPath: '/profil', required: true })
      return { message: 'Kata sandi berhasil diperbarui.' }
    })
  }

  async function submitDataChangeRequest(u, b = {}) {
    allow(personal(u) && isAccountActive(u))
    const fieldName = field(b.fieldName, 'kolom perubahan', 40)
    check(Object.hasOwn(profileChangeColumns, fieldName), 'Jenis data tidak dapat diajukan.', 400)
    let newValue = field(b.newValue, 'nilai baru', 120)
    if (fieldName === 'name') newValue = field(newValue, 'nama lengkap', 80)
    if (fieldName === 'identityNumber') newValue = normalizeIdentity(u.identityType || 'NIM', newValue).identityNumber
    if (fieldName === 'whatsapp') newValue = normalizeWhatsApp(newValue)
    if (fieldName === 'email') {
      newValue = newValue.toLowerCase()
      check(/^\S+@\S+\.\S+$/.test(newValue), 'Format email tidak valid.', 400)
    }
    if (fieldName === 'studyProgram') check(STUDY_PROGRAMS.includes(newValue), 'Program studi tidak valid.', 400)
    const reason = field(b.reason, 'alasan perubahan', 500)
    const reqId = randomUUID()
    return withTransaction(async client => {
      await client.query(`INSERT INTO account_data_change_requests (id, account_id, field_name, old_value, new_value, reason)
        VALUES ($1,$2,$3,$4,$5,$6)`, [reqId, u.id, fieldName, fieldName === 'whatsapp' ? (maskWhatsApp(u.whatsapp) || '') : (u[fieldName] || ''), newValue, reason])
      await addNotice(client, 'admin', null, `Permintaan perubahan data (${fieldName}) dari ${u.name} menunggu persetujuan.`, null, {
        eventType: 'account_security', internalPath: '/admin/pengguna?perubahan=' + encodeURIComponent(reqId),
      })
      return { id: reqId, status: 'PENDING', message: 'Permintaan perubahan data telah dikirim ke Admin.' }
    })
  }

  async function reviewDataChangeRequest(u, reqId, b = {}) {
    allow(u?.role === 'admin' && isAccountActive(u))
    const decision = field(b.decision, 'keputusan', 20).toLowerCase()
    check(['approve', 'reject'].includes(decision), 'Keputusan harus approve atau reject.', 400)
    const reason = field(b.reason, 'alasan keputusan', 500)
    return withTransaction(async client => {
      const { rows: [req] } = await client.query('SELECT * FROM account_data_change_requests WHERE id::text = $1 FOR UPDATE', [reqId])
      check(req?.status === 'PENDING', 'Permintaan perubahan data tidak ditemukan atau sudah diproses.', 404)
      const approved = decision === 'approve'
      if (approved) {
        const column = profileChangeColumns[req.field_name]
        try {
          if (req.field_name === 'identityNumber') {
            const duplicate = await client.query('SELECT 1 FROM accounts WHERE id <> $1 AND (lower(identity_number) = lower($2) OR nim = $2) LIMIT 1', [req.account_id, req.new_value])
            check(!duplicate.rows.length, 'Nomor identitas sudah dipakai akun lain.')
            await client.query("UPDATE accounts SET identity_number = $2, nim = CASE WHEN identity_type = 'NIM' OR nim IS NOT NULL THEN $2 ELSE nim END WHERE id = $1", [req.account_id, req.new_value])
          } else {
            await client.query(`UPDATE accounts SET ${column} = $2 WHERE id = $1`, [req.account_id, req.new_value])
          }
        } catch (error) {
          if (error.code === '23505') check(false, 'Nilai baru sudah dipakai akun lain.')
          throw error
        }
      }
      const status = approved ? 'APPROVED' : 'REJECTED'
      await client.query('UPDATE account_data_change_requests SET status = $2, review_reason = $3, reviewed_by = $4 WHERE id = $1', [req.id, status, reason, u.id])
      await addNotice(client, req.account_id, null, `Permintaan perubahan data Anda telah ${approved ? 'disetujui' : 'ditolak'} admin.`, null, { internalPath: '/profil', required: true })
      await finishAdminNotice(client, 'perubahan', req.id)
      await addAudit(client, u, approved ? 'data_change_approved' : 'data_change_rejected', 'account', req.account_id, reason, 'success', { field: req.field_name })
      return { id: req.id, status }
    })
  }

  async function reviewRecoveryRequest(u, reqId, b = {}) {
    allow(u?.role === 'admin' && isAccountActive(u))
    const decision = field(b.decision, 'keputusan', 20).toLowerCase()
    check(['approve', 'reject'].includes(decision), 'Keputusan harus approve atau reject.', 400)
    const reason = field(b.reason, 'alasan keputusan', 500)
    return withTransaction(async client => {
      const status = decision === 'approve' ? 'APPROVED' : 'REJECTED'
      const recoveryToken = decision === 'approve' ? 'FB-' + randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase() : null
      const expiresAt = recoveryToken ? Date.now() + RECOVERY_TOKEN_TTL_MS : null
      const { rows: [req] } = await client.query(`UPDATE account_recovery_requests SET status = $2, review_reason = $3,
        reviewed_by = $4, token_hash = $5, token_expires_at = $6 WHERE id::text = $1 AND status = 'PENDING' RETURNING id, account_id`,
      [reqId, status, reason, u.id, recoveryToken ? hashRecoveryToken(recoveryToken) : null, expiresAt ? new Date(expiresAt) : null])
      check(req, 'Permintaan pemulihan akun tidak ditemukan atau sudah diproses.', 404)
      await finishAdminNotice(client, 'pemulihan', req.id)
      await addNotice(client, req.account_id, null, recoveryToken
        ? 'Pemulihan disetujui admin. Gunakan kode yang diberikan melalui kanal resmi.' : 'Permintaan pemulihan ditolak admin.', null, { internalPath: '/profil', required: true })
      await addAudit(client, u, recoveryToken ? 'recovery_approved' : 'recovery_rejected', 'account', req.account_id, reason)
      return { id: req.id, status, ...(recoveryToken ? { recoveryToken, expiresAt } : {}) }
    })
  }

  async function getCachedState() {
    const now = Date.now()
    if (stateCache.value && now < stateCache.expiresAt) {
      return stateCache.value
    }
    if (stateCache.pending) {
      return stateCache.pending
    }
    stateCache.pending = (async () => {
      let state = await loadState(pool)
      if (Date.now() - stateCache.lastSweepAt >= SWEEP_INTERVAL_MS) {
        stateCache.lastSweepAt = Date.now()
        if (await withTransaction(client => sweepDeadlines(client, state), { skipInvalidate: true })) {
          state = await loadState(pool)
        }
      }
      stateCache.value = state
      stateCache.expiresAt = Date.now() + STATE_CACHE_TTL_MS
      return state
    })().finally(() => {
      stateCache.pending = null
    })
    return stateCache.pending
  }

  async function snapshot(actor) {
    const state = await getCachedState()
    return createReportQueries(state).snapshot(actor)
  }

  async function search(actor, filters) {
    const state = await getCachedState()
    return createReportQueries(state).search(actor, filters)
  }

  async function create(u, b) {
    allow(personal(u) && isAccountActive(u) && !u.restricted)
    return withTransaction(async client => {
      const requestId = b.requestId ? field(b.requestId, 'ID pengiriman', 80) : null
      if (requestId) {
        await client.query('SELECT id FROM accounts WHERE id = $1 FOR UPDATE', [u.id])
        const existing = await client.query(
          `SELECT rs.report_id, d.code_ciphertext, d.expires_at
           FROM report_submissions rs
           LEFT JOIN deposits d ON d.id = rs.initial_deposit_id AND d.state = 'pending' AND d.attempts < 5
           WHERE rs.account_id = $1 AND rs.request_id = $2`,
          [u.id, requestId],
        )
        if (existing.rowCount > 0) {
          return {
            id: existing.rows[0].report_id,
            code: codeExpired(new Date(existing.rows[0].expires_at).getTime()) ? null : decodeCode(existing.rows[0].code_ciphertext),
          }
        }
      }

      const type = b.type
      const found = type === 'temuan'
      check(found || type === 'hilang', 'Jenis laporan tidak sesuai.', 400)
      const fields = Object.fromEntries(Object.entries(reportFields).map(([key, [, parse]]) => [key, parse(b[key], type)]))
      const target = found && b.titip && u.role !== 'staff' ? field(b.to, 'tujuan penitipan', 40) : null

      const state = await loadState(client)

      if (target) {
        const targetAcc = state.accounts.get(target)
        check(targetAcc?.role === 'staff' && isAccountActive(targetAcc) && !targetAcc.restricted, 'Petugas belum aktif.')
      }

      const linkedLost = b.linkedLost
        ? state.items.find(entry => entry.id === Number(b.linkedLost) && entry.type === 'hilang' && entry.author !== u.id && !inArchive(entry) && !entry.archived && !entry.hiddenFromPublic)
        : null
      check(!b.linkedLost || (found && linkedLost), 'Laporan kehilangan terkait tidak tersedia.', 400)

      const unit = found && u.role === 'staff' ? state.facultyServices.find(service => service.id === (u.serviceUnitId || u.id) && service.active) : null
      const storageLocation = found && u.role === 'staff'
        ? (unit?.storageLocation || state.serviceMap.get(u.id)?.location || services[u.id]?.location || null)
        : null

      const inserted = await client.query(
        `INSERT INTO reports (
           author_id, custodian_id, linked_lost_id, type, name, category, color,
           location, incident_date, description, secret_description, photo_ref, storage_location, service_unit_id
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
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
          unit?.id || null,
        ],
      )
      const reportId = inserted.rows[0].id
      await addLog(client, reportId, 'Laporan dibuat')

      let depositCode = null
      let depositId = null
      if (target) {
        depositCode = digits()
        const dep = await client.query(
          `INSERT INTO deposits (report_id, sender_id, target_id, code_ciphertext, expires_at)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [reportId, u.id, target, encodeCode(depositCode), codeDeadline(resolveSettings(state.systemSettings).depositCodeTtlHours)],
        )
        depositId = dep.rows[0].id
        await addNotice(client, target, reportId, 'Ada permintaan penitipan baru.', null, { internalPath: '/petugas' })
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

  async function validateClaimLoss(db, actor, input, omitClaim = null) {
    if (input === undefined || input === null || input === '') return null
    const id = Number(input)
    check(Number.isInteger(id) && id > 0 && id <= 2147483647, 'Laporan kehilangan yang dipilih tidak tersedia.', 400)
    const { rows: [lost] } = await db.query(`SELECT author_id, returned FROM reports WHERE id = $1 AND type = 'hilang' AND NOT archived AND NOT cancelled FOR UPDATE`, [id])
    check(lost, 'Laporan kehilangan yang dipilih tidak tersedia.', 400)
    allow(lost.author_id === actor.id)
    check(!lost.returned, 'Laporan kehilangan tersebut sudah selesai.')
    const conflict = await db.query(`SELECT 1 FROM claims c JOIN reports r ON r.id = c.report_id
      WHERE c.linked_lost_id = $1 AND ($2::uuid IS NULL OR c.id <> $2) AND c.state IN ('Menunggu', 'Disetujui')
      AND NOT r.archived AND NOT r.cancelled AND NOT r.returned LIMIT 1`, [id, omitClaim])
    check(!conflict.rows.length, 'Laporan kehilangan ini sudah terhubung dengan klaim aktif pada barang lain.')
    return id
  }

  async function act(u, id, action, b) {
    allow(isAccountActive(u))
    if (action === 'moderate-photo') return savePhotoModeration(u, id, b)
    const reportId = Number(id)
    check(Number.isInteger(reportId) && reportId > 0, 'Laporan tidak ditemukan.', 404)

    // Penanganan percobaan kode salah perlu tersimpan walau transaksi melempar error
    let failedAttemptError = null

    await withTransaction(async client => {
      await client.query('SELECT id FROM reports WHERE id = $1 FOR UPDATE', [reportId])
      let state = await loadState(client)
      if (await sweepDeadlines(client, state, reportId)) state = await loadState(client)
      const queries = createReportQueries(state)

      const i = state.items.find(item => item.id === reportId && !item.archived && !item.cancelled)
      check(i, 'Laporan tidak ditemukan.', 404)
      const settings = resolveSettings(state.systemSettings)
      const holds = isItemCustodian(u, i)
      check(!i.hiddenFromPublic || u.role === 'admin' || holds || i.author === u.id || i.target === u.id || i.claims.some(claim => claim.actor === u.id), 'Laporan tidak ditemukan.', 404)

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
          if (i.hiddenFromPublic) {
            recipients.delete('admin')
            await addNotice(client, 'admin', i.id, revisionMessage(i.id), null, { eventType: 'report_revision', required: true, inAppOnly: true })
          }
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
        allow(personal(u) && !u.restricted)
        check(hasEligibleReturnTransactionForComplaint(i), 'Pengaduan pengembalian hanya tersedia untuk barang temuan yang telah dikembalikan atau memiliki transaksi pengembalian yang sah.')
        check(!i.complaints.some(c => c.actor === u.id && !c.result), 'Pengaduan Anda sudah tercatat.')
        const text = field(b.text, 'dasar pengaduan')
        const category = COMPLAINT_CATEGORIES.some(cat => cat.id === b.category) ? b.category : 'salah_pengembalian'
        const complaintId = randomUUID()
        await client.query(
          `INSERT INTO complaints (id, report_id, author_id, complaint, category, status)
           VALUES ($1, $2, $3, $4, $5, 'OPEN')`,
          [complaintId, i.id, u.id, text, category],
        )
        await addLog(client, i.id, 'Pengaduan diterima (' + category + ')')
        await addNotice(client, 'admin', i.id, 'Tinjau pengaduan pengguna.', null, { internalPath: '/admin/pengaduan?id=' + complaintId })
        return
      }

      if (action === 'complaint-note') {
        allow(u.role === 'admin')
        const c = i.complaints.find(entry => entry.id === b.id)
        check(c && !c.result, 'Pengaduan tidak tersedia atau sudah ditangani.')
        const note = field(b.note, 'catatan pemeriksaan', 500)
        const nextNotes = [...(c.notes || []), { by: u.name, text: note, time: formatWib(new Date()) }]
        await client.query(
          `UPDATE complaints SET status = 'INVESTIGATING', notes = $2::jsonb WHERE id = $1`,
          [c.id, JSON.stringify(nextNotes)],
        )
        await addAudit(client, u, 'complaint_note', 'complaint', c.id, note, 'success', { reportId: i.id })
        return
      }

      if (action === 'resolve-complaint') {
        allow(u.role === 'admin')
        const c = i.complaints.find(entry => entry.id === b.id)
        check(c && !c.result, 'Pengaduan tidak tersedia atau sudah ditangani.')
        const reason = field(b.reason, 'hasil pemeriksaan')
        await client.query(
          `UPDATE complaints SET resolution = $2, status = 'RESOLVED', resolved_by = $3, resolved_at = now() WHERE id = $1`,
          [c.id, reason, u.id],
        )
        await client.query('UPDATE notifications SET read_at = now() WHERE internal_path = $1 AND read_at IS NULL', ['/admin/pengaduan?id=' + c.id])
        await addLog(client, i.id, 'Admin mencatat hasil pemeriksaan pengaduan')
        await addNotice(client, c.actor, i.id, 'Hasil pemeriksaan pengaduan tersedia.')
        await addAudit(client, u, 'complaint_resolved', 'complaint', c.id, reason, 'success', { reportId: i.id })
        if (!i.arbitration && !i.complaints.some(x => x.id !== c.id && !x.result)) {
          await revokeGrantsForReport(client, i.id, 'Pengaduan selesai')
        }
        return
      }

      if (action === 'moderate-report') {
        allow(u.role === 'admin')
        const mode = field(b.mode, 'tindakan moderasi', 40)
        const reason = field(b.reason, 'alasan moderasi', 500)
        const category = moderationCategory(mode, b.category)
        if (mode === 'unhide' && b.version != null) {
          check(i.hiddenFromPublic && b.version === (i.reportVersion || 0), 'Laporan berubah. Buka kembali dan tinjau versi terbaru.', 409)
        }
        if (mode === 'hide') {
          await client.query('UPDATE reports SET hidden_from_public = true, hidden_reason = $2, moderation_category = $3 WHERE id = $1', [i.id, reason, category])
          await addLog(client, i.id, 'Laporan disembunyikan dari publik oleh admin')
        } else if (mode === 'unhide') {
          await client.query('UPDATE reports SET hidden_from_public = false, hidden_reason = NULL, moderation_category = $2 WHERE id = $1', [i.id, category])
          await addLog(client, i.id, 'Laporan ditampilkan kembali ke publik oleh admin')
        } else if (mode === 'restrict-claims') {
          await client.query('UPDATE reports SET claims_restricted = true, claims_restricted_reason = $2, moderation_category = $3 WHERE id = $1', [i.id, reason, category])
          await addLog(client, i.id, 'Penerimaan klaim baru dibatasi oleh admin')
        } else if (mode === 'unrestrict-claims') {
          await client.query('UPDATE reports SET claims_restricted = false, claims_restricted_reason = NULL WHERE id = $1', [i.id])
          await addLog(client, i.id, 'Pembatasan klaim baru dicabut oleh admin')
        } else if (mode === 'flag-physical-check') {
          await client.query('UPDATE reports SET physical_check_required = true, physical_check_note = $2 WHERE id = $1', [i.id, reason])
          await addLog(client, i.id, 'Admin menandai barang perlu pemeriksaan fisik')
        } else if (mode === 'clear-physical-check') {
          await client.query('UPDATE reports SET physical_check_required = false, physical_check_note = NULL WHERE id = $1', [i.id])
          await addLog(client, i.id, 'Pemeriksaan fisik barang dinyatakan selesai oleh admin')
        } else {
          check(false, 'Mode moderasi tidak dikenal.', 400)
        }
        if (mode === 'hide' || mode === 'unhide') {
          await client.query("UPDATE notifications SET read_at = now() WHERE report_id = $1 AND event_type = 'report_revision' AND read_at IS NULL", [i.id])
        }
        await addNotice(client, i.author, i.id, moderationMessage(mode, reason), null, { eventType: 'report_moderation', required: true, inAppOnly: true })
        await addAudit(client, u, 'report_moderated', 'report', i.id, reason, 'success', { mode, category })
        return
      }

      if (action === 'hold-handover') {
        allow(u.role === 'admin')
        check(i.type === 'temuan' && !i.returned, 'Penahanan hanya untuk barang temuan aktif.')
        const reason = field(b.reason, 'alasan penahanan serah terima', 500)
        await client.query('UPDATE reports SET handover_held = true, handover_hold_reason = $2 WHERE id = $1', [i.id, reason])
        await client.query('DELETE FROM handovers WHERE claim_id IN (SELECT id FROM claims WHERE report_id = $1) AND confirmed_at IS NULL', [i.id])
        await addLog(client, i.id, 'Admin menahan proses serah terima')
        for (const recipient of new Set([i.custodian, ...i.claims.map(cl => cl.actor)])) {
          await addNotice(client, recipient, i.id, 'Proses serah terima ditahan sementara oleh admin.')
        }
        await addAudit(client, u, 'handover_held', 'report', i.id, reason, 'success')
        return
      }

      if (action === 'release-handover') {
        allow(u.role === 'admin')
        check(i.handoverHeld, 'Serah terima tidak sedang ditahan.')
        check(!i.physicalCheckRequired, 'Selesaikan pemeriksaan fisik sebelum mencabut penahanan serah terima.')
        const reason = field(b.reason, 'alasan pencabutan penahanan', 500)
        await client.query('UPDATE reports SET handover_held = false, handover_hold_reason = NULL WHERE id = $1', [i.id])
        await addLog(client, i.id, 'Admin mencabut penahanan serah terima')
        for (const recipient of new Set([i.custodian, ...i.claims.map(cl => cl.actor)])) {
          await addNotice(client, recipient, i.id, 'Penahanan serah terima dicabut oleh admin.')
        }
        await addAudit(client, u, 'handover_released', 'report', i.id, reason, 'success')
        return
      }

      if (action === 'mediation-decision') {
        allow(u.role === 'admin')
        check(i.type === 'temuan' && !i.returned && !i.cancelled, 'Kasus mediasi hanya berlaku untuk barang temuan yang belum dikembalikan.')
        check(!i.target, 'Tunggu konfirmasi penerimaan titipan sebelum memutus mediasi.')
        check(i.arbitration || i.claims.some(cl => cl.appeal) || i.handoverHeld, 'Laporan ini tidak sedang dalam kasus mediasi atau keberatan aktif.')
        check(!i.claims.some(cl => cl.pickup), 'Serah terima sudah dimulai; batalkan persetujuan terlebih dahulu jika diperlukan.')
        const outcome = field(b.outcome, 'pilihan keputusan mediasi', 30)
        check(['approve_one', 'reject_all', 'continue_review'].includes(outcome), 'Pilihan keputusan harus approve_one, reject_all, atau continue_review.', 400)
        const pending = i.claims.filter(cl => cl.state === 'Menunggu')
        if (outcome === 'continue_review') {
          const summaryNote = field(b.summaryNote || b.reason, 'catatan lanjutan pemeriksaan', 500)
          await client.query('UPDATE reports SET in_arbitration = true WHERE id = $1', [i.id])
          await addLog(client, i.id, 'Admin melanjutkan pemeriksaan mediasi')
          await addAudit(client, u, 'mediation_continue_review', 'report', i.id, summaryNote, 'success', { pendingCount: pending.length })
          return
        }
        check(pending.length > 0, 'Tidak ada klaim berstatus Menunggu yang dapat diputuskan.')
        const decisions = b.decisions && typeof b.decisions === 'object' ? b.decisions : {}
        const parsedReasons = new Map()
        for (const cl of pending) {
          const entry = decisions[cl.id]
          check(entry, 'Lengkapi keputusan dan alasan untuk seluruh klaim yang masih menunggu.')
          if (entry.version !== undefined) check(Number(entry.version) === cl.version, 'Kasus berubah (ada pembaruan atau klaim baru). Muat ulang dan tinjau kembali sebelum memublikasikan keputusan.')
          parsedReasons.set(cl.id, field(entry.reason, 'alasan keputusan klaim', 1000))
        }
        const nowStr = formatWib(new Date())
        if (outcome === 'approve_one') {
          const selectedId = field(b.selectedClaimId, 'klaim terpilih', 80)
          const selectedClaim = pending.find(cl => cl.id === selectedId)
          check(selectedClaim, 'Klaim terpilih tidak ditemukan atau tidak lagi berstatus Menunggu.')
          check(!i.claims.some(cl => cl.state === 'Disetujui' && cl.id !== selectedId), 'Sudah terdapat klaim lain yang berstatus Disetujui.')
          const settings = resolveSettings(state.systemSettings)
          const hasCompetitors = i.claims.some(cl => cl.id !== selectedId && cl.state !== 'Dibatalkan')
          const appealUntil = hasCompetitors ? new Date(Date.now() + settings.appealWindowMinutes * 60_000) : null
          for (const cl of pending) {
            const r = parsedReasons.get(cl.id)
            const isSelected = cl.id === selectedId
            const nextState = isSelected ? 'Disetujui' : 'Ditolak'
            const nextNotes = [...(cl.mediationNotes || []), { id: randomUUID(), by: 'Admin', adminName: u.name, text: `${nextState} (Mediasi) — ${r}`, time: nowStr }]
            await client.query(
              `UPDATE claims SET version = version + 1, state = $2, decision_reason = $3, appeal_until = $4, decided_by = $5, mediation_notes = $6::jsonb WHERE id = $1`,
              [cl.id, nextState, r, isSelected ? appealUntil : null, u.id, JSON.stringify(nextNotes)],
            )
            await addNotice(
              client,
              cl.actor,
              i.id,
              isSelected
                ? (hasCompetitors ? 'Klaim Anda disetujui sementara melalui mediasi. Menunggu masa keberatan selesai.' : 'Klaim Anda disetujui melalui mediasi. Lanjutkan ke serah terima.')
                : 'Klaim Anda ditolak dalam keputusan mediasi. Lihat alasan pada detail klaim.',
              null,
              { internalPath: `/klaim/${i.id}/chat?klaim=${cl.id}` },
            )
          }
          if (i.custodian) {
            await addNotice(client, i.custodian, i.id, 'Keputusan mediasi telah dipublikasikan. Pantau status serah terima pada detail barang.')
          }
          await addLog(client, i.id, 'Admin memublikasikan keputusan mediasi (satu klaim disetujui sementara)')
          await addAudit(client, u, 'mediation_decision_approve_one', 'report', i.id, parsedReasons.get(selectedId), 'success', { selectedClaimId: selectedId, rejectedCount: pending.length - 1 })
          return
        }
        // outcome === 'reject_all'
        for (const cl of pending) {
          const r = parsedReasons.get(cl.id)
          const nextNotes = [...(cl.mediationNotes || []), { id: randomUUID(), by: 'Admin', adminName: u.name, text: `Ditolak (Mediasi) — ${r}`, time: nowStr }]
          await client.query(
            `UPDATE claims SET version = version + 1, state = 'Ditolak', decision_reason = $2, appeal_until = NULL, decided_by = $3, mediation_notes = $4::jsonb WHERE id = $1`,
            [cl.id, r, u.id, JSON.stringify(nextNotes)],
          )
          await addNotice(client, cl.actor, i.id, 'Klaim Anda ditolak dalam keputusan mediasi. Lihat alasan pada detail klaim.', null, { internalPath: `/klaim/${i.id}/chat?klaim=${cl.id}` })
        }
        if (!i.handoverHeld) {
          await client.query('UPDATE reports SET in_arbitration = false WHERE id = $1', [i.id])
        }
        if (i.custodian) {
          await addNotice(client, i.custodian, i.id, 'Seluruh klaim pada mediasi ditolak oleh Admin.')
        }
        await addLog(client, i.id, 'Admin menolak seluruh klaim melalui keputusan mediasi')
        await addAudit(client, u, 'mediation_decision_reject_all', 'report', i.id, b.summaryNote || 'Seluruh klaim ditolak', 'success', { rejectedCount: pending.length })
        await revokeGrantsForReport(client, i.id, 'Seluruh klaim ditolak dalam keputusan mediasi')
        return
      }

      if (action === 'reject-all-claims') {
        allow(u.role === 'admin' && i.arbitration)
        const reason = field(b.reason, 'alasan penolakan seluruh klaim', 500)
        const pending = i.claims.filter(cl => cl.state === 'Menunggu')
        check(pending.length > 0, 'Tidak ada klaim menunggu untuk ditolak.')
        for (const cl of pending) {
          const nextNotes = [...(cl.mediationNotes || []), { id: randomUUID(), by: 'Admin', adminName: u.name, text: 'Ditolak — ' + reason, time: formatWib(new Date()) }]
          await client.query(
            `UPDATE claims SET version = version + 1, state = 'Ditolak', decision_reason = $2, decided_by = $3, mediation_notes = $4::jsonb WHERE id = $1`,
            [cl.id, reason, u.id, JSON.stringify(nextNotes)],
          )
          await addNotice(client, cl.actor, i.id, 'Klaim ditolak. Lihat alasan pada detail.')
        }
        await addLog(client, i.id, 'Admin menolak seluruh klaim yang menunggu')
        await addAudit(client, u, 'mediation_reject_all', 'report', i.id, reason, 'success', { count: pending.length })
        await revokeGrantsForReport(client, i.id, 'Seluruh klaim ditolak')
        return
      }

      if (action === 'still-lost' || action === 'found-elsewhere') {
        allow(i.author === u.id)
        check(i.type === 'hilang' && !i.returned, 'Laporan kehilangan sudah selesai.')
        if (action === 'found-elsewhere') {
          check(!hasTransaction(state.items, i), 'Selesaikan transaksi terkait sebelum menutup laporan kehilangan.')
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
        allow(holds && u.role === 'staff')
        check(i.type === 'temuan' && !i.returned, 'Lokasi simpan hanya dapat diubah untuk barang temuan aktif.')
        const location = field(b.location, 'lokasi penyimpanan', 160)
        await client.query('UPDATE reports SET storage_location = $2 WHERE id = $1', [i.id, location])
        await addLog(client, i.id, 'Petugas memperbarui lokasi penyimpanan')
        return
      }

      if (action === 'staff-physical-check') {
        allow(holds && u.role === 'staff')
        check(i.type === 'temuan' && !i.returned, 'Pemeriksaan fisik hanya untuk barang temuan dalam penyimpanan.')
        const outcome = field(b.outcome, 'hasil pemeriksaan fisik', 40)
        check(['available', 'condition_changed', 'damaged', 'missing'].includes(outcome), 'Hasil pemeriksaan fisik tidak valid.', 400)
        const incident = outcome === 'damaged' || outcome === 'missing'
        const note = incident || b.note !== undefined ? field(b.note, 'catatan pemeriksaan fisik', 500) : ''
        const label = { available: 'Barang tersedia dan dalam kondisi baik', condition_changed: 'Kondisi fisik barang berubah', damaged: 'Barang rusak', missing: 'Barang tidak ditemukan' }[outcome]
        await client.query('INSERT INTO physical_inspections (report_id, staff_id, outcome, note) VALUES ($1, $2, $3, $4)', [i.id, u.id, outcome, note])
        await client.query(
          `UPDATE reports SET physical_check_required = $2, physical_check_note = $3,
           handover_held = handover_held OR $2, handover_hold_reason = CASE WHEN $2 THEN $4 ELSE handover_hold_reason END
           WHERE id = $1`, [i.id, incident, note ? `${label}: ${note}` : label, `Insiden penyimpanan: ${label}.`],
        )
        if (incident) {
          await client.query('DELETE FROM handovers WHERE claim_id IN (SELECT id FROM claims WHERE report_id = $1) AND confirmed_at IS NULL', [i.id])
          await addNotice(client, 'admin', i.id, `Insiden penyimpanan pada ${i.name}: ${label}.`, null, { internalPath: '/admin', required: true })
          for (const recipient of new Set([i.author, ...i.claims.filter(claim => ['Menunggu', 'Disetujui'].includes(claim.state)).map(claim => claim.actor)])) {
            if (recipient !== u.id) await addNotice(client, recipient, i.id, 'Serah terima ditahan karena insiden penyimpanan.', null, { required: true })
          }
        }
        await addLog(client, i.id, incident ? 'Petugas melaporkan insiden penyimpanan' : 'Petugas mencatat pemeriksaan fisik barang')
        await addAudit(client, u, incident ? 'staff_storage_incident' : 'staff_physical_check', 'report', i.id, label, 'success', { outcome })
        return
      }

      if (action === 'archive') {
        allow(u.role === 'admin')
        check(
          !i.complaints.length && !hasTransaction(state.items, i) && !i.claims.length && !i.target && !i.handoverHeld && (i.type === 'hilang' || i.returned),
          'Laporan dengan titipan, barang aktif, atau riwayat klaim harus dipertahankan.',
        )
        const reason = field(b.reason, 'alasan moderasi')
        await client.query('UPDATE reports SET archived = true, archive_reason = $2 WHERE id = $1', [i.id, reason])
        await addLog(client, i.id, 'Laporan diarsipkan oleh admin')
        return
      }

      if (action === 'read-chat') {
        const claim = i.claims.find(entry => entry.id === b.claim)
        check(claim, 'Klaim tidak ditemukan.', 404)
        allow(canReadClaimChat(u, i, claim, state.chatAccessGrants))
        await client.query(`INSERT INTO claim_reads (claim_id, account_id, read_count) VALUES ($1, $2, $3)
          ON CONFLICT (claim_id, account_id) DO UPDATE SET read_count = EXCLUDED.read_count`, [claim.id, u.id, claim.messages.length])
        await markChatNoticesRead(client, u.id, `/chat?klaim=${claim.id}&barang=${i.id}`)
        return
      }

      check(!i.returned && i.type === 'temuan', 'Transaksi barang sudah ditutup atau jenis laporan tidak sesuai.')

      if (action === 'deposit') {
        allow(holds && u.role === 'user' && !u.restricted)
        check(!i.target && !i.handoverHeld && !i.claims.some(c => c.state === 'Disetujui'), 'Penitipan tidak tersedia.')
        const targetAcc = state.accounts.get(b.to)
        check(targetAcc?.role === 'staff' && isAccountActive(targetAcc) && !targetAcc.restricted, 'Petugas belum aktif.')
        check(!i.claims.some(c => c.actor === b.to), 'Pilih petugas lain. Petugas tujuan terlibat sebagai pengaju klaim.')
        const previous = await client.query('SELECT code_ciphertext FROM deposits WHERE report_id = $1 ORDER BY id DESC LIMIT 1', [i.id])
        await client.query(
          'INSERT INTO deposits (report_id, sender_id, target_id, code_ciphertext, expires_at) VALUES ($1, $2, $3, $4, $5)',
          [i.id, u.id, b.to, encodeCode(freshCode(decodeCode(previous.rows[0]?.code_ciphertext))), codeDeadline(settings.depositCodeTtlHours)],
        )
        await addLog(client, i.id, 'Penemu mengajukan penitipan')
        await addNotice(client, b.to, i.id, 'Ada permintaan penitipan baru.', null, { internalPath: '/petugas' })
        return
      }

      if (action === 'cancel-deposit') {
        allow(u.id === i.custodian && !!i.target)
        await client.query(
          `UPDATE deposits SET state = 'cancelled', resolved_at = now() WHERE report_id = $1 AND state = 'pending'`,
          [i.id],
        )
        await addLog(client, i.id, 'Permintaan penitipan dibatalkan sebelum penerimaan')
        await addNotice(client, i.target, i.id, 'Penemu membatalkan permintaan penitipan.')
        return
      }

      if (action === 'reject-deposit') {
        allow(i.target === u.id && u.role === 'staff')
        const reason = field(b.reason, 'alasan penolakan penitipan', 500)
        await client.query(`UPDATE deposits SET state = 'rejected', rejection_reason = $2, resolved_at = now() WHERE id = $1`, [i.depositId, reason])
        await addLog(client, i.id, 'Petugas menolak penitipan barang')
        await addNotice(client, i.author, i.id, `Penitipan ditolak petugas. Alasan: ${reason}. Tanggung jawab tetap pada penemu.`, null, { required: true })
        await addAudit(client, u, 'deposit_rejected', 'report', i.id, reason, 'success', { depositId: i.depositId })
        return
      }

      if (action === 'receive') {
        allow(i.target === u.id && u.role === 'staff')
        check(!codeExpired(i.depositExpiresAt), 'Kode penitipan telah kedaluwarsa. Penemu dapat membatalkan dan membuat penitipan baru.')
        check((i.depositAttempts || 0) < 5, 'Kode terkunci. Penemu dapat membatalkan dan membuat penitipan baru.')
        if (b.code !== i.deposit) {
          await client.query('UPDATE deposits SET attempts = attempts + 1 WHERE id = $1', [i.depositId])
          failedAttemptError = Object.assign(new Error('Kode penitipan tidak sesuai.'), { status: 409 })
          return
        }
        const unit = state.facultyServices.find(service => service.id === (u.serviceUnitId || u.id) && service.active)
        const storageLoc = b.storage ? field(b.storage, 'lokasi penyimpanan', 160)
          : unit?.storageLocation || state.serviceMap.get(u.id)?.location || services[u.id]?.location || null
        const conditionNote = b.conditionNote ? field(b.conditionNote, 'catatan kondisi awal', 500) : null
        await client.query(
          `UPDATE deposits SET state = 'accepted', resolved_at = now() WHERE report_id = $1 AND state = 'pending'`,
          [i.id],
        )
        await client.query('UPDATE reports SET custodian_id = $2, storage_location = $3, service_unit_id = $4, physical_check_note = $5 WHERE id = $1',
          [i.id, u.id, storageLoc, unit?.id || null, conditionNote])
        await addLog(client, i.id, 'Titipan diterima oleh ' + u.name)
        await addNotice(client, i.author, i.id, 'Petugas telah menerima titipan.')
        await addAudit(client, u, 'deposit_received', 'report', i.id, 'Diterima petugas', 'success', { serviceUnitId: unit?.id })
        const notified = new Set([i.author, u.id])
        for (const claim of i.claims.filter(entry => entry.state === 'Menunggu')) {
          notified.add(claim.actor)
          await addNotice(client, claim.actor, i.id, `Barang telah dititipkan ke ${u.name}. Verifikasi dilanjutkan oleh petugas.`, null, { internalPath: `/klaim/${i.id}/chat?klaim=${claim.id}` })
        }
        for (const chat of state.directChats) {
          if (chat.itemId !== i.id) continue
          for (const participant of chat.participants) {
            if (notified.has(participant)) continue
            notified.add(participant)
            await addNotice(client, participant, i.id, `Barang telah dititipkan ke ${u.name}. Hubungi penyimpan saat ini.`)
          }
        }
        return
      }

      check(!i.target || action === 'message' || action === 'cancel-claim', 'Tunggu konfirmasi penerimaan titipan.')

      if (action === 'claim') {
        allow(personal(u) && !u.restricted && i.author !== u.id && i.custodian !== u.id)
        check(!i.claimsRestricted, 'Penerimaan klaim baru sedang dibatasi oleh admin.')
        check(!i.handoverHeld, 'Transaksi barang sedang ditahan oleh admin.')
        check(!i.claims.some(c => c.actor === u.id || c.pickup), 'Klaim sudah diajukan atau serah terima sedang berlangsung.')
        const evidence = field(b.evidence, 'bukti kepemilikan')
        const attachment = image(b.attachment) || null
        const linkedLost = await validateClaimLoss(client, u, b.linkedLostId)
        const previous = i.claims.find(c => c.state === 'Disetujui')
        if (previous) {
          await client.query(
            `UPDATE claims SET version = version + 1, state = 'Menunggu', waiting_since = now(), reminder_hours = 0, appeal_until = NULL WHERE id = $1`,
            [previous.id],
          )
          await addNotice(client, previous.actor, i.id, 'Klaim ditinjau kembali karena ada bukti pesaing.')
        }
        await client.query(
          `INSERT INTO claims (id, report_id, claimant_id, evidence, attachment_ref, linked_lost_id)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [randomUUID(), i.id, u.id, evidence, attachment, linkedLost],
        )
        if (linkedLost) {
          await client.query('UPDATE reports SET inactive = false, reminded_days = 0 WHERE id = $1', [linkedLost])
          await addLog(client, linkedLost, 'Laporan kehilangan dikaitkan dengan pengajuan klaim')
        }
        const arbitration = i.claims.some(claim => claim.state !== 'Dibatalkan')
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
      const mediator = u.role === 'admin' && i.arbitration

      if (action === 'link-lost') {
        allow(mine)
        check(c.state === 'Menunggu' && !c.pickup, 'Hubungan laporan kehilangan hanya dapat diubah sebelum keputusan final.')
        const lost = await validateClaimLoss(client, u, b.linkedLostId, c.id)
        if (lost === c.linkedLostId) return
        await client.query('UPDATE claims SET linked_lost_id = $2, version = version + 1 WHERE id = $1', [c.id, lost])
        await addLog(client, i.id, lost ? 'Pengaju memperbarui pengaitan laporan kehilangan pada klaim' : 'Pengaju melepas pengaitan laporan kehilangan pada klaim')
        if (lost) {
          await client.query('UPDATE reports SET inactive = false, reminded_days = 0 WHERE id = $1', [lost])
          await addLog(client, lost, 'Laporan kehilangan dikaitkan dengan klaim')
        }
        return
      }

      if (action === 'cancel-claim') {
        allow(mine)
        check(c.state === 'Menunggu' && !c.pickup, 'Hanya klaim yang masih menunggu dan belum masuk serah terima yang dapat dibatalkan.')
        const reason = b.reason ? field(b.reason, 'alasan pembatalan klaim', 500) : 'Dibatalkan oleh pengaju'
        await client.query("UPDATE claims SET state = 'Dibatalkan', version = version + 1, decision_reason = $2 WHERE id = $1", [c.id, reason])
        await addLog(client, i.id, 'Pengaju membatalkan pengajuan klaim')
        await addNotice(client, i.custodian, i.id, 'Pengaju membatalkan klaimnya.')
        return
      }

      if (action === 'message') {
        if (u.role === 'admin') {
          await addAudit(pool, u, 'chat_write_denied', 'claim', c.id, 'Admin mencoba mengirim pesan di chat privat klaim', 'denied', { reportId: i.id })
        }
        allow(canWriteClaimChat(u, i, c))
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
        const label = mine ? 'Pengaju' : 'Penyimpan'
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
        const claimChatPath = `/chat?klaim=${c.id}&barang=${i.id}`
        for (const recipientId of new Set([c.actor, i.custodian])) {
          if (!recipientId || recipientId === u.id) continue
          await upsertChatNotice(client, recipientId, i.id, i.name, u.name, claimChatPath)
          const rWa = await client.query('SELECT whatsapp FROM accounts WHERE id = $1', [recipientId])
          if (rWa.rows[0]?.whatsapp) {
            await outbox.enqueue({
              recipientId,
              whatsapp: rWa.rows[0].whatsapp,
              eventType: 'chat_message',
              params: [`klaim ${i.name}`],
              internalPath: claimChatPath,
            }, client)
          }
        }
        return
      }

      if (action === 'mediation-note') {
        allow(u.role === 'admin' && (i.arbitration || i.complaints.some(x => !x.result)))
        const text = field(b.text, 'catatan mediasi', 1000)
        const nextNotes = [...(c.mediationNotes || []), { id: randomUUID(), by: 'Admin', adminName: u.name, text, time: formatWib(new Date()) }]
        await client.query('UPDATE claims SET mediation_notes = $2::jsonb WHERE id = $1', [c.id, JSON.stringify(nextNotes)])
        for (const recipient of new Set([c.actor, i.custodian])) {
          await addNotice(client, recipient, i.id, 'Admin mengirim permintaan keterangan pada ruang mediasi.')
        }
        await addAudit(client, u, 'mediation_note', 'claim', c.id, text, 'success', { reportId: i.id })
        return
      }

      if (action === 'revoke-approval') {
        allow(u.role === 'admin')
        check(c.state === 'Disetujui', 'Hanya klaim yang disetujui dapat dibatalkan persetujuannya.')
        check(!i.returned, 'Barang sudah diserahkan, tidak dapat dibatalkan persetujuannya.')
        const reason = field(b.reason, 'alasan pembatalan persetujuan', 500)
        const nextNotes = [...(c.mediationNotes || []), { id: randomUUID(), by: 'Admin', adminName: u.name, text: 'Persetujuan dibatalkan — ' + reason, time: formatWib(new Date()) }]
        await client.query(
          `UPDATE claims SET version = version + 1, state = 'Menunggu', waiting_since = now(), reminder_hours = 0, appeal_until = NULL, decided_by = $2, mediation_notes = $3::jsonb WHERE id = $1`,
          [c.id, u.id, JSON.stringify(nextNotes)],
        )
        await client.query('DELETE FROM handovers WHERE claim_id = $1 AND confirmed_at IS NULL', [c.id])
        await client.query('UPDATE reports SET in_arbitration = true WHERE id = $1', [i.id])
        await addLog(client, i.id, 'Admin membatalkan persetujuan klaim sebelum serah terima')
        for (const recipient of new Set([c.actor, i.custodian])) {
          await addNotice(client, recipient, i.id, 'Persetujuan klaim dibatalkan oleh admin untuk peninjauan ulang.')
        }
        await addAudit(client, u, 'approval_revoked', 'claim', c.id, reason, 'success', { reportId: i.id })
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
          check(!i.claims.some(other => other !== c && other.state !== 'Ditolak' && other.state !== 'Dibatalkan'), 'Tinjau dan beri alasan pada setiap klaim pesaing sebelum menyetujui satu pemilik.')
        }
        const reason = field(b.reason, 'alasan keputusan')
        const nextState = action === 'approve' ? 'Disetujui' : 'Ditolak'
        const hasRejectedCompetitor = action === 'approve' && i.claims.some(other => other !== c && other.state === 'Ditolak')
        const settings = resolveSettings(state.systemSettings)
        const appealUntil = hasRejectedCompetitor ? new Date(Date.now() + settings.appealWindowMinutes * 60_000) : null
        if (mediator) {
          const nextNotes = [...(c.mediationNotes || []), { id: randomUUID(), by: 'Admin', adminName: u.name, text: nextState + ' — ' + reason, time: formatWib(new Date()) }]
          await client.query(
            `UPDATE claims SET version = version + 1, state = $2, decision_reason = $3, appeal_until = $4, decided_by = $5, mediation_notes = $6::jsonb WHERE id = $1`,
            [c.id, nextState, reason, appealUntil, u.id, JSON.stringify(nextNotes)],
          )
          await addAudit(client, u, action === 'approve' ? 'mediation_approve' : 'mediation_reject', 'claim', c.id, reason, 'success', { reportId: i.id })
        } else {
          await client.query(
            `UPDATE claims SET version = version + 1, state = $2, decision_reason = $3, appeal_until = $4, decided_by = $5 WHERE id = $1`,
            [c.id, nextState, reason, appealUntil, u.id],
          )
          await client.query(
            'INSERT INTO claim_messages (claim_id, author_id, author_label, message) VALUES ($1, $2, $3, $4)',
            [c.id, u.id, 'Penyimpan', nextState + ' — ' + reason],
          )
        }
        await addLog(client, i.id, 'Keputusan klaim dicatat')
        await addNotice(client, c.actor, i.id, 'Klaim ' + nextState.toLowerCase() + '. Lihat alasan pada detail.')
        return
      }

      check(c.state === 'Disetujui', 'Hanya klaim yang disetujui dapat masuk ke serah terima.')
      check(!i.handoverHeld, 'Proses serah terima sedang ditahan oleh admin.')
      check(!i.physicalCheckRequired, 'Selesaikan pemeriksaan fisik sebelum serah terima.')

      if (action === 'accept') {
        allow(mine)
        check(!c.waitUntil || Date.now() >= c.waitUntil, 'Masa pengajuan keberatan belum selesai.')
        check(!c.pickup, 'Penerimaan sudah dicatat.')
        await client.query(
          'INSERT INTO handovers (claim_id, pickup_code_ciphertext, attempts, expires_at) VALUES ($1, $2, 0, $3)',
          [c.id, encodeCode(digits()), codeDeadline(settings.pickupCodeTtlHours)],
        )
        await addLog(client, i.id, 'Pemilik mengonfirmasi pemeriksaan dan penerimaan fisik')
        await addNotice(client, i.custodian, i.id, 'Pemilik mengonfirmasi penerimaan. Masukkan kode untuk menyelesaikan serah terima.', null, { internalPath: `/serah-terima/${i.id}` })
        return
      }

      if (action === 'renew') {
        allow(mine)
        check(c.pickup && (c.pickup.attempts >= 5 || codeExpired(c.pickup.expiresAt)), 'Kode masih aktif.')
        await client.query(
          'UPDATE handovers SET pickup_code_ciphertext = $2, attempts = 0, expires_at = $3 WHERE claim_id = $1',
          [c.id, encodeCode(freshCode(c.pickup.code)), codeDeadline(settings.pickupCodeTtlHours)],
        )
        return
      }

      check(action === 'handover', 'Tindakan tidak dikenal.', 400)
      allow(holds && !mine)
      check(c.pickup && c.pickup.attempts < 5, 'Pemilik perlu mengonfirmasi penerimaan atau memperbarui kode.')
      check(!codeExpired(c.pickup.expiresAt), 'Kode pengambilan telah kedaluwarsa. Pemilik perlu menerbitkan kode baru.')
      if (c.pickup.code !== b.code) {
        await client.query('UPDATE handovers SET attempts = attempts + 1 WHERE claim_id = $1', [c.id])
        failedAttemptError = Object.assign(new Error('Kode pengambilan salah.'), { status: 409 })
        return
      }
      await client.query('UPDATE handovers SET pickup_code_ciphertext = NULL, confirmed_at = now() WHERE claim_id = $1', [c.id])
      await client.query('UPDATE reports SET returned = true WHERE id = $1', [i.id])
      await addLog(client, i.id, 'Penyimpan mengonfirmasi penyerahan. Barang dikembalikan.')

      const linkedLost = c.linkedLostId || i.linkedLost
      if (linkedLost) {
        const closedLoss = await client.query(`UPDATE reports SET returned = true, inactive = false WHERE id = $1 AND author_id = $2
          AND type = 'hilang' AND NOT archived AND NOT cancelled AND NOT returned RETURNING id`, [linkedLost, c.actor])
        if (closedLoss.rows.length) {
          await addLog(client, linkedLost, 'Barang diterima pelapor melalui serah terima temuan terkait')
          await addNotice(client, c.actor, linkedLost, 'Laporan kehilangan selesai karena barang telah dikembalikan.')
        }
      }
      for (const recipient of new Set([c.actor, i.author, i.custodian])) {
        await addNotice(client, recipient, i.id, 'Serah terima selesai.')
      }
      await revokeGrantsForReport(client, i.id, 'Serah terima barang selesai')
    })

    if (failedAttemptError) throw failedAttemptError
  }

  async function sendDirectMessage(u, peerId, b) {
    allow(personal(u) && isAccountActive(u) && !u.restricted)
    check(peerId && peerId !== u.id, 'Akun tujuan chat tidak valid.', 400)
    const text = b.text ? field(b.text, 'pesan', 1000) : ''
    const attachment = image(b.attachment) || null
    const requestId = b.requestId === undefined ? null : field(b.requestId, 'ID pengiriman', 80)
    check(text || attachment, 'Masukkan pesan atau lampirkan foto.', 400)

    return withTransaction(async client => {
      const peerRes = await client.query('SELECT id, role, active, status FROM accounts WHERE id = $1', [peerId])
      check(peerRes.rows[0] && personal(peerRes.rows[0]) && isAccountActive(peerRes.rows[0]), 'Akun tujuan tidak tersedia.', 404)

      const itemId = b.itemId ? Number(b.itemId) : null
      check(Number.isInteger(itemId) && itemId > 0 && itemId <= 2147483647, 'Pilih laporan barang terkait untuk memulai chat.', 400)
      const itemRes = await client.query(
        'SELECT id, name, type, author_id, custodian_id, service_unit_id, hidden_from_public, archived, cancelled, returned, inactive FROM reports WHERE id = $1 FOR UPDATE',
        [itemId],
      )
      const rep = itemRes.rows[0]
      check(rep && !rep.archived && !rep.cancelled, 'Pilih laporan barang terkait untuk memulai chat.', 400)
      check(!rep.returned && !rep.inactive, 'Laporan ini sudah selesai atau diarsipkan. Riwayat percakapan hanya dapat dibaca.', 400)
      const claims = await client.query('SELECT claimant_id AS actor FROM claims WHERE report_id = $1', [itemId])
      const contactItem = { ...rep, author: rep.author_id, custodian: rep.custodian_id, serviceUnitId: rep.service_unit_id, claims: claims.rows }
      const holder = isItemCustodian(u, contactItem)
      check(!rep.hidden_from_public || holder || rep.author_id === u.id || claims.rows.some(claim => claim.actor === u.id), 'Laporan tidak tersedia.', 404)
      if (rep.type === 'temuan' && !holder) {
        check(peerId === reportContactId(u, contactItem), 'Hubungi penyimpan barang saat ini.')
      }

      const [participantA, participantB] = u.id < peerId ? [u.id, peerId] : [peerId, u.id]

      let chatRes = await client.query(
        'SELECT id, item_id FROM direct_chats WHERE participant_a = $1 AND participant_b = $2 AND item_id = $3 FOR UPDATE',
        [participantA, participantB, itemId],
      )
      let chatId
      if (chatRes.rowCount === 0) {
        const peerAuthorized = reportContactId(u, contactItem) === peerId
        check(peerAuthorized, 'Chat hanya dapat dimulai ke pelapor atau penyimpan laporan aktif.')
        chatId = randomUUID()
        await client.query(
          'INSERT INTO direct_chats (id, participant_a, participant_b, item_id) VALUES ($1, $2, $3, $4)',
          [chatId, participantA, participantB, itemId],
        )
      } else {
        chatId = chatRes.rows[0].id
      }

      if (requestId) {
        const { rows: [previous] } = await client.query('SELECT id, sent_at FROM direct_messages WHERE chat_id = $1 AND sender_id = $2 AND request_id = $3', [chatId, u.id, requestId])
        if (previous) return { id: previous.id, chatId, time: formatWib(previous.sent_at) }
      }
      const msgId = randomUUID()
      const msgRes = await client.query(
        `INSERT INTO direct_messages (id, chat_id, sender_id, message, attachment_ref, request_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING sent_at`,
        [msgId, chatId, u.id, text, attachment, requestId],
      )
      const countRes = await client.query('SELECT count(*)::int AS total FROM direct_messages WHERE chat_id = $1', [chatId])
      const readCol = u.id === participantA ? 'last_read_a' : 'last_read_b'
      await client.query(`UPDATE direct_chats SET ${readCol} = $2 WHERE id = $1`, [chatId, countRes.rows[0].total])

      const directChatPath = `/chat?akun=${u.id}&barang=${itemId}`
      await upsertChatNotice(client, peerId, itemId, rep.name, u.name, directChatPath)

      if (process.env.ENABLE_WHATSAPP_NOTIFICATIONS === 'true') {
        const peerWa = await client.query('SELECT whatsapp FROM accounts WHERE id = $1', [peerId])
        if (peerWa.rows[0]?.whatsapp) {
          await outbox.enqueue({
            recipientId: peerId,
            whatsapp: peerWa.rows[0].whatsapp,
            eventType: 'chat_message',
            params: [`barang ${rep.name}`],
            internalPath: directChatPath,
          }, client)
        }
      }

      return {
        id: msgId,
        chatId,
        time: formatWib(msgRes.rows[0].sent_at),
      }
    })
  }

  async function readDirectChat(u, peerId, b = {}) {
    allow(personal(u) && isAccountActive(u))
    if (!peerId || peerId === u.id) return
    const [participantA, participantB] = u.id < peerId ? [u.id, peerId] : [peerId, u.id]
    const requestedItemId = b.itemId ? Number(b.itemId) : null
    const chatRes = requestedItemId
      ? await pool.query(
          'SELECT id, item_id FROM direct_chats WHERE participant_a = $1 AND participant_b = $2 AND item_id = $3',
          [participantA, participantB, requestedItemId],
        )
      : await pool.query(
          'SELECT id, item_id FROM direct_chats WHERE participant_a = $1 AND participant_b = $2',
          [participantA, participantB],
        )
    if (chatRes.rowCount === 0) return
    const readCol = u.id === participantA ? 'last_read_a' : 'last_read_b'
    for (const row of chatRes.rows) {
      const countRes = await pool.query('SELECT count(*)::int AS total FROM direct_messages WHERE chat_id = $1', [row.id])
      await pool.query(`UPDATE direct_chats SET ${readCol} = $2 WHERE id = $1`, [row.id, countRes.rows[0].total])
      const resolvedItemId = requestedItemId || row.item_id
      if (resolvedItemId) {
        await markChatNoticesRead(pool, u.id, `/chat?akun=${peerId}&barang=${resolvedItemId}`)
      }
    }
  }

  async function messageImage(u, id, claimId, messageId) {
    const reportId = Number(id)
    const msgId = Number(messageId)
    check(Number.isInteger(reportId) && Number.isInteger(msgId), 'Gambar tidak tersedia untuk akun ini.', 404)
    const res = await pool.query(
      `SELECT r.custodian_id, r.service_unit_id, r.in_arbitration, r.archived, r.cancelled,
              c.claimant_id, c.appeal_reason, c.reminder_hours, m.image_bytes, m.image_type
       FROM claim_messages m
       JOIN claims c ON c.id = m.claim_id
       JOIN reports r ON r.id = c.report_id
       WHERE r.id = $1 AND c.id = $2 AND m.id = $3`,
      [reportId, claimId, msgId],
    )
    const row = res.rows[0]
    let grants = []
    if (u?.role === 'admin' && row) {
      const gRes = await pool.query(
        'SELECT admin_id, report_id, claim_id, expires_at, revoked_at FROM chat_access_grants WHERE admin_id = $1 AND claim_id = $2 AND revoked_at IS NULL',
        [u.id, claimId],
      )
      grants = gRes.rows.map(g => ({
        adminId: g.admin_id, reportId: g.report_id, claimId: g.claim_id,
        expiresAt: new Date(g.expires_at).getTime(), revokedAt: g.revoked_at,
      }))
    }
    const openComplaints = row && u?.role === 'admin'
      ? (await pool.query(`SELECT 1 FROM complaints WHERE report_id = $1 AND (resolution IS NULL OR resolution = '') LIMIT 1`, [reportId])).rowCount > 0
      : false
    const claimants = row && u?.role === 'staff' && u.serviceUnitId && row.service_unit_id === u.serviceUnitId
      ? (await pool.query('SELECT claimant_id AS actor FROM claims WHERE report_id = $1', [reportId])).rows : []
    const allowed = Boolean(row && !row.archived && !row.cancelled && canReadClaimChat(
      u,
      { id: reportId, custodian: row.custodian_id, serviceUnitId: row.service_unit_id, claims: claimants,
        arbitration: row.in_arbitration, complaints: openComplaints ? [{ status: 'OPEN' }] : [] },
      { id: claimId, actor: row.claimant_id, appeal: row.appeal_reason, reminder: row.reminder_hours },
      grants,
    ))
    if (!allowed && u?.role === 'admin') {
      await addAudit(pool, u, 'chat_access_denied', 'claim', claimId, 'Admin mencoba mengakses lampiran chat tanpa izin kasus aktif', 'denied', { reportId })
    }
    check(allowed && row?.image_bytes && row?.image_type, 'Gambar tidak tersedia untuk akun ini.', u?.role === 'admin' ? 403 : 404)
    return { bytes: Buffer.from(row.image_bytes), type: row.image_type }
  }

  async function reportForPhoto(db, id, lock = false) {
    const reportId = Number(id)
    check(Number.isInteger(reportId) && reportId > 0 && reportId <= 2147483647, 'Foto laporan tidak tersedia.', 404)
    const { rows } = await db.query(
      `SELECT id, author_id, photo_ref, photo_revision, photo_review_required, moderated_photo, hidden_from_public
       FROM reports WHERE id = $1 AND NOT archived AND NOT cancelled${lock ? ' FOR UPDATE' : ''}`,
      [reportId],
    )
    check(rows[0], 'Foto laporan tidak tersedia.', 404)
    return rows[0]
  }

  async function reportPhoto(id) {
    const report = await reportForPhoto(pool, id)
    check(!report.hidden_from_public, 'Foto laporan tidak tersedia.', 404)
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

  async function markNotificationsRead(u, b = {}) {
    allow(Boolean(u))
    const nid = b?.notificationId != null ? Number(b.notificationId) : null
    if (nid != null) {
      check(Number.isSafeInteger(nid) && nid > 0, 'ID notifikasi tidak valid.', 400)
      await pool.query('UPDATE notifications SET read_at = now() WHERE id = $1 AND recipient_id = $2 AND read_at IS NULL', [nid, u.id])
      invalidateStateCache()
      return
    }
    await pool.query('UPDATE notifications SET read_at = now() WHERE recipient_id = $1 AND read_at IS NULL', [u.id])
    invalidateStateCache()
  }

  const requireAdmin = u => allow(u?.role === 'admin' && isAccountActive(u))

  async function adminAccountAction(u, id, b = {}) {
    requireAdmin(u)
    const action = field(b.action, 'tindakan akun', 20).toLowerCase()
    check(['warn', 'restrict', 'unrestrict', 'suspend', 'reactivate'].includes(action), 'Tindakan akun tidak valid.', 400)
    const reason = field(b.reason, 'alasan tindakan', 500)

    return withTransaction(async client => {
      const res = await client.query('SELECT id, name, role, status, whatsapp FROM accounts WHERE id = $1 FOR UPDATE', [id])
      const target = res.rows[0]
      check(target && target.role !== 'admin', 'Akun tidak ditemukan.', 404)

      const custodyRes = await client.query(
        'SELECT id FROM reports WHERE custodian_id = $1 AND NOT archived AND NOT cancelled AND NOT returned',
        [target.id],
      )
      const activeCustodyCount = custodyRes.rowCount

      if (action === 'warn') {
        await client.query('UPDATE accounts SET warning_count = warning_count + 1 WHERE id = $1', [target.id])
      } else if (action === 'restrict') {
        await client.query('UPDATE accounts SET restricted = true, restriction_reason = $2 WHERE id = $1', [target.id, reason])
      } else if (action === 'unrestrict') {
        await client.query('UPDATE accounts SET restricted = false, restriction_reason = NULL WHERE id = $1', [target.id])
      } else if (action === 'suspend') {
        await client.query(
          `UPDATE accounts SET status = 'SUSPENDED', active = false, review_reason = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $1`,
          [target.id, reason, u.id],
        )
        await client.query('DELETE FROM sessions WHERE account_id = $1', [target.id])
        for (const r of custodyRes.rows) {
          await client.query(
            `UPDATE reports SET physical_check_required = true, physical_check_note = $2 WHERE id = $1`,
            [r.id, `Akun penyimpan (${target.name}) dinonaktifkan; pastikan tanggung jawab barang tetap ditangani.`],
          )
          await addLog(client, r.id, 'Akun penyimpan ditangguhkan; barang tetap dipertahankan untuk penanganan lanjutan')
        }
      } else if (action === 'reactivate') {
        await client.query(
          `UPDATE accounts SET status = 'ACTIVE', active = true, restricted = false, restriction_reason = NULL, review_reason = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $1`,
          [target.id, reason, u.id],
        )
      }

      await client.query(
        'INSERT INTO account_warnings (id, account_id, admin_id, action_type, reason) VALUES ($1, $2, $3, $4, $5)',
        [randomUUID(), target.id, u.id, action, reason],
      )
      await addNotice(client, target.id, null, `Tindakan admin (${action}): ${reason}`, null, {
        eventType: 'account_security', internalPath: '/profil', waParams: [`Tindakan akun (${action})`],
      })
      await addAudit(client, u, `account_${action}`, 'account', target.id, reason, 'success', { activeCustodyCount })
      return { id: target.id, action, activeCustodyCount }
    })
  }

  async function assignStaffService(u, staffId, b = {}) {
    requireAdmin(u)
    const serviceUnitId = b.serviceUnitId ? field(b.serviceUnitId, 'unit layanan', 60) : null
    const reason = field(b.reason, 'alasan penugasan', 500)
    return withTransaction(async client => {
      const staffRes = await client.query(`SELECT id FROM accounts WHERE id = $1 AND role = 'staff' FOR UPDATE`, [staffId])
      check(staffRes.rowCount > 0, 'Akun petugas tidak ditemukan.', 404)
      if (serviceUnitId) {
        const svcRes = await client.query('SELECT id FROM faculty_services WHERE id = $1 AND active = true', [serviceUnitId])
        check(svcRes.rowCount > 0, 'Unit layanan fakultas tidak ditemukan atau tidak aktif.', 404)
      }
      await client.query('UPDATE accounts SET service_unit_id = $2 WHERE id = $1', [staffId, serviceUnitId])
      await addAudit(client, u, 'staff_service_assigned', 'account', staffId, reason, 'success', { serviceUnitId })
      return { id: staffId, serviceUnitId }
    })
  }

  async function createFacultyService(u, b = {}) {
    requireAdmin(u)
    const name = field(b.name, 'nama layanan', 120)
    const storageLocation = field(b.storageLocation, 'lokasi penyimpanan', 160)
    const description = b.description ? field(b.description, 'deskripsi layanan', 400) : ''
    const reason = field(b.reason || 'Penambahan layanan fakultas baru', 'alasan', 500)
    const id = (b.id ? field(b.id, 'ID layanan', 40) : name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || randomUUID()
    const primaryStaffId = b.primaryStaffId || null

    return withTransaction(async client => {
      const dup = await client.query('SELECT 1 FROM faculty_services WHERE id = $1', [id])
      check(dup.rowCount === 0, 'Layanan dengan ID tersebut sudah ada.', 409)
      if (primaryStaffId) {
        const st = await client.query(`SELECT id FROM accounts WHERE id = $1 AND role = 'staff' AND status = 'ACTIVE' AND active = true`, [primaryStaffId])
        check(st.rowCount > 0, 'Petugas penanggung jawab harus akun petugas aktif.', 400)
      }
      await client.query(
        `INSERT INTO faculty_services (id, name, storage_location, description, active, primary_staff_id)
         VALUES ($1, $2, $3, $4, true, $5)`,
        [id, name, storageLocation, description, primaryStaffId],
      )
      if (primaryStaffId) {
        await client.query('UPDATE accounts SET service_unit_id = $2 WHERE id = $1', [primaryStaffId, id])
      }
      await addAudit(client, u, 'faculty_service_created', 'service', id, reason, 'success', { name, storageLocation })
      return { id, name, storageLocation, description, active: true, primaryStaffId }
    })
  }

  async function updateFacultyService(u, id, b = {}) {
    requireAdmin(u)
    const name = field(b.name, 'nama layanan', 120)
    const storageLocation = field(b.storageLocation, 'lokasi penyimpanan', 160)
    const description = b.description ? field(b.description, 'deskripsi layanan', 400) : ''
    const reason = field(b.reason, 'alasan perubahan layanan', 500)
    const primaryStaffId = b.primaryStaffId || null

    return withTransaction(async client => {
      const svcRes = await client.query('SELECT id FROM faculty_services WHERE id = $1 FOR UPDATE', [id])
      check(svcRes.rowCount > 0, 'Layanan fakultas tidak ditemukan.', 404)
      if (primaryStaffId) {
        const st = await client.query(`SELECT id FROM accounts WHERE id = $1 AND role = 'staff' AND status = 'ACTIVE' AND active = true`, [primaryStaffId])
        check(st.rowCount > 0, 'Petugas penanggung jawab harus akun petugas aktif.', 400)
      }
      await client.query(
        `UPDATE faculty_services SET name = $2, storage_location = $3, description = $4, primary_staff_id = $5 WHERE id = $1`,
        [id, name, storageLocation, description, primaryStaffId],
      )
      if (primaryStaffId) {
        await client.query('UPDATE accounts SET service_unit_id = $2 WHERE id = $1', [primaryStaffId, id])
      }
      await addAudit(client, u, 'faculty_service_updated', 'service', id, reason, 'success', { name, storageLocation, primaryStaffId })
      return { id, name, storageLocation, description, primaryStaffId }
    })
  }

  async function toggleFacultyService(u, id, b = {}) {
    requireAdmin(u)
    const active = Boolean(b.active)
    const reason = field(b.reason, 'alasan perubahan status layanan', 500)

    return withTransaction(async client => {
      const svcRes = await client.query('SELECT id, name, primary_staff_id FROM faculty_services WHERE id = $1 FOR UPDATE', [id])
      const svc = svcRes.rows[0]
      check(svc, 'Layanan fakultas tidak ditemukan.', 404)

      if (!active) {
        const heldRes = await client.query(
          `SELECT id FROM reports
           WHERE NOT archived AND NOT cancelled AND NOT returned
             AND (service_unit_id = $1 OR custodian_id = $2 OR custodian_id = $1)`,
          [id, svc.primary_staff_id],
        )
        if (heldRes.rowCount > 0) {
          const transferId = field(b.transferToServiceId, 'layanan tujuan pemindahan barang', 60)
          const targetRes = await client.query(
            'SELECT id, name, storage_location, primary_staff_id FROM faculty_services WHERE id = $1 AND id <> $2 AND active = true',
            [transferId, id],
          )
          const targetSvc = targetRes.rows[0]
          check(targetSvc, 'Pilih layanan fakultas aktif lain untuk memindahkan barang titipan.', 400)
          for (const r of heldRes.rows) {
            await client.query(
              `UPDATE reports SET service_unit_id = $2, custodian_id = COALESCE($3, custodian_id), storage_location = $4 WHERE id = $1`,
              [r.id, targetSvc.id, targetSvc.primary_staff_id, targetSvc.storage_location],
            )
            await addLog(client, r.id, `Tanggung jawab barang dipindahkan dari ${svc.name} ke ${targetSvc.name}`)
          }
          await addAudit(client, u, 'faculty_service_custody_transferred', 'service', id, reason, 'success', { transferTo: targetSvc.id, itemCount: heldRes.rowCount })
        }
      }
      await client.query('UPDATE faculty_services SET active = $2 WHERE id = $1', [id, active])
      await addAudit(client, u, active ? 'faculty_service_activated' : 'faculty_service_deactivated', 'service', id, reason, 'success')
      return { id, active }
    })
  }

  async function deleteFacultyService(u, id, b = {}) {
    requireAdmin(u)
    const reason = field(b.reason || 'Penghapusan layanan tanpa transaksi', 'alasan penghapusan', 500)
    return withTransaction(async client => {
      const svcRes = await client.query('SELECT id, primary_staff_id FROM faculty_services WHERE id = $1 FOR UPDATE', [id])
      const svc = svcRes.rows[0]
      check(svc, 'Layanan fakultas tidak ditemukan.', 404)
      const linked = await client.query(
        'SELECT 1 FROM reports WHERE service_unit_id = $1 OR custodian_id = $2 OR custodian_id = $1 LIMIT 1',
        [id, svc.primary_staff_id],
      )
      check(linked.rowCount === 0, 'Layanan yang masih memiliki barang titipan atau riwayat transaksi tidak boleh dihapus permanen. Nonaktifkan dan pindahkan barang terlebih dahulu.', 409)
      await client.query('DELETE FROM faculty_services WHERE id = $1', [id])
      await addAudit(client, u, 'faculty_service_deleted', 'service', id, reason, 'success')
      return { deleted: id }
    })
  }

  async function grantChatAccess(u, b = {}) {
    requireAdmin(u)
    const reportId = Number(b.reportId)
    const claimId = field(b.claimId, 'ID klaim', 80)
    const caseType = field(b.caseType, 'jenis kasus', 30)
    check(['arbitration', 'appeal', 'complaint', 'sla_escalation'].includes(caseType), 'Jenis kasus akses chat tidak valid.', 400)
    const reason = field(b.reason, 'alasan akses percakapan', 500)

    return withTransaction(async client => {
      const state = await loadState(client)
      const item = state.items.find(entry => entry.id === reportId && !entry.archived && !entry.cancelled)
      const claim = item?.claims.find(entry => entry.id === claimId)
      check(item && claim, 'Laporan atau klaim terkait kasus tidak ditemukan.', 404)

      const validCase =
        (caseType === 'arbitration' && item.arbitration) ||
        (caseType === 'appeal' && Boolean(claim.appeal)) ||
        (caseType === 'complaint' && item.complaints.some(c => !c.result && c.status !== 'RESOLVED')) ||
        (caseType === 'sla_escalation' && (claim.reminder || 0) >= 72)

      if (!validCase) {
        await addAudit(pool, u, 'chat_access_denied', 'claim', claimId, reason, 'denied', { reportId, caseType })
        check(false, 'Tidak terdapat kasus aktif yang sah untuk membuka akses baca percakapan ini.', 403)
      }

      const settings = resolveSettings(state.systemSettings)
      const id = randomUUID()
      const expiresAt = new Date(Date.now() + settings.chatAccessTtlMinutes * 60_000)
      await client.query(
        `INSERT INTO chat_access_grants (id, admin_id, report_id, claim_id, case_type, reason, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, u.id, item.id, claim.id, caseType, reason, expiresAt],
      )
      for (const recipient of new Set([claim.actor, item.custodian])) {
        await addNotice(client, recipient, item.id, `Admin membuka akses baca sementara percakapan klaim untuk pemeriksaan kasus (${caseType}).`)
      }
      await addAudit(client, u, 'chat_access_granted', 'claim', claim.id, reason, 'success', { reportId: item.id, caseType, expiresAt: expiresAt.getTime() })
      return { id, reportId: item.id, claimId: claim.id, caseType, expiresAt: expiresAt.getTime() }
    })
  }

  async function revokeChatAccess(u, grantId, b = {}) {
    requireAdmin(u)
    const reason = field(b.reason || 'Pemeriksaan selesai', 'alasan pencabutan akses', 500)
    const res = await pool.query(
      'UPDATE chat_access_grants SET revoked_at = now(), revoked_reason = $2 WHERE id = $1 AND revoked_at IS NULL RETURNING id, report_id, claim_id',
      [grantId, reason],
    )
    check(res.rowCount > 0, 'Izin akses chat tidak ditemukan atau sudah dicabut.', 404)
    await addAudit(pool, u, 'chat_access_revoked', 'claim', res.rows[0].claim_id, reason, 'success', { grantId, reportId: res.rows[0].report_id })
    return { id: grantId, revoked: true }
  }

  async function updateSystemSettings(u, b = {}) {
    requireAdmin(u)
    const reason = field(b.reason, 'alasan perubahan pengaturan', 500)
    const clean = validateSettingUpdates(b.settings || {})
    check(Object.keys(clean).length > 0, 'Tidak ada pengaturan valid yang diubah.', 400)
    await withTransaction(async client => {
      for (const [key, value] of Object.entries(clean)) {
        await client.query(
          `INSERT INTO system_settings (key, value, updated_by, updated_at)
           VALUES ($1, $2::jsonb, $3, now())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
          [key, JSON.stringify(value), u.id],
        )
      }
      await addAudit(client, u, 'system_settings_updated', 'settings', 'global', reason, 'success', { changedKeys: Object.keys(clean) })
    })
    const rows = await pool.query('SELECT key, value FROM system_settings')
    return { settings: resolveSettings(Object.fromEntries(rows.rows.map(r => [r.key, r.value]))) }
  }

  async function sendCaseMessage(u, reportId, b = {}) {
    allow(Boolean(u) && isAccountActive(u) && !u.restricted)
    const id = Number(reportId)
    check(Number.isInteger(id), 'ID laporan tidak valid.', 400)
    const text = b.text ? field(b.text, 'pesan komunikasi kasus', 1000) : ''
    const attachment = image(b.attachment) || null
    check(text || attachment, 'Tulis pesan atau lampirkan foto pendukung.', 400)

    return withTransaction(async client => {
      const state = await loadState(client)
      const item = state.items.find(entry => entry.id === id && !entry.archived && !entry.cancelled)
      check(item, 'Laporan terkait kasus tidak ditemukan.', 404)
      const isParticipant = accId => item.author === accId || item.custodian === accId || item.claims.some(cl => cl.actor === accId)

      if (u.role === 'admin') {
        const partyId = field(b.partyId, 'pihak penerima', 80)
        check(isParticipant(partyId), 'Pihak penerima tidak terkait dengan laporan/kasus ini.', 403)
        const claimMatch = item.claims.find(cl => cl.actor === partyId)
        check(!b.claimId || b.claimId === claimMatch?.id, 'Berkas klaim tidak sesuai dengan laporan dan penerima pesan.', 400)
        const kind = ['admin_request', 'admin_message', 'internal_note'].includes(b.kind) ? b.kind : 'admin_message'
        const deadlineHours = kind === 'admin_request' && b.deadlineHours ? Math.max(1, Math.min(168, Number(b.deadlineHours) || 24)) : null
        const deadlineAt = deadlineHours ? new Date(Date.now() + deadlineHours * 3_600_000) : null
        const msgId = randomUUID()
        const reqStatus = kind === 'admin_request' ? 'WAITING' : null
        await client.query(
          `INSERT INTO case_messages (id, report_id, party_id, claim_id, sender_id, sender_role, sender_name, kind, message, attachment_ref, deadline_at, request_status, read_by_admin, read_by_user)
           VALUES ($1,$2,$3,$4,$5,'admin',$6,$7,$8,$9,$10,$11,true,$12)`,
          [msgId, item.id, partyId, claimMatch?.id || null, u.id, u.name, kind, text, attachment, deadlineAt, reqStatus, kind === 'internal_note'],
        )
        if (kind !== 'internal_note') {
          const noticeText = kind === 'admin_request'
            ? `Admin meminta keterangan tambahan terkait ${item.name}. Klik untuk menanggapi.`
            : `Admin mengirim pesan resmi terkait kasus ${item.name}.`
          await addNotice(client, partyId, item.id, noticeText, null, { internalPath: `/chat?kasus=${item.id}` })
        }
        await addAudit(client, u, `case_${kind}`, 'report', item.id, text.slice(0, 200), 'success', { partyId, kind })
        return { id: msgId, kind, requestStatus: reqStatus }
      }

      allow(personal(u))
      check(isParticipant(u.id), 'Anda tidak memiliki akses pada komunikasi kasus ini.', 403)
      const hasCaseContext = Boolean(
        item.arbitration || item.handoverHeld || item.claims.some(cl => cl.appeal) ||
        item.complaints.length > 0 ||
        state.caseMessages.some(m => m.reportId === item.id && m.partyId === u.id && m.kind !== 'internal_note'),
      )
      check(hasCaseContext, 'Belum ada kasus aktif atau permintaan keterangan Admin pada laporan ini.', 400)

      const openReq = b.replyToId
        ? state.caseMessages.find(m => m.id === b.replyToId && m.reportId === item.id && m.partyId === u.id && m.kind === 'admin_request')
        : [...state.caseMessages].reverse().find(m => m.reportId === item.id && m.partyId === u.id && m.kind === 'admin_request' && m.requestStatus === 'WAITING')
      check(!b.replyToId || openReq, 'Permintaan keterangan tidak tersedia untuk akun ini.', 404)

      const claimMatch = item.claims.find(cl => cl.actor === u.id)
      const msgId = randomUUID()
      await client.query(
        `INSERT INTO case_messages (id, report_id, party_id, claim_id, sender_id, sender_role, sender_name, kind, message, attachment_ref, reply_to_id, read_by_admin, read_by_user)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'user_reply',$8,$9,$10,false,true)`,
        [msgId, item.id, u.id, claimMatch?.id || null, u.id, u.role, u.name, text, attachment, openReq?.id || null],
      )
      if (openReq && openReq.requestStatus === 'WAITING') {
        await client.query(`UPDATE case_messages SET request_status = 'ANSWERED' WHERE id = $1`, [openReq.id])
      }
      await addNotice(client, 'admin', item.id, `${u.name} mengirim tanggapan pada komunikasi kasus ${item.name}.`, null, { internalPath: '/admin' })
      return { id: msgId, replyToId: openReq?.id || null }
    })
  }

  async function updateCaseRequestStatus(u, reportId, messageId, b = {}) {
    requireAdmin(u)
    const id = Number(reportId)
    const nextStatus = field(b.status, 'status permintaan', 20).toUpperCase()
    check(['REVIEWED', 'CANCELLED', 'WAITING'].includes(nextStatus), 'Status permintaan tidak valid.', 400)
    return withTransaction(async client => {
      const { rows: [request] } = await client.query(
        `UPDATE case_messages SET request_status = $3 WHERE id::text = $1 AND report_id = $2 AND kind = 'admin_request' RETURNING id, party_id`,
        [messageId, id, nextStatus],
      )
      check(request, 'Permintaan keterangan tidak ditemukan.', 404)
      await addAudit(client, u, 'case_request_status', 'report', id, `Status permintaan diubah menjadi ${nextStatus}`, 'success', { messageId, partyId: request.party_id })
      return { id: messageId, requestStatus: nextStatus }
    })
  }

  async function readCaseMessages(u, reportId, b = {}) {
    allow(Boolean(u) && isAccountActive(u))
    const id = Number(reportId)
    if (u.role === 'admin') {
      if (b.partyId) {
        await pool.query('UPDATE case_messages SET read_by_admin = true WHERE report_id = $1 AND party_id = $2', [id, String(b.partyId)])
      } else {
        await pool.query('UPDATE case_messages SET read_by_admin = true WHERE report_id = $1', [id])
      }
      return { ok: true }
    }
    await pool.query(`UPDATE case_messages SET read_by_user = true WHERE report_id = $1 AND party_id = $2 AND kind <> 'internal_note'`, [id, u.id])
    return { ok: true }
  }

  async function dismissMatch(u, { lostId, foundId } = {}) {
    check(personal(u), 'Aksi khusus pengguna terverifikasi.', 403)
    const lid = Number(lostId)
    const fid = Number(foundId)
    check(Number.isInteger(lid) && Number.isInteger(fid), 'ID laporan tidak valid.', 400)
    const { rows } = await pool.query('SELECT id, author_id, type FROM reports WHERE id = $1', [lid])
    check(rows.length && rows[0].type === 'hilang', 'Laporan kehilangan tidak ditemukan.', 404)
    check(rows[0].author_id === u.id, 'Hanya pelapor kehilangan yang dapat mengabaikan rekomendasi.', 403)
    const found = await pool.query("SELECT 1 FROM reports WHERE id = $1 AND type = 'temuan' AND NOT archived AND NOT cancelled AND NOT returned AND NOT hidden_from_public", [fid])
    check(found.rows.length, 'Laporan temuan tidak tersedia.', 404)
    await pool.query('INSERT INTO dismissed_report_matches (lost_id, found_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [lid, fid])
    return { dismissed: true, lostId: lid, foundId: fid }
  }

  async function restoreMatch(u, { lostId, foundId } = {}) {
    check(personal(u), 'Aksi khusus pengguna terverifikasi.', 403)
    const lid = Number(lostId)
    const fid = Number(foundId)
    check(Number.isInteger(lid) && Number.isInteger(fid), 'ID laporan tidak valid.', 400)
    const { rows } = await pool.query('SELECT id, author_id, type FROM reports WHERE id = $1', [lid])
    check(rows.length && rows[0].type === 'hilang', 'Laporan kehilangan tidak ditemukan.', 404)
    check(rows[0].author_id === u.id, 'Hanya pelapor kehilangan yang dapat memulihkan rekomendasi.', 403)
    await pool.query('DELETE FROM dismissed_report_matches WHERE lost_id = $1 AND found_id = $2', [lid, fid])
    return { dismissed: false, lostId: lid, foundId: fid }
  }

  return {
    user,
    auth,
    verifyOtp,
    resendOtp,
    forgotPassword,
    resetPassword,
    completeProfile,
    resubmitRegistration,
    updateSafeProfile,
    changePassword,
    submitDataChangeRequest,
    reviewDataChangeRequest,
    reviewRecoveryRequest,
    requestWhatsappChange,
    verifyWhatsappChange,
    reportIdentityDispute,
    resolveIdentityDispute,
    updateNotificationPreferences,
    markNotificationsRead,
    adminAccountAction,
    assignStaffService,
    createFacultyService,
    updateFacultyService,
    toggleFacultyService,
    deleteFacultyService,
    grantChatAccess,
    revokeChatAccess,
    updateSystemSettings,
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
    sendCaseMessage,
    updateCaseRequestStatus,
    readCaseMessages,
    dismissMatch,
    restoreMatch,
    close: () => pool.end(),
  }
}
