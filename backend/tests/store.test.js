import http from 'node:http'
import { randomUUID, scryptSync } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import jpeg from 'jpeg-js'
import { createStore } from '../services/store.js'
import { createApi } from '../app.js'
import { matching } from '../services/lifecycle.js'
import { futureReportDateError, reportToday } from '../utils/reportDate.js'
import { moderatePhoto, photoDataUrl } from '../services/reportPhotos.js'

const credentials = id => ({login:id+'@findback.test',password:'Kampus-'+id+'-26'})

test('moderasi foto menghasilkan blok mosaik dengan warna berbeda di dalam area pilihan', async () => {
  const width = 120
  const height = 96
  const data = Buffer.alloc(width * height * 4, 255)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.fill(x * 2, (y * width + x) * 4, (y * width + x) * 4 + 3)
  }
  const original = jpeg.encode({ data, width, height }, 90).data
  const mosaic = jpeg.decode(await moderatePhoto(photoDataUrl(original), [{ x: 0.2, y: 0.25, width: 0.6, height: 0.5 }]))
  const pixel = (x, y) => mosaic.data[(y * width + x) * 4]
  assert.ok(Math.abs(pixel(28, 30) - pixel(33, 30)) <= 4)
  assert.ok(pixel(42, 30) - pixel(30, 30) >= 15)
  assert.ok(Math.abs(pixel(8, 30) - jpeg.decode(original).data[(30 * width + 8) * 4]) <= 3)
})

function createTestState(){
  const baseAccounts = [
    { id: 'ari', name: 'Ari', role: 'user', nim: '241401001' },
    { id: 'nia', name: 'Nia', role: 'user', nim: '241401002' },
    { id: 'bima', name: 'Bima', role: 'user', nim: '241401003' },
    { id: 'satpam', name: 'Satpam Fasilkom-TI', role: 'staff' },
    { id: 'kebersihan', name: 'Petugas Kebersihan', role: 'staff' },
    { id: 'admin', name: 'Admin kampus', role: 'admin' },
  ]
  const accounts = new Map(baseAccounts.map(u => [u.id, {
    ...u, email: u.id + '@findback.test', hash: scryptSync('Kampus-' + u.id + '-26', u.id, 32),
    active: u.id !== 'kebersihan',
  }]))
  const items = [
    { id: 1, type: 'temuan', name: 'Dompet kulit hitam', cat: 'Dompet', color: 'Hitam', loc: 'Pendopo Fasilkom-TI', date: '2026-11-28', status: 'Dititipkan ke petugas', desc: 'Ditemukan di dalam area pendopo.', photo: '/foto/dompet-hitam.jpg', log: ['28 Nov 10.15 - Laporan temuan dibuat', '28 Nov 11.00 - Diterima Satpam'], author: 'ari', custodian: 'satpam', target: null, deposit: null, secret: 'Ada kartu perpustakaan dan sobekan tiket biru di saku dalam.', returned: false },
    { id: 2, type: 'hilang', name: 'Dompet cokelat', cat: 'Dompet', color: 'Cokelat', loc: 'Ruang Kelas Fasilkom-TI', date: '2026-11-27', status: 'Dicari', desc: 'Terakhir terlihat di bangku barisan belakang.', photo: '/foto/dompet-cokelat.jpg', log: ['27 Nov 15.30 - Laporan kehilangan dibuat'], author: 'nia', custodian: null, target: null, deposit: null, secret: '', returned: false },
    { id: 3, type: 'temuan', name: 'Kunci motor Honda', cat: 'Kunci', color: 'Hitam', loc: 'Parkiran Fasilkom-TI', date: '2026-11-29', status: 'Disimpan penemu', desc: 'Remote kunci motor hitam dengan gantungan hitam dan satu anak kunci.', photo: '/foto/kunci-motor.jpg', log: ['29 Nov 08.20 - Laporan temuan dibuat'], author: 'ari', custodian: 'ari', target: null, deposit: null, secret: 'Huruf A tergores di belakang kepala kunci.', returned: false },
    { id: 4, type: 'hilang', name: 'Payung lipat biru', cat: 'Payung', color: 'Biru', loc: 'Ruang Kelas 106', date: '2026-11-26', status: 'Dicari', desc: 'Ada stiker kecil di gagang.', photo: '/foto/payung-biru.jpg', log: ['26 Nov 13.10 - Laporan kehilangan dibuat'], author: 'bima', custodian: null, target: null, deposit: null, secret: '', returned: false },
    { id: 5, type: 'temuan', name: 'Kartu Tanda Mahasiswa', cat: 'Kartu', color: 'Putih', loc: 'Lab Pemrograman 2', date: '2026-11-30', status: 'Menunggu diserahkan', desc: 'Ditemukan di dekat meja aslab.', photo: '/foto/ktm.jpg', log: ['30 Nov 09.00 - Laporan temuan dibuat'], author: 'ari', custodian: 'ari', target: 'kebersihan', deposit: '123456', secret: 'Selubung kartu bertanda bintang kecil.', returned: false },
    { id: 6, type: 'temuan', name: 'Earphone berkabel', cat: 'Elektronik', color: 'Putih', loc: 'WiFi Corner', date: '2026-11-25', status: 'Dikembalikan', desc: 'Kabel putih dengan konektor Lightning.', photo: '/foto/earphone.jpg', log: ['25 Nov 12.00 - Laporan temuan dibuat', '26 Nov 16.00 - Barang dikembalikan ke pemilik'], author: 'ari', custodian: 'ari', target: null, deposit: null, secret: '', returned: true },
  ].map(item => ({ ...item, complaints: [], lastActivity: Date.now(), claims: [], arbitration: false, archived: false }))
  return { accounts, sessions: new Map(), notices: [], notifiedMatches: new Set(), submissions: new Map(), directChats: [], items, sequence: 6 }
}
function setup(){
  const db=createStore(createTestState())
  const actor=id=>db.user(db.auth('login',credentials(id)).token)
  const [finder,owner,other,staff,admin]=['ari','nia','bima','satpam','admin'].map(actor)
  const item=(u,id=3)=>db.snapshot(u).items.find(i=>i.id===id)
  return {db,finder,owner,other,staff,admin,item}
}
test('skor matching memakai bobot tiap faktor dan mengabaikan laporan yang sudah ditutup',()=>{
  const lost={type:'hilang',author:'nia',name:'Kamera Sony A6000',desc:'Stiker merah',cat:'Elektronik',color:'Hitam',loc:'Lab Pemrograman',date:'2024-12-01'}
  const found={...lost,type:'temuan',author:'ari',name:'Kamera Sony A6000!',color:' HITAM '}
  assert.deepEqual(matching(lost,found),{score:100,reasons:['nama barang','deskripsi','kategori','warna','lokasi sama','tanggal sama']})
  assert.equal(matching(lost,{...found,name:'Kamera Fujifilm',desc:'yang ditemukan',cat:'Lainnya',color:'Putih',loc:'Lab Basis Data',date:'2024-12-04'}).score,22)
  assert.equal(matching(lost,{...found,cat:'Lainnya',date:'2024-02-31'}).score,65)
  for(const state of ['returned','inactive','archived','cancelled']){
    assert.equal(matching({...lost,[state]:true},found),null)
    assert.equal(matching(lost,{...found,[state]:true}),null)
  }
  assert.equal(matching(lost,{...found,author:lost.author}),null)
})

test('rekomendasi diurutkan dan notifikasi otomatis dikirim sekali mulai dari 60%',()=>{
  const {db,owner,finder}=setup()
  const details={name:'Kamera Sony A6000',cat:'Elektronik',desc:'Stiker merah',color:'Hitam',loc:'Lab Pemrograman',date:'2024-12-01'}
  const {id:lost}=db.create(owner,{...details,type:'hilang'})
  const temuan={...details,type:'temuan',secret:'Nomor seri contoh'}
  const {id:high}=db.create(finder,temuan)
  const {id:boundary}=db.create(finder,{...temuan,color:'Putih',desc:'',date:'2024-12-10'})
  const {id:below}=db.create(finder,{...temuan,color:'Putih',desc:'',loc:'Lab Basis Data',date:'2024-12-04'})
  const scores=()=>db.snapshot(owner).matches.filter(m=>m.lost===lost).map(m=>[m.found,m.score])
  const notices=id=>db.snapshot(owner).notices.filter(n=>n.item===id && n.text.startsWith('Ada kemungkinan cocok'))
  assert.deepEqual(scores(),[[high,100],[boundary,60],[below,59]])
  assert.equal(notices(below).length,0)
  assert.equal(notices(boundary).length,1)

  db.act(finder,below,'edit-report',{version:0,loc:details.loc})
  assert.equal(notices(below).length,1)
  db.act(finder,below,'edit-report',{version:1,loc:'Lab Basis Data'})
  assert.equal(notices(below).length,0)
  db.act(finder,below,'edit-report',{version:2,loc:details.loc})
  assert.equal(notices(below).length,1)
  assert.equal(notices(high).length,1)

  const {id:linked}=db.create(finder,{...temuan,linkedLost:lost})
  assert.equal(db.snapshot(owner).notices.filter(n=>n.item===linked).length,1)
  db.act(owner,lost,'found-elsewhere',{})
  assert.deepEqual(scores(),[])
  assert.equal(notices(high).length,0)
})

test('tanggal laporan memakai kalender Jakarta dan divalidasi saat dibuat atau diedit',()=>{
  const {db,owner,item}=setup()
  assert.equal(reportToday(new Date('2026-12-10T16:59:59Z')),'2026-12-10')
  assert.equal(reportToday(new Date('2026-12-10T17:00:00Z')),'2026-12-11')
  const body={type:'hilang',name:'Dompet',cat:'Dompet',color:'Hitam',loc:'Lab'}
  const {id}=db.create(owner,{...body,date:reportToday()})
  for(const date of ['2099-01-01','2026-02-31','2023-02-29','2026-2-01']){
    const error = date==='2099-01-01'
      ? {status:400,message:futureReportDateError}
      : {status:400,message:/tanggal kehilangan atau penemuan barang yang valid/}
    assert.throws(()=>db.create(owner,{...body,date}),error)
    assert.throws(()=>db.act(owner,id,'edit-report',{version:0,date}),error)
  }
  assert.equal(item(owner,id).reportVersion,0)
  db.act(owner,id,'edit-report',{version:0,date:'2024-02-29'})
  assert.equal(item(owner,id).date,'2024-02-29')
})
test('penitipan menunggu pemeriksaan kode dan memindahkan hak verifikasi',()=>{
  const {db,finder,owner,staff,item}=setup()
  db.act(owner,3,'claim',{evidence:'Tanda A'})
  const c=item(finder).claims[0]
  db.act(finder,3,'deposit',{to:'satpam'})
  assert.equal(item(finder).holds,true)
  assert.equal(item(staff).deposit,null)
  assert.throws(()=>db.act(staff,3,'receive',{code:'salah'}))
  assert.throws(()=>db.act(finder,3,'approve',{claim:c.id,version:0,reason:'Sesuai'}))
  db.act(staff,3,'receive',{code:item(finder).deposit})
  assert.equal(item(staff).holds,true)
  assert.equal(item(finder).claims.length,0)
  assert.throws(()=>db.act(finder,3,'approve',{claim:c.id,version:0,reason:'Sesuai'}))
  db.act(staff,3,'approve',{claim:c.id,version:0,reason:'Tanda sesuai.'})
})
test('kode privat satu kali, dua pihak independen dan batas percobaan',()=>{
  const {db,finder,owner,other,item}=setup()
  db.act(owner,3,'claim',{evidence:'Tanda A'})
  const c=item(owner).claims[0], b={claim:c.id}
  assert.throws(()=>db.act(finder,3,'claim',{evidence:'milik sendiri'}))
  assert.throws(()=>db.act(owner,3,'claim',{evidence:'duplikat'}))
  assert.throws(()=>db.act(other,3,'message',{...b,text:'pesan'}))
  assert.equal(item(null).claims.length,0)
  assert.equal(item(null).secret,undefined)
  db.act(owner,3,'message',{...b,text:'Tambahan bukti'})
  assert.throws(()=>db.act(finder,3,'approve',{...b,reason:'Sesuai',version:0}))
  db.act(finder,3,'approve',{...b,reason:'Tanda cocok',version:1})
  assert.throws(()=>db.act(finder,3,'accept',b))
  assert.throws(()=>db.act(finder,3,'handover',{...b,code:'123456'}))
  db.act(owner,3,'accept',b)
  assert.equal(item(finder).claims[0].code,undefined)
  assert.throws(()=>db.act(owner,3,'handover',{...b,code:item(owner).claims[0].code}))
  for(let j=0;j<5;j++)assert.throws(()=>db.act(finder,3,'handover',{...b,code:'wrong'}))
  assert.throws(()=>db.act(finder,3,'handover',{...b,code:item(owner).claims[0].code}))
  db.act(owner,3,'renew',b)
  const code=item(owner).claims[0].code
  db.act(finder,3,'handover',{...b,code})
  assert.equal(item(owner).status,'Dikembalikan')
  assert.throws(()=>db.act(finder,3,'handover',{...b,code}))
  assert.equal(item(owner).claims[0].code,undefined)
})
test('persaingan dan keberatan membekukan persetujuan. Dua menit untuk menyanggah',t=>{
  const {db,finder,owner,other,admin,item}=setup()
  t.mock.method(Date,'now',()=>1000000)
  db.act(owner,3,'claim',{evidence:'Detail pertama'})
  const a=item(owner).claims[0]
  db.act(finder,3,'approve',{claim:a.id,version:0,reason:'Tampak sesuai'})
  db.act(other,3,'claim',{evidence:'Detail kedua'})
  const b=item(other).claims[0]
  function decide(who,action,c){db.act(who,3,action,{claim:c.id,version:item(who).claims.find(x=>x.id===c.id).version,reason:'Hasil pemeriksaan ciri khusus'})}
  assert.equal(item(owner).claims.length,1)
  assert.equal(item(admin).claims.length,2)
  assert.equal(item(owner).claims[0].state,'Menunggu')
  assert.throws(()=>decide(finder,'approve',a))
  assert.throws(()=>decide(admin,'approve',a))
  decide(admin,'reject',a);decide(admin,'approve',b)
  assert.throws(()=>db.act(other,3,'accept',{claim:b.id}))
  db.act(owner,3,'appeal',{claim:a.id,reason:'Saya memiliki bukti tambahan'})
  assert.equal(item(other).claims[0].state,'Menunggu')
  decide(admin,'reject',a);decide(admin,'approve',b)
  assert.throws(()=>db.act(owner,3,'appeal',{claim:a.id,reason:'Lagi'}))
  Date.now.mock.mockImplementation(()=>1120001)
  db.act(other,3,'accept',{claim:b.id})
  assert.ok(item(other).claims[0].code)
})
test('akun, aktivasi lewat review, laporan terkait, pengiriman ulang, moderasi dan reset',()=>{
  const state = createTestState()
  let lastOtp = null
  state.onOtpSent = payload => { lastOtp = payload }
  const db = createStore(state)
  const actor = id => db.user(db.auth('login', credentials(id)).token)
  const [owner, staff, admin] = ['nia', 'satpam', 'admin'].map(actor)
  const item = (u, id = 3) => db.snapshot(u).items.find(i => i.id === id)

  assert.throws(()=>db.auth('login',credentials('kebersihan')), { status: 403 })
  assert.throws(()=>db.reviewRegistration(owner,'kebersihan',{decision:'approve',reason:'Coba'}))
  db.reviewRegistration(admin,'kebersihan',{decision:'approve',reason:'Data petugas terverifikasi'})
  assert.ok(db.auth('login',credentials('kebersihan')).token)

  const reg={name:'Demo',identityType:'NIM',identityNumber:'241401999',whatsapp:'0812-3456-7890',email:'demo@example.test',requestedRole:'user',password:'dummy1234',privacyConsent:true,waOptIn:true,honestyPledge:true}
  const pending=db.auth('register',reg,{ip:'10.0.0.1'})
  assert.equal(pending.status,'PENDING_OTP')
  assert.equal(pending.whatsapp,'6281234567890')
  assert.throws(()=>db.auth('login',{login:'241401999',password:reg.password}), { status: 403 })

  db.verifyOtp({whatsapp:'+62 812 3456 7890',code:lastOtp.code})
  assert.throws(()=>db.auth('login',{login:'241401999',password:reg.password}), { status: 403 })
  db.reviewRegistration(admin,pending.accountId,{decision:'approve',reason:'Identitas mahasiswa sesuai'})

  const session=db.auth('login',{login:'6281234567890',password:reg.password})
  assert.equal(db.user(session.token).role,'user')
  assert.throws(()=>db.auth('register',reg,{ip:'10.0.0.2'}), { status: 409 })
  assert.throws(()=>db.auth('login',{login:'241401999',password:'salah'}), { status: 401 })
  db.logout(session.token);assert.equal(db.user(session.token),undefined)

  const body={type:'temuan',cat:'Dompet',name:'Dompet',loc:'Perpus',color:'Biru',date:'2024-12-01',secret:'Ciri privat',linkedLost:2,requestId:'satu'}
  const first=db.create(staff,body);assert.equal(first.id,db.create(staff,body).id)
  assert.equal(item(staff,first.id).secret,'Ciri privat')
  assert.equal(item(owner,first.id).secret,undefined)
  assert.ok(db.snapshot(owner).notices.some(n=>n.item===first.id))
  assert.throws(()=>db.act(admin,first.id,'archive',{reason:'Sembunyikan'}))
  db.act(admin,4,'archive',{reason:'Laporan ganda'})
  assert.equal(item(owner,4),undefined)
  assert.equal(createStore(createTestState()).snapshot(null).items.length,6)
})
test('Express menerima sesi dan memisahkan data privat lewat HTTP',async()=>{
  const socketPath=process.platform==='win32'?'\\\\.\\pipe\\findback-'+randomUUID():join(tmpdir(),'findback-'+randomUUID()+'.sock')
  const server=createApi(createStore(createTestState())).listen(socketPath)
  try{
    await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)})
    const call=(path,method='GET',body,token)=>new Promise((resolve,reject)=>{
      const req=http.request({socketPath,path,method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})}},res=>{
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => {
          const bytes = Buffer.concat(chunks)
          resolve({ status: res.statusCode, headers: res.headers, bytes, json: () => JSON.parse(bytes) })
        })
      })
      req.on('error',reject);req.end(body?JSON.stringify(body):undefined)
    })
    assert.equal((await call('/items/3/claim','POST',{evidence:'x'})).status,401)
    assert.equal((await call('/sessions/demo','POST',{id:'admin'})).status,404)
    const {token} = await (await call('/sessions/login','POST',credentials('nia'))).json()
    assert.equal((await call('/items/3/claim','POST',{evidence:'Kunci berciri khusus'},token)).status,204)
    const own=await (await call('/state','GET',null,token)).json()
    assert.equal(own.items.find(i=>i.id===3).claims.length,1)
    const pub=await (await call('/state')).json()
    assert.ok(pub.catalog.categories.includes('Dompet'))
    assert.ok(pub.catalog.locations.length > 0)
    assert.ok(pub.catalog.storageLocations.includes('Pos keamanan fakultas'))
    assert.ok(pub.catalog.storageLocations.includes('Ruang petugas kebersihan'))
    assert.ok(pub.catalog.areas.some(area => area.id === 'lab'))
    assert.match(pub.catalog.today, /^\d{4}-\d{2}-\d{2}$/)
    assert.ok(pub.items.every(item => item.dateLabel))
    assert.equal(pub.catalog.areas[0].keys, undefined)
    assert.equal(pub.items.find(i=>i.id===3).claims.length,0)
    const {token: staffToken} = await (await call('/sessions/login', 'POST', credentials('satpam'))).json()
    const storage = () => call('/state', 'GET', null, staffToken)
      .then(result => result.json().items.find(i => i.id === 1).storage)
    const saveLocation = location => call('/items/1/storage', 'POST', {location}, staffToken)
    const preset = pub.catalog.storageLocations[1]
    assert.equal((await saveLocation(preset)).status, 204)
    assert.equal(await storage(), preset)
    assert.equal((await saveLocation('   ')).status, 400)
    assert.equal(await storage(), preset)
    assert.equal((await saveLocation('  Lemari inventaris lantai 2  ')).status, 204)
    assert.equal(await storage(), 'Lemari inventaris lantai 2')
    const search = async (query, session) => {
      const result = await call('/items?' + query, 'GET', null, session)
      assert.equal(result.status, 200)
      return result.json()
    }
    assert.deepEqual(await search('q=%20HONDA%20&type=temuan&cat=Kunci&area=parkiran&date=2026-11-29'), { ids: [3] })
    assert.deepEqual(await search('q=HONDA&area=lab'), { ids: [] })
    assert.deepEqual(await search('archive=true'), { ids: [6] })
    assert.deepEqual(await search('q=Honda', token), { ids: [3] })
    assert.equal((await call('/items/3/edit-report','POST',{version:0,loc:'Lab'},token)).status,403)
    assert.equal((await call('/items/2/edit-report','POST',{version:0,loc:'Lab'},token)).status,204)
    assert.equal((await (await call('/state')).json()).items.find(i=>i.id===2).loc,'Lab')

    const claim = own.items.find(i => i.id === 3).claims[0].id
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aAfsAAAAASUVORK5CYII='
    const upload = (body, actor = token) => call('/items/3/message', 'POST', {claim, ...body}, actor)
    const login = async id => (await (await call('/sessions/login', 'POST', credentials(id))).json()).token
    const [finderToken, otherToken, adminToken] = await Promise.all(['ari', 'bima', 'admin'].map(login))

    const publicPhoto = '/items/2/photo'
    const photoReview = '/admin/reports/2/photo'
    const moderate = (body, actor = adminToken) => call('/items/2/moderate-photo', 'POST', body, actor)
    const review = () => call(photoReview, 'GET', null, adminToken)
    const before = await call(publicPhoto)
    assert.equal(before.status, 200)
    assert.equal((await call(photoReview)).status, 401)
    assert.equal((await call(photoReview, 'GET', null, token)).status, 403)
    const initial = (await review()).json()
    assert.equal(initial.original, 'data:image/jpeg;base64,' + before.bytes.toString('base64'))
    assert.deepEqual(initial.history, [])
    const area = {x: 0.1, y: 0.1, width: 0.4, height: 0.2}
    const moderation = {revision: initial.revision, areas: [area], reason: 'Menutupi identitas pada foto'}
    assert.equal((await moderate(moderation, token)).status, 403)
    assert.equal((await moderate({...moderation, areas: [{...area, width: 2}]})).status, 400)
    assert.equal((await moderate({...moderation, reason: ' '})).status, 400)
    assert.equal((await call(photoReview + '/preview', 'POST', moderation, token)).status, 403)
    const preview = await call(photoReview + '/preview', 'POST', moderation, adminToken)
    assert.equal(preview.status, 200)
    assert.notDeepEqual(preview.bytes, before.bytes)
    assert.deepEqual((await call(publicPhoto)).bytes, before.bytes)
    assert.equal((await moderate(moderation)).status, 204)
    assert.equal((await moderate(moderation)).status, 409)
    const after = await call(publicPhoto)
    assert.deepEqual(after.bytes, preview.bytes)
    assert.equal(after.headers['cache-control'], 'no-store')
    const reviewed = (await review()).json()
    assert.equal(reviewed.original, initial.original)
    assert.deepEqual(reviewed.areas, [area])
    assert.equal(reviewed.history[0].reason, moderation.reason)
    const forOwner = (await call('/state', 'GET', null, token)).json()
    assert.ok(forOwner.notices.some(notice => notice.item === 2 && notice.text.includes('menyamarkan')))
    const forPublic = (await call('/state')).json()
    assert.equal(forPublic.items.find(i => i.id === 2).photo, '/api/items/2/photo?v=1')
    assert.ok(!JSON.stringify(forPublic).includes(moderation.reason))
    assert.ok(!JSON.stringify(forPublic).includes(initial.original))

    const replacement = 'data:image/jpeg;base64,' + (await call('/items/4/photo')).bytes.toString('base64')
    const reportVersion = forOwner.items.find(i => i.id === 2).reportVersion
    assert.equal((await call('/items/2/edit-report', 'POST', {version: reportVersion, photo: replacement}, token)).status, 204)
    assert.equal((await call(publicPhoto)).status, 404)
    const pendingPhoto = (await review()).json()
    assert.equal(pendingPhoto.original, replacement)
    assert.deepEqual(pendingPhoto.areas, [])
    assert.equal(pendingPhoto.history[0].reason, moderation.reason)
    assert.equal((await moderate({...moderation, revision: pendingPhoto.revision})).status, 204)
    assert.equal((await call(publicPhoto)).status, 200)
    assert.equal((await call('/items/2/cancel-report','POST',{},token)).status,204)
    assert.equal((await (await call('/state')).json()).items.some(i=>i.id===2),false)
    assert.deepEqual(await search('q=Dompet%20cokelat&archive=true', token), { ids: [] })
    assert.equal((await call(publicPhoto)).status, 404)

    const sent = {image: {data: png, type: 'image/png'}, requestId: 'gambar-pertama'}
    assert.equal((await upload(sent, otherToken)).status, 403)
    assert.equal((await upload({})).status, 400)
    const mismatch = await upload({image: {data: png, type: 'image/webp'}})
    assert.equal(mismatch.status, 400)
    assert.equal(mismatch.json().error, 'Format gambar tidak didukung.')
    const tooLarge = await upload({image: {data: Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64'), type: 'image/png'}})
    assert.equal(tooLarge.status, 413)
    assert.equal(tooLarge.json().error, 'Ukuran gambar melebihi batas maksimal 5 MB.')
    assert.equal((await upload(sent)).status, 204)
    assert.equal((await upload(sent)).status, 204)
    assert.equal((await upload({...sent, requestId: 'gambar-kedua', text: 'Foto tambahan'})).status, 204)
    const updated = (await call('/state', 'GET', null, token)).json().items.find(i => i.id === 3).claims[0]
    assert.equal(updated.version, 2)
    assert.deepEqual(updated.messages.map(message => message.text), ['', 'Foto tambahan'])
    assert.ok(updated.messages.every(message => message.hasImage && !message.image && !message.requestId))
    const path = `/items/3/claims/${claim}/messages/${updated.messages[0].id}/image`
    const download = actor => call(path, 'GET', null, actor)
    const image = await download(token)
    assert.equal(image.status, 200)
    assert.equal(image.headers['content-type'], 'image/png')
    assert.equal(image.headers['cache-control'], 'no-store')
    assert.equal(image.bytes.toString('base64'), png)
    assert.equal((await download(finderToken)).status, 200)
    assert.equal((await download()).status, 401)
    assert.equal((await download(otherToken)).status, 404)
    assert.equal((await download(adminToken)).status, 403)
    assert.equal((await call('/items/3/claim', 'POST', {evidence: 'Bukti lain'}, otherToken)).status, 204)
    // CBAC: meskipun masuk mediasi, admin wajib mengajukan akses kasus + alasan sebelum membaca lampiran chat
    assert.equal((await download(adminToken)).status, 403)
    assert.equal((await call('/admin/cases/chat-access', 'POST', {reportId: 3, claimId: claim, caseType: 'arbitration', reason: 'Pemeriksaan bukti persaingan'}, adminToken)).status, 201)
    assert.equal((await download(adminToken)).status, 200)
    assert.equal((await download(otherToken)).status, 404)

    assert.equal((await call('/session', 'DELETE', null, token)).status, 204)
    const signedOut = await (await call('/state', 'GET', null, token)).json()
    assert.equal(signedOut.user, null)
  }finally{server.closeAllConnections();server.close()}
})

test('pengingat, arsip dan pengaktifan kembali berdasarkan aktivitas laporan', t=>{
  const day=86400000
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const {db,owner,other,item}=setup()
  for(const days of [7,7]){
    now+=days*day
    const notices=db.snapshot(owner).notices.filter(n=>n.item===2)
    assert.match(notices[0].text,/Konfirmasi/)
    assert.equal(db.snapshot(owner).notices.length,notices.length)
  }
  now+=16*day
  assert.equal(item(null,2).inactive,true)
  assert.equal(item(null,3).inArchive,false)
  assert.throws(()=>db.act(other,2,'still-lost',{}))
  db.act(owner,2,'still-lost',{})
  assert.equal(item(null,2).status,'Dicari')
  db.act(owner,2,'found-elsewhere',{})
  assert.equal(item(null,2).status,'Sudah ditemukan')
  assert.throws(()=>db.act(owner,2,'still-lost',{}))
})

test('pengingat klaim 24/48 jam dan keputusan admin pada 72 jam',t=>{
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const {db,owner,finder,admin,item}=setup()
  db.act(owner,3,'claim',{evidence:'Bukti privat'})
  for(const hours of [24,48]){
    now+=86400000
    const notes=db.snapshot(finder).notices
    assert.ok(notes.some(n=>n.text.includes(hours+' jam')))
    assert.equal(notes.length,db.snapshot(finder).notices.length)
  }
  now+=86400000
  const c=item(admin).claims[0]
  assert.equal(item(finder).reviewer,false)
  db.act(admin,3,'approve',{claim:c.id,reason:'Sesuai catatan',version:c.version})
  assert.equal(item(owner).status,'Klaim disetujui')
})

test('petugas memiliki hak pribadi; penugasan titipan mencegah konflik kepentingan',()=>{
  const {db,staff,finder,item}=setup()
  const report=db.create(staff,{type:'hilang',cat:'Dompet',name:'Dompet saya',color:'Hitam',loc:'Lab',date:'2024-12-03'})
  assert.equal(item(staff,report.id).owner,'saya')
  db.act(staff,3,'claim',{evidence:'Ciri milik saya'})
  assert.throws(()=>db.act(finder,3,'deposit',{to:'satpam'}))
  assert.equal(item(staff).reviewer,false)
  assert.throws(()=>db.act(staff,1,'claim',{evidence:'Barang dalam inventaris sendiri'}))
  db.act(staff,1,'storage',{location:'Laci A'})
  assert.equal(item(staff,1).storage,'Laci A')
  assert.equal(item(null,1).storage,undefined)
})

test('temuan terkait tidak membuktikan kepemilikan; penutupan mengikuti penerima fisik',t=>{
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const {db,owner,staff,admin,item}=setup()
  const {id}=db.create(staff,{type:'temuan',cat:'Dompet',name:'Dompet cokelat',color:'Cokelat',loc:'Ruang baca',date:'2024-11-27',secret:'Isi rahasia',linkedLost:2})
  assert.ok(db.snapshot(owner).matches.find(m=>m.found===id && m.lost===2).reasons.includes('warna'))
  assert.equal(item(owner,2).related[0].id,id)
  db.act(owner,id,'claim',{evidence:'Isi rahasia'})
  now+=31*86400000
  assert.equal(item(owner,2).status,'Dicari')
  const c=item(admin,id).claims[0]
  db.act(admin,id,'approve',{claim:c.id,version:c.version,reason:'Cocok'})
  db.act(owner,id,'accept',{claim:c.id})
  db.act(staff,id,'handover',{claim:c.id,code:item(owner,id).claims[0].code})
  assert.equal(item(null,2).status,'Sudah ditemukan')
  assert.equal(item(null,id).inArchive,true)
})

test('pengaduan privat sesudah selesai menghasilkan tindak lanjut tanpa membuka klaim biasa',()=>{
  const {db,owner,other,admin,item}=setup()
  assert.equal(item(null,6).inArchive,true)
  assert.throws(()=>db.act(owner,6,'claim',{evidence:'klaim biasa'}))
  db.act(owner,6,'complain',{text:'Ada nomor seri fiktif yang sesuai'})
  assert.equal(item(null,6).complaints.length,0)
  assert.equal(item(other,6).complaints.length,0)
  assert.throws(()=>db.act(owner,6,'complain',{text:'duplikat'}))
  const c=item(admin,6).complaints[0]
  assert.throws(()=>db.act(other,6,'resolve-complaint',{id:c.id,reason:'x'}))
  db.act(admin,6,'resolve-complaint',{id:c.id,reason:'Pemeriksaan lanjutan di pos fakultas.'})
  assert.ok(item(owner,6).complaints[0].result)
  assert.equal(item(owner,6).status,'Dikembalikan')
  assert.throws(()=>db.act(admin,6,'archive',{reason:'Hapus'}))
})

test('pelapor dapat mengoreksi data laporan dan perubahan disimpan secara atomik',()=>{
  const {db,owner,other,item}=setup()
  const initial=item(owner,2)
  assert.equal(initial.editMode,'full')
  assert.equal(item(other,2).editMode,null)
  assert.throws(()=>db.act(other,2,'edit-report',{version:0,loc:'Lab'}),{status:403})
  assert.throws(()=>db.act(owner,2,'edit-report',{version:0,loc:'Lab',cat:'Tidak valid'}),{status:400})
  assert.equal(item(owner,2).loc,initial.loc)

  db.act(owner,2,'edit-report',{version:0,loc:'Laboratorium Fasilkom-TI - Lab Pemrograman',secret:'Tanda privat baru',photo:null})
  const updated=item(owner,2)
  assert.equal(updated.editSecret,'Tanda privat baru')
  assert.equal(updated.photo,undefined)
  assert.equal(updated.reportVersion,1)
  assert.equal(updated.type,initial.type)
  assert.equal(item(null,2).editSecret,undefined)
  assert.match(updated.log.at(-1),/memperbarui laporan \(lokasi, ciri khusus rahasia, foto\)/)
  assert.throws(()=>db.act(owner,2,'edit-report',{version:0,loc:'Pendopo'}),{status:409})
  const logLength=updated.log.length
  db.act(owner,2,'edit-report',{version:1,loc:updated.loc})
  assert.equal(item(owner,2).log.length,logLength)
  assert.equal(item(owner,2).reportVersion,1)
})

test('penitipan dan verifikasi membatasi edit, persetujuan dan pengembalian menguncinya',()=>{
  const {db,finder,owner,staff,item}=setup()
  db.act(finder,3,'deposit',{to:'satpam'})
  const pending=item(finder)
  assert.equal(pending.editMode,'limited')
  assert.throws(()=>db.act(finder,3,'edit-report',{version:0,name:'Nama baru',loc:'Parkir B'}),{status:409})
  assert.throws(()=>db.act(finder,3,'cancel-report',{}),{status:409})
  db.act(finder,3,'edit-report',{version:0,loc:'Parkir B'})
  assert.equal(item(finder).deposit,pending.deposit)

  db.act(staff,3,'receive',{code:pending.deposit})
  assert.throws(()=>db.act(finder,3,'cancel-report',{}),{status:409})
  db.act(owner,3,'claim',{evidence:'Tanda khusus pemilik'})
  const claim=item(staff).claims[0]
  db.act(finder,3,'edit-report',{version:1,desc:'Koreksi deskripsi publik'})
  assert.match(item(staff).log.at(-1),/memperbarui laporan \(deskripsi publik\)/)
  assert.ok(db.snapshot(owner).notices.some(n=>n.item===3 && n.text.includes('memperbarui')))
  assert.throws(()=>db.act(staff,3,'approve',{claim:claim.id,reason:'Sesuai',version:claim.version}),{status:409})
  db.act(staff,3,'approve',{claim:claim.id,reason:'Sesuai',version:claim.version+1})
  assert.equal(item(finder).editMode,null)
  assert.throws(()=>db.act(finder,3,'edit-report',{version:2,loc:'Parkir C'}),{status:409})
  assert.throws(()=>db.act(finder,3,'cancel-report',{}),{status:409})
  db.act(owner,3,'accept',{claim:claim.id})
  db.act(staff,3,'handover',{claim:claim.id,code:item(owner).claims[0].code})
  assert.equal(item(finder).status,'Dikembalikan')
  assert.equal(item(finder).editMode,null)
  assert.throws(()=>db.act(finder,3,'cancel-report',{}),{status:409})
})

test('pembatalan mempertahankan riwayat privat dan mencabut laporan dari pencarian',()=>{
  const {db,finder,owner,other,admin,item}=setup()
  const {id}=db.create(finder,{type:'temuan',cat:'Dompet',name:'Dompet cokelat',color:'Cokelat',loc:'Lab',date:'2024-11-27',secret:'Tanda privat',linkedLost:2})
  assert.ok(db.snapshot(owner).matches.some(match=>match.found===id))
  assert.ok(item(owner,2).related.some(found=>found.id===id))
  assert.throws(()=>db.act(other,id,'cancel-report',{}),{status:403})
  db.act(finder,id,'cancel-report',{})

  assert.equal(item(finder,id).status,'Laporan dibatalkan')
  assert.equal(item(admin,id).cancelled,true)
  assert.match(item(admin,id).log.at(-1),/dibatalkan oleh pelapor/)
  assert.equal(item(null,id),undefined)
  assert.equal(item(owner,id),undefined)
  assert.equal(item(owner,2).related.some(found=>found.id===id),false)
  assert.equal(db.snapshot(owner).matches.some(match=>match.found===id),false)
  assert.throws(()=>db.act(finder,id,'edit-report',{version:0,loc:'Pendopo'}),{status:404})
})

test('transaksi temuan tertaut membatasi edit dan pembatalan laporan kehilangan',()=>{
  const {db,owner,staff,item}=setup()
  const {id}=db.create(staff,{type:'temuan',cat:'Dompet',name:'Dompet cokelat',color:'Cokelat',loc:'Lab',date:'2024-11-27',secret:'Tanda privat',linkedLost:2})
  db.act(owner,id,'claim',{evidence:'Ciri pemilik'})
  assert.equal(item(owner,2).editMode,'limited')
  assert.throws(()=>db.act(owner,2,'cancel-report',{}),{status:409})
  const claim=item(staff,id).claims[0]
  db.act(staff,id,'approve',{claim:claim.id,reason:'Sesuai',version:claim.version})
  assert.equal(item(owner,2).editMode,null)
  assert.throws(()=>db.act(owner,2,'edit-report',{version:0,loc:'Pendopo'}),{status:409})
})

test('chat laporan ke pemilik atau pelapor kehilangan dan notifikasi chat terpisah',()=>{
  const {db,finder,owner,other,item}=setup()
  assert.equal(db.snapshot(null).chatUnread,0)
  assert.equal(item(null,3).contactPeer,null)
  assert.equal(item(owner,3).contactPeer.id,'ari')
  assert.equal(item(finder,2).contactPeer.id,'nia')

  assert.throws(()=>db.sendDirectMessage(owner,other.id,{text:'Chat acak tanpa laporan',itemId:3}),{status:409})
  assert.throws(()=>db.sendDirectMessage(owner,finder.id,{text:'Tanpa laporan'}),{status:400})

  db.sendDirectMessage(owner,finder.id,{text:'Halo, apakah kunci masih disimpan?',itemId:3})
  assert.equal(db.snapshot(owner).chatUnread,0)
  assert.equal(db.snapshot(finder).chatUnread,1)
  assert.equal(db.snapshot(other).directChats.length,0)
  assert.equal(db.snapshot(finder).directChats[0].itemId,3)

  db.readDirectChat(finder,owner.id,{itemId:3})
  assert.equal(db.snapshot(finder).chatUnread,0)

  db.sendDirectMessage(finder,owner.id,{text:'Masih saya simpan, silakan ajukan klaim ya.',itemId:3})
  assert.equal(db.snapshot(owner).chatUnread,1)

  db.act(owner,3,'claim',{evidence:'Ada goresan huruf A'})
  const claim=item(finder).claims[0]
  const noticeCountBefore=db.snapshot(finder).notices.length
  db.act(owner,3,'message',{claim:claim.id,text:'Ini detail tambahannya'})
  assert.equal(db.snapshot(finder).notices.length,noticeCountBefore+1)
  db.act(owner,3,'message',{claim:claim.id,text:'Pesan kedua di percakapan sama tidak menambah entri notifikasi'})
  assert.equal(db.snapshot(finder).notices.length,noticeCountBefore+1)
  assert.equal(db.snapshot(finder).chatUnread,2)
  assert.equal(item(finder).claims[0].unread,2)

  db.act(finder,3,'read-chat',{claim:claim.id})
  assert.equal(db.snapshot(finder).chatUnread,0)
  assert.equal(item(finder).claims[0].unread,0)
})

test('M1A: registrasi, normalisasi WA, OTP (HMAC/5mnt/5x salah/cooldown/3 per jam), sinyal duplikat, multi-admin, dan bukti opsional',async(t)=>{
  let now = 2_000_000
  t.mock.method(Date, 'now', () => now)
  const state = createTestState()
  // Tambah admin kedua yang aktif untuk memastikan semua admin aktif melihat antrean
  state.accounts.set('admin2', {
    id: 'admin2', name: 'Admin Kedua', email: 'admin2@findback.test', role: 'admin',
    status: 'ACTIVE', active: true, hash: scryptSync('Kampus-admin2-26', 'admin2', 32),
  })
  const sent = []
  state.onOtpSent = payload => sent.push(payload)
  const db = createStore(state)
  const admin1 = db.user(db.auth('login', credentials('admin')).token)
  const admin2 = db.user(db.auth('login', { login: 'admin2@findback.test', password: 'Kampus-admin2-26' }).token)

  // Admin tidak dapat dibuat lewat registrasi publik
  const baseReg = {
    name: 'Sari', identityType: 'NIP', identityNumber: '198801012015042001',
    whatsapp: '+62 813-9999-1111', email: 'sari@usu.ac.id', requestedRole: 'user',
    password: 'PasswordKuat123', privacyConsent: true, waOptIn: true, honestyPledge: true,
  }
  assert.throws(() => db.auth('register', { ...baseReg, requestedRole: 'admin' }, { ip: '1.1.1.1' }), { status: 400 })

  // Flag bukti status default mati
  const tinyJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
  assert.throws(() => db.auth('register', { ...baseReg, proofAttachment: tinyJpeg }, { ip: '1.1.1.1' }), { status: 400 })

  // Aktifkan flag bukti status sementara
  process.env.ENABLE_REGISTRATION_PROOF = 'true'
  try {
    const r = db.auth('register', { ...baseReg, proofAttachment: tinyJpeg }, { ip: '1.1.1.1' })
    assert.equal(r.status, 'PENDING_OTP')
    assert.equal(r.whatsapp, '6281399991111')
    assert.equal(sent.length, 1)

    // Cooldown 60 detik sebelum kirim ulang
    now += 30_000
    assert.throws(() => db.resendOtp({ whatsapp: '081399991111' }, { ip: '1.1.1.1' }), { status: 429 })

    // Lewat 60 detik -> kirim ulang ke-2 berhasil
    now += 31_000
    db.resendOtp({ whatsapp: '081399991111' }, { ip: '1.1.1.1' })
    assert.equal(sent.length, 2)
    // OTP lama sudah tidak berlaku (sekali pakai / diganti)
    assert.throws(() => db.verifyOtp({ whatsapp: '6281399991111', code: sent[0].code }), { status: 400 })

    // 4 kali salah lagi (total 5 kali salah termasuk kode lama) mengunci OTP
    for (let k = 0; k < 4; k++) {
      assert.throws(() => db.verifyOtp({ whatsapp: '081399991111', code: '000000' }), { status: 400 })
    }
    assert.throws(() => db.verifyOtp({ whatsapp: '081399991111', code: sent[1].code }), { status: 429 })

    // Kirim ulang ke-3 berhasil, lalu ke-4 dalam 1 jam ditolak (maks 3/jam)
    now += 61_000
    db.resendOtp({ whatsapp: '081399991111' }, { ip: '1.1.1.1' })
    assert.equal(sent.length, 3)
    now += 61_000
    assert.throws(() => db.resendOtp({ whatsapp: '081399991111' }, { ip: '1.1.1.1' }), { status: 429 })

    // Verifikasi OTP ke-3 sukses -> PENDING_APPROVAL
    const verified = db.verifyOtp({ whatsapp: '6281399991111', code: sent[2].code })
    assert.equal(verified.status, 'PENDING_APPROVAL')
    // Sekali pakai: verifikasi ulang gagal
    assert.throws(() => db.verifyOtp({ whatsapp: '6281399991111', code: sent[2].code }), { status: 400 })

    // Percobaan duplikat WA dengan format berbeda (08...) dicatat sebagai sinyal tinjauan, bukan sanksi otomatis
    assert.throws(() => db.auth('register', {
      ...baseReg, name: 'Peniru', identityNumber: '198801012015042099',
      whatsapp: '081399991111', email: 'peniru@usu.ac.id', proofAttachment: undefined,
    }, { ip: '2.2.2.2' }), { status: 409 })

    // Kedua admin aktif melihat antrean, sinyal duplikat, dan bukti status sebelum keputusan
    const q1 = db.snapshot(admin1).registrations.find(x => x.id === r.accountId)
    const q2 = db.snapshot(admin2).registrations.find(x => x.id === r.accountId)
    assert.equal(q1.status, 'PENDING_APPROVAL')
    assert.equal(q2.status, 'PENDING_APPROVAL')
    assert.equal(q1.duplicateSignals.length, 1)
    assert.equal(q1.proofAttachment, tinyJpeg)

    // Tolak wajib alasan -> status REJECTED & bukti status otomatis dihapus
    assert.throws(() => db.reviewRegistration(admin2, r.accountId, { decision: 'reject', reason: '' }), { status: 400 })
    db.reviewRegistration(admin2, r.accountId, { decision: 'reject', reason: 'Foto identitas buram' })
    const afterReject = db.snapshot(admin1).registrations.find(x => x.id === r.accountId)
    assert.equal(afterReject.status, 'REJECTED')
    assert.equal(afterReject.proofAttachment, null)

    // Pengajuan ulang terbatas setelah REJECTED (lompat > 1 jam untuk reset limit OTP)
    now += 3_700_000
    const resub = db.auth('register', { ...baseReg, name: 'Sari Perbaikan', proofAttachment: undefined }, { ip: '3.3.3.3' })
    assert.equal(resub.status, 'PENDING_OTP')
    db.verifyOtp({ whatsapp: '6281399991111', code: sent[3].code })
    db.reviewRegistration(admin1, r.accountId, { decision: 'approve', reason: 'Data sudah jelas' })
    const activeSession = db.auth('login', { login: '081399991111', password: baseReg.password })
    assert.equal(db.user(activeSession.token).id, r.accountId)

    // Penangguhan (SUSPENDED) mencabut sesi aktif dan memblokir aksi privat
    db.reviewRegistration(admin2, r.accountId, { decision: 'suspend', reason: 'Pelanggaran tata tertib' })
    assert.equal(db.user(activeSession.token), undefined)
    assert.throws(() => db.auth('login', { login: '081399991111', password: baseReg.password }), { status: 403 })
  } finally {
    delete process.env.ENABLE_REGISTRATION_PROOF
  }

  // Pastikan celah /staff/:id/activate sudah tertutup (404) lewat HTTP Express
  const socketPath = process.platform === 'win32' ? '\\\\.\\pipe\\findback-m1a-' + randomUUID() : join(tmpdir(), 'findback-m1a-' + randomUUID() + '.sock')
  const server = createApi(db).listen(socketPath)
  try {
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject) })
    const adminToken = db.auth('login', credentials('admin')).token
    const status = await new Promise((resolve, reject) => {
      const req = http.request({ socketPath, path: '/staff/kebersihan/activate', method: 'POST', headers: { Authorization: 'Bearer ' + adminToken } }, res => {
        res.resume(); res.on('end', () => resolve(res.statusCode))
      })
      req.on('error', reject); req.end()
    })
    assert.equal(status, 404)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})

test('M1B: migrasi hash bcrypt, sesi kedaluwarsa, penguncian login, lupa sandi, ganti WA, profil lama, sengketa identitas, dan penyamaran WA', (t) => {
  let now = 5_000_000
  t.mock.method(Date, 'now', () => now)
  const state = createTestState()
  const sent = []
  state.onOtpSent = payload => sent.push(payload)
  const db = createStore(state)

  // 1. Migrasi hash lama (scrypt 32 byte) -> bcrypt otomatis saat login berhasil
  assert.equal(state.accounts.get('ari').hash.length, 32)
  const ariLogin = db.auth('login', credentials('ari'), { ip: '9.9.9.1' })
  assert.equal(state.accounts.get('ari').hash.length, 60)
  assert.ok(state.accounts.get('ari').hash.toString('utf8').startsWith('$2'))

  // 2. Akun lama tanpa WA diminta lengkapi profil; admin/petugas lama tetap aktif; akun belum disetujui tetap PENDING_APPROVAL
  assert.equal(ariLogin.user.needsProfileCompletion, true)
  const adminLogin = db.auth('login', credentials('admin'), { ip: '9.9.9.1' })
  const staffLogin = db.auth('login', credentials('satpam'), { ip: '9.9.9.1' })
  assert.equal(adminLogin.user.needsProfileCompletion, false)
  assert.equal(staffLogin.user.needsProfileCompletion, false)
  assert.throws(() => db.auth('login', credentials('kebersihan'), { ip: '9.9.9.1' }), { status: 403 })

  // Lengkapi profil akun lama -> WA tersamar di profil sendiri, tidak muncul di user lain
  const ariUser = db.user(ariLogin.token)
  const completed = db.completeProfile(ariUser, { whatsapp: '0812-7777-8888' })
  assert.equal(completed.user.needsProfileCompletion, false)
  assert.equal(completed.user.maskedWhatsapp, '+62812****8888')
  const niaLogin = db.auth('login', credentials('nia'), { ip: '9.9.9.2' })
  const niaSnap = db.snapshot(db.user(niaLogin.token))
  assert.equal(JSON.stringify(niaSnap).includes('6281277778888'), false)
  assert.equal(db.snapshot(db.user(adminLogin.token)).registrations.find(r => r.id === 'ari').whatsapp, '6281277778888')

  // 3. Pembatasan percobaan login & penguncian sementara 15 menit
  for (let k = 0; k < 4; k++) {
    assert.throws(() => db.auth('login', { login: 'nia@findback.test', password: 'salah' }, { ip: '8.8.8.8' }), { status: 401 })
  }
  assert.throws(() => db.auth('login', { login: 'nia@findback.test', password: 'salah' }, { ip: '8.8.8.8' }), { status: 429 })
  assert.throws(() => db.auth('login', credentials('nia'), { ip: '8.8.8.8' }), { status: 429 })
  now += 15 * 60_000 + 1
  assert.ok(db.auth('login', credentials('nia'), { ip: '8.8.8.8' }).token)

  // 4. Lupa sandi lewat OTP WA -> cabut semua sesi lama
  const forgot = db.forgotPassword({ login: 'ari@findback.test' }, { ip: '9.9.9.3' })
  assert.equal(forgot.maskedWhatsapp, '+62812****8888')
  db.resetPassword({ login: 'ari@findback.test', code: sent.at(-1).code, newPassword: 'SandiBaru2026' })
  assert.equal(db.user(ariLogin.token), undefined)
  const ariNewLogin = db.auth('login', { login: 'ari@findback.test', password: 'SandiBaru2026' }, { ip: '9.9.9.3' })
  assert.ok(ariNewLogin.token)

  // 5. Ganti nomor WA = OTP di nomor baru + persetujuan ulang + cabut sesi
  now += 61_000
  const waReq = db.requestWhatsappChange(db.user(ariNewLogin.token), { newWhatsapp: '+62 815-1111-2222' }, { ip: '9.9.9.4' })
  assert.equal(waReq.maskedWhatsapp, '+62815****2222')
  const waDone = db.verifyWhatsappChange(db.user(ariNewLogin.token), { code: sent.at(-1).code })
  assert.equal(waDone.status, 'PENDING_APPROVAL')
  assert.equal(db.user(ariNewLogin.token), undefined)

  // 6. Sengketa identitas ("akun atas nama saya dipakai orang lain") -> antrean admin -> tangguhkan akun terkait
  const dispute = db.reportIdentityDispute({
    reporterName: 'Nia Asli', identityType: 'NIM', identityNumber: '241401002',
    contactWhatsapp: '081900001111', description: 'NIM saya dipakai orang lain.',
  })
  const adminUser = db.user(adminLogin.token)
  assert.ok(db.snapshot(adminUser).identityDisputes.some(d => d.id === dispute.id && d.status === 'OPEN'))
  db.resolveIdentityDispute(adminUser, dispute.id, { resolution: 'Identitas terverifikasi milik pelapor, akun lama ditangguhkan', suspendAccount: true })
  assert.equal(db.user(niaLogin.token), undefined)
  assert.throws(() => db.auth('login', credentials('nia'), { ip: '8.8.8.8' }), { status: 403 })

  // 7. Sesi kedaluwarsa setelah 24 jam & logoutAll mencabut semua sesi
  const staffLogin2 = db.auth('login', credentials('satpam'), { ip: '9.9.9.5' })
  db.logoutAll(db.user(staffLogin.token))
  assert.equal(db.user(staffLogin.token), undefined)
  assert.equal(db.user(staffLogin2.token), undefined)
  const fresh = db.auth('login', credentials('satpam'), { ip: '9.9.9.5' })
  now += 24 * 3_600_000 + 1
  assert.equal(db.user(fresh.token), undefined)
})

test('M2: WhatsAppProvider, outbox idempoten & retry eksponensial, konten aman, preferensi, notif akun in-app, dan guard /dev/wa-outbox', async (t) => {
  let now = 8_000_000
  t.mock.method(Date, 'now', () => now)
  const state = createTestState()
  state.accounts.get('ari').whatsapp = '6281111111111'
  state.accounts.get('nia').whatsapp = '6282222222222'
  state.accounts.get('admin').whatsapp = '6283333333333'

  let failProvider = true
  const customProvider = {
    name: 'mock',
    async sendTemplate() {
      if (failProvider) throw new Error('Provider sementara down')
      return { ok: true, provider: 'mock', messageId: 'msg-ok', status: 'sent' }
    },
  }
  const db = createStore(state, { whatsappProvider: customProvider })
  const ari = db.user(db.auth('login', credentials('ari')).token)
  const nia = db.user(db.auth('login', credentials('nia')).token)
  const admin = db.user(db.auth('login', credentials('admin')).token)

  // 1. Kegagalan WA TIDAK membatalkan transaksi bisnis (laporan KTM tetap dibuat + outbox queued dengan retry eksponensial)
  const ktm = db.create(ari, {
    type: 'temuan', name: 'Kartu Tanda Mahasiswa', cat: 'Kartu', color: 'Putih',
    loc: 'Lab 1', date: '2026-11-28', desc: 'Ditemukan di meja', secret: 'RAHASIA-TIDAK-BOLEH-BOCOR',
  })
  assert.ok(ktm.id)
  await new Promise(r => setImmediate(r))
  const outbox1 = db.devOutboxList().entries
  const ktmEntry = outbox1.find(e => e.eventType === 'ktm_hint')
  assert.ok(ktmEntry)
  assert.equal(ktmEntry.status, 'queued')
  assert.equal(ktmEntry.attempts, 1)
  assert.equal(ktmEntry.templateCategory, 'utility')
  assert.equal(ktmEntry.renderedBody.includes('RAHASIA-TIDAK-BOLEH-BOCOR'), false)
  assert.ok(ktmEntry.internalPath.startsWith('/barang/'))

  // Retry berhasil setelah backoff 30 detik berlalu -> status sent -> delivered
  failProvider = false
  now += 31_000
  await db.devOutboxProcess()
  const afterRetry = db.devOutboxList().entries.find(e => e.id === ktmEntry.id)
  assert.equal(afterRetry.status, 'sent')
  db.devOutboxDeliver(ktmEntry.id)
  assert.equal(db.devOutboxList().entries.find(e => e.id === ktmEntry.id).status, 'delivered')

  // 2. Preferensi: event opsional bisa dimatikan, tapi event wajib (otp / account_security) tetap terkunci true
  db.updateNotificationPreferences(ari, {
    preferences: [
      { eventType: 'claim_new', waEnabled: false, inAppEnabled: true },
      { eventType: 'otp', waEnabled: false, inAppEnabled: false },
      { eventType: 'account_security', waEnabled: false, inAppEnabled: false },
    ],
  })
  const prefs = db.snapshot(ari).notificationPrefs
  assert.equal(prefs.find(p => p.eventType === 'claim_new').waEnabled, false)
  assert.equal(prefs.find(p => p.eventType === 'otp').waEnabled, true)
  assert.equal(prefs.find(p => p.eventType === 'account_security').waEnabled, true)

  // Klaim baru oleh Nia tidak kirim WA ke Ari karena claim_new WA dimatikan, tapi in-app tetap masuk
  const countBefore = db.devOutboxList().entries.length
  db.act(nia, 3, 'claim', { evidence: 'BUKTI-PRIVAT-NIA' })
  await new Promise(r => setImmediate(r))
  assert.equal(db.devOutboxList().entries.length, countBefore)
  assert.ok(db.snapshot(ari).unreadNotices >= 1)
  db.markNotificationsRead(ari)
  assert.equal(db.snapshot(ari).unreadNotices, 0)

  // 3. Peristiwa akun tanpa laporan (antrean pendaftaran -> in-app & WA ke admin) + OTP kategori authentication
  let lastOtp = null
  state.onOtpSent = p => { lastOtp = p }
  const reg = db.auth('register', {
    name: 'Dina', identityType: 'NIM', identityNumber: '241401888', whatsapp: '08177776666',
    email: 'dina@usu.ac.id', requestedRole: 'user', password: 'Password123',
    privacyConsent: true, waOptIn: true, honestyPledge: true,
  }, { ip: '7.7.7.7' })
  await new Promise(r => setImmediate(r))
  assert.ok(db.devOutboxList().entries.some(e => e.eventType === 'otp' && e.templateCategory === 'authentication'))
  db.verifyOtp({ whatsapp: '628177776666', code: lastOtp.code })
  const adminSnap = db.snapshot(admin)
  assert.ok(adminSnap.notices.some(n => n.item === null && n.eventType === 'admin_registration_queue' && n.internalPath === '/admin'))
  assert.ok(adminSnap.unreadNotices >= 1)

  // 4. Guard /dev/wa-outbox: 200 saat dev aktif, 404 saat dinonaktifkan
  const socketPath = process.platform === 'win32' ? '\\\\.\\pipe\\findback-m2-' + randomUUID() : join(tmpdir(), 'findback-m2-' + randomUUID() + '.sock')
  const server = createApi(db).listen(socketPath)
  try {
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject) })
    const getStatus = () => new Promise((resolve, reject) => {
      const req = http.request({ socketPath, path: '/dev/wa-outbox', method: 'GET' }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)) })
      req.on('error', reject); req.end()
    })
    process.env.ENABLE_WA_OUTBOX_DEV = 'true'
    assert.equal(await getStatus(), 200)
    process.env.ENABLE_WA_OUTBOX_DEV = 'false'
    assert.equal(await getStatus(), 404)
  } finally {
    delete process.env.ENABLE_WA_OUTBOX_DEV
    await new Promise(resolve => server.close(resolve))
  }
})
