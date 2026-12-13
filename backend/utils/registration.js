import { createHmac, scryptSync, timingSafeEqual } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { check, field } from './validation.js'
import { image } from '../schema/report.js'

export const ACCOUNT_STATUS = {
  PENDING_OTP: 'PENDING_OTP',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  NEEDS_REVISION: 'NEEDS_REVISION',
  ACTIVE: 'ACTIVE',
  REJECTED: 'REJECTED',
  SUSPENDED: 'SUSPENDED',
}

export const USER_TYPES = [
  { id: 'mahasiswa', label: 'Mahasiswa', defaultIdentity: 'NIM', role: 'user' },
  { id: 'dosen', label: 'Dosen', defaultIdentity: 'NIP', role: 'user' },
  { id: 'tendik', label: 'Tenaga Kependidikan', defaultIdentity: 'NIP', role: 'user' },
  { id: 'petugas', label: 'Petugas Layanan Fakultas', defaultIdentity: 'ID_PETUGAS', role: 'staff' },
]

export const STUDY_PROGRAMS = [
  'S1 Ilmu Komputer',
  'S1 Teknologi Informasi',
  'S2 Teknik Informatika',
  'S2 Sains Data dan Kecerdasan Buatan',
  'S3 Ilmu Komputer',
]

export const RECOVERY_TOKEN_TTL_MS = 30 * 60_000

export const IDENTITY_TYPES = [
  { id: 'NIM', label: 'NIM (Mahasiswa)' },
  { id: 'NIP', label: 'NIP (Dosen / Tendik)' },
  { id: 'NIDN', label: 'NIDN (Dosen)' },
  { id: 'ID_PETUGAS', label: 'ID Petugas Kampus' },
]

export const REQUESTABLE_ROLES = [
  { id: 'user', label: 'Pengguna kampus (Mahasiswa / Dosen / Tendik)' },
  { id: 'staff', label: 'Petugas layanan (Satpam / Kebersihan)' },
]

export const OTP_PURPOSE_REGISTRATION = 'registration'
export const OTP_PURPOSE_PASSWORD_RESET = 'password_reset'
export const OTP_PURPOSE_WA_CHANGE = 'wa_change'
export const OTP_TTL_MS = 5 * 60_000
export const OTP_RESEND_COOLDOWN_MS = 60_000
export const OTP_HOURLY_LIMIT = 3
export const OTP_MAX_ATTEMPTS = 5
export const MAX_RESUBMITS = 2

export const SESSION_TTL_MS = (Number(process.env.SESSION_TTL_HOURS) || 24) * 3_600_000
export const LOGIN_MAX_ATTEMPTS = 5
export const LOGIN_LOCK_MS = 15 * 60_000
const BCRYPT_ROUNDS = process.env.NODE_ENV === 'test' ? 4 : 10

export function hashPassword(password) {
  return Buffer.from(bcrypt.hashSync(password, BCRYPT_ROUNDS), 'utf8')
}

export function isBcryptHash(buf) {
  if (!buf) return false
  const text = Buffer.from(buf).toString('utf8')
  return text.length === 60 && /^\$2[aby]\$\d{2}\$/.test(text)
}

export function verifyPassword(password, accountId, storedHash) {
  if (!storedHash || !accountId) return { valid: false, needsMigration: false }
  const buf = Buffer.from(storedHash)
  if (isBcryptHash(buf)) {
    return { valid: bcrypt.compareSync(password, buf.toString('utf8')), needsMigration: false }
  }
  const actual = scryptSync(password, accountId, 32)
  const valid = buf.length === actual.length && timingSafeEqual(buf, actual)
  return { valid, needsMigration: valid }
}

export function maskWhatsApp(wa) {
  if (!wa || typeof wa !== 'string') return null
  const clean = wa.replace(/\D/g, '')
  if (clean.length < 8) return '+****'
  return '+' + clean.slice(0, 5) + '****' + clean.slice(-4)
}

export function needsProfileCompletion(account) {
  if (!account || !isAccountActive(account)) return false
  if (account.role !== 'user') return false
  return !((account.identityNumber || account.nim) && account.whatsapp)
}

export function isRegistrationProofEnabled() {
  return process.env.ENABLE_REGISTRATION_PROOF === 'true'
}

export function accountStatus(account) {
  if (!account) return null
  if (account.status) return account.status
  return account.active ? ACCOUNT_STATUS.ACTIVE : ACCOUNT_STATUS.PENDING_APPROVAL
}

export function isAccountActive(account) {
  return accountStatus(account) === ACCOUNT_STATUS.ACTIVE
}

export function statusBlockedMessage(status) {
  if (status === ACCOUNT_STATUS.PENDING_OTP) return 'Akun sedang menunggu verifikasi identitas oleh Admin.'
  if (status === ACCOUNT_STATUS.PENDING_APPROVAL) return 'Akun sedang menunggu verifikasi identitas oleh Admin.'
  if (status === ACCOUNT_STATUS.NEEDS_REVISION) return 'Pendaftaran membutuhkan perbaikan data sesuai catatan Admin.'
  if (status === ACCOUNT_STATUS.REJECTED) return 'Pendaftaran akun ditolak. Lihat catatan Admin untuk pengajuan ulang.'
  if (status === ACCOUNT_STATUS.SUSPENDED) return 'Akun ditangguhkan oleh Admin. Hubungi administrasi fakultas.'
  return 'Akun belum aktif.'
}

export function normalizeWhatsApp(raw) {
  const input = field(raw, 'nomor WhatsApp', 32)
  const cleaned = input.replace(/[\s\-().]/g, '')
  let normalized = cleaned
  if (normalized.startsWith('+62')) normalized = '62' + normalized.slice(3)
  else if (normalized.startsWith('0')) normalized = '62' + normalized.slice(1)
  check(/^628\d{8,12}$/.test(normalized), 'Nomor WhatsApp tidak valid. Gunakan format 08xx, 628xx, atau +628xx.', 400)
  return normalized
}

export function tryNormalizeWhatsApp(raw) {
  if (typeof raw !== 'string') return null
  const cleaned = raw.trim().replace(/[\s\-().]/g, '')
  let normalized = cleaned
  if (normalized.startsWith('+62')) normalized = '62' + normalized.slice(3)
  else if (normalized.startsWith('0')) normalized = '62' + normalized.slice(1)
  return /^628\d{8,12}$/.test(normalized) ? normalized : null
}

export function normalizeIdentity(identityType, identityNumber) {
  const type = field(identityType, 'jenis identitas', 20).toUpperCase()
  check(IDENTITY_TYPES.some(item => item.id === type), 'Jenis identitas tidak valid.', 400)
  const raw = field(identityNumber, 'nomor identitas', 40).replace(/\s+/g, '')
  const cleaned = raw.toUpperCase()
  check(/^[A-Z0-9._-]{3,32}$/.test(cleaned), `Nomor ${type} harus 3–32 karakter huruf/angka.`, 400)
  return { identityType: type, identityNumber: cleaned }
}

export function parseRegistrationInput(b) {
  const name = field(b.name, 'nama lengkap', 80)
  const rawUserType = b.userType ? field(b.userType, 'jenis pengguna', 24).toLowerCase() : null
  const matchedUserType = rawUserType ? USER_TYPES.find(t => t.id === rawUserType) : null
  if (rawUserType) check(matchedUserType, 'Jenis pengguna tidak valid.', 400)

  const requestedRole = field(b.requestedRole || matchedUserType?.role || 'user', 'peran diminta', 20).toLowerCase()
  check(REQUESTABLE_ROLES.some(r => r.id === requestedRole), 'Peran yang diminta tidak tersedia. Akun admin tidak dapat dibuat melalui registrasi publik.', 400)
  const userType = matchedUserType?.id || (requestedRole === 'staff' ? 'petugas' : 'mahasiswa')

  const defaultIdType = matchedUserType?.defaultIdentity || (b.nim ? 'NIM' : requestedRole === 'staff' ? 'ID_PETUGAS' : 'NIM')
  const { identityType, identityNumber } = normalizeIdentity(b.identityType || defaultIdType, b.identityNumber ?? b.nim)
  const whatsapp = normalizeWhatsApp(b.whatsapp)
  const password = field(b.password, 'kata sandi', 128)
  check(password.length >= 8, 'Kata sandi minimal 8 karakter.', 400)
  if (b.passwordConfirm !== undefined && b.passwordConfirm !== '') {
    check(b.passwordConfirm === password, 'Konfirmasi kata sandi tidak cocok.', 400)
  }

  const studyProgram = userType === 'mahasiswa' && b.studyProgram ? field(b.studyProgram, 'program studi', 80) : null
  const requestedServiceUnit = userType === 'petugas' && b.requestedServiceUnit ? field(b.requestedServiceUnit, 'unit layanan diajukan', 80) : null

  const email = b.email
    ? field(b.email, 'email', 120).toLowerCase()
    : `${identityType.toLowerCase()}-${identityNumber.toLowerCase()}@akun.findback.local`
  check(/^\S+@\S+\.\S+$/.test(email), 'Format email tidak valid.', 400)

  const truthy = v => v === true || v === 'true' || v === 'on' || v === '1'
  check(truthy(b.privacyConsent), 'Anda wajib menyetujui kebijakan privasi.', 400)
  check(truthy(b.termsConsent) || truthy(b.honestyPledge), 'Anda wajib menyetujui ketentuan penggunaan dan pernyataan kejujuran data.', 400)

  let proofAttachment = null
  if (b.proofAttachment) {
    proofAttachment = image(b.proofAttachment) || null
  }

  return {
    name,
    userType,
    studyProgram,
    requestedServiceUnit,
    identityType,
    identityNumber,
    nim: identityType === 'NIM' ? identityNumber : null,
    whatsapp,
    email,
    requestedRole,
    password,
    proofAttachment,
  }
}

export function hashRecoveryToken(token) {
  return createHmac('sha256', otpSecret()).update(`recovery:${token}`).digest('hex')
}

function otpSecret() {
  if (process.env.OTP_SECRET) return process.env.OTP_SECRET
  if (process.env.DATABASE_URL) {
    return createHmac('sha256', 'findback-otp-key-derivation').update(process.env.DATABASE_URL).digest('hex')
  }
  return 'findback-dev-otp-secret-change-in-production'
}

export function hmacOtp({ purpose, whatsapp, code }) {
  return createHmac('sha256', otpSecret())
    .update(`${purpose}:${whatsapp}:${code}`)
    .digest()
}

export function verifyOtpCode({ expectedHmac, purpose, whatsapp, code }) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) return false
  const expected = Buffer.from(expectedHmac)
  const actual = hmacOtp({ purpose, whatsapp, code: code.trim() })
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export async function deliverWhatsAppOtp({ whatsapp, code, purpose, onOtpSent }) {
  if (typeof onOtpSent === 'function') {
    onOtpSent({ whatsapp, code, purpose })
  }
  const webhookUrl = process.env.WA_WEBHOOK_URL
  if (webhookUrl) {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.WA_WEBHOOK_TOKEN ? { Authorization: `Bearer ${process.env.WA_WEBHOOK_TOKEN}` } : {}),
      },
      body: JSON.stringify({
        to: whatsapp,
        purpose,
        message: `Kode OTP FindBack Fasilkom-TI Anda: ${code}. Berlaku 5 menit. Jangan bagikan kode ini kepada siapa pun.`,
      }),
    }).catch(err => {
      console.error('[OTP WA] Gagal mengirim ke webhook:', err.message)
    })
  } else if (process.env.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    console.log(`[OTP WA] Tujuan=${purpose} Nomor=${whatsapp} Kode=${code} (berlaku 5 menit)`)
  }
}
