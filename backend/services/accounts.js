import { randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { allow, check, field } from '../utils/validation.js'
import { digits } from '../utils/transaction.js'
import {
  ACCOUNT_STATUS,
  MAX_RESUBMITS,
  OTP_HOURLY_LIMIT,
  OTP_MAX_ATTEMPTS,
  OTP_PURPOSE_REGISTRATION,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  accountStatus,
  deliverWhatsAppOtp,
  hmacOtp,
  isAccountActive,
  normalizeWhatsApp,
  parseRegistrationInput,
  statusBlockedMessage,
  tryNormalizeWhatsApp,
  verifyOtpCode,
} from '../utils/registration.js'

export const publicUser = ({ id, name, role }) => ({ id, name, role })

export function createAccountsService(state) {
  const { accounts, sessions } = state
  if (!state.otpChallenges) state.otpChallenges = []
  if (!state.duplicateSignals) state.duplicateSignals = []

  const user = token => accounts.get(sessions.get(token))

  function session(u) {
    const status = accountStatus(u)
    check(status === ACCOUNT_STATUS.ACTIVE, statusBlockedMessage(status), 403)
    const token = randomUUID()
    sessions.set(token, u.id)
    return { token, user: publicUser(u) }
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

  function issueOtp(account, ip, now = Date.now()) {
    assertOtpRateLimits(account.whatsapp, ip, now)
    for (const old of state.otpChallenges) {
      if (old.accountId === account.id && old.purpose === OTP_PURPOSE_REGISTRATION && !old.consumedAt) {
        old.consumedAt = now
      }
    }
    const code = digits()
    state.otpChallenges.push({
      id: randomUUID(),
      accountId: account.id,
      purpose: OTP_PURPOSE_REGISTRATION,
      whatsapp: account.whatsapp,
      codeHmac: hmacOtp({ purpose: OTP_PURPOSE_REGISTRATION, whatsapp: account.whatsapp, code }),
      attempts: 0,
      expiresAt: now + OTP_TTL_MS,
      consumedAt: null,
      sentAt: now,
      clientIp: ip,
    })
    void deliverWhatsAppOtp({ whatsapp: account.whatsapp, code, purpose: OTP_PURPOSE_REGISTRATION, onOtpSent: state.onOtpSent })
    return {
      status: ACCOUNT_STATUS.PENDING_OTP,
      accountId: account.id,
      whatsapp: account.whatsapp,
      expiresInSeconds: OTP_TTL_MS / 1000,
      cooldownSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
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

      // Pengajuan ulang terbatas jika akun sebelumnya REJECTED dan milik pendaftar yang sama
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
          hash: scryptSync(input.password, rejectedMatch.id, 32),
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
        return issueOtp(rejectedMatch, ip, now)
      }

      if (byIdentity || byWhatsapp || byEmail) {
        const matched = byIdentity || byWhatsapp || byEmail
        const types = [
          byIdentity ? 'identity' : null,
          byWhatsapp ? 'whatsapp' : null,
          byEmail ? 'email' : null,
        ].filter(Boolean).join('+')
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
        hash: scryptSync(input.password, id, 32),
        createdAt: now,
      }
      accounts.set(id, u)
      try {
        return issueOtp(u, ip, now)
      } catch (error) {
        accounts.delete(id)
        throw error
      }
    }

    const login = field(b.login, 'identitas, WhatsApp, atau email', 120)
    const loginLower = login.toLowerCase()
    const normalizedWa = tryNormalizeWhatsApp(login)
    const password = field(b.password, 'kata sandi', 128)
    const account = [...accounts.values()].find(u =>
      u.email === loginLower ||
      u.nim === login ||
      (u.identityNumber && u.identityNumber.toLowerCase() === loginLower) ||
      (normalizedWa && u.whatsapp === normalizedWa),
    )
    check(account?.hash && timingSafeEqual(account.hash, scryptSync(password, account.id, 32)), 'Identitas/email/WA atau kata sandi salah.', 401)
    return session(account)
  }

  function verifyOtp(b) {
    const whatsapp = normalizeWhatsApp(b.whatsapp)
    const purpose = b.purpose || OTP_PURPOSE_REGISTRATION
    check(purpose === OTP_PURPOSE_REGISTRATION, 'Tujuan OTP tidak valid.', 400)
    const code = field(b.code, 'kode OTP', 12)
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
    const account = accounts.get(challenge.accountId)
    check(account, 'Akun pendaftar tidak ditemukan.', 404)
    account.status = ACCOUNT_STATUS.PENDING_APPROVAL
    account.active = false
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
    return issueOtp(account, ip, Date.now())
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
      for (const [token, accountId] of sessions.entries()) {
        if (accountId === target.id) sessions.delete(token)
      }
    }

    target.reviewReason = reason
    target.reviewedBy = u.id
    target.reviewedAt = Date.now()
    // Hapus bukti status privat segera setelah keputusan admin
    target.proofAttachment = null
    return { id: target.id, status: target.status, role: target.role }
  }

  return {
    auth,
    verifyOtp,
    resendOtp,
    reviewRegistration,
    user,
    logout: token => sessions.delete(token),
  }
}
