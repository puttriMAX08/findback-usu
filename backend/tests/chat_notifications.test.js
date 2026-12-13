import { scryptSync } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../services/store.js'

const credentials = id => ({ login: id + '@findback.test', password: 'Kampus-' + id + '-26' })

function createFixture() {
  const baseAccounts = [
    { id: 'ari', name: 'Ari', role: 'user', nim: '241401001', whatsapp: '6281111111111' },
    { id: 'nia', name: 'Nia', role: 'user', nim: '241401002', whatsapp: '6282222222222' },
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
    { id: 1, type: 'temuan', name: 'Dompet kulit hitam', cat: 'Dompet', color: 'Hitam', loc: 'Pendopo Fasilkom-TI', date: '2026-11-28', desc: 'Ditemukan di pendopo.', author: 'ari', custodian: 'satpam', serviceUnitId: 'satpam', target: null, deposit: null, secret: 'Ada tiket biru', returned: false, log: [] },
    { id: 2, type: 'hilang', name: 'Dompet cokelat', cat: 'Dompet', color: 'Cokelat', loc: 'Ruang Kelas', date: '2026-11-27', desc: 'Di bangku belakang.', author: 'nia', custodian: null, target: null, deposit: null, secret: '', returned: false, log: [] },
    { id: 3, type: 'temuan', name: 'Kunci motor Honda', cat: 'Kunci', color: 'Hitam', loc: 'Parkiran', date: '2026-11-29', desc: 'Gantungan hitam.', author: 'ari', custodian: 'ari', target: null, deposit: null, secret: 'Huruf A', returned: false, log: [] },
  ].map(i => ({ ...i, complaints: [], lastActivity: Date.now(), claims: [], arbitration: false, archived: false }))
  const state = { accounts, sessions: new Map(), notices: [], notifiedMatches: new Set(), submissions: new Map(), directChats: [], items, sequence: 3 }
  const db = createStore(state)
  const login = id => db.user(db.auth('login', credentials(id)).token)
  return { db, login }
}

test('Chat & Notifikasi: agregasi anti-spam, konsistensi unread, read-sync, dan deep link', () => {
  const { db, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')

  // Item #3 adalah barang temuan disimpan Ari (penemu). Nia kirim 3 pesan sebelum klaim.
  db.sendDirectMessage(nia, ari.id, { itemId: 3, text: 'Halo kak, apakah kunci ini masih ada?', requestId: 'req-1' })
  // Duplicate requestId harus idempoten (tidak menggandakan pesan)
  db.sendDirectMessage(nia, ari.id, { itemId: 3, text: 'Halo kak, apakah kunci ini masih ada?', requestId: 'req-1' })
  db.sendDirectMessage(nia, ari.id, { itemId: 3, text: 'Sepertinya itu kunci motor saya.', requestId: 'req-2' })
  db.sendDirectMessage(nia, ari.id, { itemId: 3, text: 'Ada gantungan hitamnya ya?', requestId: 'req-3' })

  const ariSnap1 = db.snapshot(ari)
  assert.equal(ariSnap1.chatUnread, 3, 'chatUnread harus menghitung 3 pesan masuk belum dibaca')
  const chatNotices1 = ariSnap1.notices.filter(n => n.eventType === 'chat_message' && !n.read)
  assert.equal(chatNotices1.length, 1, '3 pesan dari percakapan sama hanya menghasilkan 1 entri notifikasi (anti-spam)')
  assert.match(chatNotices1[0].text, /3 pesan baru/i)
  assert.equal(chatNotices1[0].internalPath, `/chat?akun=${nia.id}&barang=3`)
  assert.equal(ariSnap1.unreadNotices, ariSnap1.notices.filter(n => !n.read).length)

  // Tandai semua notifikasi dibaca TIDAK boleh menandai pesan chat sebagai sudah dibaca
  db.markNotificationsRead(ari)
  const ariSnap2 = db.snapshot(ari)
  assert.equal(ariSnap2.unreadNotices, 0)
  assert.equal(ariSnap2.chatUnread, 3, 'Tandai semua notifikasi dibaca tidak boleh mengubah unread chat')

  // Kirim 1 pesan lagi -> buat notifikasi chat baru, lalu membaca chat menyinkronkan notifikasi chat menjadi dibaca
  db.sendDirectMessage(nia, ari.id, { itemId: 3, text: 'Bisa ketemu di pendopo?' })
  const ariSnap3 = db.snapshot(ari)
  assert.equal(ariSnap3.unreadNotices, 1)
  assert.equal(ariSnap3.chatUnread, 4)

  db.readDirectChat(ari, nia.id, { itemId: 3 })
  const ariSnap4 = db.snapshot(ari)
  assert.equal(ariSnap4.chatUnread, 0)
  assert.equal(ariSnap4.unreadNotices, 0, 'Membaca chat harus menyinkronkan notifikasi pesan terkait menjadi dibaca')

  // Nia mengajukan klaim -> notifikasi klaim baru ke Ari punya deep link langsung ke klaim
  db.act(nia, 3, 'claim', { evidence: 'Ada stiker kecil di sisi belakang remote kunci' })
  const ariSnap5 = db.snapshot(ari)
  const claim = ariSnap5.items.find(i => i.id === 3).claims[0]
  const claimNotice = ariSnap5.notices.find(n => n.text.includes('Klaim baru diterima'))
  assert.ok(claimNotice, 'Notifikasi klaim baru harus dibuat')
  assert.equal(claimNotice.internalPath, `/klaim/3/chat?klaim=${claim.id}`)

  // Pesan pada chat klaim juga teragregasi anti-spam dan tersinkronisasi saat read-chat
  db.act(nia, 3, 'message', { claim: claim.id, text: 'Ini tambahan ciri khususnya kak' })
  db.act(nia, 3, 'message', { claim: claim.id, text: 'Nomor plat BK 1234 XY' })
  const ariSnap6 = db.snapshot(ari)
  const claimChatNotices = ariSnap6.notices.filter(n => n.eventType === 'chat_message' && !n.read)
  assert.equal(claimChatNotices.length, 1)
  assert.match(claimChatNotices[0].text, /2 pesan baru/i)
  assert.equal(claimChatNotices[0].internalPath, `/chat?klaim=${claim.id}&barang=3`)

  db.act(ari, 3, 'read-chat', { claim: claim.id })
  const ariSnap7 = db.snapshot(ari)
  assert.equal(ariSnap7.notices.filter(n => n.eventType === 'chat_message' && !n.read).length, 0)
})

test('Chat keamanan: perpindahan tanggung jawab ke petugas, barang selesai read-only, dan larangan Admin', () => {
  const { db, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')
  const staff = login('satpam')
  const admin = login('admin')

  // Admin dilarang mengirim direct message
  assert.throws(
    () => db.sendDirectMessage(admin, ari.id, { itemId: 3, text: 'Tes admin' }),
    err => err.status === 403,
  )

  // Nia chat ke Ari saat barang masih dipegang penemu
  db.sendDirectMessage(nia, ari.id, { itemId: 3, text: 'Halo penemu' })

  // Ari menitipkan barang #3 ke petugas dan petugas mengonfirmasi penerimaan
  db.act(ari, 3, 'deposit', { to: staff.id })
  const ariSnap = db.snapshot(ari)
  const depositCode = ariSnap.items.find(i => i.id === 3).deposit
  db.act(staff, 3, 'receive', { code: depositCode })

  // Nia mendapat notifikasi bahwa barang dipindahkan ke petugas
  const niaSnapAfterTransfer = db.snapshot(nia)
  assert.ok(
    niaSnapAfterTransfer.notices.some(n => n.item === 3 && n.text.includes('dititipkan ke')),
    'Pengguna yang pernah chat harus diberi tahu saat tanggung jawab berpindah ke petugas',
  )

  // Nia tidak boleh lagi mengirim pesan baru ke mantan penemu (Ari), tetapi boleh ke petugas (staff)
  assert.throws(
    () => db.sendDirectMessage(nia, ari.id, { itemId: 3, text: 'Masih bisa chat ke penemu?' }),
    err => err.status === 409,
  )
  db.sendDirectMessage(nia, staff.id, { itemId: 3, text: 'Halo petugas, saya ingin menanyakan kunci ini' })

  // Selesaikan transaksi pengembalian
  db.act(nia, 3, 'claim', { evidence: 'Bukti kunci motor Honda lengkap' })
  const claim = db.snapshot(staff).items.find(i => i.id === 3).claims[0]
  db.act(staff, 3, 'approve', { claim: claim.id, reason: 'Bukti cocok', version: claim.version })
  db.act(nia, 3, 'accept', { claim: claim.id })
  const pickupCode = db.snapshot(nia).items.find(i => i.id === 3).claims[0].code
  db.act(staff, 3, 'handover', { claim: claim.id, code: pickupCode })

  // Setelah barang dikembalikan, percakapan menjadi read-only (tidak boleh kirim pesan baru)
  assert.throws(
    () => db.sendDirectMessage(nia, staff.id, { itemId: 3, text: 'Pesan setelah selesai' }),
    err => err.status === 400,
  )
  // Riwayat chat lama tetap tersimpan untuk dibaca
  const finalNiaSnap = db.snapshot(nia)
  assert.ok(finalNiaSnap.directChats.some(c => c.itemId === 3 && c.messages.length > 0))
})

test('Tracking terpusat: pemisahan status, custody, progress mandiri vs FindBack, mediasi/hold, dan filter timeline publik', () => {
  const { db, login } = createFixture()
  const ari = login('ari')
  const nia = login('nia')
  const staff = login('satpam')
  const admin = login('admin')

  // 1. Barang temuan #1 disimpan petugas -> status Tersedia, custody Disimpan petugas (tidak tercampur)
  const pubItem1 = db.snapshot(null).items.find(i => i.id === 1)
  assert.equal(pubItem1.tracking.reportStatus.code, 'available')
  assert.equal(pubItem1.tracking.custody.code, 'with_staff')
  assert.equal(pubItem1.tracking.visibility.code, 'published')

  // 2. Laporan kehilangan #2 ditemukan secara mandiri -> Verifikasi & Pengambilan harus 'skipped' (bukan 'done')
  db.act(nia, 2, 'found-elsewhere')
  const lostSelf = db.snapshot(nia).items.find(i => i.id === 2)
  assert.equal(lostSelf.tracking.reportStatus.code, 'found')
  assert.equal(lostSelf.tracking.progress.mode, 'self_found')
  assert.equal(lostSelf.tracking.progress.steps.find(s => s.id === 'verify').state, 'skipped')
  assert.equal(lostSelf.tracking.progress.steps.find(s => s.id === 'pickup').state, 'skipped')
  assert.equal(lostSelf.tracking.progress.steps.find(s => s.id === 'done').state, 'done')

  // 3. Klaim pada barang #1 -> status Dalam verifikasi, custody tetap Disimpan petugas
  db.act(nia, 1, 'claim', { evidence: 'Ada tiket parkir biru di dalamnya' })
  const verifyingItem = db.snapshot(nia).items.find(i => i.id === 1)
  assert.equal(verifyingItem.tracking.reportStatus.code, 'verifying')
  assert.equal(verifyingItem.tracking.custody.code, 'with_staff')
  assert.equal(verifyingItem.claims[0].claimStatus.code, 'pending_review')

  // 4. Penahanan serah terima oleh Admin -> progress berubah menjadi 'held', bukan normal
  db.act(admin, 1, 'hold-handover', { reason: 'Perlu pemeriksaan silang bukti' })
  const heldItem = db.snapshot(nia).items.find(i => i.id === 1)
  assert.equal(heldItem.tracking.reportStatus.code, 'dispute')
  assert.equal(heldItem.tracking.progress.mode, 'held')
  assert.equal(heldItem.tracking.progress.steps.find(s => s.id === 'verify').state, 'held')
  assert.equal(heldItem.claims[0].claimStatus.code, 'held')

  // 5. Cabut tahanan, tolak klaim -> claim progress 'failed', barang kembali 'available'
  db.act(admin, 1, 'release-handover', { reason: 'Pemeriksaan selesai' })
  const c1 = db.snapshot(staff).items.find(i => i.id === 1).claims[0]
  db.act(staff, 1, 'reject', { claim: c1.id, reason: 'Bukti belum cocok', version: c1.version })
  const rejectedView = db.snapshot(nia).items.find(i => i.id === 1)
  assert.equal(rejectedView.tracking.reportStatus.code, 'available')
  assert.equal(rejectedView.claims[0].claimStatus.code, 'rejected')
  assert.equal(rejectedView.claims[0].claimSteps.find(s => s.id === 'decide').state, 'failed')

  // 6. Pengaduan privat tidak bocor ke riwayat publik pengunjung
  db.act(nia, 1, 'complain', { category: 'lainnya', text: 'Mohon tinjau ulang pemeriksaan' })
  const publicTimeline = db.snapshot(null).items.find(i => i.id === 1).tracking.timeline
  assert.ok(!publicTimeline.some(e => /pengaduan/i.test(e.title)), 'Catatan pengaduan privat tidak boleh muncul di timeline publik')
  const adminTimeline = db.snapshot(admin).items.find(i => i.id === 1).tracking.timeline
  assert.ok(adminTimeline.some(e => /pengaduan/i.test(e.title)), 'Admin tetap melihat catatan pengaduan di timeline privat')
})
