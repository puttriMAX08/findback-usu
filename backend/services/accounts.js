import { randomUUID } from 'node:crypto'
import { allow, check, field } from '../utils/validation.js'
import { digits } from '../utils/transaction.js'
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
  needsProfileCompletion,
  normalizeIdentity,
  normalizeWhatsApp,
  parseRegistrationInput,
  statusBlockedMessage,
  tryNormalizeWhatsApp,
  verifyOtpCode,
  verifyPassword,
} from '../utils/registration.js'
import { WA_TEMPLATES } from '../config/waTemplates.js'
import { timestamp } from '../utils/transaction.js'

export const publicUser = ({ id, name, role }) => ({ id, name, role })

export function selfUser(u) {
  if (!u) return null
  return {
    id: u.id,
    name: u.name,
    role: u.role,
    email: u.email,
    identityType: u.identityType || (u.nim ? 'NIM' : null),
    identityNumber: u.identityNumber || u.nim || null,
    maskedWhatsapp: maskWhatsApp(u.whatsapp),
    pendingWhatsapp: maskWhatsApp(u.pendingWhatsapp),
    needsProfileCompletion: needsProfileCompletion(u),
  }
}

export function createAccountsService(state, outbox = null) {
  const { accounts, sessions } = state
  if (!state.otpChallenges) state.otpChallenges = []
  if (!state.duplicateSignals) state.duplicateSignals = []
  if (!state.loginAttempts) state.loginAttempts = new Map()
  if (!state.identityDisputes) state.identityDisputes = []
  if (!state.notices) state.notices = []

  const activeAdmins = () => [...accounts.values()].filter(a => a.role === 'admin' && isAccountActive(a))
  const pushAccountNotice = (recipient, eventType, text, internalPath, waParams) => {
    if (!recipient) return
    state.notices.unshift({
      id: recipient.id,
      item: null,
      eventType,
      internalPath,
      text,
      time: timestamp(),
      read: false,
    })
    if (outbox && recipient.whatsapp) {
      outbox.enqueue({
        recipientId: recipient.id,
        whatsapp: recipient.whatsapp,
        eventType,
        params: waParams,
        internalPath,
      })
    }
  }

  function user(token) {
    if (!token) return undefined
    const entry = sessions.get(token)
    if (!entry) return undefined
    const accountId = typeof entry === 'string' ? entry : entry.accountId
    const expiresAt = typeof entry === 'string' ? null : entry.expiresAt
    if (expiresAt && Date.now() >= expiresAt) {
      sessions.delete(token)
      return undefined
    }
    return accounts.get(accountId)
  }

  function revokeAllSessions(accountId) {
    for (const [token, entry] of sessions.entries()) {
      const id = typeof entry === 'string' ? entry : entry.accountId
      if (id === accountId) sessions.delete(token)
    }
  }

  function session(u) {
    const status = accountStatus(u)
    check(status === ACCOUNT_STATUS.ACTIVE, statusBlockedMessage(status), 403)
    const token = randomUUID()
    const expiresAt = Date.now() + SESSION_TTL_MS
    sessions.set(token, { accountId: u.id, expiresAt })
    return { token, expiresAt, user: selfUser(u) }
  }

  function assertOtpRateLimits(whatsapp, ip, now) {
    const recentForNumber = state.otpChallenges.filter(c => c.whatsapp === whatsapp && now - c.sentAt < 3_600_000)
    const lastSent = recentForNumber.reduce((max, c) => Math.max(max, c.sentAt), 0)
    if (lastSent && now - lastSent < OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - lastSent)) / 1000)
      check(false, `Tunggu ${waitSec} detik sebelum mengirim ulang OTP.`, 429)
    }
    check(recentForNumber.length < OTP_HOURLY_LIMIT, 'Batas kirim OTP per jam untuk nomor ini tercapai (maksimal 3 kali/jam).', 429)
    const recentForIp = state.otpChallenges.filter(c => c.clientIp === ip && now - c.sentAt < 3_600_000)
    check(recentForIp.length < OTP_HOURLY_LIMIT, 'Batas kirim OTP per jam dari perangkat/IP ini tercapai (maksimal 3 kali/jam).', 429)
  }

  function issueOtp(account, whatsapp, purpose, ip, now = Date.now()) {
    assertOtpRateLimits(whatsapp, ip, now)
    for (const old of state.otpChallenges) {
      if (old.accountId === account.id && old.purpose === purpose && !old.consumedAt) {
        old.consumedAt = now
      }
    }
    const code = digits()
    const otpId = randomUUID()
    state.otpChallenges.push({
      id: otpId,
      accountId: account.id,
      purpose,
      whatsapp,
      codeHmac: hmacOtp({ purpose, whatsapp, code }),
      attempts: 0,
      expiresAt: now + OTP_TTL_MS,
      consumedAt: null,
      sentAt: now,
      clientIp: ip,
    })
    const purposeLabel = purpose === OTP_PURPOSE_PASSWORD_RESET ? 'pemulihan kata sandi' : purpose === OTP_PURPOSE_WA_CHANGE ? 'ganti nomor WhatsApp' : 'pendaftaran akun'
    if (outbox) {
      outbox.enqueue({
        recipientId: account.id,
        whatsapp,
        eventType: 'otp',
        params: [code, purposeLabel],
        internalPath: '/masuk',
        idempotencyKey: `otp:${otpId}`,
      })
    }
    void deliverWhatsAppOtp({ whatsapp, code, purpose, onOtpSent: state.onOtpSent })
    return {
      accountId: account.id,
      whatsapp,
      maskedWhatsapp: maskWhatsApp(whatsapp),
      expiresInSeconds: OTP_TTL_MS / 1000,
      cooldownSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
    }
  }

  function consumeOtp(whatsapp, purpose, code) {
    const now = Date.now()
    const challenge = [...state.otpChallenges]
      .reverse()
      .find(c => c.whatsapp === whatsapp && c.purpose === purpose && !c.consumedAt)
    check(challenge, 'Kode OTP tidak ditemukan atau sudah digunakan. Kirim ulang OTP.', 400)
    check(now <= challenge.expiresAt, 'Kode OTP sudah kedaluwarsa (lebih dari 5 menit). Kirim ulang OTP.', 400)
    check(challenge.attempts < OTP_MAX_ATTEMPTS, 'Terlalu banyak percobaan salah (maksimal 5 kali). Kirim ulang OTP baru.', 429)

    challenge.attempts += 1
    const valid = verifyOtpCode({ expectedHmac: challenge.codeHmac, purpose, whatsapp, code })
    if (!valid) {
      const remaining = OTP_MAX_ATTEMPTS - challenge.attempts
      check(false, remaining > 0 ? `Kode OTP salah. Sisa percobaan: ${remaining}.` : 'Kode OTP terkunci setelah 5 kali salah. Kirim ulang OTP baru.', 400)
    }
    challenge.consumedAt = now
    return challenge
  }

  function findAccountByLogin(rawLogin) {
    const login = field(rawLogin, 'identitas, WhatsApp, atau email', 120)
    const loginLower = login.toLowerCase()
    const normalizedWa = tryNormalizeWhatsApp(login)
    return {
      loginKey: normalizedWa || loginLower,
      account: [...accounts.values()].find(u =>
        u.email === loginLower ||
        u.nim === login ||
        (u.identityNumber && u.identityNumber.toLowerCase() === loginLower) ||
        (normalizedWa && u.whatsapp === normalizedWa),
      ),
    }
  }

  function auth(action, b, ctx = {}) {
    const ip = ctx.ip || '127.0.0.1'
    if (action === 'register') {
      const input = parseRegistrationInput(b)
      const now = Date.now()
      const all = [...accounts.values()]
      const byIdentity = all.find(u => (u.identityNumber || u.nim) === input.identityNumber)
      const byWhatsapp = all.find(u => u.whatsapp && u.whatsapp === input.whatsapp)
      const byEmail = all.find(u => u.email === input.email)

      // Lanjutkan pendaftaran yang masih PENDING_OTP (belum verifikasi OTP) tanpa dianggap duplikat
      const pendingOtpMatch = (byIdentity || byWhatsapp) &&
        accountStatus(byIdentity || byWhatsapp) === ACCOUNT_STATUS.PENDING_OTP &&
        (!byIdentity || !byWhatsapp || byIdentity.id === byWhatsapp.id) &&
        (!byEmail || byEmail.id === (byIdentity || byWhatsapp).id)
          ? (byIdentity || byWhatsapp)
          : null

      if (pendingOtpMatch) {
        Object.assign(pendingOtpMatch, {
          name: input.name,
          email: input.email,
          identityType: input.identityType,
          identityNumber: input.identityNumber,
          nim: input.nim,
          whatsapp: input.whatsapp,
          requestedRole: input.requestedRole,
          role: input.requestedRole,
          hash: hashPassword(input.password),
          privacyConsentAt: now,
          waOptInAt: now,
          honestyPledgeAt: now,
          proofAttachment: input.proofAttachment,
        })
        const recent = state.otpChallenges
          .filter(c => c.accountId === pendingOtpMatch.id && c.purpose === OTP_PURPOSE_REGISTRATION && !c.consumedAt && now <= c.expiresAt)
          .sort((a, b) => b.sentAt - a.sentAt)[0]
        if (recent && now - recent.sentAt < OTP_RESEND_COOLDOWN_MS) {
          return {
            status: ACCOUNT_STATUS.PENDING_OTP,
            accountId: pendingOtpMatch.id,
            whatsapp: pendingOtpMatch.whatsapp,
            maskedWhatsapp: maskWhatsApp(pendingOtpMatch.whatsapp),
            expiresInSeconds: Math.max(1, Math.ceil((recent.expiresAt - now) / 1000)),
            cooldownSeconds: Math.max(1, Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - recent.sentAt)) / 1000)),
          }
        }
        return { status: ACCOUNT_STATUS.PENDING_OTP, ...issueOtp(pendingOtpMatch, pendingOtpMatch.whatsapp, OTP_PURPOSE_REGISTRATION, ip, now) }
      }

      const rejectedMatch = byIdentity && accountStatus(byIdentity) === ACCOUNT_STATUS.REJECTED &&
        (!byWhatsapp || byWhatsapp.id === byIdentity.id) &&
        (!byEmail || byEmail.id === byIdentity.id) &&
        byIdentity.whatsapp === input.whatsapp
          ? byIdentity
          : null

      if (rejectedMatch) {
        const count = rejectedMatch.resubmitCount || 0
        check(count < MAX_RESUBMITS, `Batas pengajuan ulang (${MAX_RESUBMITS} kali) telah tercapai. Hubungi admin kampus.`, 403)
        Object.assign(rejectedMatch, {
          name: input.name,
          email: input.email,
          identityType: input.identityType,
          identityNumber: input.identityNumber,
          nim: input.nim,
          whatsapp: input.whatsapp,
          requestedRole: input.requestedRole,
          role: input.requestedRole,
          hash: hashPassword(input.password),
          status: ACCOUNT_STATUS.PENDING_OTP,
          active: false,
          reviewReason: null,
          reviewedBy: null,
          reviewedAt: null,
          resubmitCount: count + 1,
          privacyConsentAt: now,
          waOptInAt: now,
          honestyPledgeAt: now,
          proofAttachment: input.proofAttachment,
        })
        return { status: ACCOUNT_STATUS.PENDING_OTP, ...issueOtp(rejectedMatch, rejectedMatch.whatsapp, OTP_PURPOSE_REGISTRATION, ip, now) }
      }

      if (byIdentity || byWhatsapp || byEmail) {
        const matched = byIdentity || byWhatsapp || byEmail
        const types = [byIdentity ? 'identity' : null, byWhatsapp ? 'whatsapp' : null, byEmail ? 'email' : null].filter(Boolean).join('+')
        state.duplicateSignals.unshift({
          id: state.duplicateSignals.length + 1,
          matchedAccountId: matched.id,
          attemptedName: input.name,
          identityType: input.identityType,
          identityNumber: input.identityNumber,
          whatsapp: input.whatsapp,
          signalType: types,
          clientIp: ip,
          createdAt: now,
        })
        check(false, 'Nomor identitas, WhatsApp, atau email sudah terdaftar. Percobaan ini dicatat untuk tinjauan admin.', 409)
      }

      const id = randomUUID()
      const u = {
        id,
        name: input.name,
        email: input.email,
        nim: input.nim,
        identityType: input.identityType,
        identityNumber: input.identityNumber,
        whatsapp: input.whatsapp,
        requestedRole: input.requestedRole,
        role: input.requestedRole,
        status: ACCOUNT_STATUS.PENDING_OTP,
        active: false,
        resubmitCount: 0,
        privacyConsentAt: now,
        waOptInAt: now,
        honestyPledgeAt: now,
        proofAttachment: input.proofAttachment,
        hash: hashPassword(input.password),
        createdAt: now,
      }
      accounts.set(id, u)
      try {
        return { status: ACCOUNT_STATUS.PENDING_OTP, ...issueOtp(u, u.whatsapp, OTP_PURPOSE_REGISTRATION, ip, now) }
      } catch (error) {
        accounts.delete(id)
        throw error
      }
    }

    const { loginKey, account } = findAccountByLogin(b.login)
    const password = field(b.password, 'kata sandi', 128)
    const now = Date.now()
    const attemptKey = `${loginKey}|${ip}`
    const tracker = state.loginAttempts.get(attemptKey)
    if (tracker?.lockedUntil && now < tracker.lockedUntil) {
      const waitMin = Math.ceil((tracker.lockedUntil - now) / 60_000)
      check(false, `Terlalu banyak percobaan login gagal. Coba lagi dalam ${waitMin} menit.`, 429)
    }

    const verified = account ? verifyPassword(password, account.id, account.hash) : { valid: false, needsMigration: false }
    if (!verified.valid) {
      const prevCount = tracker && (!tracker.lockedUntil || now >= tracker.lockedUntil) && (now - tracker.updatedAt < LOGIN_LOCK_MS)
        ? tracker.attempts
        : 0
      const nextCount = prevCount + 1
      const lockedUntil = nextCount >= LOGIN_MAX_ATTEMPTS ? now + LOGIN_LOCK_MS : null
      state.loginAttempts.set(attemptKey, { attempts: nextCount, lockedUntil, updatedAt: now })
      if (lockedUntil) {
        check(false, 'Terlalu banyak percobaan login gagal (5 kali). Akun dikunci sementara selama 15 menit.', 429)
      }
      check(false, 'Identitas/email/WA atau kata sandi salah.', 401)
    }

    state.loginAttempts.delete(attemptKey)
    if (verified.needsMigration) {
      account.hash = hashPassword(password)
    }
    return session(account)
  }

  function verifyOtp(b) {
    const whatsapp = normalizeWhatsApp(b.whatsapp)
    const purpose = b.purpose || OTP_PURPOSE_REGISTRATION
    check(purpose === OTP_PURPOSE_REGISTRATION, 'Tujuan OTP tidak valid.', 400)
    const code = field(b.code, 'kode OTP', 12)
    const challenge = consumeOtp(whatsapp, purpose, code)
    const account = accounts.get(challenge.accountId)
    check(account, 'Akun pendaftar tidak ditemukan.', 404)
    account.status = ACCOUNT_STATUS.PENDING_APPROVAL
    account.active = false
    for (const adm of activeAdmins()) {
      pushAccountNotice(adm, 'admin_registration_queue', `Pendaftaran baru dari ${account.name} menunggu persetujuan.`, '/admin', [account.name])
    }
    return {
      status: ACCOUNT_STATUS.PENDING_APPROVAL,
      message: 'OTP terverifikasi. Pendaftaran Anda sedang menunggu persetujuan admin.',
    }
  }

  function resendOtp(b, ctx = {}) {
    const ip = ctx.ip || '127.0.0.1'
    const whatsapp = normalizeWhatsApp(b.whatsapp)
    const purpose = b.purpose || OTP_PURPOSE_REGISTRATION
    check(purpose === OTP_PURPOSE_REGISTRATION, 'Tujuan OTP tidak valid.', 400)
    const account = [...accounts.values()].find(u => u.whatsapp === whatsapp)
    check(account && accountStatus(account) === ACCOUNT_STATUS.PENDING_OTP, 'Akun tidak berada dalam tahap verifikasi OTP.', 400)
    return { status: ACCOUNT_STATUS.PENDING_OTP, ...issueOtp(account, whatsapp, purpose, ip, Date.now()) }
  }

  function forgotPassword(b, ctx = {}) {
    const ip = ctx.ip || '127.0.0.1'
    const { account } = findAccountByLogin(b.login)
    check(account && isAccountActive(account), 'Akun aktif tidak ditemukan untuk pemulihan sandi.', 404)
    check(account.whatsapp, 'Akun ini belum memiliki nomor WhatsApp terdaftar. Hubungi admin kampus.', 400)
    const otp = issueOtp(account, account.whatsapp, OTP_PURPOSE_PASSWORD_RESET, ip, Date.now())
    return {
      maskedWhatsapp: otp.maskedWhatsapp,
      expiresInSeconds: otp.expiresInSeconds,
      cooldownSeconds: otp.cooldownSeconds,
      message: `Kode OTP pemulihan sandi dikirim ke WhatsApp ${otp.maskedWhatsapp}.`,
    }
  }

  function resetPassword(b) {
    const { account } = findAccountByLogin(b.login)
    check(account && isAccountActive(account) && account.whatsapp, 'Akun aktif dengan WhatsApp tidak ditemukan.', 404)
    const code = field(b.code, 'kode OTP', 12)
    const newPassword = field(b.newPassword, 'kata sandi baru', 128)
    check(newPassword.length >= 8, 'Kata sandi baru minimal 8 karakter.', 400)
    consumeOtp(account.whatsapp, OTP_PURPOSE_PASSWORD_RESET, code)
    account.hash = hashPassword(newPassword)
    revokeAllSessions(account.id)
    return { message: 'Kata sandi berhasil diperbarui. Semua sesi lama telah dicabut, silakan masuk kembali.' }
  }

  function completeProfile(u, b) {
    allow(isAccountActive(u))
    const target = accounts.get(u.id)
    check(target, 'Akun tidak ditemukan.', 404)
    const hasIdentity = Boolean(target.identityNumber || target.nim)
    const identity = hasIdentity
      ? { identityType: target.identityType || 'NIM', identityNumber: target.identityNumber || target.nim }
      : normalizeIdentity(b.identityType || 'NIM', b.identityNumber)
    const whatsapp = target.whatsapp || normalizeWhatsApp(b.whatsapp)

    const all = [...accounts.values()].filter(a => a.id !== target.id)
    check(!all.some(a => (a.identityNumber || a.nim) === identity.identityNumber), 'Nomor identitas sudah digunakan akun lain.', 409)
    check(!all.some(a => a.whatsapp === whatsapp), 'Nomor WhatsApp sudah digunakan akun lain.', 409)

    target.identityType = identity.identityType
    target.identityNumber = identity.identityNumber
    if (identity.identityType === 'NIM') target.nim = identity.identityNumber
    target.whatsapp = whatsapp
    return { user: selfUser(target) }
  }

  function requestWhatsappChange(u, b, ctx = {}) {
    allow(isAccountActive(u))
    const ip = ctx.ip || '127.0.0.1'
    const target = accounts.get(u.id)
    check(target, 'Akun tidak ditemukan.', 404)
    const newWhatsapp = normalizeWhatsApp(b.newWhatsapp)
    check(newWhatsapp !== target.whatsapp, 'Nomor WhatsApp baru harus berbeda dari nomor saat ini.', 400)
    const dup = [...accounts.values()].find(a => a.id !== target.id && a.whatsapp === newWhatsapp)
    if (dup) {
      state.duplicateSignals.unshift({
        id: state.duplicateSignals.length + 1,
        matchedAccountId: dup.id,
        attemptedName: target.name,
        identityType: target.identityType,
        identityNumber: target.identityNumber,
        whatsapp: newWhatsapp,
        signalType: 'whatsapp',
        clientIp: ip,
        createdAt: Date.now(),
      })
      check(false, 'Nomor WhatsApp sudah digunakan akun lain.', 409)
    }
    const otp = issueOtp(target, newWhatsapp, OTP_PURPOSE_WA_CHANGE, ip, Date.now())
    target.pendingWhatsapp = newWhatsapp
    return {
      maskedWhatsapp: otp.maskedWhatsapp,
      expiresInSeconds: otp.expiresInSeconds,
      cooldownSeconds: otp.cooldownSeconds,
      message: `Kode OTP verifikasi dikirim ke nomor baru ${otp.maskedWhatsapp}. Setelah terverifikasi, akun akan masuk antrean persetujuan ulang admin.`,
    }
  }

  function verifyWhatsappChange(u, b) {
    allow(isAccountActive(u))
    const target = accounts.get(u.id)
    check(target && target.pendingWhatsapp, 'Tidak ada permintaan ganti nomor WhatsApp yang aktif.', 400)
    const code = field(b.code, 'kode OTP', 12)
    consumeOtp(target.pendingWhatsapp, OTP_PURPOSE_WA_CHANGE, code)
    target.whatsapp = target.pendingWhatsapp
    target.pendingWhatsapp = null
    target.status = ACCOUNT_STATUS.PENDING_APPROVAL
    target.active = false
    revokeAllSessions(target.id)
    for (const adm of activeAdmins()) {
      pushAccountNotice(adm, 'admin_registration_queue', `${target.name} mengganti nomor WhatsApp dan menunggu persetujuan ulang.`, '/admin', [target.name])
    }
    return {
      status: ACCOUNT_STATUS.PENDING_APPROVAL,
      message: 'Nomor WhatsApp berhasil diperbarui. Sesi dicabut dan akun menunggu persetujuan ulang admin.',
    }
  }

  function reportIdentityDispute(b) {
    const reporterName = field(b.reporterName, 'nama pelapor', 80)
    const { identityType, identityNumber } = normalizeIdentity(b.identityType || 'NIM', b.identityNumber)
    const contactWhatsapp = normalizeWhatsApp(b.contactWhatsapp)
    const description = field(b.description, 'kronologi/keterangan', 1000)
    const matched = [...accounts.values()].find(a => (a.identityNumber || a.nim) === identityNumber)
    const dispute = {
      id: randomUUID(),
      matchedAccountId: matched?.id || null,
      matchedAccountName: matched?.name || null,
      reporterName,
      identityType,
      identityNumber,
      contactWhatsapp,
      description,
      status: 'OPEN',
      resolution: '',
      resolvedBy: null,
      createdAt: Date.now(),
      resolvedAt: null,
    }
    state.identityDisputes.unshift(dispute)
    for (const adm of activeAdmins()) {
      pushAccountNotice(adm, 'account_security', `Laporan sengketa identitas (${identityType} ${identityNumber}) dari ${reporterName}.`, '/admin', [`Laporan sengketa identitas dari ${reporterName}`])
    }
    return {
      id: dispute.id,
      status: dispute.status,
      message: 'Laporan penyalahgunaan identitas diterima dan diteruskan ke antrean admin.',
    }
  }

  function resolveIdentityDispute(u, disputeId, b) {
    allow(u?.role === 'admin' && isAccountActive(u))
    const dispute = state.identityDisputes.find(d => d.id === disputeId)
    check(dispute && dispute.status === 'OPEN', 'Laporan sengketa identitas tidak ditemukan atau sudah diselesaikan.', 404)
    const resolution = field(b.resolution, 'hasil pemeriksaan admin', 500)
    dispute.status = 'RESOLVED'
    dispute.resolution = resolution
    dispute.resolvedBy = u.id
    dispute.resolvedAt = Date.now()

    if (b.suspendAccount && dispute.matchedAccountId) {
      const target = accounts.get(dispute.matchedAccountId)
      if (target && target.role !== 'admin') {
        target.status = ACCOUNT_STATUS.SUSPENDED
        target.active = false
        target.reviewReason = 'Ditangguhkan terkait sengketa identitas: ' + resolution
        target.reviewedBy = u.id
        target.reviewedAt = Date.now()
        revokeAllSessions(target.id)
      }
    }
    return { id: dispute.id, status: dispute.status }
  }

  function reviewRegistration(u, id, b) {
    allow(u?.role === 'admin' && isAccountActive(u))
    const target = accounts.get(id)
    check(target && target.role !== 'admin', 'Akun pendaftar tidak ditemukan.', 404)
    const decision = field(b.decision, 'keputusan', 20).toLowerCase()
    check(['approve', 'reject', 'suspend'].includes(decision), 'Keputusan harus approve, reject, atau suspend.', 400)
    const reason = field(b.reason, 'alasan keputusan', 500)
    const current = accountStatus(target)

    if (decision === 'approve') {
      check([ACCOUNT_STATUS.PENDING_APPROVAL, ACCOUNT_STATUS.SUSPENDED, ACCOUNT_STATUS.REJECTED].includes(current), 'Akun belum menyelesaikan verifikasi OTP atau sudah aktif.', 409)
      target.status = ACCOUNT_STATUS.ACTIVE
      target.active = true
      if (target.requestedRole && ['user', 'staff'].includes(target.requestedRole)) {
        target.role = target.requestedRole
      }
    } else if (decision === 'reject') {
      check(current === ACCOUNT_STATUS.PENDING_APPROVAL, 'Hanya pendaftaran yang menunggu persetujuan yang dapat ditolak.', 409)
      target.status = ACCOUNT_STATUS.REJECTED
      target.active = false
    } else {
      check(current === ACCOUNT_STATUS.ACTIVE, 'Hanya akun aktif yang dapat ditangguhkan.', 409)
      target.status = ACCOUNT_STATUS.SUSPENDED
      target.active = false
      revokeAllSessions(target.id)
    }

    target.reviewReason = reason
    target.reviewedBy = u.id
    target.reviewedAt = Date.now()
    target.proofAttachment = null
    if (decision === 'approve') {
      pushAccountNotice(target, 'account_approved', 'Pendaftaran akun Anda telah disetujui admin.', '/profil', [target.name])
    } else if (decision === 'reject') {
      pushAccountNotice(target, 'account_rejected', 'Pendaftaran akun Anda ditolak admin. Lihat catatan untuk pengajuan ulang.', '/daftar', [target.name])
    } else {
      pushAccountNotice(target, 'account_security', 'Akun Anda ditangguhkan oleh admin dan seluruh sesi telah dicabut.', '/masuk', ['Akun Anda ditangguhkan oleh admin'])
    }
    return { id: target.id, status: target.status, role: target.role }
  }

  function updateNotificationPreferences(u, b) {
    allow(isAccountActive(u))
    if (!state.notificationPrefs) state.notificationPrefs = new Map()
    const list = Array.isArray(b.preferences) ? b.preferences : []
    for (const item of list) {
      const tpl = WA_TEMPLATES[item?.eventType]
      if (!tpl) continue
      const waEnabled = tpl.mandatory ? true : Boolean(item.waEnabled)
      const inAppEnabled = tpl.mandatory ? true : Boolean(item.inAppEnabled)
      state.notificationPrefs.set(`${u.id}:${item.eventType}`, { waEnabled, inAppEnabled })
    }
    return { ok: true }
  }

  function markNotificationsRead(u) {
    allow(isAccountActive(u))
    for (const n of state.notices) {
      if (n.id === u.id) n.read = true
    }
  }

  return {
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
    reviewRegistration,
    updateNotificationPreferences,
    markNotificationsRead,
    user,
    logout: token => sessions.delete(token),
    logoutAll: u => { allow(isAccountActive(u)); revokeAllSessions(u.id) },
  }
}
