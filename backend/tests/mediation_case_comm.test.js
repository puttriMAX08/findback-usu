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
    { id: 'citra', name: 'Citra', role: 'user', nim: '241401004', whatsapp: '6285555555555' },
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
    caseMessages: [],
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
const sampleJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q=='

test('Mediasi Atomik: approve_one, validasi alasan/versi/klaim baru, continue_review, dan reject_all tanpa deadlock', () => {
  const { db, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')
  const bima = login('bima')
  const citra = login('citra')
  const admin = login('admin')

  const found = db.create(ari, { type: 'temuan', name: 'Buku Binder Pink', cat: 'Buku', color: 'Pink', loc: 'Kelas 101', date: today, desc: 'Binder pink', secret: 'Ada stiker kucing di halaman pertama' })
  db.act(nia, found.id, 'claim', { evidence: 'Ada stiker kucing di halaman pertama' })
  db.act(bima, found.id, 'claim', { evidence: 'Binder pink biasa' })

  const itemBefore = db.snapshot(admin).items.find(i => i.id === found.id)
  assert.equal(itemBefore.arbitration, true)
  const cNia = itemBefore.claims.find(c => c.claimantId === 'nia')
  const cBima = itemBefore.claims.find(c => c.claimantId === 'bima')

  // 1. Alasan tidak lengkap -> ditolak atomik, tidak ada klaim yang berubah
  assert.throws(() => db.act(admin, found.id, 'mediation-decision', {
    outcome: 'approve_one',
    selectedClaimId: cNia.id,
    decisions: { [cNia.id]: { reason: 'Cocok', version: cNia.version } },
  }), { status: 409 })
  assert.equal(db.snapshot(admin).items.find(i => i.id === found.id).claims.filter(c => c.state === 'Menunggu').length, 2)

  // 2. Versi basi -> ditolak atomik
  assert.throws(() => db.act(admin, found.id, 'mediation-decision', {
    outcome: 'approve_one',
    selectedClaimId: cNia.id,
    decisions: {
      [cNia.id]: { reason: 'Cocok', version: 999 },
      [cBima.id]: { reason: 'Tidak spesifik', version: cBima.version },
    },
  }), { status: 409 })

  // 3. continue_review tidak mengubah status klaim
  db.act(admin, found.id, 'mediation-decision', { outcome: 'continue_review', summaryNote: 'Menunggu bukti tambahan' })
  assert.equal(db.snapshot(admin).items.find(i => i.id === found.id).claims.filter(c => c.state === 'Menunggu').length, 2)

  // 4. Publikasi keputusan atomik approve_one -> Nia disetujui sementara, Bima ditolak dalam SATU transaksi!
  db.act(admin, found.id, 'mediation-decision', {
    outcome: 'approve_one',
    selectedClaimId: cNia.id,
    decisions: {
      [cNia.id]: { reason: 'Stiker kucing di halaman pertama cocok tepat', version: cNia.version },
      [cBima.id]: { reason: 'Bukti belum menyebutkan ciri spesifik', version: cBima.version },
    },
  })

  const afterApprove = db.snapshot(admin).items.find(i => i.id === found.id)
  const cNiaAfter = afterApprove.claims.find(c => c.id === cNia.id)
  const cBimaAfter = afterApprove.claims.find(c => c.id === cBima.id)
  assert.equal(cNiaAfter.state, 'Disetujui')
  assert.ok(cNiaAfter.waitUntil > Date.now(), 'Harus masuk masa keberatan (persetujuan sementara)')
  assert.equal(cBimaAfter.state, 'Ditolak')
  assert.equal(cBimaAfter.reason, 'Bukti belum menyebutkan ciri spesifik')
  // Selama masa keberatan, handover tetap ditahan
  assert.equal(db.snapshot(nia).items.find(i => i.id === found.id).capabilities.canPerformHandover, false)

  // 5. Uji reject_all atomik pada kasus kedua
  const found2 = db.create(ari, { type: 'temuan', name: 'Tumbler Hitam', cat: 'Botol Minum', color: 'Hitam', loc: 'Pendopo', date: today, desc: 'Tumbler hitam', secret: 'Ukiran huruf Z' })
  db.act(bima, found2.id, 'claim', { evidence: 'Tumbler hitam polos' })
  db.act(citra, found2.id, 'claim', { evidence: 'Tumbler biasa' })
  const f2Claims = db.snapshot(admin).items.find(i => i.id === found2.id).claims
  db.act(admin, found2.id, 'mediation-decision', {
    outcome: 'reject_all',
    decisions: Object.fromEntries(f2Claims.map(c => [c.id, { reason: 'Tidak menyebutkan ukiran huruf Z', version: c.version }])),
  })
  const f2After = db.snapshot(admin).items.find(i => i.id === found2.id)
  assert.ok(f2After.claims.every(c => c.state === 'Ditolak'))
  assert.equal(f2After.arbitration, false)
})

test('Komunikasi Kasus 2-Arah: Permintaan keterangan Admin, balasan + foto user, isolasi privasi pesaing, & catatan internal', () => {
  const { db, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')
  const bima = login('bima')
  const citra = login('citra')
  const admin = login('admin')

  const found = db.create(ari, { type: 'temuan', name: 'Charger Laptop', cat: 'Elektronik', color: 'Hitam', loc: 'Lab 2', date: today, desc: 'Charger hitam', secret: 'Selotip kuning di kabel' })
  db.act(nia, found.id, 'claim', { evidence: 'Charger kabel selotip kuning' })
  db.act(bima, found.id, 'claim', { evidence: 'Charger hitam' })

  // 1. Admin mengirim permintaan keterangan resmi ke Nia TANPA meminta akses chat privat CBAC
  const reqRes = db.sendCaseMessage(admin, found.id, {
    partyId: 'nia',
    kind: 'admin_request',
    text: 'Mohon sebutkan merk dan daya (watt) charger Anda.',
    attachment: sampleJpeg,
    deadlineHours: 24,
  })
  assert.equal(reqRes.requestStatus, 'WAITING')

  // Admin juga menulis catatan internal -> TIDAK boleh terlihat oleh Nia maupun Bima
  db.sendCaseMessage(admin, found.id, {
    partyId: 'nia',
    kind: 'internal_note',
    text: 'Catatan internal: bukti awal Nia sangat kuat.',
    attachment: sampleJpeg,
  })

  // 2. Nia menerima notifikasi dengan deep link /chat?kasus=..., dan melihat permintaan di caseThreads
  const snapNia = db.snapshot(nia)
  assert.ok(snapNia.notices.some(n => n.internalPath === `/chat?kasus=${found.id}`))
  assert.equal(snapNia.caseThreads.length, 1)
  assert.equal(snapNia.caseThreads[0].openRequests, 1)
  assert.equal(snapNia.caseThreads[0].messages[0].attachment, sampleJpeg)
  assert.equal(snapNia.caseThreads[0].messages.length, 1, 'Catatan internal Admin tidak boleh muncul ke pengguna')

  // 3. Bima (pengaju pesaing) TIDAK BOLEH melihat pertanyaan/jawaban Nia!
  const snapBima = db.snapshot(bima)
  assert.equal(snapBima.caseThreads.length, 0)
  assert.throws(() => db.sendCaseMessage(admin, found.id, { partyId: 'nia', attachment: 'invalid' }), { status: 400 })
  const photo = db.sendCaseMessage(admin, found.id, { partyId: 'nia', attachment: sampleJpeg })
  assert.equal(db.snapshot(nia).caseThreads[0].messages.find(m => m.id === photo.id).attachment, sampleJpeg)
  assert.equal(db.snapshot(bima).caseThreads.length, 0)

  // 4. Citra (bukan peserta kasus) ditolak mengirim pesan kasus (403)
  assert.throws(() => db.sendCaseMessage(citra, found.id, { text: 'Saya menyusup' }), { status: 403 })

  // 5. Nia membalas pertanyaan Admin beserta lampiran gambar -> status otomatis berubah ke ANSWERED
  const replyRes = db.sendCaseMessage(nia, found.id, {
    text: 'Merk ASUS 65W, ini foto kotak pembeliannya.',
    attachment: sampleJpeg,
  })
  assert.equal(replyRes.replyToId, reqRes.id)

  const adminMsgs = db.snapshot(admin).adminData.caseMessages.filter(m => m.reportId === found.id && m.partyId === 'nia')
  assert.equal(adminMsgs.find(m => m.id === reqRes.id).requestStatus, 'ANSWERED')
  assert.ok(adminMsgs.some(m => m.kind === 'user_reply' && m.attachment === sampleJpeg))

  // 6. Admin menandai permintaan selesai diperiksa (REVIEWED)
  const upd = db.updateCaseRequestStatus(admin, found.id, reqRes.id, { status: 'REVIEWED' })
  assert.equal(upd.requestStatus, 'REVIEWED')

  // 7. Admin juga dapat mengirim pertanyaan ke penemu (Ari)
  const finderReq = db.sendCaseMessage(admin, found.id, {
    partyId: 'ari',
    kind: 'admin_request',
    text: 'Apakah ada label daya 65W pada charger yang Anda temukan?',
  })
  assert.equal(finderReq.requestStatus, 'WAITING')
  assert.equal(db.snapshot(ari).caseThreads.length, 1)
  assert.equal(db.snapshot(nia).caseThreads[0].messages.some(m => m.text.includes('label daya')), false, 'Pesan ke penemu tidak bocor ke pengaju')
})
