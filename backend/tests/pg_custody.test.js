import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFile, readdir } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { createApi } from '../app.js'
import { createPgStore } from '../services/pgStore.js'

const schema = new URL('../schema/', import.meta.url)
const fields = { name: 'Kamera saku', cat: 'Elektronik', color: 'Hitam', loc: 'Lab Fasilkom-TI', date: '2024-12-01', desc: 'Ada tali biru' }

test('PostgreSQL HTTP: laporan, penitipan, pemeriksaan, mediasi dan serah terima bertahan setelah restart', async () => {
  let db = new PGlite()
  let server
  let socketPath
  const tokens = {}

  async function start() {
    const query = async (sql, params) => {
      const result = await db.query(sql, params)
      return { ...result, rowCount: result.rows.length || result.affectedRows || 0 }
    }
    socketPath = process.platform === 'win32' ? '\\\\.\\pipe\\findback-pg-' + randomUUID() : join(tmpdir(), 'findback-pg-' + randomUUID() + '.sock')
    server = createApi(createPgStore({ pool: { query, connect: async () => ({ query, release() {} }) } })).listen(socketPath)
    await once(server, 'listening')
  }

  async function stop() {
    if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    server = null
  }

  // Direct SQL bypasses cache invalidation and the scheduled deadline sweep.
  async function changeTime(sql, params) {
    await db.query(sql, params)
    await stop()
    await start()
  }

  async function call(owner, path, method = 'GET', body, expected = 200) {
    const response = await new Promise((resolve, reject) => {
      const req = http.request({ socketPath, path, method, agent: false,
        headers: { 'Content-Type': 'application/json', ...(tokens[owner] ? { Authorization: 'Bearer ' + tokens[owner] } : {}) },
      }, res => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString() }))
      })
      req.on('error', reject)
      req.end(body === undefined ? undefined : JSON.stringify(body))
    })
    assert.equal(response.status, expected, `${method} ${path} (${owner || 'publik'}) ${response.text}`)
    return response.text ? JSON.parse(response.text) : null
  }

  const snapshot = actor => call(actor, '/state')
  const item = async (actor, id) => (await snapshot(actor)).items.find(report => report.id === id)
  const action = (actor, id, name, body = {}, status = 204) => call(actor, `/items/${id}/${name}`, 'POST', body, status)
  const report = (actor, type, extra = {}) => call(actor, '/items', 'POST', { ...fields, type, secret: 'Nomor seri fiktif', ...extra }, 201)

  try {
    const migrations = (await readdir(schema)).filter(name => /^\d{3}_.*\.sql$/.test(name)).sort()
    for (const name of migrations) await db.exec(await readFile(new URL(name, schema), 'utf8'))
    await db.exec("UPDATE reports SET last_activity_at = now(); UPDATE accounts SET active = true, status = 'ACTIVE' WHERE id = 'kebersihan'")
    await start()
    for (const actor of ['ari', 'nia', 'bima', 'satpam', 'kebersihan', 'admin']) {
      const session = await call(null, '/sessions/login', 'POST', { login: actor + '@findback.test', password: `Kampus-${actor}-26` })
      tokens[actor] = session.token
    }

    const registration = await call(null, '/sessions/register', 'POST', { name: 'Mahasiswa Uji', userType: 'mahasiswa', studyProgram: 'S1 Ilmu Komputer',
      identityType: 'NIM', identityNumber: '241401999', whatsapp: '081211119999', email: 'mahasiswa@findback.test', password: 'Kampus-Uji-26', privacyConsent: true, termsConsent: true })
    tokens.mahasiswa = registration.token
    assert.equal((await snapshot('mahasiswa')).user.status, 'PENDING_APPROVAL')
    await call('mahasiswa', '/items', 'POST', { ...fields, type: 'hilang' }, 403)
    await call('admin', `/admin/registrations/${registration.accountId}/review`, 'POST', { decision: 'request_revision', reason: 'Perlu perbaikan nama' })
    assert.equal((await snapshot('mahasiswa')).user.status, 'NEEDS_REVISION')
    await call('mahasiswa', '/profile/resubmit', 'POST', { name: 'Mahasiswa Uji Baru' })
    await call('admin', `/admin/registrations/${registration.accountId}/review`, 'POST', { decision: 'approve', reason: 'Identitas sesuai' })
    assert.ok((await snapshot('admin')).notices.filter(n => n.eventType === 'admin_registration_queue').every(n => n.read))
    await call('mahasiswa', '/profile/update', 'POST', { displayName: 'Nama tampilan' })
    await call('mahasiswa', '/profile/update', 'POST', { email: 'langsung@findback.test' }, 403)
    assert.equal((await snapshot('mahasiswa')).user.displayName, 'Nama tampilan')
    const change = await call('mahasiswa', '/profile/change-requests', 'POST', { fieldName: 'studyProgram', newValue: 'S1 Teknologi Informasi', reason: 'Koreksi program studi' }, 201)
    const ghostRecovery = await call(null, '/sessions/password/forgot', 'POST', { login: 'tidak-ada@findback.test' })
    assert.deepEqual(await call(null, '/sessions/password/forgot', 'POST', { login: 'mahasiswa@findback.test' }), ghostRecovery)

    const { id: lost } = await report('nia', 'hilang')
    const { id: rivalLost } = await report('bima', 'hilang')
    const { id: selfFound } = await report('nia', 'hilang', { name: 'Buku catatan' })
    await changeTime("UPDATE reports SET last_activity_at = now() - interval '31 days' WHERE id = $1", [selfFound])
    assert.equal((await item('nia', selfFound)).inactive, true)
    await action('nia', selfFound, 'still-lost')
    await action('nia', selfFound, 'found-elsewhere')
    assert.equal((await item('nia', selfFound)).resolution.method, 'self_found')
    const { id: cancelled } = await report('nia', 'hilang', { name: 'Dompet lain' })
    await action('admin', cancelled, 'moderate-report', { mode: 'hide', reason: 'Hapus nomor pribadi', category: 'info_sensitif' })
    assert.match((await snapshot('nia')).notices[0].text, /Hapus nomor pribadi/)
    await action('nia', cancelled, 'edit-report', { version: 0, desc: 'Tanpa nomor pribadi' })
    assert.equal(await item(null, cancelled), undefined)
    const revision = (await snapshot('admin')).notices.find(n => n.eventType === 'report_revision')
    assert.equal(revision.item, cancelled)
    await call('admin', '/notifications/read', 'POST', { notificationId: revision.noticeId }, 204)
    assert.ok((await snapshot('admin')).notices.find(n => n.noticeId === revision.noticeId).read)
    await action('admin', cancelled, 'moderate-report', { mode: 'unhide', reason: 'Sudah sesuai', category: 'sudah_diperbaiki', version: 1 })
    assert.equal((await item(null, cancelled)).desc, 'Tanpa nomor pribadi')
    await action('nia', cancelled, 'cancel-report')
    assert.equal(await item(null, cancelled), undefined)

    const { id: found, code: initialCode } = await report('ari', 'temuan', { titip: true, to: 'satpam', requestId: 'laporan-temuan-1' })
    assert.ok(initialCode)
    assert.ok((await snapshot('nia')).matches.some(match => match.lost === lost && match.found === found))
    await action(null, found, 'reject-deposit', { reason: 'Tanpa sesi' }, 401)
    await action('kebersihan', found, 'reject-deposit', { reason: 'Unit lain' }, 403)
    await action('satpam', found, 'reject-deposit', { reason: 'Barang fisik berbeda' })
    assert.equal((await item('ari', found)).tracking.custody.code, 'with_finder')
    assert.equal((await item('satpam', found)).receive, false)
    assert.equal((await item('satpam', found)).holds, false)
    assert.ok((await snapshot('ari')).notices.some(notice => notice.item === found && notice.text.includes('Barang fisik berbeda')))
    assert.equal((await report('ari', 'temuan', { titip: true, to: 'satpam', requestId: 'laporan-temuan-1' })).code, null)
    const rejection = await db.query('SELECT state, rejection_reason, resolved_at FROM deposits WHERE report_id = $1', [found])
    assert.equal(rejection.rows[0].state, 'rejected')
    assert.equal(rejection.rows[0].rejection_reason, 'Barang fisik berbeda')
    assert.ok(rejection.rows[0].resolved_at)

    await action('ari', found, 'deposit', { to: 'satpam' })
    assert.notEqual((await item('ari', found)).deposit, initialCode)
    await action('ari', found, 'cancel-deposit')
    await action('ari', found, 'deposit', { to: 'satpam' })
    const expiredDeposit = (await item('ari', found)).deposit
    await changeTime("UPDATE deposits SET expires_at = now() - interval '1 minute' WHERE report_id = $1 AND state = 'pending'", [found])
    assert.equal((await item('ari', found)).depositExpired, true)
    assert.match((await action('satpam', found, 'receive', { code: expiredDeposit }, 409)).error, /kedaluwarsa/)
    await action('ari', found, 'cancel-deposit')
    await action('nia', found, 'claim', { evidence: 'Tali biru dan nomor seri', linkedLostId: lost })
    await action('nia', lost, 'found-elsewhere', {}, 409)
    await action('ari', found, 'deposit', { to: 'satpam' })
    const deposit = (await item('ari', found)).deposit
    await action('satpam', found, 'receive', { code: '000000' }, 409)
    assert.equal((await db.query("SELECT attempts FROM deposits WHERE report_id = $1 AND state = 'pending'", [found])).rows[0].attempts, 1)
    await action('satpam', found, 'receive', { code: deposit, storage: 'Rak A2', conditionNote: 'Kemasan utuh' })
    await action('satpam', found, 'receive', { code: deposit }, 403)
    assert.equal((await item('ari', found)).capabilities.canEditReport, false)
    await action('ari', found, 'edit-report', { version: 0, loc: 'Ruang lain' }, 409)
    assert.equal((await item('satpam', found)).storage, 'Rak A2')
    assert.equal((await item('satpam', found)).physicalCheckNote, 'Kemasan utuh')
    assert.equal((await item('satpam', found)).contactPeer.relationship, 'penemu')
    assert.equal((await item('satpam', found)).contactPeer.id, 'ari')
    assert.equal((await item('ari', found)).contactPeer.relationship, 'petugas')
    assert.ok((await snapshot('nia')).notices.some(notice => notice.item === found && notice.text.includes('Verifikasi dilanjutkan')))
    const chatBody = { itemId: found, text: 'Konfirmasi lokasi temuan', requestId: 'pesan-petugas-1' }
    const sent = await call('satpam', '/chats/ari/messages', 'POST', chatBody, 201)
    assert.equal((await call('satpam', '/chats/ari/messages', 'POST', chatBody, 201)).id, sent.id)
    await call('satpam', '/chats/satpam/messages', 'POST', { itemId: found, text: 'Ke diri sendiri' }, 400)
    await call('nia', '/chats/ari/messages', 'POST', { itemId: found, text: 'Ke penyimpan lama' }, 409)
    assert.ok((await snapshot('ari')).notices.some(notice => notice.item === found && notice.eventType === 'chat_message'))

    const { id: noClaim } = await report('satpam', 'temuan', { name: 'Kamera tanpa klaim' })
    await action('kebersihan', noClaim, 'staff-physical-check', { outcome: 'available' }, 403)
    await action('satpam', noClaim, 'staff-physical-check', { outcome: 'available', note: 'Rak sudah diperiksa' })
    const inspection = (await db.query('SELECT staff_id, outcome, note, inspected_at FROM physical_inspections WHERE report_id = $1', [noClaim])).rows[0]
    assert.deepEqual([inspection.staff_id, inspection.outcome, inspection.note], ['satpam', 'available', 'Rak sudah diperiksa'])
    assert.ok(inspection.inspected_at)
    await action('satpam', noClaim, 'staff-physical-check', { outcome: 'damaged' }, 400)
    await action('satpam', noClaim, 'staff-physical-check', { outcome: 'damaged', note: 'Bodi pecah' })
    assert.equal((await item('admin', noClaim)).handoverHeld, true)
    assert.ok((await snapshot('admin')).notices.some(notice => notice.item === noClaim && notice.text.includes('Barang rusak')))
    await action('admin', noClaim, 'release-handover', { reason: 'Belum diperiksa ulang' }, 409)

    await action('bima', noClaim, 'claim', { evidence: 'Tidak bisa saat ditahan' }, 409)
    await action('satpam', noClaim, 'staff-physical-check', { outcome: 'available', note: 'Selesai diperiksa ulang' })
    await action('admin', noClaim, 'release-handover', { reason: 'Barang tersedia kembali' })
    await action('bima', noClaim, 'claim', { evidence: 'Tali serupa' })
    const toCancel = (await item('bima', noClaim)).claims[0].id
    for (const [hours, threshold] of [[25, 24], [49, 48], [73, 72]]) {
      await changeTime("UPDATE claims SET waiting_since = now() - $2::int * interval '1 hour' WHERE id = $1", [toCancel, hours])
      const overdue = (await item('admin', noClaim))
      assert.equal(overdue.arbitration, threshold === 72)
      const reminder = await db.query('SELECT reminder_hours FROM claims WHERE id = $1', [toCancel])
      assert.equal(reminder.rows[0].reminder_hours, threshold)
    }
    await action('nia', noClaim, 'cancel-claim', { claim: toCancel }, 403)
    await action('bima', noClaim, 'cancel-claim', { claim: toCancel })
    await action('bima', noClaim, 'cancel-claim', { claim: toCancel }, 409)
    assert.equal((await item('bima', noClaim)).claims[0].state, 'Dibatalkan')

    await action('bima', found, 'claim', { evidence: 'Foto kamera lama', linkedLostId: rivalLost })
    let claims = (await item('admin', found)).claims
    const winner = claims.find(claim => claim.claimantId === 'nia').id
    const rival = claims.find(claim => claim.claimantId === 'bima').id
    await call('admin', `/cases/${found}/messages`, 'POST', { partyId: 'nia', claimId: rival, text: 'Berkas salah' }, 400)
    const attachment = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
    const photo = await call('admin', `/cases/${found}/messages`, 'POST', { partyId: 'nia', attachment }, 201)
    const casePhotos = async actor => (await snapshot(actor)).caseThreads.flatMap(t => t.messages).filter(m => m.id === photo.id)
    assert.equal((await casePhotos('nia'))[0].attachment, attachment)
    assert.deepEqual(await casePhotos('bima'), [])
    const caseRequest = await call('admin', `/cases/${found}/messages`, 'POST', { partyId: 'nia', claimId: winner, kind: 'admin_request', text: 'Mohon perjelas bukti' }, 201)
    await call('bima', `/cases/${found}/messages`, 'POST', { replyToId: caseRequest.id, text: 'Permintaan untuk peserta lain' }, 404)
    await call('nia', `/cases/${found}/messages`, 'POST', { replyToId: caseRequest.id, text: 'Nomor seri tertera pada bukti' }, 201)
    await call('admin', `/cases/${found}/requests/${caseRequest.id}/status`, 'POST', { status: 'REVIEWED' })
    await action('satpam', found, 'approve', { claim: winner, version: 0, reason: 'Perlu mediasi' }, 403)
    await action('bima', found, 'link-lost', { claim: rival, linkedLostId: lost }, 403)
    await action('bima', found, 'link-lost', { claim: rival, linkedLostId: null })
    await action('bima', found, 'link-lost', { claim: rival, linkedLostId: rivalLost })
    async function decide() {
      claims = (await item('admin', found)).claims
      const decisions = Object.fromEntries(claims.filter(claim => claim.state === 'Menunggu').map(claim => [claim.id, { version: claim.version, reason: 'Bukti dibandingkan dalam mediasi' }]))
      await action('admin', found, 'mediation-decision', { outcome: 'approve_one', selectedClaimId: winner, decisions })
    }
    await decide()
    await action('nia', found, 'accept', { claim: winner }, 409)
    await action('bima', found, 'appeal', { claim: rival, reason: 'Ada bukti tambahan' })
    assert.equal((await item('nia', found)).claims[0].state, 'Menunggu')
    await decide()
    await changeTime("UPDATE claims SET appeal_until = now() - interval '1 minute' WHERE id = $1", [winner])
    await action('nia', found, 'accept', { claim: winner })
    assert.equal((await item('nia', found)).returned, false)
    await action('satpam', found, 'staff-physical-check', { outcome: 'missing', note: 'Tidak ada di rak' })
    await action('satpam', found, 'handover', { claim: winner, code: '000000' }, 409)
    assert.equal((await item('nia', found)).claims[0].pickup, false)
    await action('satpam', found, 'staff-physical-check', { outcome: 'available' })
    await action('admin', found, 'release-handover', { reason: 'Ditemukan kembali dan diperiksa' })
    await action('nia', found, 'accept', { claim: winner })
    let pickup = (await item('nia', found)).claims[0].code
    assert.equal((await item('admin', found)).claims.find(claim => claim.id === winner).code, undefined)
    await changeTime("UPDATE handovers SET expires_at = now() - interval '1 minute' WHERE claim_id = $1", [winner])
    assert.match((await action('satpam', found, 'handover', { claim: winner, code: pickup }, 409)).error, /kedaluwarsa/)
    await action('nia', found, 'renew', { claim: winner })
    assert.notEqual((await item('nia', found)).claims[0].code, pickup)
    for (let attempt = 0; attempt < 5; attempt++) await action('satpam', found, 'handover', { claim: winner, code: '000000' }, 409)
    assert.equal((await item('nia', found)).claims[0].locked, true)
    await action('nia', found, 'renew', { claim: winner })
    pickup = (await item('nia', found)).claims[0].code
    await call('nia', '/matches/dismiss', 'POST', { lostId: lost, foundId: found })

    await stop()
    const persisted = await db.dumpDataDir()
    await db.close()
    db = new PGlite({ loadDataDir: persisted })
    await start()
    assert.equal((await item('nia', found)).claims[0].code, pickup)
    assert.equal((await item('satpam', found)).storage, 'Rak A2')
    assert.equal((await db.query('SELECT count(*)::int AS total FROM dismissed_report_matches WHERE lost_id = $1 AND found_id = $2', [lost, found])).rows[0].total, 1)
    await call('nia', '/matches/restore', 'POST', { lostId: lost, foundId: found })
    assert.equal((await snapshot('mahasiswa')).myDataChangeRequests[0].id, change.id)
    await call('admin', `/admin/change-requests/${change.id}/review`, 'POST', { decision: 'approve', reason: 'Program studi terverifikasi' })
    assert.equal((await snapshot('mahasiswa')).user.studyProgram, 'S1 Teknologi Informasi')
    const recovery = (await snapshot('admin')).adminData.recoveryRequests.find(request => request.accountId === registration.accountId)
    assert.equal(recovery.status, 'PENDING')
    const { recoveryToken } = await call('admin', `/admin/recovery-requests/${recovery.id}/review`, 'POST', { decision: 'approve', reason: 'Identitas diperiksa' })
    assert.ok(recoveryToken)
    await call(null, '/sessions/password/reset', 'POST', { token: recoveryToken, newPassword: 'Sandi-Baru-26' })
    await call(null, '/sessions/password/reset', 'POST', { token: recoveryToken, newPassword: 'Sandi-Lain-26' }, 400)
    assert.equal((await snapshot('mahasiswa')).user, null)
    const signedIn = await call(null, '/sessions/login', 'POST', { login: 'mahasiswa@findback.test', password: 'Sandi-Baru-26' })
    tokens.mahasiswa = signedIn.token
    await call('mahasiswa', '/profile/change-password', 'POST', { currentPassword: 'Sandi-Baru-26', newPassword: 'Ganti-Sandi-26', confirmPassword: 'Ganti-Sandi-26', logoutOtherSessions: true })
    assert.equal((await snapshot('mahasiswa')).user.id, registration.accountId)
    await action('ari', found, 'handover', { claim: winner, code: pickup }, 403)
    await action('satpam', found, 'handover', { claim: winner, code: pickup })
    await action('satpam', found, 'handover', { claim: winner, code: pickup }, 409)
    assert.equal((await item('nia', found)).returned, true)
    assert.equal((await item('nia', lost)).returned, true)
    assert.equal((await item('bima', rivalLost)).returned, false)
    await action('nia', found, 'read-chat', { claim: winner })
    await action('bima', found, 'complain', { text: 'Minta pemeriksaan hasil pengembalian' })
    await action('bima', found, 'complain', { text: 'Permintaan ganda' }, 409)
    const complaint = (await item('admin', found)).complaints[0].id
    await action('satpam', found, 'resolve-complaint', { id: complaint, reason: 'Tidak berwenang' }, 403)
    await action('admin', found, 'resolve-complaint', { id: complaint, reason: 'Kronologi telah diperiksa' })
    assert.equal((await item('bima', found)).complaints[0].status, 'RESOLVED')
    assert.ok((await snapshot('bima')).notices.some(notice => notice.text.includes('Hasil pemeriksaan')))
  } finally {
    await stop()
    await db.close()
  }
})
