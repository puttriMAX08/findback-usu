import { scryptSync } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../services/store.js'

const credentials = id => ({ login: id + '@findback.test', password: 'Kampus-' + id + '-26' })

function createFixture() {
  const baseAccounts = [
    { id: 'ari', name: 'Ari', role: 'user', nim: '241401001', whatsapp: '6281111111111' },
    { id: 'satpam', name: 'Satpam Fasilkom-TI', role: 'staff', whatsapp: '6284444444444', serviceUnitId: 'satpam' },
    { id: 'admin', name: 'Admin kampus', role: 'admin', whatsapp: '6286666666666' },
  ]
  const accounts = new Map(baseAccounts.map(u => [u.id, {
    ...u,
    email: u.id + '@findback.test',
    hash: scryptSync('Kampus-' + u.id + '-26', u.id, 32),
    status: 'ACTIVE',
    active: true,
  }]))
  const items = [
    { id: 1, type: 'temuan', name: 'Dompet kulit hitam', cat: 'Dompet', color: 'Hitam', loc: 'Pendopo', date: '2026-11-28', desc: 'Di pendopo.', author: 'ari', custodian: 'ari', serviceUnitId: null, target: null, deposit: null, secret: 'Tiket biru', returned: false, log: [] },
  ].map(i => ({ ...i, complaints: [], lastActivity: Date.now(), claims: [], arbitration: false, archived: false }))
  const state = { accounts, sessions: new Map(), notices: [], notifiedMatches: new Set(), submissions: new Map(), directChats: [], items, sequence: 1 }
  const db = createStore(state)
  const login = id => db.user(db.auth('login', credentials(id)).token)
  return { db, state, login }
}

test('Registrasi non-WA, verifikasi Admin, perbaikan data, pembatasan akun belum aktif, dan larangan role Admin', () => {
  const { db, state, login } = createFixture()
  const admin = login('admin')

  // 1. Registrasi role admin lewat API harus ditolak
  assert.throws(() => db.auth('register', {
    name: 'Penyusup', userType: 'mahasiswa', requestedRole: 'admin', identityType: 'NIM', identityNumber: '241409999',
    whatsapp: '081299990001', email: 'penyusup@usu.ac.id', password: 'Password123', privacyConsent: true, termsConsent: true,
  }), { status: 400 })

  // 2. Registrasi Mahasiswa tanpa OTP WhatsApp -> langsung PENDING_APPROVAL + sesi terbatas + 0 WA outbox
  const regMhs = db.auth('register', {
    name: 'Siti Rahma', userType: 'mahasiswa', studyProgram: 'S1 Ilmu Komputer', identityType: 'NIM', identityNumber: '241401088',
    whatsapp: '0812-3456-7890', email: 'siti@usu.ac.id', password: 'Password123', passwordConfirm: 'Password123',
    privacyConsent: true, termsConsent: true,
  })
  assert.equal(regMhs.status, 'PENDING_APPROVAL')
  assert.equal(state.waOutbox.length, 0, 'Tidak boleh ada pesan WhatsApp yang dikirim saat registrasi')
  assert.throws(() => db.verifyOtp({ whatsapp: '081234567890', code: '123456' }), { status: 410 })

  // 3. Akun belum terverifikasi bisa membaca notifikasi pendaftarannya, tapi ditolak membuat laporan / klaim / chat
  const siti = db.user(regMhs.token)
  assert.ok(db.snapshot(siti).notices.length >= 1)
  db.markNotificationsRead(siti)
  assert.throws(() => db.create(siti, { type: 'hilang', name: 'Payung', cat: 'Payung', color: 'Biru', loc: 'Lab', date: '2026-11-28', desc: 'Hilang' }), { status: 403 })
  assert.throws(() => db.act(siti, 1, 'claim', { evidence: 'Milik saya' }), { status: 403 })

  // 4. Admin meminta perbaikan -> NEEDS_REVISION -> pendaftar perbaiki & kirim ulang -> Admin setujui
  db.reviewRegistration(admin, siti.id, { decision: 'request_revision', reason: 'Lampirkan nama lengkap sesuai KTM' })
  assert.equal(db.snapshot(siti).user.status, 'NEEDS_REVISION')
  db.resubmitRegistration(siti, { name: 'Siti Rahmawati' })
  assert.equal(db.snapshot(siti).user.status, 'PENDING_APPROVAL')
  db.reviewRegistration(admin, siti.id, { decision: 'approve', reason: 'Identitas mahasiswa terverifikasi' })
  assert.equal(db.snapshot(siti).user.status, 'ACTIVE')

  // 5. Registrasi Petugas -> belum dapat kewenangan sebelum disetujui + ditetapkan unit layanan
  const regStaff = db.auth('register', {
    name: 'Budi Satpam', userType: 'petugas', requestedServiceUnit: 'Pos Satpam', identityType: 'ID_PETUGAS', identityNumber: 'PTG-09',
    whatsapp: '+6281377778888', email: 'budi.staff@usu.ac.id', password: 'Password123', privacyConsent: true, termsConsent: true,
  })
  const budi = db.user(regStaff.token)
  assert.equal(budi.role, 'user', 'Petugas belum disetujui tidak boleh langsung memperoleh role staff')
  db.reviewRegistration(admin, budi.id, { decision: 'approve', reason: 'SK petugas terverifikasi', serviceUnitId: 'satpam' })
  assert.equal(db.user(regStaff.token).role, 'staff')
  assert.equal(db.user(regStaff.token).serviceUnitId, 'satpam')
})

test('Profil aman, permintaan perubahan data via Admin, ubah kata sandi, dan pemulihan akun non-WA', () => {
  const { db, state, login } = createFixture()
  const ariSession = db.auth('login', credentials('ari'))
  const ari = db.user(ariSession.token)
  const admin = login('admin')

  // 1. Update profil aman -> boleh ubah displayName, dilarang ubah role/identityNumber/status
  db.updateSafeProfile(ari, { displayName: 'Ari Pratama' })
  assert.equal(db.snapshot(ari).user.displayName, 'Ari Pratama')
  assert.throws(() => db.updateSafeProfile(ari, { role: 'admin' }), { status: 403 })
  assert.throws(() => db.updateSafeProfile(ari, { identityNumber: '999999999' }), { status: 403 })

  // 2. Permintaan perubahan data -> data lama tetap berlaku selama PENDING, berubah hanya setelah Admin approve
  const req = db.submitDataChangeRequest(ari, { fieldName: 'email', newValue: 'ari.baru@usu.ac.id', reason: 'Ganti ke email kampus resmi' })
  assert.equal(db.snapshot(ari).user.email, 'ari@findback.test', 'Email lama harus tetap berlaku selama pemeriksaan')
  db.reviewDataChangeRequest(admin, req.id, { decision: 'approve', reason: 'Email kampus terkonfirmasi' })
  assert.equal(db.snapshot(ari).user.email, 'ari.baru@usu.ac.id')

  // 3. Ubah kata sandi -> gagal jika sandi lama salah, berhasil jika benar
  assert.throws(() => db.changePassword(ari, { currentPassword: 'SalahPassword', newPassword: 'PasswordBaru123' }), { status: 401 })
  db.changePassword(ari, { currentPassword: 'Kampus-ari-26', newPassword: 'PasswordBaru123', confirmPassword: 'PasswordBaru123' })

  // 4. Pemulihan akun berbasis Admin (tanpa WA, respons generik anti-enumerasi, token sekali pakai)
  const ghostRes = db.forgotPassword({ login: 'tidakada@usu.ac.id' })
  const realRes = db.forgotPassword({ login: 'ari.baru@usu.ac.id', note: 'Lupa sandi' })
  assert.equal(ghostRes.message, realRes.message, 'Respons lupa sandi tidak boleh membocorkan keberadaan akun')

  const pendingRec = db.snapshot(admin).adminData.recoveryRequests.find(r => r.status === 'PENDING')
  assert.ok(pendingRec)
  const approvedRec = db.reviewRecoveryRequest(admin, pendingRec.id, { decision: 'approve', reason: 'Verifikasi KTM langsung di pos' })
  assert.ok(approvedRec.recoveryToken)
  // Token tidak boleh muncul di audit log
  assert.ok(!JSON.stringify(state.auditLogs).includes(approvedRec.recoveryToken))

  // Reset password memakai token sekali pakai -> sesi lama dicabut & token tidak bisa dipakai ulang
  db.resetPassword({ token: approvedRec.recoveryToken, newPassword: 'SandiPulih2026!' })
  assert.equal(db.user(ariSession.token), undefined, 'Sesi lama harus dicabut setelah pemulihan kata sandi')
  assert.throws(() => db.resetPassword({ token: approvedRec.recoveryToken, newPassword: 'SandiLain2026!' }), { status: 400 })
  // Pastikan 0 pesan WA terkirim sepanjang seluruh alur
  assert.equal(state.waOutbox.length, 0)
})
