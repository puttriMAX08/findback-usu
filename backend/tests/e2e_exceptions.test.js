import { scryptSync } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../services/store.js'

const credentials = id => ({ login: id + '@findback.test', password: 'Kampus-' + id + '-26' })

function createFixture() {
  const baseAccounts = [
    { id: 'ari', name: 'Ari', role: 'user', nim: '241401001', whatsapp: '6281111111111' },
    { id: 'nia', name: 'Nia', role: 'user', nim: '241401002', whatsapp: '6282222222222' },
    { id: 'bima', name: 'Bima', role: 'user', nim: '241401003', whatsapp: '6283333333333' },
    { id: 'satpam', name: 'Satpam Fasilkom-TI', role: 'staff', whatsapp: '6284444444444' },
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
    { id: 1, type: 'temuan', name: 'Dompet kulit hitam', cat: 'Dompet', color: 'Hitam', loc: 'Pendopo', date: '2026-11-28', desc: 'Ditemukan di pendopo.', author: 'ari', custodian: 'ari', serviceUnitId: null, target: null, deposit: null, secret: 'Tiket biru', returned: false, log: [] },
    { id: 2, type: 'hilang', name: 'Payung lipat biru', cat: 'Payung', color: 'Biru', loc: 'Kelas 106', date: '2026-11-26', desc: 'Stiker di gagang.', author: 'nia', custodian: null, target: null, deposit: null, secret: '', returned: false, log: [] },
  ].map(i => ({ ...i, complaints: [], lastActivity: Date.now(), claims: [], arbitration: false, archived: false }))
  const state = { accounts, sessions: new Map(), notices: [], notifiedMatches: new Set(), submissions: new Map(), directChats: [], items, sequence: 2 }
  const db = createStore(state)
  const login = id => db.user(db.auth('login', credentials(id)).token)
  return { db, state, login }
}

test('E2E-01: Persaingan klaim, keputusan sementara, keberatan, penahanan serah terima, dan keputusan final', () => {
  const { db, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')
  const bima = login('bima')
  const admin = login('admin')

  db.act(nia, 1, 'claim', { evidence: 'Dompet hitam isi tiket biru' })
  db.act(bima, 1, 'claim', { evidence: 'Dompet hitam biasa' })

  const itemAfterCompete = db.snapshot(admin).items.find(i => i.id === 1)
  assert.equal(itemAfterCompete.arbitration, true)
  assert.equal(itemAfterCompete.tracking.reportStatus.code, 'mediation')

  // Penemu tidak boleh memutus sepihak saat mediasi
  const cNia = itemAfterCompete.claims.find(c => c.evidence.includes('tiket biru'))
  const cBima = itemAfterCompete.claims.find(c => c.evidence.includes('biasa'))
  assert.throws(() => db.act(ari, 1, 'approve', { claim: cNia.id, reason: 'Sepihak', version: cNia.version }), { status: 403 })

  // Admin tolak Bima dan setujui Nia -> masuk masa keberatan
  db.act(admin, 1, 'reject', { claim: cBima.id, reason: 'Bukti tidak spesifik', version: cBima.version })
  const cNiaV2 = db.snapshot(admin).items.find(i => i.id === 1).claims.find(c => c.id === cNia.id)
  db.act(admin, 1, 'approve', { claim: cNia.id, reason: 'Bukti tiket biru cocok', version: cNiaV2.version })

  // Selama masa keberatan, Nia tidak boleh langsung accept
  assert.throws(() => db.act(nia, 1, 'accept', { claim: cNia.id }), { status: 409 })

  // Bima mengajukan keberatan -> persetujuan Nia dibekukan
  db.act(bima, 1, 'appeal', { claim: cBima.id, reason: 'Saya punya bukti foto tambahan' })
  const afterAppeal = db.snapshot(admin).items.find(i => i.id === 1)
  assert.equal(afterAppeal.tracking.reportStatus.code, 'dispute')
  assert.throws(() => db.act(nia, 1, 'accept', { claim: cNia.id }), { status: 409 })

  // Admin selesaikan keberatan (tolak Bima, setujui Nia)
  const cBima2 = afterAppeal.claims.find(c => c.id === cBima.id)
  const cNia2 = afterAppeal.claims.find(c => c.id === cNia.id)
  db.act(admin, 1, 'reject', { claim: cBima2.id, reason: 'Bukti tambahan tidak sesuai ciri', version: cBima2.version })
  db.act(admin, 1, 'approve', { claim: cNia2.id, reason: 'Keputusan dipertahankan berdasarkan ciri khusus', version: cNia2.version })
})

test('E2E-02: Penemu tidak merespons -> pengingat 24/48j dan eskalasi 72j ke Admin tanpa auto-approve', () => {
  const { db, state, login } = createFixture()
  const nia = login('nia')
  const admin = login('admin')

  db.act(nia, 1, 'claim', { evidence: 'Tiket parkir biru' })
  // Simulasikan 73 jam berlalu tanpa respons penemu
  state.items[0].claims[0].waitSince = Date.now() - (73 * 3_600_000)

  const snapAdmin = db.snapshot(admin)
  const item1 = snapAdmin.items.find(i => i.id === 1)
  // Trigger sweep via snapshot/act check
  db.act(nia, 2, 'still-lost')
  const afterSweep = db.snapshot(admin).items.find(i => i.id === 1)
  assert.equal(afterSweep.arbitration, true, 'Harus dieskalasi ke Admin setelah 72 jam')
  assert.equal(afterSweep.claims[0].state, 'Menunggu', 'Klaim TIDAK boleh otomatis disetujui')
})

test('E2E-03 & CST-02: Penitipan saat klaim aktif, penolakan penitipan, dan perpindahan kewenangan ke petugas', () => {
  const { db, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')
  const staff = login('satpam')

  db.act(nia, 1, 'claim', { evidence: 'Dompet hitam isi tiket biru' })

  // Penemu ajukan penitipan -> petugas menolak (CST-02) -> tanggung jawab tetap pada penemu
  db.act(ari, 1, 'deposit', { to: staff.id })
  db.act(staff, 1, 'reject-deposit', { reason: 'Barang fisik tidak sesuai foto laporan' })
  assert.equal(db.snapshot(ari).items.find(i => i.id === 1).tracking.custody.code, 'with_finder')

  // Penemu ajukan ulang dan petugas menerima -> kewenangan berpindah
  db.act(ari, 1, 'deposit', { to: staff.id })
  const code = db.snapshot(ari).items.find(i => i.id === 1).deposit
  db.act(staff, 1, 'receive', { code })

  const itemStaff = db.snapshot(staff).items.find(i => i.id === 1)
  assert.equal(itemStaff.tracking.custody.code, 'with_staff')
  const claim = itemStaff.claims[0]

  // Penemu (Ari) tidak boleh lagi menyetujui klaim setelah penitipan
  assert.throws(() => db.act(ari, 1, 'approve', { claim: claim.id, reason: 'Coba setujui', version: claim.version }), { status: 403 })
  // Petugas berwenang menyetujui klaim
  db.act(staff, 1, 'approve', { claim: claim.id, reason: 'Diverifikasi petugas', version: claim.version })
  assert.equal(db.snapshot(nia).items.find(i => i.id === 1).claims[0].state, 'Disetujui')
})

test('E2E-04 & HND-05: Sengketa setelah kode terbit membatalkan kode lama, dan kode kedaluwarsa ditolak lalu diperbarui', () => {
  const { db, state, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')
  const admin = login('admin')

  db.act(nia, 1, 'claim', { evidence: 'Tiket biru' })
  const c = db.snapshot(ari).items.find(i => i.id === 1).claims[0]
  db.act(ari, 1, 'approve', { claim: c.id, reason: 'Cocok', version: c.version })
  db.act(nia, 1, 'accept', { claim: c.id })
  const oldCode = db.snapshot(nia).items.find(i => i.id === 1).claims[0].code
  assert.ok(oldCode)

  // Admin menahan serah terima -> kode lama dibatalkan, handover ditolak
  db.act(admin, 1, 'hold-handover', { reason: 'Ada dugaan sengketa kepemilikan' })
  assert.throws(() => db.act(ari, 1, 'handover', { claim: c.id, code: oldCode }), { status: 409 })

  // Admin mencabut penahanan -> kode lama TETAP tidak berlaku, harus accept ulang untuk kode baru
  db.act(admin, 1, 'release-handover', { reason: 'Sengketa selesai, pemilik sah tetap Nia' })
  assert.throws(() => db.act(ari, 1, 'handover', { claim: c.id, code: oldCode }), { status: 409 })

  // Terbitkan kode baru -> simulasikan kedaluwarsa (HND-05) -> ditolak -> renew -> berhasil handover
  db.act(nia, 1, 'accept', { claim: c.id })
  const expiredCode = db.snapshot(nia).items.find(i => i.id === 1).claims[0].code
  state.items[0].claims[0].pickup.expiresAt = Date.now() - 1000
  assert.throws(() => db.act(ari, 1, 'handover', { claim: c.id, code: expiredCode }), { status: 409 })

  db.act(nia, 1, 'renew', { claim: c.id })
  const freshCode = db.snapshot(nia).items.find(i => i.id === 1).claims[0].code
  db.act(ari, 1, 'handover', { claim: c.id, code: freshCode })
  assert.equal(db.snapshot(nia).items.find(i => i.id === 1).returned, true)
})

test('E2E-05 & E2E-06: Konfirmasi satu pihak belum selesai, dan pengaduan pasca-pengembalian tidak buka klaim biasa', () => {
  const { db, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')
  const bima = login('bima')
  const admin = login('admin')

  db.act(nia, 1, 'claim', { evidence: 'Tiket biru' })
  const c = db.snapshot(ari).items.find(i => i.id === 1).claims[0]
  db.act(ari, 1, 'approve', { claim: c.id, reason: 'Cocok', version: c.version })

  // Hanya pemilik yang accept -> status 'awaiting_confirm', belum returned
  db.act(nia, 1, 'accept', { claim: c.id })
  const mid = db.snapshot(nia).items.find(i => i.id === 1)
  assert.equal(mid.returned, false)
  assert.equal(mid.tracking.reportStatus.code, 'awaiting_confirm')

  // Selesaikan konfirmasi pihak kedua
  const code = mid.claims[0].code
  db.act(ari, 1, 'handover', { claim: c.id, code })

  // E2E-06: Bima mencoba klaim biasa setelah dikembalikan -> ditolak; pengaduan diterima tanpa menghapus riwayat kembali
  assert.throws(() => db.act(bima, 1, 'claim', { evidence: 'Itu dompet saya' }), { status: 409 })
  db.act(bima, 1, 'complain', { category: 'salah_pengembalian', text: 'Barang tersebut milik saya, ada bukti foto' })
  const afterComplaint = db.snapshot(admin).items.find(i => i.id === 1)
  assert.equal(afterComplaint.returned, true, 'Status pernah dikembalikan tidak boleh dihapus')
  assert.equal(afterComplaint.complaints.length, 1)
})

test('E2E-07, E2E-08, E2E-09, E2E-10 & cancel-claim: privasi chat, arsip aman, persetujuan tunggal, batal klaim', () => {
  const { db, state, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')
  const bima = login('bima')
  const admin = login('admin')

  // E2E-09: Persetujuan klaim ganda tidak mungkin terjadi (harus tolak pesaing dulu)
  db.act(nia, 1, 'claim', { evidence: 'Bukti Nia' })
  db.act(bima, 1, 'claim', { evidence: 'Bukti Bima' })
  const [cNia, cBima] = db.snapshot(admin).items.find(i => i.id === 1).claims
  assert.throws(() => db.act(admin, 1, 'approve', { claim: cNia.id, reason: 'Coba langsung', version: cNia.version }), { status: 409 })

  // Pengaju membatalkan klaim sendiri (cancel-claim)
  db.act(bima, 1, 'cancel-claim', { claim: cBima.id, reason: 'Ternyata bukan milik saya' })
  assert.equal(db.snapshot(bima).items.find(i => i.id === 1).claims[0].claimStatus.code, 'cancelled')

  // E2E-08: Laporan kehilangan tidak aktif > 30 hari diarsipkan tanpa dianggap ditemukan; barang temuan tidak auto-returned
  state.items[1].lastActivity = Date.now() - (31 * 86_400_000)
  state.items[0].lastActivity = Date.now() - (31 * 86_400_000)
  db.act(ari, 1, 'message', { claim: cNia.id, text: 'Trigger sweep' })
  const lostAfter = db.snapshot(nia).items.find(i => i.id === 2)
  assert.equal(lostAfter.inactive, true)
  assert.equal(lostAfter.returned, false, 'Pengarsipan laporan hilang tidak boleh menandainya sebagai ditemukan')
  const foundAfter = db.snapshot(admin).items.find(i => i.id === 1)
  assert.equal(foundAfter.returned, false, 'Barang temuan lama tidak boleh otomatis dikembalikan')

  // E2E-07 & E2E-10: Persistensi state saat store dihidupkan ulang dengan state yang sama
  const restarted = createStore(state)
  const adminAfterRestart = restarted.snapshot(admin)
  assert.equal(adminAfterRestart.items.find(i => i.id === 1).claims[0].messages.length, 0, 'Admin tetap tidak bisa membaca chat privat tanpa CBAC grant setelah restart')
  assert.equal(restarted.snapshot(nia).items.find(i => i.id === 2).inactive, true, 'Status arsip bertahan setelah restart')
})

test('Petugas: pencatatan langsung, shift satu unit, isolasi antar-unit, anti konflik kepentingan, dan insiden inventaris', () => {
  const baseAccounts = [
    { id: 'nia', name: 'Nia', role: 'user', nim: '241401002', whatsapp: '6282222222222', serviceUnitId: null },
    { id: 'satpam', name: 'Satpam Pagi', role: 'staff', whatsapp: '6284444444444', serviceUnitId: 'satpam' },
    { id: 'satpam2', name: 'Satpam Siang', role: 'staff', whatsapp: '6284444444445', serviceUnitId: 'satpam' },
    { id: 'kebersihan', name: 'Petugas Kebersihan', role: 'staff', whatsapp: '6285555555555', serviceUnitId: 'kebersihan' },
    { id: 'admin', name: 'Admin kampus', role: 'admin', whatsapp: '6286666666666', serviceUnitId: null },
  ]
  const accounts = new Map(baseAccounts.map(u => [u.id, {
    ...u,
    email: u.id + '@findback.test',
    hash: scryptSync('Kampus-' + u.id + '-26', u.id, 32),
    status: 'ACTIVE',
    active: true,
  }]))
  const state = { accounts, sessions: new Map(), notices: [], notifiedMatches: new Set(), submissions: new Map(), directChats: [], items: [], sequence: 0 }
  const db = createStore(state)
  const login = id => db.user(db.auth('login', credentials(id)).token)

  const nia = login('nia')
  const satpamPagi = login('satpam')
  const satpamSiang = login('satpam2')
  const kebersihan = login('kebersihan')
  const admin = login('admin')

  // 1. Petugas langsung mencatat barang temuan tanpa kode penitipan fiktif
  const created = db.create(satpamPagi, {
    type: 'temuan', name: 'Flashdisk 32GB', cat: 'Elektronik', color: 'Hitam',
    loc: 'Lab 2', date: '2026-11-28', desc: 'Ditemukan di meja lab.', secret: 'Ada tali merah',
  })
  assert.equal(created.code, null, 'Pencatatan langsung petugas tidak boleh membuat kode penitipan fiktif')

  // 2. Petugas unit lain (kebersihan) ditolak mengakses/memperbarui inventaris unit satpam
  assert.throws(() => db.act(kebersihan, created.id, 'storage', { location: 'Gudang lain' }), { status: 403 })
  assert.throws(() => db.act(kebersihan, created.id, 'staff-physical-check', { outcome: 'available' }), { status: 403 })

  // 3. Petugas shift siang pada unit layanan SAMA (satpam2) dapat memperbarui lokasi & cek fisik
  db.act(satpamSiang, created.id, 'storage', { location: 'Loker B1 Pos Satpam' })
  db.act(satpamSiang, created.id, 'staff-physical-check', { outcome: 'available', note: 'Dicek shift siang' })
  assert.equal(db.snapshot(satpamSiang).items.find(i => i.id === created.id).storage, 'Loker B1 Pos Satpam')

  // 4. Nia mengajukan klaim -> satpamSiang (shift berbeda, unit sama) dapat memverifikasi
  db.act(nia, created.id, 'claim', { evidence: 'Ada tali merah dan folder Tugas Etika' })
  const claimNia = db.snapshot(satpamSiang).items.find(i => i.id === created.id).claims[0]
  assert.ok(claimNia, 'Petugas shift satu unit harus melihat berkas klaim')

  // 5. Insiden barang hilang -> otomatis menahan serah terima & melapor Admin
  db.act(satpamSiang, created.id, 'staff-physical-check', { outcome: 'missing', note: 'Tidak ditemukan saat cek rak B1' })
  const afterIncident = db.snapshot(admin).items.find(i => i.id === created.id)
  assert.equal(afterIncident.handoverHeld, true)
  assert.equal(afterIncident.physicalCheckRequired, true)
  assert.ok(db.snapshot(admin).notices.some(n => n.text.includes('Insiden penyimpanan')))

  // 6. Konflik kepentingan: petugas membuat klaim pribadi pada barang unitnya sendiri -> dilarang menyetujui klaimnya sendiri
  const created2 = db.create(satpamPagi, {
    type: 'temuan', name: 'Kacamata hitam', cat: 'Lainnya', color: 'Hitam',
    loc: 'Pendopo', date: '2026-11-28', desc: 'Kacamata di bangku.', secret: 'Goresan kanan',
  })
  db.act(satpamSiang, created2.id, 'claim', { evidence: 'Kacamata pribadi saya dengan goresan kanan' })
  const selfClaim = db.snapshot(satpamPagi).items.find(i => i.id === created2.id).claims[0]
  assert.throws(
    () => db.act(satpamSiang, created2.id, 'approve', { claim: selfClaim.id, reason: 'Setujui sendiri', version: selfClaim.version }),
    { status: 403 },
  )
})
