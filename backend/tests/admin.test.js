import http from 'node:http'
import { randomUUID, scryptSync } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../services/store.js'
import { createApi } from '../app.js'

const credentials = id => ({ login: id + '@findback.test', password: 'Kampus-' + id + '-26' })

function createFixture() {
  const baseAccounts = [
    { id: 'ari', name: 'Ari', role: 'user', nim: '241401001', whatsapp: '6281111111111' },
    { id: 'nia', name: 'Nia', role: 'user', nim: '241401002', whatsapp: '6282222222222' },
    { id: 'bima', name: 'Bima', role: 'user', nim: '241401003', whatsapp: '6283333333333' },
    { id: 'satpam', name: 'Satpam Fasilkom-TI', role: 'staff', whatsapp: '6284444444444' },
    { id: 'kebersihan', name: 'Petugas Kebersihan', role: 'staff', whatsapp: '6285555555555' },
    { id: 'admin', name: 'Admin kampus', role: 'admin', whatsapp: '6286666666666' },
  ]
  const accounts = new Map(baseAccounts.map(u => [u.id, {
    ...u,
    email: u.id + '@findback.test',
    hash: scryptSync('Kampus-' + u.id + '-26', u.id, 32),
    status: u.id === 'kebersihan' ? 'PENDING_APPROVAL' : 'ACTIVE',
    active: u.id !== 'kebersihan',
  }]))
  const items = [
    { id: 1, type: 'temuan', name: 'Dompet kulit hitam', cat: 'Dompet', color: 'Hitam', loc: 'Pendopo Fasilkom-TI', date: '2026-11-28', desc: 'Ditemukan di pendopo.', author: 'ari', custodian: 'satpam', serviceUnitId: 'satpam', target: null, deposit: null, secret: 'Ada tiket biru', returned: false, log: [] },
    { id: 2, type: 'hilang', name: 'Dompet cokelat', cat: 'Dompet', color: 'Cokelat', loc: 'Ruang Kelas', date: '2026-11-27', desc: 'Di bangku belakang.', author: 'nia', custodian: null, target: null, deposit: null, secret: '', returned: false, log: [] },
    { id: 3, type: 'temuan', name: 'Kunci motor Honda', cat: 'Kunci', color: 'Hitam', loc: 'Parkiran', date: '2026-11-29', desc: 'Gantungan hitam.', author: 'ari', custodian: 'ari', target: null, deposit: null, secret: 'Huruf A', returned: false, log: [] },
  ].map(i => ({ ...i, complaints: [], lastActivity: Date.now(), claims: [], arbitration: false, archived: false }))
  const state = { accounts, sessions: new Map(), notices: [], notifiedMatches: new Set(), submissions: new Map(), directChats: [], items, sequence: 3 }
  const db = createStore(state)
  const login = id => db.auth('login', credentials(id))
  return { db, state, login }
}

test('Hak akses: user/petugas ditolak dari API admin, admin dilarang klaim/lapor/handover/lihat kode', async () => {
  const { db, login } = createFixture()
  const ari = db.user(login('ari').token)
  const nia = db.user(login('nia').token)
  const staff = db.user(login('satpam').token)
  const admin = db.user(login('admin').token)

  // User & petugas tidak boleh akses aksi admin
  assert.throws(() => db.adminAccountAction(ari, 'nia', { action: 'warn', reason: 'Coba' }), { status: 403 })
  assert.throws(() => db.adminAccountAction(staff, 'nia', { action: 'warn', reason: 'Coba' }), { status: 403 })
  assert.throws(() => db.createFacultyService(staff, { name: 'Pos Baru', storageLocation: 'Lobi' }), { status: 403 })
  assert.throws(() => db.updateSystemSettings(ari, { settings: { appealWindowMinutes: 10 }, reason: 'Ubah' }), { status: 403 })

  // Petugas belum disetujui dapat login terbatas tetapi ditolak melakukan transaksi/operasional
  const pendingStaff = db.user(login('kebersihan').token)
  assert.throws(() => db.create(pendingStaff, { type: 'temuan', name: 'Tes', cat: 'Dompet', color: 'Hitam', loc: 'Lab', date: '2026-11-28', desc: 'Tes' }), { status: 403 })

  // Admin tidak boleh buat laporan atau mengajukan klaim atau konfirmasi serah terima
  assert.throws(() => db.create(admin, { type: 'hilang', name: 'Tes', cat: 'Dompet', color: 'Hitam', loc: 'Lab', date: '2026-11-28' }), { status: 403 })
  assert.throws(() => db.act(admin, 3, 'claim', { evidence: 'Milik admin' }), { status: 403 })

  // Alur klaim normal: Admin tidak pernah melihat kode pengambilan pemilik
  db.act(nia, 3, 'claim', { evidence: 'Ada huruf A' })
  const claimId = db.snapshot(ari).items.find(i => i.id === 3).claims[0].id
  db.act(ari, 3, 'approve', { claim: claimId, version: 0, reason: 'Cocok' })
  db.act(nia, 3, 'accept', { claim: claimId })
  const niaClaim = db.snapshot(nia).items.find(i => i.id === 3).claims[0]
  assert.ok(niaClaim.code)
  assert.throws(() => db.act(admin, 3, 'handover', { claim: claimId, code: niaClaim.code }), { status: 403 })
  // Bahkan jika dipaksa mediasi, kode pengambilan tetap undefined untuk Admin
  const adminItem = db.snapshot(admin).items.find(i => i.id === 3)
  assert.equal(adminItem.claims.every(c => c.code === undefined), true)
})

test('CBAC Privasi Chat: Admin tidak bisa baca/tulis chat privat tanpa izin kasus, lampiran terjaga, akses sementara dicatat & dicabut', async (t) => {
  let now = 10_000_000
  t.mock.method(Date, 'now', () => now)
  const { db, state, login } = createFixture()
  const ari = db.user(login('ari').token)
  const nia = db.user(login('nia').token)
  const bima = db.user(login('bima').token)
  const admin = db.user(login('admin').token)

  // Buat klaim normal (bukan sengketa) + kirim pesan + lampiran PNG minimal
  db.act(nia, 3, 'claim', { evidence: 'Goresan A' })
  const c1 = db.snapshot(nia).items.find(i => i.id === 3).claims[0]
  const jpgBase64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]).toString('base64')
  db.act(nia, 3, 'message', { claim: c1.id, text: 'Pesan rahasia Nia', image: { data: jpgBase64, type: 'image/jpeg' } })
  const msgId = db.snapshot(nia).items.find(i => i.id === 3).claims[0].messages[0].id

  // 1. Kondisi normal tanpa kasus: Admin tidak bisa buka akses chat & tidak bisa akses lampiran
  assert.throws(() => db.grantChatAccess(admin, { reportId: 3, claimId: c1.id, caseType: 'arbitration', reason: 'Mau intip' }), { status: 403 })
  assert.throws(() => db.messageImage(admin, 3, c1.id, msgId), { status: 403 })
  assert.ok(state.auditLogs.some(l => l.action === 'chat_access_denied' && l.outcome === 'denied'))

  // 2. Direct chat pengguna lain dilarang bagi Admin
  db.sendDirectMessage(nia, 'ari', { text: 'Halo Ari', itemId: 3 })
  assert.equal(db.snapshot(admin).directChats.length, 0)
  assert.throws(() => db.sendDirectMessage(admin, 'ari', { text: 'Halo', itemId: 3 }), { status: 403 })

  // 3. Masuk persaingan klaim (arbitration = true) -> Admin TETAP tidak otomatis bisa baca isi chat!
  db.act(bima, 3, 'claim', { evidence: 'Punya saya juga' })
  const adminViewBefore = db.snapshot(admin).items.find(i => i.id === 3).claims.find(c => c.id === c1.id)
  assert.equal(adminViewBefore.chatAccessGranted, false)
  assert.deepEqual(adminViewBefore.messages, [])
  assert.equal(adminViewBefore.messageCount, 1)
  // Admin tidak bisa menulis ke chat asli pengguna (harus pakai mediation-note)
  assert.throws(() => db.act(admin, 3, 'message', { claim: c1.id, text: 'Menyamar' }), { status: 403 })
  assert.ok(state.auditLogs.some(l => l.action === 'chat_write_denied' && l.outcome === 'denied'))

  // 4. Admin mengajukan akses baca sementara berbasis kasus (CBAC) -> notifikasi ke peserta + audit log
  const grant = db.grantChatAccess(admin, { reportId: 3, claimId: c1.id, caseType: 'arbitration', reason: 'Perlu memeriksa konsistensi keterangan pengaju' })
  const adminViewAfter = db.snapshot(admin).items.find(i => i.id === 3).claims.find(c => c.id === c1.id)
  assert.equal(adminViewAfter.chatAccessGranted, true)
  assert.equal(adminViewAfter.chatReadOnly, true)
  assert.equal(adminViewAfter.messages.length, 1)
  assert.equal(adminViewAfter.messages[0].text, 'Pesan rahasia Nia')
  assert.ok(db.messageImage(admin, 3, c1.id, msgId))
  assert.ok(db.snapshot(nia).notices.some(n => n.text.includes('akses baca sementara')))
  assert.ok(state.auditLogs.some(l => l.action === 'chat_access_granted' && l.targetId === c1.id))

  // 5. Admin berkomunikasi lewat ruang mediasi resmi (terpisah dari chat asli)
  db.act(admin, 3, 'mediation-note', { claim: c1.id, text: 'Mohon sebutkan warna gantungan tambahan.' })
  assert.equal(db.snapshot(nia).items.find(i => i.id === 3).claims[0].mediationNotes.length, 1)

  // 6. Setelah masa akses berakhir (120 menit) -> akses otomatis dicabut
  now += 121 * 60_000
  const adminViewExpired = db.snapshot(admin).items.find(i => i.id === 3).claims.find(c => c.id === c1.id)
  assert.equal(adminViewExpired.chatAccessGranted, false)
  assert.deepEqual(adminViewExpired.messages, [])
  assert.throws(() => db.messageImage(admin, 3, c1.id, msgId), { status: 403 })
  assert.ok(grant.id)
})

test('Penahanan serah terima, pembatalan persetujuan, moderasi granular, layanan fakultas, akun dibatasi, dan audit log immutable', async () => {
  const { db, state, login } = createFixture()
  const ari = db.user(login('ari').token)
  const nia = db.user(login('nia').token)
  const admin = db.user(login('admin').token)

  // 1. Moderasi granular: sembunyikan laporan -> hilang dari publik, tetap terlihat bagi pihak terlibat & admin
  db.act(admin, 3, 'moderate-report', { mode: 'hide', category: 'info_sensitif', reason: 'Mengandung plat nomor' })
  assert.equal(db.snapshot(null).items.some(i => i.id === 3), false)
  assert.equal(db.snapshot(ari).items.some(i => i.id === 3), true)
  assert.equal(db.snapshot(admin).items.some(i => i.id === 3), true)

  // Batasi klaim -> klaim baru ditolak
  db.act(admin, 3, 'moderate-report', { mode: 'restrict-claims', category: 'perlu_pemeriksaan', reason: 'Verifikasi awal' })
  assert.throws(() => db.act(nia, 3, 'claim', { evidence: 'Coba akses laporan tersembunyi' }), { status: 404 })
  db.act(admin, 3, 'moderate-report', { mode: 'unhide', reason: 'Informasi sensitif sudah disamarkan' })
  assert.throws(() => db.act(nia, 3, 'claim', { evidence: 'Coba klaim' }), { status: 409 })
  db.act(admin, 3, 'moderate-report', { mode: 'unrestrict-claims', reason: 'Verifikasi selesai' })

  // 2. Penahanan serah terima membatalkan kode aktif dan menolak accept/handover di backend
  db.act(nia, 3, 'claim', { evidence: 'Goresan A' })
  const c = db.snapshot(ari).items.find(i => i.id === 3).claims[0]
  db.act(ari, 3, 'approve', { claim: c.id, version: 0, reason: 'Cocok' })
  db.act(nia, 3, 'accept', { claim: c.id })
  const oldCode = db.snapshot(nia).items.find(i => i.id === 3).claims[0].code
  db.act(admin, 3, 'hold-handover', { reason: 'Indikasi sengketa baru' })
  assert.throws(() => db.act(ari, 3, 'handover', { claim: c.id, code: oldCode }), { status: 409 })
  // Pembatalan persetujuan sebelum serah terima
  db.act(admin, 3, 'revoke-approval', { claim: c.id, reason: 'Perlu pemeriksaan ulang bukti' })
  assert.equal(db.snapshot(admin).items.find(i => i.id === 3).claims[0].state, 'Menunggu')
  db.act(admin, 3, 'release-handover', { reason: 'Penahanan dicabut' })

  // 3. Pembatasan & penangguhan pengguna yang masih menyimpan barang tidak menghapus barang fisik
  db.adminAccountAction(admin, 'nia', { action: 'restrict', reason: 'Spam laporan' })
  assert.throws(() => db.create(db.user(login('nia').token), { type: 'hilang', name: 'Tas', cat: 'Lainnya', color: 'Hitam', loc: 'Lab', date: '2026-11-28' }), { status: 403 })
  const suspendRes = db.adminAccountAction(admin, 'ari', { action: 'suspend', reason: 'Pelanggaran berat' })
  assert.equal(suspendRes.activeCustodyCount, 1)
  assert.equal(db.snapshot(admin).items.find(i => i.id === 3).physicalCheckRequired, true)

  // 4. Layanan fakultas: tidak boleh dihapus jika ada barang aktif; nonaktifkan wajib transfer barang
  const svcBaru = db.createFacultyService(admin, { name: 'Meja Informasi Gedung C', storageLocation: 'Lobi Gedung C', reason: 'Layanan tambahan' })
  assert.throws(() => db.deleteFacultyService(admin, 'satpam', { reason: 'Coba hapus' }), { status: 409 })
  assert.throws(() => db.toggleFacultyService(admin, 'satpam', { active: false, reason: 'Renovasi pos' }), { status: 400 })
  db.toggleFacultyService(admin, 'satpam', { active: false, transferToServiceId: svcBaru.id, reason: 'Renovasi pos satpam' })
  assert.equal(db.snapshot(admin).items.find(i => i.id === 1).serviceUnitId, svcBaru.id)

  // 5. Pengaturan terpusat & Audit log bebas informasi sensitif + tidak bisa dihapus lewat API
  const updated = db.updateSystemSettings(admin, { settings: { appealWindowMinutes: 15, foundPhysicalCheckDays: 21 }, reason: 'Kebijakan semester baru' })
  assert.equal(updated.settings.appealWindowMinutes, 15)
  const serializedAudit = JSON.stringify(state.auditLogs)
  assert.equal(serializedAudit.includes(oldCode), false)
  assert.equal(serializedAudit.includes('Kampus-admin-26'), false)

  // Pastikan endpoint hapus audit log tidak ada (404)
  const socketPath = process.platform === 'win32' ? '\\\\.\\pipe\\findback-audit-' + randomUUID() : join(tmpdir(), 'findback-audit-' + randomUUID() + '.sock')
  const server = createApi(db).listen(socketPath)
  try {
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject) })
    const adminToken = login('admin').token
    const status = await new Promise((resolve, reject) => {
      const req = http.request({ socketPath, path: '/admin/audit-logs/1', method: 'DELETE', headers: { Authorization: 'Bearer ' + adminToken } }, res => {
        res.resume(); res.on('end', () => resolve(res.statusCode))
      })
      req.on('error', reject); req.end()
    })
    assert.equal(status, 404)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})

test('Revisi privat, baca per notifikasi dan publikasi ulang setelah tinjauan admin', () => {
  const { db, login } = createFixture()
  const admin = db.user(login('admin').token)
  const ari = db.user(login('ari').token)
  const nia = db.user(login('nia').token)
  const moderate = (mode, version) => db.act(admin, 3, 'moderate-report', {
    mode, version, category: 'info_sensitif', reason: 'Hapus nomor telepon',
  })
  moderate('hide')
  assert.match(db.snapshot(ari).notices[0].text, /Hapus nomor telepon/)
  const edit = version => db.act(ari, 3, 'edit-report', { version, desc: 'Deskripsi baru ' + version })
  edit(0)
  edit(1)
  assert.ok(!db.snapshot(nia).items.some(i => i.id === 3))
  const revisions = () => db.snapshot(admin).notices.filter(n => n.eventType === 'report_revision')
  assert.equal(revisions().length, 2)
  db.markNotificationsRead(admin, { notificationId: revisions()[0].noticeId })
  assert.deepEqual(revisions().map(n => n.read), [true, false])
  assert.throws(() => moderate('unhide', 1), {status: 409})
  moderate('unhide', 2)
  assert.ok(revisions().every(n => n.read))
  assert.equal(db.snapshot(admin).items.find(i => i.id === 3).moderationCategory, 'layak_tayang')
  assert.equal(db.snapshot(nia).items.find(i => i.id === 3).desc, 'Deskripsi baru 1')
})

test('Notifikasi pendaftaran lama mengikuti hasil tinjauan tanpa menutup permintaan lain', () => {
  const { db, state, login } = createFixture()
  const admin = db.user(login('admin').token)
  const notice = { id: 'admin', eventType: 'admin_registration_queue', internalPath: '/admin/pengguna' }
  state.notices.push(
    { ...notice, text: 'Pendaftaran baru dari Ari menunggu verifikasi admin.' },
    { ...notice, text: 'Pendaftaran baru dari Petugas Kebersihan (staff) menunggu verifikasi identitas.' },
    { ...notice, text: 'Ari mengajukan perubahan data (email) untuk diperiksa Admin.' },
  )
  assert.equal(db.snapshot(admin).unreadNotices, 2)
  db.reviewRegistration(admin, 'kebersihan', { decision: 'approve', reason: 'Identitas benar' })
  const result = db.snapshot(admin)
  assert.deepEqual(result.notices.map(n => n.read), [true, true, false])
  assert.equal(result.unreadNotices, 1)
  db.markNotificationsRead(admin)
  assert.equal(db.snapshot(admin).unreadNotices, 0)
})
