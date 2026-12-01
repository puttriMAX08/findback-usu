import { randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { seed } from './seed.js'
import { CATS } from '../src/data/categories.js'

export const demo = [
  { id: 'ari', name: 'Ari · Penemu', role: 'user' },
  { id: 'nia', name: 'Nia · Mahasiswa', role: 'user' },
  { id: 'bima', name: 'Bima · Mahasiswa', role: 'user' },
  { id: 'satpam', name: 'Satpam', role: 'staff' },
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

export function createStore() {
  const accounts = new Map(demo.map(u => [u.id, {...u, active:u.id !== 'kebersihan'}]))
  const sessions = new Map()
  const notices = []
  const submissions = new Map()
  const items = structuredClone(seed).map(raw => {
    const found = raw.type === 'temuan', pending = raw.id === 5
    const author = raw.id === 2 ? 'nia' : raw.id === 4 ? 'bima' : 'ari'
    const custodian = found ? raw.id === 1 ? 'satpam' : author : null
    const {owner, code, holder, keeper, ...fields} = raw
    return {...fields, author, custodian, target:pending?'kebersihan':null, deposit:pending?digits():null, secret:({1:'Ada kartu perpustakaan dan sobekan tiket biru di saku dalam.',3:'Huruf A tergores di belakang kepala kunci.',5:'Selubung kartu bertanda bintang kecil.'})[raw.id] || '', claims:[], returned:raw.status==='Dikembalikan', arbitration:false, archived:false}
  })
  let sequence = items.length
  const notify = (id,item,text) => { if(id) notices.unshift({id,item:item.id,text,time:timestamp()}) }
  const record = (i,text) => i.log.push(timestamp()+' — '+text)
  const user = token => accounts.get(sessions.get(token))
  function session(u) {
    check(u?.active, 'Akun petugas menunggu persetujuan admin.', 403)
    const token = randomUUID()
    sessions.set(token,u.id)
    return {token,user:publicUser(u)}
  }
  function auth(action,b) {
    if(action === 'demo') {
      const u=demo.find(x=>x.id===b.id)
      check(u,'Akun demo tidak ditemukan.',404)
      return session(accounts.get(u.id))
    }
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
    if(i.returned) return 'Dikembalikan'
    if(i.target) return 'Menunggu diserahkan'
    if(i.claims.some(c=>c.state==='Disetujui')) return 'Klaim disetujui'
    if(i.claims.some(c=>c.state==='Menunggu')) return i.arbitration?'Dalam mediasi':'Klaim diproses'
    if(i.type==='hilang') return 'Dicari'
    return accounts.get(i.custodian)?.role==='staff'?'Dititipkan ke petugas':'Disimpan penemu'
  }
  function view(i,u) {
    const me=u?.id, mine=i.author===me, holds=i.custodian===me
    const mediator=u?.role==='admin' && i.arbitration
    const reviewer=i.arbitration?mediator:holds
    const involved=holds || mediator
    const {id,type,name,cat,color,loc,date,desc,log,linkedLost,photo}=i
    return {id,type,name,cat,color,loc,date,desc,log,linkedLost,photo,status:status(i),owner:mine?'saya':'',keeper:accounts.get(i.custodian)?.name,holder:i.custodian?(accounts.get(i.custodian).role==='staff'?'petugas':'penemu'):'',
      target:accounts.get(i.target)?.name, deposit:mine?i.deposit:null, receive:!!me && i.target===me, holds, secret:involved?i.secret:undefined,
      canClaim:u?.role==='user' && !mine && !holds && !i.target && !i.returned && i.type==='temuan' && !i.claims.some(c=>c.actor===me || c.pickup),
      canDeposit:holds && u?.role==='user' && !i.target && !i.returned && !i.claims.some(c=>c.state==='Disetujui'),
      reviewer, arbitration:i.arbitration, handoverStarted:i.claims.some(c=>c.pickup), appealUntil:i.claims.some(c=>c.actor===me) ? i.claims.find(c=>c.state==='Disetujui')?.waitUntil : undefined, canArchive:u?.role==='admin' && !i.claims.length && !i.target && (i.type==='hilang' || i.returned),
      claims:i.claims.filter(c=>involved || c.actor===me).map(c=>({
        id:c.id, mine:c.actor===me,state:c.state,waitUntil:c.waitUntil,version:c.version,attachment:c.attachment,evidence:c.evidence,reason:c.reason,appeal:c.appeal,
        messages:c.messages, pickup:!!c.pickup, locked:c.pickup?.attempts>=5, code:c.actor===me?c.pickup?.code:undefined
      }))}
  }
  function snapshot(u) {
    return {staffOptions:u?[...accounts.values()].filter(a=>a.role==='staff' && a.active).map(publicUser):[],user:u?publicUser(u):null,items:items.filter(i=>!i.archived).map(i=>view(i,u)),accounts:u?.role==='admin'?[...accounts.values()].filter(a=>a.role==='staff').map(a=>({...publicUser(a),active:a.active})):[],
      notices:notices.filter(n=>n.id===u?.id)}
  }
  function image(value) {
    if(!value)return undefined
    check(typeof value==='string' && value.length<=180000 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(value),'Lampiran JPEG tidak valid atau terlalu besar.',400)
    return value
  }
  function create(u,b) {
    allow(['user','staff'].includes(u.role))
    const key=b.requestId ? u.id+':'+field(b.requestId,'ID pengiriman',80) : null
    if(key && submissions.has(key))return submissions.get(key)
    const type=b.type, found=type==='temuan'
    check(found || (type==='hilang' && u.role==='user'),'Jenis laporan tidak sesuai.',400)
    const name=field(b.name,'nama barang',120),color=field(b.color,'warna',80),loc=field(b.loc,'lokasi',160)
    check(CATS.includes(b.cat) && /^\d{4}-\d{2}-\d{2}$/.test(b.date) && Number.isFinite(Date.parse(b.date)),'Kategori atau tanggal belum sesuai.',400)
    const desc=b.desc?field(b.desc,'deskripsi'):'' ,secret=found?field(b.secret,'ciri khusus rahasia'):b.secret?field(b.secret,'ciri khusus rahasia'):''
    const target=found && b.titip && u.role!=='staff'?field(b.to,'tujuan penitipan',40):null
    if(target)check(accounts.get(target)?.role==='staff' && accounts.get(target).active,'Petugas belum aktif.')
    const linkedLost=b.linkedLost ? items.find(entry=>entry.id===Number(b.linkedLost) && entry.type==='hilang' && !entry.archived) : null
    check(!b.linkedLost || (found && linkedLost),'Laporan kehilangan terkait tidak tersedia.',400)
    const photo=image(b.photo)
    const i={photo,linkedLost:linkedLost?.id,id:++sequence,type,name,color,loc,date:b.date,cat:b.cat,desc,secret,author:u.id,custodian:found?u.id:null,target,deposit:target?digits():null,arbitration:false,returned:false,archived:false,claims:[],log:[]}
    items.unshift(i);record(i,'Laporan dibuat');if(linkedLost)notify(linkedLost.author,i,'Ada temuan yang dihubungkan ke laporan kehilanganmu.');const result={id:i.id,code:i.deposit};if(key)submissions.set(key,result);return result
  }
  function act(u,id,action,b) {
    const i=items.find(i=>i.id===Number(id) && !i.archived)
    check(i,'Laporan tidak ditemukan.',404)
    if(action==='archive'){
      allow(u.role==='admin')
      check(!i.claims.length && !i.target && (i.type==='hilang' || i.returned),'Laporan dengan titipan, barang aktif, atau riwayat klaim harus dipertahankan.')
      field(b.reason,'alasan moderasi'); record(i,'Laporan diarsipkan oleh admin');i.archiveReason=b.reason.trim();i.archived=true;return
    }
    check(!i.returned && i.type==='temuan','Transaksi barang sudah ditutup atau jenis laporan tidak sesuai.')
    if(action==='deposit'){
      allow(u.id===i.custodian && u.role==='user');check(!i.target && !i.claims.some(c=>c.state==='Disetujui'),'Penitipan tidak tersedia.')
      check(accounts.get(b.to)?.role==='staff' && accounts.get(b.to).active,'Petugas belum aktif.')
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
      i.target=null;i.deposit=null;i.custodian=u.id;record(i,'Titipan diterima oleh '+u.name);notify(i.author,i,'Petugas telah menerima titipan.');return
    }
    check(!i.target,'Tunggu konfirmasi penerimaan titipan.')
    if(action==='claim'){
      allow(u.role==='user' && i.author!==u.id && i.custodian!==u.id)
      check(!i.claims.some(c=>c.actor===u.id || c.pickup),'Klaim sudah diajukan atau serah terima sedang berlangsung.')
      const evidence=field(b.evidence,'bukti kepemilikan')
      const attachment=image(b.attachment)
      const previous=i.claims.find(c=>c.state==='Disetujui')
      if(previous){previous.version++;previous.state='Menunggu';notify(previous.actor,i,'Klaim ditinjau kembali karena ada bukti pesaing.')}
      i.claims.push({id:randomUUID(),version:0,attachment,actor:u.id,state:'Menunggu',evidence,reason:'',messages:[]})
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
      c.appeal=field(b.reason,'alasan keberatan');c.version++;c.state='Menunggu';i.arbitration=true
      for(const other of i.claims)if(other.state==='Disetujui'){other.version++;other.state='Menunggu';notify(other.actor,i,'Persetujuan ditinjau kembali karena keberatan.')}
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
    for(const recipient of new Set([c.actor,i.author,i.custodian]))notify(recipient,i,'Serah terima selesai.')
  }
  return {auth,user,snapshot,create,act,logout:token=>sessions.delete(token),activate(u,id){
    allow(u.role==='admin');const a=accounts.get(id);check(a?.role==='staff','Akun petugas tidak ditemukan.',404);a.active=true
  }}
}
