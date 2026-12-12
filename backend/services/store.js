import { randomUUID } from 'node:crypto'
import { reportFields, image } from '../schema/report.js'
import { chatImage } from '../schema/chatImage.js'
import { allow, check, field } from '../utils/validation.js'
import { digits, timestamp } from '../utils/transaction.js'
import { createAccountsService } from './accounts.js'
import { services, personal, inArchive, updateDeadlines, hasTransaction, canReadClaimChat } from './lifecycle.js'
import { createReportQueries, matchKey, matchNoticeScore } from './reportQueries.js'
import { isAccountActive } from '../utils/registration.js'
import { isKtmReport } from '../config/waTemplates.js'
import { createMemoryWaOutbox } from './waOutbox.js'
import { requirePhotoAdmin, checkPhotoRevision, photoBytes, photoDataUrl, validPhotoAreas, moderatePhoto, photoModeratedNotice } from './reportPhotos.js'

const APPEAL_WINDOW_MS = 2 * 60_000 // Durasi singkat khusus simulasi kelas.
const limitedFields = ['loc', 'desc']

export function createStore(state = { accounts: new Map(), sessions: new Map(), notices: [], notifiedMatches: new Set(), submissions: new Map(), items: [], sequence: 0 }, { whatsappProvider } = {}) {
  if (!state.otpChallenges) state.otpChallenges = []
  if (!state.duplicateSignals) state.duplicateSignals = []
  if (!state.loginAttempts) state.loginAttempts = new Map()
  if (!state.identityDisputes) state.identityDisputes = []
  if (!state.waOutbox) state.waOutbox = []
  if (!state.notificationPrefs) state.notificationPrefs = new Map()
  const outbox = createMemoryWaOutbox(state, whatsappProvider)
  const { accounts, items, notices, notifiedMatches, submissions, directChats = [] } = state
  const { editMode, matchesFor, snapshot, search } = createReportQueries(state)
  const activeAdminIds = () => [...accounts.values()].filter(a => a.role === 'admin' && isAccountActive(a)).map(a => a.id)
  const inferEvent = (text, matchKeyVal) => {
    if (matchKeyVal) return { eventType: 'match_found', params: item => [item.name] }
    const t = String(text || '').toLowerCase()
    if (t.includes('klaim baru')) return { eventType: 'claim_new', params: item => [item.name] }
    if (t.includes('klaim disetujui')) return { eventType: 'pickup_ready', params: item => [item.name] }
    if (t.includes('klaim ditolak')) return { eventType: 'claim_decision', params: item => [item.name, 'Ditolak'] }
    if (t.includes('pesaing') || t.includes('keberatan') || t.includes('mediasi')) return { eventType: 'claim_dispute', params: item => [item.name] }
    if (t.includes('serah terima selesai') || t.includes('telah menerima barang')) return { eventType: 'handover_done', params: item => [item.name] }
    if (t.includes('titipan')) return { eventType: 'deposit_reminder', params: item => [item.name] }
    if (t.includes('jam') || t.includes('hari') || t.includes('arsip')) return { eventType: 'sla_reminder', params: item => [item.name, text] }
    return null
  }
  const notify = (id,item,text,matchKeyVal) => {
    if (!id) return
    const recipients = id === 'admin' ? activeAdminIds() : [id]
    const inferred = inferEvent(text, matchKeyVal)
    const eventType = inferred?.eventType || 'general'
    const internalPath = item ? `/barang/${item.id}` : '/notifikasi'
    for (const recipientId of recipients) {
      const pref = outbox.getPreference(recipientId, eventType)
      if (pref.inAppEnabled) {
        notices.unshift({ id: recipientId, item: item?.id ?? null, eventType, internalPath, text, time: timestamp(), matchKey: matchKeyVal, read: false })
      }
      const acc = accounts.get(recipientId)
      if (inferred && acc?.whatsapp) {
        outbox.enqueue({
          recipientId,
          whatsapp: acc.whatsapp,
          eventType,
          params: inferred.params(item),
          internalPath,
        })
      }
    }
  }
  const record = (item,text) => {
    item.lastActivity=Date.now()
    item.log.push(timestamp()+' — '+text)
  }
  const sweep=()=>updateDeadlines(items,notify,record)
  function notifyMatches(report) {
    for(const {lost,found,score} of matchesFor(report)){
      const key=matchKey(lost.id,found.id)
      if(score<matchNoticeScore || found.linkedLost===lost.id || notifiedMatches.has(key))continue
      notifiedMatches.add(key)
      notify(lost.author,found,'Ada kemungkinan cocok untuk '+lost.name+'.',key)
    }
  }
  function create(u,b) {
    sweep()
    allow(isAccountActive(u) && ['user','staff'].includes(u.role))
    const key=b.requestId ? u.id+':'+field(b.requestId,'ID pengiriman',80) : null
    if(key && submissions.has(key))return submissions.get(key)
    const type=b.type, found=type==='temuan'
    check(found || type==='hilang','Jenis laporan tidak sesuai.',400)
    const fields=Object.fromEntries(Object.entries(reportFields).map(([key,[,parse]])=>[key,parse(b[key],type)]))
    const target=found && b.titip && u.role!=='staff'?field(b.to,'tujuan penitipan',40):null
    if(target)check(accounts.get(target)?.role==='staff' && accounts.get(target).active,'Petugas belum aktif.')
    const linkedLost=b.linkedLost ? items.find(entry=>entry.id===Number(b.linkedLost) && entry.type==='hilang' && !inArchive(entry) && !entry.archived) : null
    check(!b.linkedLost || (found && linkedLost),'Laporan kehilangan terkait tidak tersedia.',400)
    const i={...fields,complaints:[],storage:found && u.role==='staff'?services[u.id]?.location:null,linkedLost:linkedLost?.id,id:++state.sequence,type,author:u.id,custodian:found?u.id:null,target,deposit:target?digits():null,arbitration:false,returned:false,archived:false,claims:[],log:[]}
    items.unshift(i);record(i,'Laporan dibuat');
    notifyMatches(i)
    if (isKtmReport(i)) {
      const authorAcc = accounts.get(u.id)
      if (authorAcc?.whatsapp) {
        outbox.enqueue({ recipientId: u.id, whatsapp: authorAcc.whatsapp, eventType: 'ktm_hint', params: [i.name], internalPath: `/barang/${i.id}`, idempotencyKey: `ktm:${i.id}` })
      }
    }
    if (target) {
      const targetAcc = accounts.get(target)
      if (targetAcc?.whatsapp) {
        outbox.enqueue({ recipientId: target, whatsapp: targetAcc.whatsapp, eventType: 'deposit_reminder', params: [i.name], internalPath: '/petugas', idempotencyKey: `deposit:${i.id}:${target}` })
      }
    }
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
    if (changes.some(([key]) => key === 'photo')) {
      i.photoRevision = (i.photoRevision || 0) + 1
      i.moderatedPhoto = undefined
    }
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
    if (action === 'moderate-photo') return savePhotoModeration(u, id, b)
    sweep()
    allow(isAccountActive(u))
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
    if(action==='read-chat'){
      const c=i.claims.find(c=>c.id===b.claim)
      check(c,'Klaim tidak ditemukan.',404)
      const mine=u.id===c.actor, holds=u.id===i.custodian, mediator=u.role==='admin' && i.arbitration
      allow(mine || holds || mediator)
      c.lastRead=c.lastRead || {}
      c.lastRead[u.id]=c.messages.length
      for (const recipientId of new Set([c.actor, i.custodian, ...(i.arbitration ? activeAdminIds() : [])])) {
        if (recipientId === u.id) continue
        const acc = accounts.get(recipientId)
        if (acc?.whatsapp) {
          outbox.enqueue({ recipientId, whatsapp: acc.whatsapp, eventType: 'chat_message', params: [`klaim ${i.name}`], internalPath: `/klaim/${i.id}/chat?klaim=${c.id}` })
        }
      }
      return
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
      allow(canReadClaimChat(u,i,c))
      const requestId = b.requestId === undefined ? undefined : field(b.requestId,'ID pengiriman',80)
      if (requestId && c.messages.some(message => message.sender === u.id && message.requestId === requestId)) return
      const attachment = b.image === undefined ? undefined : chatImage(b.image)
      const text = attachment && (b.text === undefined || (typeof b.text === 'string' && !b.text.trim())) ? '' : field(b.text,'pesan')
      c.version++
      c.messages.push({id:randomUUID(),actor:u.id,sender:u.id,requestId,by:mine?'Pengaju':holds?'Penyimpan':'Admin',text,time:timestamp(),image:attachment})
      c.lastRead=c.lastRead || {}
      c.lastRead[u.id]=c.messages.length
      for (const recipientId of new Set([c.actor, i.custodian, ...(i.arbitration ? activeAdminIds() : [])])) {
        if (recipientId === u.id) continue
        const acc = accounts.get(recipientId)
        if (acc?.whatsapp) {
          outbox.enqueue({ recipientId, whatsapp: acc.whatsapp, eventType: 'chat_message', params: [`klaim ${i.name}`], internalPath: `/klaim/${i.id}/chat?klaim=${c.id}` })
        }
      }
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
      c.messages.push({actor:u.id,by:mediator?'Admin':'Penyimpan',text:c.state+' — '+reason,time:timestamp()})
      c.lastRead={...(c.lastRead || {}),[u.id]:c.messages.length}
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

  function reportForPhoto(id) {
    const item = items.find(entry => entry.id === Number(id) && !entry.archived && !entry.cancelled)
    check(item, 'Foto laporan tidak tersedia.', 404)
    return item
  }

  async function savePhotoModeration(actor, id, body) {
    requirePhotoAdmin(actor)
    const item = reportForPhoto(id)
    checkPhotoRevision(body.revision, item.photoRevision || 0)
    const reason = field(body.reason, 'alasan moderasi foto', 500)
    const areas = validPhotoAreas(body.areas)
    const original = item.photo
    const moderated = await moderatePhoto(original, areas)
    reportForPhoto(id)
    checkPhotoRevision(body.revision, item.photoRevision || 0)
    item.photoRevision = (item.photoRevision || 0) + 1
    item.photoReviewRequired = true
    item.moderatedPhoto = moderated
    const history = item.photoModerationHistory ||= []
    history.unshift({ id: randomUUID(), original, areas, reason, moderator: actor.name, time: timestamp() })
    item.log.push(timestamp() + ' — Admin memoderasi foto laporan')
    notify(item.author, item, photoModeratedNotice)
  }

  function sendDirectMessage(u, peerId, b = {}) {
    allow(isAccountActive(u))
    const peer = accounts.get(peerId)
    check(peer && isAccountActive(peer) && peer.id !== u.id, 'Akun tujuan tidak tersedia.', 404)
    const itemId = Number(b.itemId)
    const item = itemId ? items.find(entry => entry.id === itemId && !entry.archived && !entry.cancelled) : null
    check(item, 'Pilih laporan barang terkait untuk memulai chat.', 400)
    let chat = directChats.find(c => c.itemId === item.id && c.participants.includes(u.id) && c.participants.includes(peerId))
    if (!chat) {
      const peerOwnsOrHolds = item.author === peerId || item.custodian === peerId
      check(!inArchive(item) && peerOwnsOrHolds, 'Chat hanya dapat dimulai ke pelapor atau penyimpan laporan aktif.')
      chat = { id: randomUUID(), participants: [u.id, peerId], itemId: item.id, messages: [], lastRead: {} }
      directChats.push(chat)
    }
    const text = b.text ? field(b.text, 'pesan') : ''
    const attachment = image(b.attachment)
    check(text || attachment, 'Tulis pesan atau lampirkan foto.')
    chat.messages.push({ id: randomUUID(), from: u.id, byName: u.name, role: u.role, text, attachment, time: timestamp() })
    chat.lastRead[u.id] = chat.messages.length
    if (peer?.whatsapp) {
      outbox.enqueue({ recipientId: peer.id, whatsapp: peer.whatsapp, eventType: 'chat_message', params: [`barang ${item.name}`], internalPath: `/chat?akun=${u.id}&barang=${item.id}` })
    }
    return { id: chat.id }
  }

  function readDirectChat(u, peerId, b = {}) {
    allow(isAccountActive(u))
    const peer = accounts.get(peerId)
    check(peer && isAccountActive(peer) && peer.id !== u.id, 'Akun tujuan tidak tersedia.', 404)
    const itemId = Number(b.itemId)
    for (const chat of directChats) {
      if (chat.participants.includes(u.id) && chat.participants.includes(peerId) && (!itemId || chat.itemId === itemId)) {
        chat.lastRead[u.id] = chat.messages.length
      }
    }
  }

  return {
    ...createAccountsService(state, outbox),
    create,
    act,
    devOutboxList: () => ({ provider: outbox.provider.name, entries: outbox.list() }),
    devOutboxProcess: async () => ({ processed: await outbox.processDue(), entries: outbox.list() }),
    devOutboxDeliver: id => ({ entry: outbox.markDelivered(id) }),
    devOutboxRetry: async id => ({ entry: await outbox.retryEntry(id) }),
    async reportPhoto(id) {
      const item = reportForPhoto(id)
      if (item.moderatedPhoto) return item.moderatedPhoto
      check(!item.photoReviewRequired, 'Foto publik sedang menunggu moderasi.', 404)
      return photoBytes(item.photo)
    },
    async photoReview(actor, id) {
      requirePhotoAdmin(actor)
      const item = reportForPhoto(id)
      const history = (item.photoModerationHistory || []).map(({ id, areas, reason, moderator, time }) => ({ id, areas, reason, moderator, time }))
      const revision = item.photoRevision || 0
      const areas = item.moderatedPhoto ? history[0].areas : []
      const original = item.photo ? photoDataUrl(await photoBytes(item.photo)) : undefined
      return { original, revision, areas, history }
    },
    async previewPhotoModeration(actor, id, body) {
      requirePhotoAdmin(actor)
      const item = reportForPhoto(id)
      checkPhotoRevision(body.revision, item.photoRevision || 0)
      return moderatePhoto(item.photo, validPhotoAreas(body.areas))
    },
    sendDirectMessage,
    readDirectChat,
    messageImage(u, id, claimId, messageId) {
      const item = items.find(entry => entry.id === Number(id) && !entry.archived && !entry.cancelled)
      const claim = item?.claims.find(entry => entry.id === claimId)
      check(claim && canReadClaimChat(u, item, claim), 'Gambar tidak tersedia untuk akun ini.', 404)
      const attachment = claim.messages.find(message => message.id === messageId)?.image
      check(attachment, 'Gambar tidak tersedia untuk akun ini.', 404)
      return attachment
    },
    snapshot(actor) {
      sweep()
      return snapshot(actor)
    },
    search(actor, filters) {
      sweep()
      return search(actor, filters)
    },
  }
}
