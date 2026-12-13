import { scryptSync } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../services/store.js'
import { matching, matchTier, MATCH_WEIGHTS, MATCH_THRESHOLDS } from '../services/lifecycle.js'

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

test('Algoritma pencocokan: normalisasi sinonim (KTM/HP), tier, dan pengecualian barang tidak tersedia (MTC-28)', () => {
  assert.equal(MATCH_WEIGHTS.cat, 25)
  assert.equal(MATCH_THRESHOLDS.high, 80)
  assert.equal(matchTier(85), 'Kemiripan tinggi')
  assert.equal(matchTier(65), 'Berpotensi cocok')
  assert.equal(matchTier(45), 'Kemiripan rendah')

  const lostKtm = { id: 1, type: 'hilang', name: 'KTM Fasilkom', cat: 'Kartu', color: 'Hijau', loc: 'Lab Pemrograman 2', date: '2026-11-28', desc: 'Kartu mahasiswa atas nama Ari', author: 'ari', returned: false, claims: [] }
  const foundKtm = { id: 2, type: 'temuan', name: 'Kartu Tanda Mahasiswa', cat: 'Kartu', color: 'Hijau', loc: 'Lab Pemrograman 2', date: '2026-11-29', desc: 'Ditemukan di meja lab', author: 'nia', returned: false, claims: [] }
  const res = matching(lostKtm, foundKtm)
  assert.ok(res && res.score >= 80, `Expected high score for KTM synonym, got ${res?.score}`)

  const lostHp = { id: 3, type: 'hilang', name: 'HP Samsung hitam', cat: 'Elektronik', color: 'Hitam', loc: 'Pendopo', date: '2026-11-28', desc: 'Ponsel casing bening', author: 'ari', returned: false, claims: [] }
  const foundHp = { id: 4, type: 'temuan', name: 'Handphone Samsung', cat: 'Elektronik', color: 'Hitam', loc: 'Pendopo', date: '2026-11-28', desc: 'Casing bening', author: 'nia', returned: false, claims: [] }
  const resHp = matching(lostHp, foundHp)
  assert.ok(resHp && resHp.score >= 80, `Expected high score for HP/Handphone synonym, got ${resHp?.score}`)

  // Barang yang perlu pemeriksaan fisik atau klaim dibatasi tidak direkomendasikan
  assert.equal(matching(lostKtm, { ...foundKtm, physicalCheckRequired: true }), null)
  assert.equal(matching(lostKtm, { ...foundKtm, claimsRestricted: true }), null)
  assert.equal(matching(lostKtm, { ...foundKtm, returned: true }), null)
})

test('MTC-01 & MTC-29: Mengabaikan (dismiss) dan memulihkan (restore) rekomendasi tanpa menutup laporan kehilangan', () => {
  const { db, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')

  const lost = db.create(ari, { type: 'hilang', name: 'Dompet kulit hitam', cat: 'Dompet', color: 'Hitam', loc: 'Pendopo', date: today, desc: 'Dompet kulit hitam lipat' })
  const found = db.create(nia, { type: 'temuan', name: 'Dompet kulit hitam', cat: 'Dompet', color: 'Hitam', loc: 'Pendopo', date: today, desc: 'Dompet kulit hitam di pendopo', secret: 'Kartu parkir' })

  let snapAri = db.snapshot(ari)
  assert.equal(snapAri.matches.length, 1)
  assert.equal(snapAri.matches[0].tier, 'Kemiripan tinggi')
  assert.equal(snapAri.dismissedMatches.length, 0)

  // Penemu (bukan pemilik laporan hilang) tidak boleh mengabaikan rekomendasi milik Ari
  assert.throws(() => db.dismissMatch(nia, { lostId: lost.id, foundId: found.id }), { status: 403 })

  // Ari mengabaikan rekomendasi
  db.dismissMatch(ari, { lostId: lost.id, foundId: found.id })
  snapAri = db.snapshot(ari)
  assert.equal(snapAri.matches.length, 0)
  assert.equal(snapAri.dismissedMatches.length, 1)
  // Laporan kehilangan tetap aktif (Dicari)
  assert.equal(snapAri.items.find(i => i.id === lost.id).status, 'Dicari')

  // Ari memulihkan rekomendasi
  db.restoreMatch(ari, { lostId: lost.id, foundId: found.id })
  snapAri = db.snapshot(ari)
  assert.equal(snapAri.matches.length, 1)
  assert.equal(snapAri.dismissedMatches.length, 0)
})

test('E2E-01: Pencocokan dua arah, pengaitan klaim, dan penyelesaian atomik kedua laporan setelah serah terima', () => {
  const { db, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')

  const lost = db.create(ari, { type: 'hilang', name: 'Payung lipat biru', cat: 'Payung', color: 'Biru', loc: 'Ruang Kelas 106', date: today, desc: 'Payung lipat biru bergagang kayu' })
  const found = db.create(nia, { type: 'temuan', name: 'Payung lipat biru', cat: 'Payung', color: 'Biru', loc: 'Ruang Kelas 106', date: today, desc: 'Payung biru tertinggal di kelas', secret: 'Stiker bintang di gagang' })

  // Penemu melihat indikator jumlah potensi kecocokan tanpa identitas pelapor (privasi terjaga)
  const foundViewNia = db.snapshot(nia).items.find(i => i.id === found.id)
  assert.equal(foundViewNia.potentialLostCount, 1)

  // Ari mengajukan klaim dengan mengaitkan laporan kehilangannya
  db.act(ari, found.id, 'claim', { evidence: 'Ada stiker bintang di gagang kayu', linkedLostId: lost.id })

  // Laporan kehilangan Ari kini menunjukkan status dalam proses klaim, belum selesai
  const lostMid = db.snapshot(ari).items.find(i => i.id === lost.id)
  assert.equal(lostMid.returned, false)
  assert.equal(lostMid.tracking.reportStatus.code, 'claiming')

  // Nia menyetujui klaim Ari
  const claim = db.snapshot(nia).items.find(i => i.id === found.id).claims[0]
  assert.equal(claim.linkedLostId, lost.id)
  db.act(nia, found.id, 'approve', { claim: claim.id, reason: 'Stiker bintang sesuai', version: claim.version })

  // Ari konfirmasi jadwal pengambilan -> dapat kode pengambilan -> Nia konfirmasi serah terima
  db.act(ari, found.id, 'accept', { claim: claim.id })
  const pickupCode = db.snapshot(ari).items.find(i => i.id === found.id).claims[0].code
  assert.ok(pickupCode)
  db.act(nia, found.id, 'handover', { claim: claim.id, code: pickupCode })

  // Kedua laporan selesai secara atomik
  const snapFinal = db.snapshot(ari)
  const finalFound = snapFinal.items.find(i => i.id === found.id)
  const finalLost = snapFinal.items.find(i => i.id === lost.id)
  assert.equal(finalFound.returned, true)
  assert.equal(finalFound.status, 'Dikembalikan')
  assert.equal(finalLost.returned, true)
  assert.equal(finalLost.status, 'Sudah ditemukan')
})

test('E2E-02: Persaingan klaim (banyak laporan hilang -> 1 temuan), hanya laporan pemenang yang diselesaikan', () => {
  const { db, state, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')
  const bima = login('bima')
  const admin = login('admin')

  const lostAri = db.create(ari, { type: 'hilang', name: 'Kunci motor Honda', cat: 'Kunci', color: 'Hitam', loc: 'Parkiran', date: today, desc: 'Kunci Honda gantungan hitam' })
  const lostBima = db.create(bima, { type: 'hilang', name: 'Kunci motor Honda', cat: 'Kunci', color: 'Hitam', loc: 'Parkiran', date: today, desc: 'Kunci motor hitam' })
  const found = db.create(nia, { type: 'temuan', name: 'Kunci motor Honda', cat: 'Kunci', color: 'Hitam', loc: 'Parkiran', date: today, desc: 'Kunci Honda di parkiran', secret: 'Gantungan nomor 7' })

  db.act(ari, found.id, 'claim', { evidence: 'Gantungan nomor 7', linkedLostId: lostAri.id })
  db.act(bima, found.id, 'claim', { evidence: 'Kunci hitam biasa', linkedLostId: lostBima.id })

  const itemAdmin = db.snapshot(admin).items.find(i => i.id === found.id)
  assert.equal(itemAdmin.arbitration, true)
  const cAri = itemAdmin.claims.find(c => c.linkedLostId === lostAri.id)
  const cBima = itemAdmin.claims.find(c => c.linkedLostId === lostBima.id)

  // Admin tolak Bima dan setujui Ari
  db.act(admin, found.id, 'reject', { claim: cBima.id, reason: 'Tidak menyebutkan gantungan nomor 7', version: cBima.version })
  const cAriV2 = db.snapshot(admin).items.find(i => i.id === found.id).claims.find(c => c.id === cAri.id)
  db.act(admin, found.id, 'approve', { claim: cAri.id, reason: 'Bukti gantungan nomor 7 cocok', version: cAriV2.version })

  // Lewati masa keberatan untuk pengujian serah terima
  const rawClaimAri = state.items.find(i => i.id === found.id).claims.find(c => c.id === cAri.id)
  rawClaimAri.waitUntil = Date.now() - 1000

  db.act(ari, found.id, 'accept', { claim: cAri.id })
  const pickupCode = db.snapshot(ari).items.find(i => i.id === found.id).claims.find(c => c.id === cAri.id).code
  db.act(nia, found.id, 'handover', { claim: cAri.id, code: pickupCode })

  const finalAdmin = db.snapshot(admin)
  assert.equal(finalAdmin.items.find(i => i.id === found.id).returned, true)
  assert.equal(finalAdmin.items.find(i => i.id === lostAri.id).returned, true)
  assert.equal(finalAdmin.items.find(i => i.id === lostAri.id).status, 'Sudah ditemukan')
  // Laporan hilang milik Bima (kalah klaim) TIDAK boleh ikut ditutup
  assert.equal(finalAdmin.items.find(i => i.id === lostBima.id).returned, false)
  assert.equal(finalAdmin.items.find(i => i.id === lostBima.id).status, 'Dicari')
})

test('E2E-03, MTC-16, MTC-17: Batasan 1 klaim aktif per laporan hilang, koreksi link-lost, tolak lintas-user & tutup dini', () => {
  const { db, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')
  const bima = login('bima')

  const lostAri = db.create(ari, { type: 'hilang', name: 'Botol minum biru', cat: 'Lainnya', color: 'Biru', loc: 'Kantin', date: today, desc: 'Tumbler biru' })
  const found1 = db.create(nia, { type: 'temuan', name: 'Botol minum biru', cat: 'Lainnya', color: 'Biru', loc: 'Kantin', date: today, desc: 'Tumbler biru di kantin', secret: 'Nama Ari di tutup' })
  const found2 = db.create(bima, { type: 'temuan', name: 'Botol minum biru', cat: 'Lainnya', color: 'Biru', loc: 'Kantin', date: today, desc: 'Tumbler biru lain', secret: 'Stiker merah' })

  // MTC-16: Bima tidak boleh mengaitkan laporan kehilangan milik Ari
  assert.throws(() => db.act(bima, found1.id, 'claim', { evidence: 'Coba kaitkan punya Ari', linkedLostId: lostAri.id }), { status: 403 })

  // Ari klaim found1 dengan linkedLostId = lostAri
  db.act(ari, found1.id, 'claim', { evidence: 'Ada nama Ari di tutup', linkedLostId: lostAri.id })

  // MTC-17: Ari tidak boleh menutup laporan kehilangan sebagai ditemukan mandiri selama klaim terkait masih aktif
  assert.throws(() => db.act(ari, lostAri.id, 'found-elsewhere'), { status: 409 })

  // E2E-03: Ari tidak boleh mengaitkan lostAri yang sama ke found2 selama klaim di found1 masih aktif
  assert.throws(() => db.act(ari, found2.id, 'claim', { evidence: 'Mungkin yang ini', linkedLostId: lostAri.id }), { status: 409 })

  // Ari dapat mengklaim found2 tanpa mengaitkan laporan hilang dulu, lalu membatalkan klaim di found1 dan mengaitkan ke found2
  db.act(ari, found2.id, 'claim', { evidence: 'Ada stiker merah' })
  const c1 = db.snapshot(ari).items.find(i => i.id === found1.id).claims[0]
  const c2 = db.snapshot(ari).items.find(i => i.id === found2.id).claims[0]
  db.act(ari, found1.id, 'cancel-claim', { claim: c1.id })

  // Sekarang lostAri bebas -> Ari mengaitkannya ke klaim di found2 via link-lost
  db.act(ari, found2.id, 'link-lost', { claim: c2.id, linkedLostId: lostAri.id })
  assert.equal(db.snapshot(ari).items.find(i => i.id === found2.id).claims[0].linkedLostId, lostAri.id)
})

test('E2E-04 & E2E-07: Klaim tanpa laporan hilang, serta perpindahan penitipan ke petugas tetap menyelesaikan kedua laporan', () => {
  const { db, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')
  const satpam = login('satpam')

  // E2E-04: Klaim tanpa laporan kehilangan
  const foundOnly = db.create(nia, { type: 'temuan', name: 'Flashdisk 32GB', cat: 'Elektronik', color: 'Hitam', loc: 'Lab 1', date: today, desc: 'Flashdisk hitam', secret: 'Gantungan tali merah' })
  db.act(ari, foundOnly.id, 'claim', { evidence: 'Tali merah' })
  const cOnly = db.snapshot(nia).items.find(i => i.id === foundOnly.id).claims[0]
  assert.equal(cOnly.linkedLostId, null)
  db.act(nia, foundOnly.id, 'approve', { claim: cOnly.id, reason: 'Cocok', version: cOnly.version })
  db.act(ari, foundOnly.id, 'accept', { claim: cOnly.id })
  const codeOnly = db.snapshot(ari).items.find(i => i.id === foundOnly.id).claims[0].code
  db.act(nia, foundOnly.id, 'handover', { claim: cOnly.id, code: codeOnly })
  assert.equal(db.snapshot(ari).items.find(i => i.id === foundOnly.id).returned, true)

  // E2E-07: Barang dititipkan ke petugas saat ada klaim terhubung -> petugas menyelesaikan serah terima -> kedua laporan selesai
  const lost = db.create(ari, { type: 'hilang', name: 'Powerbank putih', cat: 'Elektronik', color: 'Putih', loc: 'Perpustakaan', date: today, desc: 'Powerbank 10000mAh' })
  const foundDep = db.create(nia, { type: 'temuan', name: 'Power bank putih', cat: 'Elektronik', color: 'Putih', loc: 'Perpustakaan', date: today, desc: 'Powerbank di meja baca', secret: 'Goresan di sisi kiri' })

  db.act(ari, foundDep.id, 'claim', { evidence: 'Ada goresan di sisi kiri', linkedLostId: lost.id })
  db.act(nia, foundDep.id, 'deposit', { to: 'satpam' })
  const depCode = db.snapshot(nia).items.find(i => i.id === foundDep.id).deposit
  db.act(satpam, foundDep.id, 'receive', { code: depCode })

  // Petugas menyetujui klaim dan menyelesaikan serah terima
  const cDep = db.snapshot(satpam).items.find(i => i.id === foundDep.id).claims[0]
  assert.equal(cDep.linkedLostId, lost.id)
  db.act(satpam, foundDep.id, 'approve', { claim: cDep.id, reason: 'Goresan sesuai fisik', version: cDep.version })
  db.act(ari, foundDep.id, 'accept', { claim: cDep.id })
  const depPickup = db.snapshot(ari).items.find(i => i.id === foundDep.id).claims[0].code
  db.act(satpam, foundDep.id, 'handover', { claim: cDep.id, code: depPickup })

  const snapAfter = db.snapshot(ari)
  assert.equal(snapAfter.items.find(i => i.id === foundDep.id).returned, true)
  assert.equal(snapAfter.items.find(i => i.id === lost.id).returned, true)
  assert.equal(snapAfter.items.find(i => i.id === lost.id).status, 'Sudah ditemukan')
})
