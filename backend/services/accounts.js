// Proyeksi akun publik/pribadi serta helper layanan pengelolaan akun
import { randomBytes, randomUUID } from 'node:crypto'
import { allow, check, field } from '../utils/validation.js'
import { image } from '../schema/report.js'
import {
  ACCOUNT_STATUS,
  LOGIN_LOCK_MS,
  LOGIN_MAX_ATTEMPTS,
  MAX_RESUBMITS,
  RECOVERY_TOKEN_TTL_MS,
  SESSION_TTL_MS,
  accountStatus,
  hashPassword,
  hashRecoveryToken,
  isAccountActive,
  maskWhatsApp,
  needsProfileCompletion,
  normalizeIdentity,
  normalizeWhatsApp,
  parseRegistrationInput,
  statusBlockedMessage,
  tryNormalizeWhatsApp,
  verifyPassword,
} from '../utils/registration.js'
import { WA_TEMPLATES } from '../config/waTemplates.js'
import { timestamp } from '../utils/transaction.js'

// Menyaring data akun yang aman ditampilkan ke publik (tanpa email/WA/password)
export const publicUser = ({ id, name, displayName, role, avatar, status, active }) => ({
  id,
  name: displayName || name,
  role,
  avatar: avatar || null,
  verified: status ? status === ACCOUNT_STATUS.ACTIVE : Boolean(active),
})

// Menyusun data profil lengkap milik pengguna yang sedang login sendiri
export function selfUser(u) {
  if (!u) return null
  const st = accountStatus(u)
  return {
    id: u.id,
    name: u.name,
    displayName: u.displayName || u.name,
    avatar: u.avatar || null,
    role: u.role,
    requestedRole: u.requestedRole || u.role,
    userType: u.userType || (u.role === 'staff' ? 'petugas' : 'mahasiswa'),
    studyProgram: u.studyProgram || null,
    requestedServiceUnit: u.requestedServiceUnit || null,
    serviceUnitId: u.serviceUnitId || null,
    status: st,
    active: st === ACCOUNT_STATUS.ACTIVE,
    restricted: Boolean(u.restricted),
    restrictionReason: u.restrictionReason || '',
    reviewReason: u.reviewReason || '',
    email: u.email,
    identityType: u.identityType || (u.nim ? 'NIM' : null),
    identityNumber: u.identityNumber || u.nim || null,
    maskedWhatsapp: maskWhatsApp(u.whatsapp),
    createdAt: u.createdAt || null,
    needsProfileCompletion: needsProfileCompletion(u),
  }
}

export function createAccountsService(state) {
  const { accounts, sessions } = state
  if (!state.duplicateSignals) state.duplicateSignals = []
  if (!state.loginAttempts) state.loginAttempts = new Map()
  if (!state.identityDisputes) state.identityDisputes = []
  if (!state.dataChangeRequests) state.dataChangeRequests = []
  if (!state.recoveryRequests) state.recoveryRequests = []
  if (!state.notices) state.notices = []
  if (!state.auditLogs) state.auditLogs = []

  const activeAdmins = () => [...accounts.values()].filter(a => a.role === 'admin' && isAccountActive(a))

  function finishAdminNotice(type, id) {
    const path = '/admin/pengguna?' + type + '=' + encodeURIComponent(id)
    for (const n of state.notices) {
      if (n.internalPath === path) n.read = true
    }
  }

  const pushAccountNotice = (recipient, eventType, text, internalPath) => {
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
  }

  const recordAudit = (actor, action, targetType, targetId, reason = '', outcome = 'success') => {
    state.auditLogs.unshift({
      id: state.auditLogs.length + 1,
      actorId: actor?.id || null,
      actorRole: actor?.role || 'system',
      action,
      targetType,
      targetId: targetId != null ? String(targetId) : null,
      reason: String(reason || '').slice(0, 500),
      outcome,
      metadata: {},
      createdAt: Date.now(),
    })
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

  function revokeAllSessions(accountId, exceptToken = null) {
    for (const [token, entry] of sessions.entries()) {
      if (exceptToken && token === exceptToken) continue
      const id = typeof entry === 'string' ? entry : entry.accountId
      if (id === accountId) sessions.delete(token)
    }
  }

  function session(u) {
    const st = accountStatus(u)
    // Akun SUSPENDED ditolak masuk; akun PENDING_APPROVAL / NEEDS_REVISION / REJECTED dapat masuk dengan akses terbatas
    check(st !== ACCOUNT_STATUS.SUSPENDED, statusBlockedMessage(st), 403)
    const token = randomUUID()
    const expiresAt = Date.now() + SESSION_TTL_MS
    sessions.set(token, { accountId: u.id, expiresAt })
    return { token, expiresAt, status: st, user: selfUser(u) }
  }

  function findAccountByLogin(rawLogin) {
    const login = field(rawLogin, 'identitas, nomor telepon, atau email', 120)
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
      const byIdentity = all.find(u => (u.identityNumber || u.nim)?.toLowerCase() === input.identityNumber.toLowerCase())
      const byWhatsapp = all.find(u => u.whatsapp && u.whatsapp === input.whatsapp)
      const byEmail = all.find(u => u.email === input.email)

      const rejectedMatch = byIdentity && accountStatus(byIdentity) === ACCOUNT_STATUS.REJECTED &&
        (!byEmail || byEmail.id === byIdentity.id)
        ? byIdentity
        : null

      if (rejectedMatch) {
        const count = rejectedMatch.resubmitCount || 0
        check(count < MAX_RESUBMITS, `Batas pengajuan ulang (${MAX_RESUBMITS} kali) telah tercapai. Hubungi admin fakultas.`, 403)
        Object.assign(rejectedMatch, {
          name: input.name,
          displayName: input.name,
          email: input.email,
          userType: input.userType,
          studyProgram: input.studyProgram,
          requestedServiceUnit: input.requestedServiceUnit,
          identityType: input.identityType,
          identityNumber: input.identityNumber,
          nim: input.nim,
          whatsapp: input.whatsapp,
          requestedRole: input.requestedRole,
          role: 'user', // Tidak pernah otomatis jadi staff sebelum disetujui Admin
          hash: hashPassword(input.password),
          status: ACCOUNT_STATUS.PENDING_APPROVAL,
          active: false,
          reviewReason: null,
          reviewedBy: null,
          reviewedAt: null,
          resubmitCount: count + 1,
          privacyConsentAt: now,
          honestyPledgeAt: now,
          proofAttachment: input.proofAttachment,
        })
        for (const adm of activeAdmins()) {
          pushAccountNotice(adm, 'admin_registration_queue', `Pengajuan ulang pendaftaran dari ${rejectedMatch.name} menunggu verifikasi.`, '/admin/pengguna?pendaftaran=' + encodeURIComponent(rejectedMatch.id))
        }
        pushAccountNotice(rejectedMatch, 'account_security', 'Pengajuan ulang pendaftaran Anda berhasil dikirim dan menunggu pemeriksaan Admin.', '/profil')
        return {
          ...session(rejectedMatch),
          message: 'Pengajuan ulang berhasil dikirim. Akun sedang menunggu verifikasi identitas oleh Admin.',
        }
      }

      if (byIdentity || byEmail) {
        const matched = byIdentity || byEmail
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
        check(false, 'Nomor identitas atau email sudah terdaftar. Percobaan ini dicatat untuk tinjauan Admin.', 409)
      }

      const id = randomUUID()
      const u = {
        id,
        name: input.name,
        displayName: input.name,
        email: input.email,
        userType: input.userType,
        studyProgram: input.studyProgram,
        requestedServiceUnit: input.requestedServiceUnit,
        nim: input.nim,
        identityType: input.identityType,
        identityNumber: input.identityNumber,
        whatsapp: input.whatsapp,
        requestedRole: input.requestedRole,
        role: 'user', // Kewenangan Petugas baru diberikan setelah persetujuan Admin
        status: ACCOUNT_STATUS.PENDING_APPROVAL,
        active: false,
        resubmitCount: 0,
        privacyConsentAt: now,
        honestyPledgeAt: now,
        proofAttachment: input.proofAttachment,
        hash: hashPassword(input.password),
        createdAt: now,
      }
      accounts.set(id, u)
      if (byWhatsapp) {
        state.duplicateSignals.unshift({
          id: state.duplicateSignals.length + 1,
          matchedAccountId: byWhatsapp.id,
          attemptedName: input.name,
          identityType: input.identityType,
          identityNumber: input.identityNumber,
          whatsapp: input.whatsapp,
          signalType: 'whatsapp_shared',
          clientIp: ip,
          createdAt: now,
        })
      }
      for (const adm of activeAdmins()) {
        pushAccountNotice(adm, 'admin_registration_queue', `Pendaftaran baru dari ${u.name} (${u.userType}) menunggu verifikasi identitas.`, '/admin/pengguna?pendaftaran=' + encodeURIComponent(u.id))
      }
      pushAccountNotice(u, 'account_security', 'Pendaftaran berhasil dikirim dan sedang menunggu verifikasi identitas oleh Admin.', '/profil')
      recordAudit(u, 'account_registered', 'account', u.id, `Pendaftaran ${u.userType}`, 'success')
      return {
        ...session(u),
        message: 'Pendaftaran berhasil. Akun Anda sedang menunggu verifikasi identitas oleh Admin.',
      }
    }

    // LOGIN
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
      check(false, 'Email/identitas atau kata sandi tidak sesuai.', 401)
    }

    state.loginAttempts.delete(attemptKey)
    if (verified.needsMigration) {
      account.hash = hashPassword(password)
    }
    return session(account)
  }

  function verifyOtp() {
    check(false, 'Verifikasi OTP WhatsApp sudah dinonaktifkan. Pendaftaran diverifikasi langsung oleh Admin melalui website.', 410)
  }

  function resendOtp() {
    check(false, 'Pengiriman OTP WhatsApp sudah dinonaktifkan. Pantau status verifikasi di halaman profil/status akun Anda.', 410)
  }

  // Pemulihan kata sandi berbasis pemeriksaan Admin (tanpa OTP WhatsApp, tanpa enumerasi akun)
  function forgotPassword(b, ctx = {}) {
    const rawLogin = field(b.login, 'email atau nomor identitas', 120)
    const note = b.note ? field(b.note, 'keterangan tambahan', 400) : ''
    const { account } = findAccountByLogin(rawLogin)
    const genericMsg = 'Permintaan pemulihan kata sandi telah diterima. Jika data sesuai dengan akun terdaftar, Admin akan memverifikasi identitas Anda dan menerbitkan kode pengaturan ulang sekali pakai.'

    if (account && account.role !== 'admin' && accountStatus(account) !== ACCOUNT_STATUS.SUSPENDED) {
      const req = {
        id: randomUUID(),
        accountId: account.id,
        accountName: account.name,
        identityNumber: account.identityNumber || account.nim || '',
        email: account.email,
        note,
        status: 'PENDING',
        tokenHash: null,
        tokenExpiresAt: null,
        consumedAt: null,
        reviewReason: '',
        reviewedBy: null,
        clientIp: ctx.ip || '127.0.0.1',
        createdAt: Date.now(),
      }
      state.recoveryRequests.unshift(req)
      for (const adm of activeAdmins()) {
        pushAccountNotice(adm, 'account_security', `Permintaan pemulihan kata sandi dari ${account.name} menunggu verifikasi Admin.`, '/admin/pengguna?pemulihan=' + encodeURIComponent(req.id))
      }
      recordAudit(null, 'recovery_requested', 'account', account.id, note || 'Permintaan lupa sandi', 'success')
    }
    return { message: genericMsg }
  }

  function reviewRecoveryRequest(u, reqId, b = {}) {
    allow(u?.role === 'admin' && isAccountActive(u))
    const req = state.recoveryRequests.find(r => r.id === reqId)
    check(req && req.status === 'PENDING', 'Permintaan pemulihan tidak ditemukan atau sudah diproses.', 404)
    const decision = field(b.decision, 'keputusan', 20).toLowerCase()
    check(['approve', 'reject'].includes(decision), 'Keputusan harus approve atau reject.', 400)
    const reason = field(b.reason, 'alasan keputusan', 500)
    finishAdminNotice('pemulihan', req.id)
    req.reviewReason = reason
    req.reviewedBy = u.id
    req.reviewedAt = Date.now()

    const target = accounts.get(req.accountId)
    if (decision === 'reject') {
      req.status = 'REJECTED'
      if (target) pushAccountNotice(target, 'account_security', `Permintaan pemulihan kata sandi ditolak Admin: ${reason}`, '/profil')
      recordAudit(u, 'recovery_rejected', 'account', req.accountId, reason, 'success')
      return { id: req.id, status: req.status }
    }

    const plainToken = 'FB-' + randomBytes(6).toString('hex').toUpperCase()
    req.status = 'APPROVED'
    req.tokenHash = hashRecoveryToken(plainToken)
    req.tokenExpiresAt = Date.now() + RECOVERY_TOKEN_TTL_MS
    if (target) {
      pushAccountNotice(target, 'account_security', 'Permintaan pemulihan kata sandi disetujui Admin. Gunakan kode reset sekali pakai yang diberikan melalui kanal resmi kampus.', '/masuk')
    }
    recordAudit(u, 'recovery_approved', 'account', req.accountId, reason, 'success')
    return {
      id: req.id,
      status: req.status,
      recoveryToken: plainToken, // Dikembalikan sekali saja untuk diserahkan via kanal terverifikasi
      expiresAt: req.tokenExpiresAt,
    }
  }

  function resetPassword(b = {}) {
    const token = field(b.token || b.code, 'kode pemulihan', 64).trim()
    const newPassword = field(b.newPassword, 'kata sandi baru', 128)
    check(newPassword.length >= 8, 'Kata sandi baru minimal 8 karakter.', 400)
    const expectedHash = hashRecoveryToken(token)
    const req = state.recoveryRequests.find(r => r.status === 'APPROVED' && r.tokenHash === expectedHash)
    check(req && !req.consumedAt, 'Kode pemulihan tidak valid atau sudah digunakan.', 400)
    check(Date.now() <= req.tokenExpiresAt, 'Kode pemulihan sudah kedaluwarsa (melebihi 30 menit). Ajukan ulang ke Admin.', 400)

    const target = accounts.get(req.accountId)
    check(target && accountStatus(target) !== ACCOUNT_STATUS.SUSPENDED, 'Akun tidak tersedia untuk pemulihan.', 404)
    target.hash = hashPassword(newPassword)
    req.consumedAt = Date.now()
    req.status = 'COMPLETED'
    revokeAllSessions(target.id)
    pushAccountNotice(target, 'account_security', 'Kata sandi Anda berhasil diatur ulang melalui pemulihan akun. Seluruh sesi lama telah dicabut.', '/masuk')
    recordAudit(target, 'password_reset_completed', 'account', target.id, 'Pemulihan sandi dengan kode sekali pakai', 'success')
    return { message: 'Kata sandi berhasil diperbarui. Semua sesi lama telah dicabut, silakan masuk kembali.' }
  }

  function resubmitRegistration(u, b = {}) {
    allow(Boolean(u))
    const target = accounts.get(u.id)
    check(target && target.role !== 'admin', 'Akun tidak ditemukan.', 404)
    const st = accountStatus(target)
    check([ACCOUNT_STATUS.NEEDS_REVISION, ACCOUNT_STATUS.REJECTED].includes(st), 'Akun tidak berada pada tahap perbaikan data.', 409)

    const name = b.name ? field(b.name, 'nama lengkap', 80) : target.name
    const identity = b.identityNumber
      ? normalizeIdentity(b.identityType || target.identityType || 'NIM', b.identityNumber)
      : { identityType: target.identityType || 'NIM', identityNumber: target.identityNumber || target.nim }
    const whatsapp = b.whatsapp ? normalizeWhatsApp(b.whatsapp) : target.whatsapp
    const email = b.email ? field(b.email, 'email', 120).toLowerCase() : target.email
    check(/^\S+@\S+\.\S+$/.test(email), 'Format email tidak valid.', 400)

    const others = [...accounts.values()].filter(a => a.id !== target.id)
    check(!others.some(a => (a.identityNumber || a.nim)?.toLowerCase() === identity.identityNumber.toLowerCase()), 'Nomor identitas sudah digunakan akun lain.', 409)
    check(!others.some(a => a.email === email), 'Email sudah digunakan akun lain.', 409)

    target.name = name
    target.displayName = name
    target.identityType = identity.identityType
    target.identityNumber = identity.identityNumber
    if (identity.identityType === 'NIM') target.nim = identity.identityNumber
    target.whatsapp = whatsapp
    target.email = email
    if (b.studyProgram !== undefined) target.studyProgram = b.studyProgram ? field(b.studyProgram, 'program studi', 80) : null
    if (b.proofAttachment) target.proofAttachment = image(b.proofAttachment) || target.proofAttachment
    target.status = ACCOUNT_STATUS.PENDING_APPROVAL
    target.active = false
    target.reviewReason = ''
    target.resubmitCount = (target.resubmitCount || 0) + 1

    for (const adm of activeAdmins()) {
      pushAccountNotice(adm, 'admin_registration_queue', `${target.name} mengirim perbaikan data pendaftaran untuk diverifikasi ulang.`, '/admin/pengguna?pendaftaran=' + encodeURIComponent(target.id))
    }
    recordAudit(target, 'registration_resubmitted', 'account', target.id, 'Perbaikan data pendaftaran', 'success')
    return { user: selfUser(target), message: 'Perbaikan data berhasil dikirim dan menunggu pemeriksaan Admin.' }
  }

  function updateSafeProfile(u, b = {}) {
    allow(Boolean(u))
    const target = accounts.get(u.id)
    check(target, 'Akun tidak ditemukan.', 404)
    // Tolak keras upaya mengubah field terlarang lewat endpoint profil biasa
    const forbidden = ['role', 'requestedRole', 'status', 'active', 'serviceUnitId', 'restricted', 'identityNumber', 'identityType', 'email', 'whatsapp', 'name']
    for (const key of forbidden) {
      check(b[key] === undefined, `Field "${key}" tidak dapat diubah langsung melalui pengaturan profil biasa.`, 403)
    }
    if (b.displayName !== undefined) {
      target.displayName = field(b.displayName, 'nama tampilan', 60)
    }
    if (b.avatar !== undefined) {
      target.avatar = b.avatar ? image(b.avatar) : null
    }
    return { user: selfUser(target), message: 'Profil tampilan berhasil diperbarui.' }
  }

  function changePassword(u, b = {}, currentToken = null) {
    allow(Boolean(u))
    const target = accounts.get(u.id)
    check(target, 'Akun tidak ditemukan.', 404)
    const currentPassword = field(b.currentPassword, 'kata sandi saat ini', 128)
    const newPassword = field(b.newPassword, 'kata sandi baru', 128)
    check(newPassword.length >= 8, 'Kata sandi baru minimal 8 karakter.', 400)
    if (b.confirmPassword !== undefined) {
      check(b.confirmPassword === newPassword, 'Konfirmasi kata sandi baru tidak cocok.', 400)
    }
    const verified = verifyPassword(currentPassword, target.id, target.hash)
    check(verified.valid, 'Kata sandi saat ini tidak sesuai.', 401)
    target.hash = hashPassword(newPassword)
    if (b.logoutOtherSessions) {
      revokeAllSessions(target.id, currentToken)
    }
    pushAccountNotice(target, 'account_security', 'Kata sandi akun Anda berhasil diubah.', '/profil')
    recordAudit(target, 'password_changed', 'account', target.id, 'Perubahan kata sandi oleh pemilik akun', 'success')
    return { message: 'Kata sandi berhasil diperbarui.' }
  }

  function submitDataChangeRequest(u, b = {}) {
    allow(isAccountActive(u) && u.role !== 'admin')
    const target = accounts.get(u.id)
    check(target, 'Akun tidak ditemukan.', 404)
    const allowedFields = ['name', 'identityNumber', 'studyProgram', 'whatsapp', 'email']
    const fieldName = field(b.fieldName, 'jenis data', 32)
    check(allowedFields.includes(fieldName), 'Jenis data tersebut tidak dapat diajukan lewat permintaan perubahan data.', 400)
    const rawNewValue = field(b.newValue, 'nilai baru', 120)
    const reason = field(b.reason, 'alasan perubahan data', 500)

    let normalizedVal = rawNewValue
    if (fieldName === 'whatsapp') normalizedVal = normalizeWhatsApp(rawNewValue)
    if (fieldName === 'email') {
      normalizedVal = rawNewValue.toLowerCase()
      check(/^\S+@\S+\.\S+$/.test(normalizedVal), 'Format email tidak valid.', 400)
    }
    if (fieldName === 'identityNumber') {
      normalizedVal = normalizeIdentity(target.identityType || 'NIM', rawNewValue).identityNumber
    }

    const req = {
      id: randomUUID(),
      accountId: target.id,
      accountName: target.name,
      fieldName,
      oldValue: fieldName === 'whatsapp' ? maskWhatsApp(target.whatsapp) : (target[fieldName] || ''),
      newValue: normalizedVal,
      reason,
      status: 'PENDING',
      reviewReason: '',
      reviewedBy: null,
      createdAt: Date.now(),
    }
    state.dataChangeRequests.unshift(req)
    for (const adm of activeAdmins()) {
      pushAccountNotice(adm, 'admin_registration_queue', `${target.name} mengajukan perubahan data (${fieldName}) untuk diperiksa Admin.`, '/admin/pengguna?perubahan=' + encodeURIComponent(req.id))
    }
    recordAudit(target, 'data_change_requested', 'account', target.id, `${fieldName}: ${reason}`, 'success')
    return { id: req.id, status: req.status, message: 'Permintaan perubahan data dikirim ke Admin. Data lama tetap berlaku selama pemeriksaan.' }
  }

  function reviewDataChangeRequest(u, reqId, b = {}) {
    allow(u?.role === 'admin' && isAccountActive(u))
    const req = state.dataChangeRequests.find(r => r.id === reqId)
    check(req && req.status === 'PENDING', 'Permintaan perubahan data tidak ditemukan atau sudah diproses.', 404)
    const decision = field(b.decision, 'keputusan', 20).toLowerCase()
    check(['approve', 'reject'].includes(decision), 'Keputusan harus approve atau reject.', 400)
    const reason = field(b.reason, 'alasan keputusan', 500)
    const target = accounts.get(req.accountId)
    check(target, 'Akun terkait tidak ditemukan.', 404)

    if (decision === 'approve') {
      const others = [...accounts.values()].filter(a => a.id !== target.id)
      if (req.fieldName === 'email') {
        check(!others.some(a => a.email === req.newValue), 'Email baru sudah digunakan akun lain.', 409)
      }
      if (req.fieldName === 'identityNumber') {
        check(!others.some(a => (a.identityNumber || a.nim)?.toLowerCase() === req.newValue.toLowerCase()), 'Nomor identitas baru sudah digunakan akun lain.', 409)
        if (target.identityType === 'NIM') target.nim = req.newValue
      }
      target[req.fieldName] = req.newValue
      if (req.fieldName === 'name') target.displayName = req.newValue
      req.status = 'APPROVED'
      pushAccountNotice(target, 'account_approved', `Permintaan perubahan data (${req.fieldName}) disetujui Admin.`, '/profil')
      recordAudit(u, 'data_change_approved', 'account', target.id, reason, 'success')
    } else {
      req.status = 'REJECTED'
      pushAccountNotice(target, 'account_rejected', `Permintaan perubahan data (${req.fieldName}) ditolak Admin: ${reason}`, '/profil')
      recordAudit(u, 'data_change_rejected', 'account', target.id, reason, 'success')
    }
    req.reviewReason = reason
    req.reviewedBy = u.id
    req.reviewedAt = Date.now()
    finishAdminNotice('perubahan', req.id)
    return { id: req.id, status: req.status }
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

    target.identityType = identity.identityType
    target.identityNumber = identity.identityNumber
    if (identity.identityType === 'NIM') target.nim = identity.identityNumber
    target.whatsapp = whatsapp
    return { user: selfUser(target) }
  }

  function requestWhatsappChange(u, b) {
    return submitDataChangeRequest(u, { fieldName: 'whatsapp', newValue: b.newWhatsapp, reason: b.reason || 'Permintaan perubahan nomor telepon/WhatsApp' })
  }

  function verifyWhatsappChange() {
    check(false, 'Perubahan nomor telepon kini diproses melalui persetujuan Admin tanpa OTP WhatsApp.', 410)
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
      pushAccountNotice(adm, 'account_security', `Laporan sengketa identitas (${identityType} ${identityNumber}) dari ${reporterName}.`, '/admin')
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
    const decision = field(b.decision, 'keputusan', 24).toLowerCase()
    check(['approve', 'request_revision', 'reject', 'suspend'].includes(decision), 'Keputusan harus approve, request_revision, reject, atau suspend.', 400)
    const reason = field(b.reason, 'alasan keputusan', 500)
    const current = accountStatus(target)

    if (decision === 'approve') {
      check([ACCOUNT_STATUS.PENDING_APPROVAL, ACCOUNT_STATUS.PENDING_OTP, ACCOUNT_STATUS.NEEDS_REVISION, ACCOUNT_STATUS.SUSPENDED, ACCOUNT_STATUS.REJECTED].includes(current), 'Akun sudah aktif.', 409)
      target.status = ACCOUNT_STATUS.ACTIVE
      target.active = true
      if (target.requestedRole && ['user', 'staff'].includes(target.requestedRole)) {
        target.role = target.requestedRole
      }
      if (target.role === 'staff' && b.serviceUnitId) {
        target.serviceUnitId = String(b.serviceUnitId)
      }
    } else if (decision === 'request_revision') {
      check([ACCOUNT_STATUS.PENDING_APPROVAL, ACCOUNT_STATUS.PENDING_OTP].includes(current), 'Hanya pendaftaran menunggu verifikasi yang dapat diminta perbaikan.', 409)
      target.status = ACCOUNT_STATUS.NEEDS_REVISION
      target.active = false
    } else if (decision === 'reject') {
      check([ACCOUNT_STATUS.PENDING_APPROVAL, ACCOUNT_STATUS.PENDING_OTP, ACCOUNT_STATUS.NEEDS_REVISION].includes(current), 'Hanya pendaftaran yang menunggu verifikasi yang dapat ditolak.', 409)
      target.status = ACCOUNT_STATUS.REJECTED
      target.active = false
    } else {
      check(current === ACCOUNT_STATUS.ACTIVE, 'Hanya akun aktif yang dapat ditangguhkan.', 409)
      target.status = ACCOUNT_STATUS.SUSPENDED
      target.active = false
      revokeAllSessions(target.id)
    }

    finishAdminNotice('pendaftaran', target.id)
    target.reviewReason = reason
    target.reviewedBy = u.id
    target.reviewedAt = Date.now()
    if (decision === 'approve' || decision === 'reject') {
      target.proofAttachment = null
    }
    if (decision === 'approve') {
      pushAccountNotice(target, 'account_approved', `Pendaftaran akun Anda telah disetujui Admin.${target.role === 'staff' ? ' Kewenangan Petugas aktif.' : ''}`, '/profil')
    } else if (decision === 'request_revision') {
      pushAccountNotice(target, 'account_security', `Admin meminta perbaikan data pendaftaran: ${reason}`, '/profil')
    } else if (decision === 'reject') {
      pushAccountNotice(target, 'account_rejected', `Pendaftaran akun Anda ditolak Admin: ${reason}`, '/profil')
    } else {
      pushAccountNotice(target, 'account_security', `Akun Anda ditangguhkan oleh Admin: ${reason}`, '/masuk')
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
      const inAppEnabled = tpl.mandatory ? true : Boolean(item.inAppEnabled)
      state.notificationPrefs.set(`${u.id}:${item.eventType}`, { waEnabled: false, inAppEnabled })
    }
    return { ok: true }
  }

  function markNotificationsRead(u, b = {}) {
    allow(Boolean(u))
    const nid = b?.notificationId ?? null
    for (const n of state.notices) {
      if (n.id === u.id && (nid == null || n.noticeId === nid)) n.read = true
    }
  }

  return {
    auth,
    verifyOtp,
    resendOtp,
    forgotPassword,
    reviewRecoveryRequest,
    resetPassword,
    resubmitRegistration,
    updateSafeProfile,
    changePassword,
    submitDataChangeRequest,
    reviewDataChangeRequest,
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
    logoutAll: u => { allow(Boolean(u)); revokeAllSessions(u.id) },
  }
}
