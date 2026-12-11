import { services, personal, inArchive, matching, updateDeadlines, hasTransaction } from './lifecycle.js'
import { randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { seed } from './seed.js'
import { CATS } from '../src/data/categories.js'
import { futureReportDateError, parseReportDate, reportToday } from '../src/data/reportDate.js'

const initialAccounts = [
  { id: 'ari', name: 'Ari', role: 'user', nim: '241401001' },
  { id: 'nia', name: 'Nia', role: 'user', nim: '241401002' },
  { id: 'bima', name: 'Bima', role: 'user', nim: '241401003' },
  { id: 'satpam', name: 'Satpam Fasilkom-TI', role: 'staff' },
  { id: 'kebersihan', name: 'Petugas Kebersihan', role: 'staff' },
  { id: 'admin', name: 'Admin kampus', role: 'admin' },
]
function check(condition, message, status = 409) {
  if (!condition) throw Object.assign(new Error(message), { status })
}
const allow = condition => check(condition, 'Akun ini tidak berwenang untuk tindakan tersebut.', 403)
function field(value, label, max = 1000) {
  check(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max, 'Periksa isian ' + label + '.', 400)
  return value.trim()
}
const timestamp = () => new Date().toLocaleString('id-ID', {timeZone:'Asia/Jakarta'}) + ' WIB'
const APPEAL_WINDOW_MS = 2 * 60_000 // Durasi singkat khusus simulasi kelas.
const digits = () => String(randomInt(100000, 1000000))
const publicUser = ({id,name,role}) => ({id,name,role})
const limitedFields = ['loc', 'desc']
const recommendationScore = 40
const matchNoticeScore = 60

function image(value) {
  if(!value)return undefined
  check(typeof value==='string' && value.length<=180000 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(value),'Lampiran JPEG tidak valid atau terlalu besar.',400)
  return value
}

const reportFields = {
  name:['nama barang', value=>field(value,'nama barang',120)],
  cat:['kategori', value=>{check(CATS.includes(value),'Kategori belum sesuai.',400);return value}],
  color:['warna', value=>field(value,'warna',80)],
  loc:['lokasi', value=>field(value,'lokasi',160)],
  date:['tanggal', value=>{
    check(parseReportDate(value),'Masukkan tanggal kehilangan atau penemuan barang yang valid.',400)
    check(value<=reportToday(),futureReportDateError,400)
    return value
  }],
  desc:['deskripsi publik', value=>value?field(value,'deskripsi'):''],
  secret:['ciri khusus rahasia', (value,type)=>type==='temuan' || value?field(value,'ciri khusus rahasia'):''],
  photo:['foto', image],
}

export function createStore() {
  const accounts = new Map(initialAccounts.map(u => [u.id, {
    ...u, email: u.id + '@findback.test', hash: scryptSync('Kampus-' + u.id + '-26', u.id, 32),
    active: u.id !== 'kebersihan',
  }]))
  const sessions = new Map()
  const notices = []
  const notifiedMatches = new Set()
  const submissions = new Map()
  const items = structuredClone(seed).map(raw => {
    const found = raw.type === 'temuan', pending = raw.id === 5
    const author = raw.id === 2 ? 'nia' : raw.id === 4 ? 'bima' : 'ari'
    const custodian = found ? raw.id === 1 ? 'satpam' : author : null
    const {owner, code, holder, keeper, ...fields} = raw
    return {...fields, complaints:[], lastActivity:Date.now(), author, custodian, target:pending?'kebersihan':null, deposit:pending?digits():null, secret:({1:'Ada kartu perpustakaan dan sobekan tiket biru di saku dalam.',3:'Huruf A tergores di belakang kepala kunci.',5:'Selubung kartu bertanda bintang kecil.'})[raw.id] || '', claims:[], returned:raw.status==='Dikembalikan', arbitration:false, archived:false}
  })
  let sequence = items.length
  const notify = (id,item,text,matchKey) => { if(id) notices.unshift({id,item:item.id,text,time:timestamp(),matchKey}) }
  const record = (item,text) => {
    item.lastActivity=Date.now()
    item.log.push(timestamp()+' — '+text)
  }
  const sweep=()=>updateDeadlines(items,notify,record)
  const user = token => accounts.get(sessions.get(token))
  function session(u) {
    check(u?.active, 'Akun petugas menunggu persetujuan admin.', 403)
    const token = randomUUID()
    sessions.set(token,u.id)
    return {token,user:publicUser(u)}
  }
  function auth(action,b) {
    if(action === 'register') {
      const name=field(b.name,'nama',80), email=field(b.email,'email',120).toLowerCase(), nim=field(b.nim,'NIM',32)
      const password=field(b.password,'kata sandi',128)
      check(password.length>=8 && /^\S+@\S+\.\S+$/.test(email) && /^\d+$/.test(nim),'Email, NIM, atau kata sandi tidak valid.',400)
      check(![...accounts.values()].some(u=>u.email===email || u.nim===nim),'Email atau NIM sudah digunakan.')
      const id=randomUUID()
      const u={id,name,email,nim,role:'user',active:true,hash:scryptSync(password,id,32)}
      accounts.set(id,u)
      return session(u)
    }
    const login=field(b.login,'NIM atau email',120).toLowerCase(), password=field(b.password,'kata sandi',128)
    const account=[...accounts.values()].find(u=>u.email===login || u.nim===login)
    check(account?.hash && timingSafeEqual(account.hash,scryptSync(password,account.id,32)), 'NIM/email atau kata sandi salah.',401)
    return session(account)
  }
  function status(i) {
    if(i.cancelled)return 'Laporan dibatalkan'
    if(i.inactive)return 'Diarsipkan karena tidak aktif'
    if(i.returned) return i.type==='hilang'?'Sudah ditemukan':'Dikembalikan'
    if(i.target) return 'Menunggu diserahkan'
    if(i.claims.some(c=>c.state==='Disetujui')) return 'Klaim disetujui'
    if(i.claims.some(c=>c.state==='Menunggu')) return i.arbitration?'Dalam mediasi':'Klaim diproses'
    if(i.type==='hilang') return 'Dicari'
    return accounts.get(i.custodian)?.role==='staff'?'Dititipkan ke petugas':'Disimpan penemu'
  }
  function canSeeReport(i,u) {
    return !i.archived && (!i.cancelled || i.author===u?.id || u?.role==='admin')
  }
  function editMode(i,u) {
    if(!personal(u) || i.author!==u.id || i.cancelled || i.returned)return null
    const related=i.type==='hilang'?items.filter(found=>found.linkedLost===i.id && !found.archived && !inArchive(found)):[]
    if([i,...related].some(item=>item.claims.some(c=>c.state==='Disetujui')))return null
    if(i.target || i.claims.length || (i.custodian && i.custodian!==i.author) || hasTransaction(related,i))return 'limited'
    return 'full'
  }
  function view(i,u) {
    const me=u?.id, mine=i.author===me, holds=!i.cancelled && i.custodian===me
    const mediator=u?.role==='admin' && (i.arbitration || i.complaints.some(c=>!c.result))
    const reviewer=i.arbitration?mediator:holds
    const involved=holds || mediator
    const {id,type,name,cat,color,loc,date,desc,log,linkedLost,photo}=i
    const related=type==='hilang'?items.filter(f=>f.linkedLost===id && canSeeReport(f,u)).map(f=>({id:f.id,name:f.name})):[]
    const linked=items.find(l=>l.id===linkedLost)
    const mode=editMode(i,u)
    return {id,type,name,cat,color,loc,date,desc,log,linkedLost:linked && canSeeReport(linked,u)?linkedLost:undefined,photo,related,
      cancelled:!!i.cancelled, editMode:mode, canCancelReport:mode==='full', reportVersion:mode?(i.reportVersion || 0):undefined,
      editSecret:mode==='full'?i.secret:undefined,
      inArchive:inArchive(i), inactive:!!i.inactive, service:services[i.target || i.custodian]?.name,
      storage:holds || mediator ? i.storage || services[i.custodian]?.location : undefined,
      canComplain:personal(u) && i.returned && i.type==='temuan' && !i.complaints.some(c=>c.actor===me),
      complaints:i.complaints.filter(c=>c.actor===me || u?.role==='admin').map(({id,text,result})=>({id,text,result})),
      status:status(i),owner:mine?'saya':'',keeper:accounts.get(i.custodian)?.name,holder:i.custodian?(accounts.get(i.custodian).role==='staff'?'petugas':'penemu'):'',
      target:accounts.get(i.target)?.name, deposit:mine?i.deposit:null, receive:!!me && i.target===me, holds, secret:involved?i.secret:undefined,
      canClaim:personal(u) && !i.cancelled && !mine && !holds && !i.target && !i.returned && i.type==='temuan' && !i.claims.some(c=>c.actor===me || c.pickup),
      canDeposit:holds && u?.role==='user' && !i.target && !i.returned && !i.claims.some(c=>c.state==='Disetujui'),
      reviewer, arbitration:i.arbitration, handoverStarted:i.claims.some(c=>c.pickup), appealUntil:i.claims.some(c=>c.actor===me) ? i.claims.find(c=>c.state==='Disetujui')?.waitUntil : undefined, canArchive:u?.role==='admin' && !i.cancelled && !i.complaints.length && !hasTransaction(items,i) && !i.claims.length && !i.target && (i.type==='hilang' || i.returned),
      claims:i.claims.filter(c=>involved || c.actor===me).map(c=>({
        id:c.id, mine:c.actor===me,state:c.state,waitUntil:c.waitUntil,version:c.version,attachment:c.attachment,evidence:c.evidence,reason:c.reason,appeal:c.appeal,
        messages:c.messages, pickup:!!c.pickup, locked:c.pickup?.attempts>=5, code:c.actor===me?c.pickup?.code:undefined
      }))}
  }
  function matchesFor(report) {
    const foundReport=report.type==='temuan'
    const matches=[]
    for(const candidate of items){
      const lost=foundReport?candidate:report, found=foundReport?report:candidate
      const result=matching(lost,found)
      if(result && result.score>=recommendationScore)matches.push({lost,found,...result})
    }
    return matches
  }
  const matchKey = (lost, found) => `${lost}:${found}`
  function notifyMatches(report) {
    for(const {lost,found,score} of matchesFor(report)){
      const key=matchKey(lost.id,found.id)
      if(score<matchNoticeScore || found.linkedLost===lost.id || notifiedMatches.has(key))continue
      notifiedMatches.add(key)
      notify(lost.author,found,'Ada kemungkinan cocok untuk '+lost.name+'.',key)
    }
  }
  function snapshot(u) {
    sweep()
    const matches=personal(u) ? items.filter(i=>i.author===u.id && i.type==='hilang')
      .flatMap(matchesFor)
      .map(({lost,found,score,reasons})=>({lost:lost.id,found:found.id,score,reasons}))
      .sort((a,b)=>b.score-a.score || b.found-a.found || a.lost-b.lost) : []
    const activeMatchNotices=new Set(matches.filter(m=>m.score>=matchNoticeScore).map(m=>matchKey(m.lost,m.found)))
    return {matches,staffOptions:u?[...accounts.values()].filter(a=>a.role==='staff' && a.active).map(publicUser):[],user:u?publicUser(u):null,items:items.filter(i=>canSeeReport(i,u)).map(i=>view(i,u)),accounts:u?.role==='admin'?[...accounts.values()].filter(a=>a.role==='staff').map(a=>({...publicUser(a),active:a.active})):[],
      notices:notices.filter(n=>n.id===u?.id && (!n.matchKey || activeMatchNotices.has(n.matchKey)))
        .map(({matchKey,...notice})=>notice)}
  }
  function create(u,b) {
    sweep()
    allow(['user','staff'].includes(u.role))
    const key=b.requestId ? u.id+':'+field(b.requestId,'ID pengiriman',80) : null
    if(key && submissions.has(key))return submissions.get(key)
    const type=b.type, found=type==='temuan'
    check(found || type==='hilang','Jenis laporan tidak sesuai.',400)
    const fields=Object.fromEntries(Object.entries(reportFields).map(([key,[,parse]])=>[key,parse(b[key],type)]))
    const target=found && b.titip && u.role!=='staff'?field(b.to,'tujuan penitipan',40):null
    if(target)check(accounts.get(target)?.role==='staff' && accounts.get(target).active,'Petugas belum aktif.')
    const linkedLost=b.linkedLost ? items.find(entry=>entry.id===Number(b.linkedLost) && entry.type==='hilang' && !inArchive(entry) && !entry.archived) : null
    check(!b.linkedLost || (found && linkedLost),'Laporan kehilangan terkait tidak tersedia.',400)
    const i={...fields,complaints:[],storage:found && u.role==='staff'?services[u.id]?.location:null,linkedLost:linkedLost?.id,id:++sequence,type,author:u.id,custodian:found?u.id:null,target,deposit:target?digits():null,arbitration:false,returned:false,archived:false,claims:[],log:[]}
    items.unshift(i);record(i,'Laporan dibuat');
    notifyMatches(i)
    if(linkedLost){record(linkedLost,'Laporan temuan terkait ditambahkan');linkedLost.reminded=0}
    if(linkedLost)notify(linkedLost.author,i,'Ada temuan yang dihubungkan ke laporan kehilanganmu.');const result={id:i.id,code:i.deposit};if(key)submissions.set(key,result);return result
  }
  function editReport(i,b,mode) {
    check(mode,'Laporan tidak dapat diedit pada tahap ini.')
    check(b.version===(i.reportVersion || 0),'Laporan sudah diperbarui. Buka kembali formulir edit.')
    const keys=Object.keys(b).filter(key=>key!=='version')
    check(keys.every(key=>Object.hasOwn(reportFields,key)),'Ada isian yang tidak dapat diedit.',400)
    check(mode==='full' || keys.every(key=>limitedFields.includes(key)),'Pada tahap ini hanya lokasi dan deskripsi publik yang dapat diedit.')
    const changes=keys.map(key=>[key,reportFields[key][1](b[key],i.type)]).filter(([key,value])=>i[key]!==value)
    if(!changes.length)return
    Object.assign(i,Object.fromEntries(changes))
    i.reportVersion=(i.reportVersion || 0)+1
    i.reminded=0
    record(i,'Pelapor memperbarui laporan ('+changes.map(([key])=>reportFields[key][0]).join(', ')+')')
    const recipients=new Set([i.target,i.custodian,...(i.arbitration?['admin']:[])])
    for(const c of i.claims){
      if(c.state==='Menunggu')c.version++
      recipients.add(c.actor)
    }
    recipients.delete(i.author)
    for(const id of recipients)notify(id,i,'Pelapor memperbarui informasi barang.')
    notifyMatches(i)
  }
  function act(u,id,action,b) {
    sweep()
    const i=items.find(i=>i.id===Number(id) && !i.archived && !i.cancelled)
    check(i,'Laporan tidak ditemukan.',404)
    if(action==='edit-report' || action==='cancel-report'){
      allow(personal(u) && i.author===u.id)
      const mode=editMode(i,u)
      if(action==='edit-report'){editReport(i,b,mode);return}
      check(mode==='full','Laporan tidak dapat dibatalkan pada tahap ini.')
      i.cancelled=true
      record(i,'Laporan dibatalkan oleh pelapor')
      return
    }
    if(action==='complain'){
      allow(personal(u));check(i.returned && i.type==='temuan','Pengaduan ini untuk barang yang telah dikembalikan.')
      check(!i.complaints.some(c=>c.actor===u.id),'Pengaduan Anda sudah tercatat.')
      i.complaints.push({id:randomUUID(),actor:u.id,text:field(b.text,'dasar pengaduan'),result:''})
      record(i,'Pengaduan pascapengembalian diterima');notify('admin',i,'Tinjau pengaduan pascapengembalian.');return
    }
    if(action==='resolve-complaint'){
      allow(u.role==='admin');const c=i.complaints.find(c=>c.id===b.id)
      check(c && !c.result,'Pengaduan tidak tersedia atau sudah ditangani.')
      c.result=field(b.reason,'hasil pemeriksaan');record(i,'Admin mencatat hasil pemeriksaan pengaduan');notify(c.actor,i,'Hasil pemeriksaan pengaduan tersedia.');return
    }
    if(action==='still-lost' || action==='found-elsewhere'){
      allow(i.author===u.id);check(i.type==='hilang' && !i.returned,'Laporan kehilangan sudah selesai.')
      if(action==='found-elsewhere'){i.returned=true;record(i,'Pelapor mengonfirmasi barang sudah ditemukan')}
      else record(i,'Pelapor mengonfirmasi barang masih dicari')
      i.inactive=false;i.reminded=0
      if(action==='still-lost')notifyMatches(i)
      return
    }
    if(action==='storage'){
      allow(i.custodian===u.id && u.role==='staff');check(!i.returned,'Barang sudah dikembalikan.')
      i.storage=field(b.location,'lokasi penyimpanan',160);record(i,'Petugas memperbarui lokasi penyimpanan');return
    }
    if(action==='archive'){
      allow(u.role==='admin')
      check(!i.complaints.length && !hasTransaction(items,i) && !i.claims.length && !i.target && (i.type==='hilang' || i.returned),'Laporan dengan titipan, barang aktif, atau riwayat klaim harus dipertahankan.')
      field(b.reason,'alasan moderasi'); record(i,'Laporan diarsipkan oleh admin');i.archiveReason=b.reason.trim();i.archived=true;return
    }
    check(!i.returned && i.type==='temuan','Transaksi barang sudah ditutup atau jenis laporan tidak sesuai.')
    if(action==='deposit'){
      allow(u.id===i.custodian && u.role==='user');check(!i.target && !i.claims.some(c=>c.state==='Disetujui'),'Penitipan tidak tersedia.')
      check(accounts.get(b.to)?.role==='staff' && accounts.get(b.to).active,'Petugas belum aktif.')
      check(!i.claims.some(c=>c.actor===b.to),'Pilih petugas lain. Petugas tujuan terlibat sebagai pengaju klaim.')
      i.target=b.to;i.depositAttempts=0;i.deposit=digits();record(i,'Penemu mengajukan penitipan');return
    }
    if(action==='cancel-deposit'){
      allow(u.id===i.custodian && !!i.target);i.target=null;i.deposit=null;record(i,'Permintaan penitipan dibatalkan sebelum penerimaan');return
    }
    if(action==='receive'){
      allow(i.target===u.id && u.role==='staff')
      check((i.depositAttempts || 0)<5,'Kode terkunci. Penemu dapat membatalkan dan membuat penitipan baru.')
      i.depositAttempts=(i.depositAttempts || 0)+1
      check(b.code===i.deposit,'Kode penitipan tidak sesuai.')
      i.target=null;i.deposit=null;i.custodian=u.id;i.storage=services[u.id]?.location;record(i,'Titipan diterima oleh '+u.name);notify(i.author,i,'Petugas telah menerima titipan.');return
    }
    check(!i.target,'Tunggu konfirmasi penerimaan titipan.')
    if(action==='claim'){
      allow(personal(u) && i.author!==u.id && i.custodian!==u.id)
      check(!i.claims.some(c=>c.actor===u.id || c.pickup),'Klaim sudah diajukan atau serah terima sedang berlangsung.')
      const evidence=field(b.evidence,'bukti kepemilikan')
      const attachment=image(b.attachment)
      const previous=i.claims.find(c=>c.state==='Disetujui')
      if(previous){previous.version++;previous.state='Menunggu';previous.waitSince=Date.now();previous.reminder=0;notify(previous.actor,i,'Klaim ditinjau kembali karena ada bukti pesaing.')}
      i.claims.push({id:randomUUID(),waitSince:Date.now(),version:0,attachment,actor:u.id,state:'Menunggu',evidence,reason:'',messages:[]})
      if(i.claims.length>1){i.arbitration=true;notify('admin',i,'Bandingkan bukti klaim yang bersaing.')}
      record(i,i.arbitration?'Klaim masuk untuk mediasi':'Klaim diajukan');notify(i.custodian,i,'Klaim baru diterima.');return
    }
    const c=i.claims.find(c=>c.id===b.claim)
    check(c,'Klaim tidak ditemukan.',404)
    const mine=u.id===c.actor, holds=u.id===i.custodian, mediator=u.role==='admin' && i.arbitration
    if(action==='message'){
      allow(mine || holds || mediator)
      const text=field(b.text,'pesan')
      c.version++;c.messages.push({by:mine?'Pengaju':holds?'Penyimpan':'Admin',text,time:timestamp()})
      for(const recipient of new Set([c.actor,i.custodian,...(i.arbitration?['admin']:[])]))if(recipient!==u.id)notify(recipient,i,'Pesan baru pada klaim.')
      return
    }
    if(action==='appeal'){
      allow(mine);check(c.state==='Ditolak' && !c.appeal && !i.claims.some(other=>other.pickup),'Keberatan sudah diproses atau serah terima telah dimulai.')
      c.appeal=field(b.reason,'alasan keberatan');c.version++;c.state='Menunggu';c.waitSince=Date.now();c.reminder=0;i.arbitration=true
      for(const other of i.claims)if(other.state==='Disetujui'){other.version++;other.state='Menunggu';other.waitSince=Date.now();other.reminder=0;notify(other.actor,i,'Persetujuan ditinjau kembali karena keberatan.')}
      record(i,'Keberatan diteruskan ke admin');notify('admin',i,'Ada keberatan untuk ditinjau.');return
    }
    if(action==='approve' || action==='reject'){
      allow(!mine && (i.arbitration?mediator:holds))
      check(c.state==='Menunggu','Keputusan sudah berubah.')
      check(b.version===c.version,'Berkas klaim berubah. Baca bukti dan pesan terbaru dahulu.')
      if(action==='approve')check(!i.claims.some(other=>other!==c && other.state!=='Ditolak'),'Tinjau dan beri alasan pada setiap klaim pesaing sebelum menyetujui satu pemilik.')
      const reason=field(b.reason,'alasan keputusan')
      c.version++;c.waitUntil=action==='approve' && i.claims.some(other=>other!==c && other.state==='Ditolak') ? Date.now()+APPEAL_WINDOW_MS : 0
      c.state=action==='approve'?'Disetujui':'Ditolak';c.reason=reason
      c.messages.push({by:mediator?'Admin':'Penyimpan',text:c.state+' — '+reason,time:timestamp()})
      record(i,'Keputusan klaim dicatat');notify(c.actor,i,'Klaim '+c.state.toLowerCase()+'. Lihat alasan pada detail.');return
    }
    check(c.state==='Disetujui','Hanya klaim yang disetujui dapat masuk ke serah terima.')
    if(action==='accept'){
      allow(mine);check(!c.waitUntil || Date.now()>=c.waitUntil,'Masa pengajuan keberatan belum selesai.');check(!c.pickup,'Penerimaan sudah dicatat.')
      c.pickup={code:digits(),attempts:0};record(i,'Pemilik mengonfirmasi pemeriksaan dan penerimaan fisik');notify(i.custodian,i,'Pemilik telah menerima barang.');return
    }
    if(action==='renew'){
      allow(mine);check(c.pickup?.attempts>=5,'Kode masih aktif.')
      c.pickup={code:digits(),attempts:0};return
    }
    check(action==='handover','Tindakan tidak dikenal.',400);allow(holds && !mine)
    check(c.pickup && c.pickup.attempts<5,'Pemilik perlu mengonfirmasi penerimaan atau memperbarui kode.')
    c.pickup.attempts++;check(c.pickup.code===b.code,'Kode pengambilan salah.')
    c.pickup=null;i.returned=true;record(i,'Penyimpan mengonfirmasi penyerahan. Barang dikembalikan.')
    const lost=items.find(l=>l.id===i.linkedLost)
    if(lost && !lost.archived && !lost.cancelled && !lost.returned && lost.author===c.actor){
      lost.returned=true;lost.inactive=false;record(lost,'Barang diterima pelapor melalui serah terima temuan terkait')
    }
    for(const recipient of new Set([c.actor,i.author,i.custodian]))notify(recipient,i,'Serah terima selesai.')
  }
  return {auth,user,snapshot,create,act,logout:token=>sessions.delete(token),activate(u,id){
    allow(u.role==='admin');const a=accounts.get(id);check(a?.role==='staff','Akun petugas tidak ditemukan.',404);a.active=true
  }}
}
