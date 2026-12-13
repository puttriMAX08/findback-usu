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
  const state = {
    accounts,
    sessions: new Map(),
    notices: [],
    notifiedMatches: new Set(),
    dismissedMatches: new Set(),
    submissions: new Map(),
    directChats: [],
    items: [],
    sequence: 0,
  }
  const db = createStore(state)
  const login = id => db.user(db.auth('login', credentials(id)).token)
  return { db, state, login }
}

const today = new Date().toISOString().slice(0, 10)

test('Skenario 1, 2, 3, 15: Ditemukan mandiri, dibatalkan, & diarsipkan -> tanpa pengaduan pengembalian, progress adaptif, & backend menolak complain', () => {
  const { db, state, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')

  // 1. Laporan kehilangan ditemukan secara mandiri
  const lostSelf = db.create(ari, { type: 'hilang', name: 'Jaket hijau', cat: 'Jaket & Almamater', color: 'Hijau', loc: 'Pendopo', date: today, desc: 'Jaket hijau ukuran L' })
  db.act(ari, lostSelf.id, 'found-elsewhere')
  const viewSelf = db.snapshot(ari).items.find(i => i.id === lostSelf.id)
  assert.equal(viewSelf.resolution.method, 'self_found')
  assert.equal(viewSelf.resolution.hasReturnTransaction, false)
  assert.equal(viewSelf.canComplain, false)
  assert.equal(viewSelf.capabilities.canSubmitReturnComplaint, false)
  assert.equal(viewSelf.capabilities.canPerformHandover, false)
  assert.equal(viewSelf.capabilities.canSubmitClaim, false)
  assert.deepEqual(viewSelf.tracking.progress.steps.map(s => s.label), ['Dilaporkan', 'Pencarian', 'Ditemukan Mandiri'])
  // Backend wajib menolak panggilan API complain secara langsung
  assert.throws(() => db.act(ari, lostSelf.id, 'complain', { text: 'Mencoba aduan pada barang ditemukan mandiri' }), { status: 409 })
  assert.throws(() => db.act(nia, lostSelf.id, 'complain', { text: 'Orang lain mencoba aduan' }), { status: 409 })

  // 2. Laporan kehilangan dibatalkan oleh pelapor tanpa menemukan barang
  const lostCancel = db.create(ari, { type: 'hilang', name: 'Topi hitam', cat: 'Lainnya', color: 'Hitam', loc: 'Kantin', date: today, desc: 'Topi hitam polos' })
  db.act(ari, lostCancel.id, 'cancel-report')
  const viewCancel = db.snapshot(ari).items.find(i => i.id === lostCancel.id)
  assert.equal(viewCancel.resolution.method, 'cancelled')
  assert.equal(viewCancel.returned, false)
  assert.equal(viewCancel.canComplain, false)
  assert.deepEqual(viewCancel.tracking.progress.steps.map(s => s.label), ['Dilaporkan', 'Pencarian', 'Dibatalkan'])
  assert.throws(() => db.act(ari, lostCancel.id, 'complain', { text: 'Aduan laporan dibatalkan' }), { status: 404 })

  // 3. Laporan kehilangan diarsipkan karena tidak aktif -> bukan ditemukan, tanpa pengaduan
  const lostInactive = db.create(ari, { type: 'hilang', name: 'Buku catatan', cat: 'Buku', color: 'Biru', loc: 'Kelas 101', date: today, desc: 'Buku catatan kuliah' })
  state.items.find(i => i.id === lostInactive.id).inactive = true
  const viewInactive = db.snapshot(ari).items.find(i => i.id === lostInactive.id)
  assert.equal(viewInactive.resolution.method, 'archived_inactive')
  assert.equal(viewInactive.returned, false)
  assert.equal(viewInactive.canComplain, false)
  assert.deepEqual(viewInactive.tracking.progress.steps.map(s => s.label), ['Dilaporkan', 'Pencarian', 'Diarsipkan'])
  assert.throws(() => db.act(ari, lostInactive.id, 'complain', { text: 'Aduan laporan diarsipkan' }), { status: 409 })
})

test('Skenario 4, 5, 6, 7: Rekomendasi, klaim aktif, klaim ditolak, & klaim dibatalkan -> progress adaptif & tanpa pengaduan pengembalian', () => {
  const { db, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')
  const bima = login('bima')

  const lost = db.create(ari, { type: 'hilang', name: 'Payung lipat merah', cat: 'Payung', color: 'Merah', loc: 'Pendopo', date: today, desc: 'Payung lipat merah' })
  const found = db.create(nia, { type: 'temuan', name: 'Payung lipat merah', cat: 'Payung', color: 'Merah', loc: 'Pendopo', date: today, desc: 'Payung merah di pendopo', secret: 'Gagang retak' })

  // 4. Rekomendasi kecocokan tidak menandai laporan hilang ditemukan & pengunjung tidak bisa klaim laporan hilang
  const lostRec = db.snapshot(nia).items.find(i => i.id === lost.id)
  assert.equal(lostRec.returned, false)
  assert.equal(lostRec.capabilities.canSubmitClaim, false)
  assert.equal(lostRec.capabilities.canEditReport, false)

  // 5. Klaim aktif mengaitkan laporan kehilangan -> canCloseAsSelfFound false
  db.act(ari, found.id, 'claim', { evidence: 'Salah tebak ciri', linkedLostId: lost.id })
  const lostActiveClaim = db.snapshot(ari).items.find(i => i.id === lost.id)
  assert.equal(lostActiveClaim.capabilities.canCloseAsSelfFound, false)

  // 6. Klaim ditolak -> progress 3 tahap (Pengajuan -> Verifikasi -> Ditolak), tanpa tombol handover & tanpa pengaduan pengembalian
  const cAri = db.snapshot(nia).items.find(i => i.id === found.id).claims[0]
  db.act(nia, found.id, 'reject', { claim: cAri.id, reason: 'Ciri gagang tidak cocok', version: cAri.version })
  const foundAfterReject = db.snapshot(ari).items.find(i => i.id === found.id)
  assert.equal(foundAfterReject.capabilities.canPerformHandover, false)
  assert.equal(foundAfterReject.canComplain, false)
  assert.deepEqual(foundAfterReject.claims[0].claimSteps.map(s => s.label), ['Pengajuan', 'Verifikasi', 'Ditolak'])
  assert.throws(() => db.act(ari, found.id, 'complain', { text: 'Barang belum dikembalikan' }), { status: 409 })

  // 7. Klaim dibatalkan -> progress 2 tahap (Pengajuan -> Dibatalkan), tanpa handover & tanpa pengaduan pengembalian
  db.act(bima, found.id, 'claim', { evidence: 'Bima mencoba klaim' })
  const cBima = db.snapshot(bima).items.find(i => i.id === found.id).claims[0]
  db.act(bima, found.id, 'cancel-claim', { claim: cBima.id })
  const foundAfterCancel = db.snapshot(bima).items.find(i => i.id === found.id)
  assert.equal(foundAfterCancel.capabilities.canPerformHandover, false)
  assert.equal(foundAfterCancel.canComplain, false)
  assert.deepEqual(foundAfterCancel.claims[0].claimSteps.map(s => s.label), ['Pengajuan', 'Dibatalkan'])
})

test('Skenario 8, 9, 10, 11, 12, 13, 14: Persetujuan sementara vs final, sengketa, penitipan, pengembalian FindBack, & pengaduan pengembalian sah', () => {
  const { db, state, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')
  const bima = login('bima')
  const satpam = login('satpam')
  const admin = login('admin')

  const lost = db.create(ari, { type: 'hilang', name: 'Dompet kulit coklat', cat: 'Dompet', color: 'Coklat', loc: 'Lab 2', date: today, desc: 'Dompet coklat' })
  const found = db.create(nia, { type: 'temuan', name: 'Dompet kulit coklat', cat: 'Dompet', color: 'Coklat', loc: 'Lab 2', date: today, desc: 'Dompet coklat di lab', secret: 'Kartu pustaka' })

  // 14. Penitipan saat ada klaim aktif -> penemu tidak lagi punya kewenangan review
  db.act(ari, found.id, 'claim', { evidence: 'Isi kartu pustaka', linkedLostId: lost.id })
  db.act(bima, found.id, 'claim', { evidence: 'Dompet coklat biasa' })
  db.act(nia, found.id, 'deposit', { to: 'satpam' })
  const depCode = db.snapshot(nia).items.find(i => i.id === found.id).deposit
  db.act(satpam, found.id, 'receive', { code: depCode })
  assert.equal(db.snapshot(nia).items.find(i => i.id === found.id).capabilities.canReviewClaim, false)

  // 8. Disetujui sementara (masa keberatan) -> canPerformHandover harus FALSE
  const adminItem = db.snapshot(admin).items.find(i => i.id === found.id)
  const cBima = adminItem.claims.find(c => !c.linkedLostId)
  const cAri = adminItem.claims.find(c => c.linkedLostId === lost.id)
  db.act(admin, found.id, 'reject', { claim: cBima.id, reason: 'Kurang spesifik', version: cBima.version })
  const cAriV2 = db.snapshot(admin).items.find(i => i.id === found.id).claims.find(c => c.id === cAri.id)
  db.act(admin, found.id, 'approve', { claim: cAri.id, reason: 'Kartu pustaka cocok', version: cAriV2.version })

  const duringAppeal = db.snapshot(ari).items.find(i => i.id === found.id)
  assert.equal(duringAppeal.capabilities.canPerformHandover, false, 'Tidak boleh handover saat masa keberatan')

  // 13. Sengketa (handoverHeld) -> canPerformHandover tetap FALSE
  db.act(admin, found.id, 'hold-handover', { reason: 'Pemeriksaan tambahan' })
  assert.equal(db.snapshot(ari).items.find(i => i.id === found.id).capabilities.canPerformHandover, false)
  db.act(admin, found.id, 'release-handover', { reason: 'Pemeriksaan selesai' })

  // 9. Disetujui final (masa keberatan selesai) -> canPerformHandover TRUE
  state.items.find(i => i.id === found.id).claims.find(c => c.id === cAri.id).waitUntil = Date.now() - 1000
  const finalApproved = db.snapshot(ari).items.find(i => i.id === found.id)
  assert.equal(finalApproved.capabilities.canPerformHandover, true)

  // 10. Menunggu konfirmasi serah terima
  db.act(ari, found.id, 'accept', { claim: cAri.id })
  const awaitingView = db.snapshot(ari).items.find(i => i.id === found.id)
  assert.equal(awaitingView.tracking.reportStatus.code, 'awaiting_confirm')
  const pickupCode = awaitingView.claims.find(c => c.id === cAri.id).code
  assert.ok(pickupCode)

  // 11. Berhasil dikembalikan melalui FindBack -> kedua laporan selesai dengan metode findback_return
  db.act(satpam, found.id, 'handover', { claim: cAri.id, code: pickupCode })
  const doneFound = db.snapshot(bima).items.find(i => i.id === found.id)
  const doneLost = db.snapshot(ari).items.find(i => i.id === lost.id)
  assert.equal(doneFound.resolution.method, 'findback_return')
  assert.equal(doneFound.capabilities.canSubmitClaim, false)
  assert.equal(doneLost.resolution.method, 'findback_return')
  assert.deepEqual(doneLost.tracking.progress.steps.map(s => s.label), ['Dilaporkan', 'Pencarian', 'Verifikasi', 'Pengambilan', 'Selesai'])
  assert.deepEqual(doneFound.tracking.progress.steps.map(s => s.label), ['Dilaporkan', 'Tersedia', 'Verifikasi', 'Serah Terima', 'Dikembalikan'])

  // 12. Pengaduan kesalahan pengembalian SAH pada barang temuan yang telah dikembalikan
  assert.equal(doneFound.canComplain, true)
  assert.equal(doneFound.capabilities.canSubmitReturnComplaint, true)
  db.act(bima, found.id, 'complain', { category: 'salah_pengembalian', text: 'Ada bukti nota pembelian atas nama saya' })
  assert.equal(db.snapshot(admin).items.find(i => i.id === found.id).complaints.length, 1)
})
