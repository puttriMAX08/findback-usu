import { randomUUID } from 'node:crypto'
import { reportFields, image } from '../schema/report.js'
import { chatImage } from '../schema/chatImage.js'
import { allow, check, field } from '../utils/validation.js'
import { digits, timestamp } from '../utils/transaction.js'
import { createAccountsService } from './accounts.js'
import { services, personal, inArchive, updateDeadlines, hasTransaction, canReadClaimChat, canWriteClaimChat, isItemCustodian, reportContactId, codeExpired } from './lifecycle.js'
import { createReportQueries, matchKey, matchNoticeScore } from './reportQueries.js'
import { ACCOUNT_STATUS, isAccountActive } from '../utils/registration.js'
import { isKtmReport } from '../config/waTemplates.js'
import { createMemoryWaOutbox } from './waOutbox.js'
import { requirePhotoAdmin, checkPhotoRevision, photoBytes, photoDataUrl, validPhotoAreas, moderatePhoto, photoModeratedNotice } from './reportPhotos.js'
import { moderationCategory, moderationMessage, revisionMessage } from './moderation.js'
import { COMPLAINT_CATEGORIES, resolveSettings, validateSettingUpdates, sanitizeAuditMetadata } from '../config/settings.js'
import { hasEligibleReturnTransactionForComplaint } from './tracking.js'

const limitedFields = ['loc', 'desc']

export function createStore(state = { accounts: new Map(), sessions: new Map(), notices: [], notifiedMatches: new Set(), submissions: new Map(), items: [], sequence: 0 }, { whatsappProvider } = {}) {
  if (!state.otpChallenges) state.otpChallenges = []
  if (!state.duplicateSignals) state.duplicateSignals = []
  if (!state.loginAttempts) state.loginAttempts = new Map()
  if (!state.identityDisputes) state.identityDisputes = []
  if (!state.dataChangeRequests) state.dataChangeRequests = []
  if (!state.recoveryRequests) state.recoveryRequests = []
  if (!state.dismissedMatches) state.dismissedMatches = new Set()
  if (!state.caseMessages) state.caseMessages = []
  if (!state.waOutbox) state.waOutbox = []
  if (!state.notificationPrefs) state.notificationPrefs = new Map()
  if (!state.facultyServices) {
    state.facultyServices = Object.entries(services).map(([id, s]) => ({
      id, name: s.name, storageLocation: s.location, description: '', active: true,
      primaryStaffId: state.accounts.has(id) ? id : null,
    }))
  }
  if (!state.accountWarnings) state.accountWarnings = []
  if (!state.chatAccessGrants) state.chatAccessGrants = []
  if (!state.auditLogs) state.auditLogs = []
  if (!state.systemSettings) state.systemSettings = {}
  const outbox = createMemoryWaOutbox(state, whatsappProvider)
  const { accounts, items, notices, notifiedMatches, submissions, directChats = [] } = state
  const { editMode, matchesFor, snapshot: buildSnapshot, search } = createReportQueries(state)
  let noticeSequence = Math.max(0, ...notices.map(n => Number(n.noticeId) || 0))
  function snapshot(...args) {
    for (const n of notices) n.noticeId ??= ++noticeSequence
    return buildSnapshot(...args)
  }
  const currentSettings = () => resolveSettings(state.systemSettings)
  const audit = (actor, action, targetType, targetId, reason = '', outcome = 'success', metadata = {}) => {
    state.auditLogs.unshift({
      id: state.auditLogs.length + 1,
      actorId: actor?.id || null,
      actorRole: actor?.role || 'system',
      action,
      targetType,
      targetId: targetId != null ? String(targetId) : null,
      reason: reason ? String(reason).slice(0, 500) : '',
      outcome,
      metadata: sanitizeAuditMetadata(metadata),
      createdAt: Date.now(),
    })
  }
  const revokeGrantsForReport = (reportId, reason, claimId = null) => {
    const now = Date.now()
    for (const g of state.chatAccessGrants) {
      if (g.reportId === reportId && (!claimId || g.claimId === claimId) && !g.revokedAt) {
        g.revokedAt = now
        g.revokedReason = reason
      }
    }
  }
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
  const notify = (id,item,text,matchKeyVal,customPath,requiredEvent) => {
    if (!id) return
    const recipients = id === 'admin' ? activeAdminIds() : [id]
    const inferred = requiredEvent ? null : inferEvent(text, matchKeyVal)
    const eventType = requiredEvent || inferred?.eventType || 'general'
    const internalPath = customPath || (item ? `/barang/${item.id}` : '/notifikasi')
    for (const recipientId of recipients) {
      const pref = outbox.getPreference(recipientId, eventType)
      if (requiredEvent || pref.inAppEnabled) {
        notices.unshift({ id: recipientId, item: item?.id ?? null, eventType, internalPath, text, time: timestamp(), matchKey: matchKeyVal, read: false })
      }
      const acc = accounts.get(recipientId)
      if (process.env.ENABLE_WHATSAPP_NOTIFICATIONS === 'true' && inferred && acc?.whatsapp) {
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
  const upsertChatNotice = (recipientId, item, senderName, internalPath) => {
    if (!recipientId || !item) return
    const pref = outbox.getPreference(recipientId, 'chat_message')
    if (!pref.inAppEnabled) return
    const existingIdx = notices.findIndex(n => n.id === recipientId && n.eventType === 'chat_message' && n.internalPath === internalPath && !n.read)
    if (existingIdx >= 0) {
      const existing = notices[existingIdx]
      const nextCount = (existing.count || 1) + 1
      existing.count = nextCount
      existing.text = `${senderName} mengirimkan ${nextCount} pesan baru terkait ${item.name}.`
      existing.time = timestamp()
      notices.splice(existingIdx, 1)
      notices.unshift(existing)
    } else {
      notices.unshift({
        id: recipientId,
        item: item.id,
        eventType: 'chat_message',
        internalPath,
        text: `${senderName} mengirimkan 1 pesan baru terkait ${item.name}.`,
        count: 1,
        time: timestamp(),
        read: false,
      })
    }
  }
  const markChatNoticesRead = (recipientId, internalPath) => {
    if (!recipientId || !internalPath) return
    for (const n of notices) {
      if (n.id === recipientId && n.eventType === 'chat_message' && !n.read && (n.internalPath === internalPath || n.internalPath?.startsWith(internalPath))) {
        n.read = true
      }
    }
  }
  const record = (item,text) => {
    item.lastActivity=Date.now()
    item.log.push(timestamp()+' — '+text)
  }
  const sweep=()=>updateDeadlines(items,notify,record,currentSettings())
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
    allow(isAccountActive(u) && !u.restricted && ['user','staff'].includes(u.role))
    const key=b.requestId ? u.id+':'+field(b.requestId,'ID pengiriman',80) : null
    if(key && submissions.has(key))return submissions.get(key)
    const type=b.type, found=type==='temuan'
    check(found || type==='hilang','Jenis laporan tidak sesuai.',400)
    const fields=Object.fromEntries(Object.entries(reportFields).map(([key,[,parse]])=>[key,parse(b[key],type)]))
    const target=found && b.titip && u.role!=='staff'?field(b.to,'tujuan penitipan',40):null
    if(target)check(accounts.get(target)?.role==='staff' && accounts.get(target).active,'Petugas belum aktif.')
    const linkedLost=b.linkedLost ? items.find(entry=>entry.id===Number(b.linkedLost) && entry.type==='hilang' && entry.author!==u.id && !inArchive(entry) && !entry.archived && !entry.hiddenFromPublic) : null
    check(!b.linkedLost || (found && linkedLost),'Laporan kehilangan terkait tidak tersedia.',400)
    const staffUnit = found && u.role === 'staff' ? (u.serviceUnitId || u.id) : null
    const i={...fields,complaints:[],serviceUnitId:staffUnit,storage:staffUnit?(services[staffUnit]?.location || services[u.id]?.location || null):null,linkedLost:linkedLost?.id,id:++state.sequence,type,author:u.id,custodian:found?u.id:null,target,deposit:target?digits():null,depositExpiresAt:target?Date.now()+currentSettings().depositCodeTtlHours*3_600_000:null,arbitration:false,returned:false,archived:false,claims:[],log:[]}
    items.unshift(i);record(i,staffUnit ? `Barang temuan dicatat langsung ke inventaris oleh ${u.name}` : 'Laporan dibuat');
    notifyMatches(i)
    if (isKtmReport(i)) {
      const authorAcc = accounts.get(u.id)
      if (process.env.ENABLE_WHATSAPP_NOTIFICATIONS === 'true' && authorAcc?.whatsapp) {
        outbox.enqueue({ recipientId: u.id, whatsapp: authorAcc.whatsapp, eventType: 'ktm_hint', params: [i.name], internalPath: `/barang/${i.id}`, idempotencyKey: `ktm:${i.id}` })
      }
    }
    if (target) {
      const targetAcc = accounts.get(target)
      if (process.env.ENABLE_WHATSAPP_NOTIFICATIONS === 'true' && targetAcc?.whatsapp) {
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
    if (i.hiddenFromPublic) {
      recipients.delete('admin')
      notify('admin', i, revisionMessage(i.id), null, null, 'report_revision')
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
    check(!i.hiddenFromPublic || u.role === 'admin' || isItemCustodian(u, i) || i.author === u.id || i.target === u.id || i.claims.some(claim => claim.actor === u.id), 'Laporan tidak ditemukan.', 404)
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
      allow(personal(u) && !u.restricted)
      check(hasEligibleReturnTransactionForComplaint(i), 'Pengaduan pengembalian hanya tersedia untuk barang temuan yang telah dikembalikan atau memiliki transaksi pengembalian yang sah.')
      check(!i.complaints.some(c=>c.actor===u.id && !c.result),'Pengaduan Anda sudah tercatat.')
      const category = COMPLAINT_CATEGORIES.some(cat => cat.id === b.category) ? b.category : 'salah_pengembalian'
      const complaintId = randomUUID()
      i.complaints.push({id:complaintId,actor:u.id,category,status:'OPEN',notes:[],text:field(b.text,'dasar pengaduan'),result:''})
      record(i,'Pengaduan diterima (' + category + ')');notify('admin',i,'Tinjau pengaduan pengguna.',null,'/admin/pengaduan?id=' + complaintId);return
    }
    if(action==='complaint-note'){
      allow(u.role==='admin');const c=i.complaints.find(c=>c.id===b.id)
      check(c && !c.result,'Pengaduan tidak tersedia atau sudah ditangani.')
      const note=field(b.note,'catatan pemeriksaan',500)
      c.status='INVESTIGATING';c.notes=c.notes || [];c.notes.push({by:u.name,text:note,time:timestamp()})
      audit(u,'complaint_note','complaint',c.id,note,'success',{reportId:i.id})
      return
    }
    if(action==='resolve-complaint'){
      allow(u.role==='admin');const c=i.complaints.find(c=>c.id===b.id)
      check(c && !c.result,'Pengaduan tidak tersedia atau sudah ditangani.')
      const reason=field(b.reason,'hasil pemeriksaan')
      for (const n of notices) if (n.internalPath === '/admin/pengaduan?id=' + c.id) n.read = true
      c.result=reason;c.status='RESOLVED';c.resolvedBy=u.id
      record(i,'Admin mencatat hasil pemeriksaan pengaduan');notify(c.actor,i,'Hasil pemeriksaan pengaduan tersedia.')
      audit(u,'complaint_resolved','complaint',c.id,reason,'success',{reportId:i.id})
      if (!i.arbitration && !i.complaints.some(x => !x.result)) revokeGrantsForReport(i.id, 'Pengaduan selesai')
      return
    }
    if(action==='moderate-report'){
      allow(u.role==='admin')
      const mode=field(b.mode,'tindakan moderasi',40)
      const reason=field(b.reason,'alasan moderasi',500)
      const category = moderationCategory(mode, b.category)
      if (mode === 'unhide' && b.version != null) {
        check(i.hiddenFromPublic && b.version === (i.reportVersion || 0), 'Laporan berubah. Buka kembali dan tinjau versi terbaru.', 409)
      }
      if(mode==='hide'){ i.hiddenFromPublic=true; i.hiddenReason=reason; i.moderationCategory=category; record(i,'Laporan disembunyikan dari publik oleh admin') }
      else if(mode==='unhide'){ i.hiddenFromPublic=false; i.hiddenReason=''; i.moderationCategory=category; record(i,'Laporan ditampilkan kembali ke publik oleh admin') }
      else if(mode==='restrict-claims'){ i.claimsRestricted=true; i.claimsRestrictedReason=reason; i.moderationCategory=category; record(i,'Penerimaan klaim baru dibatasi oleh admin') }
      else if(mode==='unrestrict-claims'){ i.claimsRestricted=false; i.claimsRestrictedReason=''; record(i,'Pembatasan klaim baru dicabut oleh admin') }
      else if(mode==='flag-physical-check'){ i.physicalCheckRequired=true; i.physicalCheckNote=reason; record(i,'Admin menandai barang perlu pemeriksaan fisik') }
      else if(mode==='clear-physical-check'){ i.physicalCheckRequired=false; i.physicalCheckNote=''; record(i,'Pemeriksaan fisik barang dinyatakan selesai oleh admin') }
      else check(false,'Mode moderasi tidak dikenal.',400)
      if (mode === 'hide' || mode === 'unhide') {
        for (const n of notices) {
          if (n.item === i.id && n.eventType === 'report_revision') n.read = true
        }
      }
      notify(i.author,i,moderationMessage(mode, reason), null, null, 'report_moderation')
      audit(u,'report_moderated','report',i.id,reason,'success',{mode,category})
      return
    }
    if(action==='hold-handover'){
      allow(u.role==='admin');check(i.type==='temuan' && !i.returned,'Penahanan hanya untuk barang temuan aktif.')
      const reason=field(b.reason,'alasan penahanan serah terima',500)
      i.handoverHeld=true;i.handoverHoldReason=reason
      for(const cl of i.claims) if(cl.pickup) cl.pickup=null
      record(i,'Admin menahan proses serah terima')
      for(const recipient of new Set([i.custodian, ...i.claims.map(cl=>cl.actor)])) notify(recipient,i,'Proses serah terima ditahan sementara oleh admin.')
      audit(u,'handover_held','report',i.id,reason,'success')
      return
    }
    if(action==='release-handover'){
      allow(u.role==='admin');check(i.handoverHeld,'Serah terima tidak sedang ditahan.')
      check(!i.physicalCheckRequired, 'Selesaikan pemeriksaan fisik sebelum mencabut penahanan serah terima.')
      const reason=field(b.reason,'alasan pencabutan penahanan',500)
      i.handoverHeld=false;i.handoverHoldReason=''
      record(i,'Admin mencabut penahanan serah terima')
      for(const recipient of new Set([i.custodian, ...i.claims.map(cl=>cl.actor)])) notify(recipient,i,'Penahanan serah terima dicabut oleh admin.')
      audit(u,'handover_released','report',i.id,reason,'success')
      return
    }
    if(action==='mediation-decision'){
      allow(u.role==='admin')
      check(i.type==='temuan' && !i.returned && !i.cancelled,'Kasus mediasi hanya berlaku untuk barang temuan yang belum dikembalikan.')
      check(i.arbitration || i.claims.some(cl=>cl.appeal) || i.handoverHeld,'Laporan ini tidak sedang dalam kasus mediasi atau keberatan aktif.')
      check(!i.claims.some(cl=>cl.pickup),'Serah terima sudah dimulai; batalkan persetujuan terlebih dahulu jika diperlukan.')
      const outcome=field(b.outcome,'pilihan keputusan mediasi',30)
      check(['approve_one','reject_all','continue_review'].includes(outcome),'Pilihan keputusan harus approve_one, reject_all, atau continue_review.',400)
      const pending=i.claims.filter(cl=>cl.state==='Menunggu')
      if(outcome==='continue_review'){
        const summaryNote=field(b.summaryNote || b.reason,'catatan lanjutan pemeriksaan',500)
        i.arbitration=true
        record(i,'Admin melanjutkan pemeriksaan mediasi')
        audit(u,'mediation_continue_review','report',i.id,summaryNote,'success',{pendingCount:pending.length})
        return
      }
      check(pending.length>0,'Tidak ada klaim berstatus Menunggu yang dapat diputuskan.')
      const decisions=b.decisions && typeof b.decisions==='object' ? b.decisions : {}
      const parsedReasons=new Map()
      for(const cl of pending){
        const entry=decisions[cl.id]
        check(entry,'Lengkapi keputusan dan alasan untuk seluruh klaim yang masih menunggu.')
        if(entry.version!==undefined) check(Number(entry.version)===cl.version,'Kasus berubah (ada pembaruan atau klaim baru). Muat ulang dan tinjau kembali sebelum memublikasikan keputusan.')
        parsedReasons.set(cl.id, field(entry.reason,`alasan keputusan klaim`,1000))
      }
      if(outcome==='approve_one'){
        const selectedId=field(b.selectedClaimId,'klaim terpilih',80)
        const selectedClaim=pending.find(cl=>cl.id===selectedId)
        check(selectedClaim,'Klaim terpilih tidak ditemukan atau tidak lagi berstatus Menunggu.')
        check(!i.claims.some(cl=>cl.state==='Disetujui' && cl.id!==selectedId),'Sudah terdapat klaim lain yang berstatus Disetujui.')
        const appealWindowMs=currentSettings().appealWindowMinutes * 60_000
        const hasCompetitors=i.claims.some(cl=>cl.id!==selectedId && cl.state!=='Dibatalkan')
        const nowTs=timestamp()
        for(const cl of pending){
          const r=parsedReasons.get(cl.id)
          cl.version++
          cl.decidedBy=u.id
          cl.reason=r
          cl.mediationNotes=cl.mediationNotes || []
          if(cl.id===selectedId){
            cl.state='Disetujui'
            cl.waitUntil=hasCompetitors ? Date.now()+appealWindowMs : 0
            cl.mediationNotes.push({id:randomUUID(),by:'Admin',adminName:u.name,text:'Disetujui (Mediasi) — '+r,time:nowTs})
            notify(cl.actor,i,hasCompetitors ? 'Klaim Anda disetujui sementara melalui mediasi. Menunggu masa keberatan selesai.' : 'Klaim Anda disetujui melalui mediasi. Lanjutkan ke serah terima.',null,`/klaim/${i.id}/chat?klaim=${cl.id}`)
          } else {
            cl.state='Ditolak'
            cl.waitUntil=0
            cl.mediationNotes.push({id:randomUUID(),by:'Admin',adminName:u.name,text:'Ditolak (Mediasi) — '+r,time:nowTs})
            notify(cl.actor,i,'Klaim Anda ditolak dalam keputusan mediasi. Lihat alasan pada detail klaim.',null,`/klaim/${i.id}/chat?klaim=${cl.id}`)
          }
        }
        if(i.custodian) notify(i.custodian,i,'Keputusan mediasi telah dipublikasikan. Pantau status serah terima pada detail barang.',null,`/barang/${i.id}`)
        record(i,'Admin memublikasikan keputusan mediasi (satu klaim disetujui sementara)')
        audit(u,'mediation_decision_approve_one','report',i.id,parsedReasons.get(selectedId),'success',{selectedClaimId:selectedId,rejectedCount:pending.length-1})
        return
      }
      // outcome === 'reject_all'
      const nowTs=timestamp()
      for(const cl of pending){
        const r=parsedReasons.get(cl.id)
        cl.version++
        cl.state='Ditolak'
        cl.reason=r
        cl.waitUntil=0
        cl.decidedBy=u.id
        cl.mediationNotes=cl.mediationNotes || []
        cl.mediationNotes.push({id:randomUUID(),by:'Admin',adminName:u.name,text:'Ditolak (Mediasi) — '+r,time:nowTs})
        notify(cl.actor,i,'Klaim Anda ditolak dalam keputusan mediasi. Lihat alasan pada detail klaim.',null,`/klaim/${i.id}/chat?klaim=${cl.id}`)
      }
      if(!i.handoverHeld) i.arbitration=false
      if(i.custodian) notify(i.custodian,i,'Seluruh klaim pada mediasi ditolak oleh Admin.',null,`/barang/${i.id}`)
      record(i,'Admin menolak seluruh klaim melalui keputusan mediasi')
      audit(u,'mediation_decision_reject_all','report',i.id,b.summaryNote || 'Seluruh klaim ditolak','success',{rejectedCount:pending.length})
      revokeGrantsForReport(i.id,'Seluruh klaim ditolak dalam keputusan mediasi')
      return
    }
    if(action==='reject-all-claims'){
      allow(u.role==='admin' && i.arbitration)
      const reason=field(b.reason,'alasan penolakan seluruh klaim',500)
      const pending=i.claims.filter(cl=>cl.state==='Menunggu')
      check(pending.length>0,'Tidak ada klaim menunggu untuk ditolak.')
      for(const cl of pending){
        cl.version++;cl.state='Ditolak';cl.reason=reason;cl.decidedBy=u.id
        cl.mediationNotes=cl.mediationNotes || []
        cl.mediationNotes.push({by:'Admin',adminName:u.name,text:'Ditolak — '+reason,time:timestamp()})
        notify(cl.actor,i,'Klaim ditolak. Lihat alasan pada detail.')
      }
      record(i,'Admin menolak seluruh klaim yang menunggu')
      audit(u,'mediation_reject_all','report',i.id,reason,'success',{count:pending.length})
      revokeGrantsForReport(i.id,'Seluruh klaim ditolak')
      return
    }
    if(action==='still-lost' || action==='found-elsewhere'){
      allow(i.author===u.id);check(i.type==='hilang' && !i.returned,'Laporan kehilangan sudah selesai.')
      if(action==='found-elsewhere'){
        check(!hasTransaction(items,i),'Masih ada klaim aktif yang terkait dengan laporan ini. Batalkan atau selesaikan klaim terlebih dahulu.')
        i.returned=true;record(i,'Pelapor mengonfirmasi barang sudah ditemukan')
      }
      else record(i,'Pelapor mengonfirmasi barang masih dicari')
      i.inactive=false;i.reminded=0
      if(action==='still-lost')notifyMatches(i)
      return
    }
    if(action==='storage'){
      allow(isItemCustodian(u, i) && u.role==='staff');check(!i.returned,'Barang sudah dikembalikan.')
      i.storage=field(b.location,'lokasi penyimpanan',160);record(i,`Petugas (${u.name}) memperbarui lokasi penyimpanan`);audit(u,'staff_storage_updated','report',i.id,i.storage,'success');return
    }
    if(action==='staff-physical-check'){
      allow(isItemCustodian(u, i) && u.role==='staff');check(i.type==='temuan' && !i.returned,'Pemeriksaan fisik hanya untuk barang temuan dalam penyimpanan.')
      const outcome = field(b.outcome,'hasil pemeriksaan fisik',40).toLowerCase()
      check(['available','condition_changed','damaged','missing'].includes(outcome),'Hasil pemeriksaan fisik tidak valid.',400)
      const note = b.note ? field(b.note,'catatan pemeriksaan fisik',500) : ''
      if (outcome === 'available') {
        i.physicalCheckRequired = false
        i.physicalCheckNote = note || `Dikonfirmasi tersedia oleh ${u.name}`
        record(i, `Petugas (${u.name}) mengonfirmasi keberadaan fisik barang masih tersedia`)
        audit(u, 'staff_physical_check', 'report', i.id, i.physicalCheckNote, 'success', { outcome })
      } else if (outcome === 'condition_changed') {
        i.physicalCheckRequired = false
        i.physicalCheckNote = note || 'Kondisi fisik barang berubah'
        record(i, `Petugas (${u.name}) mencatat perubahan kondisi fisik barang`)
        audit(u, 'staff_physical_check', 'report', i.id, i.physicalCheckNote, 'success', { outcome })
      } else {
        check(note, 'Alasan dan kronologi insiden wajib diisi untuk barang rusak atau hilang.')
        i.physicalCheckRequired = true
        i.physicalCheckNote = `[${outcome === 'missing' ? 'HILANG' : 'RUSAK'}] ${note}`
        i.handoverHeld = true
        i.handoverHoldReason = `Insiden penyimpanan (${outcome === 'missing' ? 'barang tidak ditemukan' : 'barang rusak'}) dilaporkan oleh ${u.name}: ${note}`
        for (const cl of i.claims) if (cl.pickup) cl.pickup = null
        record(i, `Petugas (${u.name}) melaporkan insiden penyimpanan (${outcome === 'missing' ? 'barang hilang' : 'barang rusak'})`)
        notify('admin', i, `Insiden penyimpanan dilaporkan petugas (${u.name}) pada ${i.name}.`, null, '/admin')
        for (const cl of i.claims) notify(cl.actor, i, 'Proses pengembalian ditahan sementara karena pemeriksaan kondisi fisik barang.')
        audit(u, 'staff_storage_incident', 'report', i.id, note, 'success', { outcome })
      }
      return
    }
    if(action==='archive'){
      allow(u.role==='admin')
      check(!i.complaints.length && !hasTransaction(items,i) && !i.claims.length && !i.target && !i.handoverHeld && (i.type==='hilang' || i.returned),'Laporan dengan titipan, barang aktif, atau riwayat klaim harus dipertahankan.')
      const reason=field(b.reason,'alasan moderasi')
      record(i,'Laporan diarsipkan oleh admin');i.archiveReason=reason;i.archived=true
      notify(i.author,i,'Laporan Anda diarsipkan oleh admin.')
      audit(u,'report_archived','report',i.id,reason,'success')
      return
    }
    if(action==='read-chat'){
      const c=i.claims.find(c=>c.id===b.claim)
      check(c,'Klaim tidak ditemukan.',404)
      allow(canReadClaimChat(u,i,c,state.chatAccessGrants))
      c.lastRead=c.lastRead || {}
      c.lastRead[u.id]=c.messages.length
      markChatNoticesRead(u.id, `/chat?klaim=${c.id}&barang=${i.id}`)
      return
    }
    check(!i.returned && i.type==='temuan','Transaksi barang sudah ditutup atau jenis laporan tidak sesuai.')
    if(action==='deposit'){
      allow(u.id===i.custodian && u.role==='user' && !u.restricted);check(!i.target && !i.handoverHeld && !i.claims.some(c=>c.state==='Disetujui'),'Penitipan tidak tersedia.')
      check(accounts.get(b.to)?.role==='staff' && accounts.get(b.to).active,'Petugas belum aktif.')
      check(!i.claims.some(c=>c.actor===b.to),'Pilih petugas lain. Petugas tujuan terlibat sebagai pengaju klaim.')
      i.target=b.to;i.depositAttempts=0;i.deposit=digits();while(i.deposit===i.lastDepositCode)i.deposit=digits()
      i.depositExpiresAt=Date.now()+currentSettings().depositCodeTtlHours*3_600_000
      record(i,'Penemu mengajukan penitipan');notify(i.target,i,'Ada permintaan penitipan baru.');return
    }
    if(action==='cancel-deposit'){
      allow(u.id===i.custodian && !!i.target);notify(i.target,i,'Penemu membatalkan permintaan penitipan.');i.target=null;i.lastDepositCode=i.deposit;i.deposit=null;i.depositExpiresAt=null;i.depositAttempts=0;record(i,'Permintaan penitipan dibatalkan sebelum penerimaan');return
    }
    if(action==='reject-deposit'){
      allow(i.target===u.id && u.role==='staff')
      const reason=field(b.reason,'alasan penolakan penitipan',500)
      i.target=null;i.lastDepositCode=i.deposit;i.deposit=null;i.depositExpiresAt=null;i.depositAttempts=0
      record(i,'Petugas menolak penitipan barang')
      notify(i.author,i,`Penitipan ditolak petugas. Alasan: ${reason}. Tanggung jawab tetap pada penemu.`)
      audit(u,'deposit_rejected','report',i.id,reason,'success')
      return
    }
    if(action==='receive'){
      allow(i.target===u.id && u.role==='staff')
      check(!codeExpired(i.depositExpiresAt), 'Kode penitipan telah kedaluwarsa. Penemu dapat membatalkan dan membuat penitipan baru.')
      check((i.depositAttempts || 0)<5,'Kode terkunci. Penemu dapat membatalkan dan membuat penitipan baru.')
      i.depositAttempts=(i.depositAttempts || 0)+1
      check(b.code===i.deposit,'Kode penitipan tidak sesuai.')
      const prevCustodian = i.custodian
      const storage = b.storage ? field(b.storage,'lokasi penyimpanan',160) : null
      const conditionNote = b.conditionNote ? field(b.conditionNote,'catatan kondisi awal',500) : ''
      i.target=null;i.deposit=null;i.depositExpiresAt=null;i.custodian=u.id;i.serviceUnitId=u.serviceUnitId || u.id;i.storage=storage || services[i.serviceUnitId]?.location || services[u.id]?.location
      if (conditionNote) i.physicalCheckNote = conditionNote
      record(i,'Titipan diterima oleh '+u.name);notify(i.author,i,'Petugas telah menerima titipan.')
      audit(u,'deposit_received','report',i.id,i.storage || 'Diterima petugas','success',{serviceUnitId:i.serviceUnitId})
      const notifiedTransfer = new Set([u.id, i.author, prevCustodian])
      for (const cl of i.claims) {
        if (cl.state === 'Menunggu' && !notifiedTransfer.has(cl.actor)) {
          notifiedTransfer.add(cl.actor)
          notify(cl.actor, i, `Barang telah dititipkan ke ${u.name}. Verifikasi klaim dilanjutkan oleh petugas.`, null, `/klaim/${i.id}/chat?klaim=${cl.id}`)
        }
      }
      for (const chat of directChats) {
        if (chat.itemId === i.id) {
          for (const pid of chat.participants) {
            if (!notifiedTransfer.has(pid)) {
              notifiedTransfer.add(pid)
              notify(pid, i, `Barang telah dititipkan ke ${u.name}. Komunikasi selanjutnya diarahkan ke petugas.`)
            }
          }
        }
      }
      return
    }
    check(!i.target || action === 'message' || action === 'cancel-claim','Tunggu konfirmasi penerimaan titipan.')
    const validateLinkedLost = (actor, rawLostId, excludeClaimId = null) => {
      if (rawLostId === undefined || rawLostId === null || rawLostId === '') return null
      const lostId = Number(rawLostId)
      const lost = items.find(entry => entry.id === lostId && !entry.archived && !entry.cancelled)
      check(lost && lost.type === 'hilang', 'Laporan kehilangan yang dipilih tidak tersedia.', 400)
      allow(lost.author === actor.id)
      check(!lost.returned, 'Laporan kehilangan tersebut sudah selesai.', 409)
      const conflict = items.some(other => !other.archived && !other.cancelled && !other.returned &&
        other.claims.some(cl => cl.id !== excludeClaimId && cl.linkedLostId === lost.id && cl.state !== 'Ditolak' && cl.state !== 'Dibatalkan'))
      check(!conflict, 'Laporan kehilangan ini sudah terhubung dengan klaim aktif pada barang lain.', 409)
      return lost
    }
    if(action==='claim'){
      allow(personal(u) && !u.restricted && i.author!==u.id && i.custodian!==u.id)
      check(!i.claimsRestricted,'Penerimaan klaim baru sedang dibatasi oleh admin.')
      check(!i.handoverHeld,'Transaksi barang sedang ditahan oleh admin.')
      check(!i.claims.some(c=>c.actor===u.id || c.pickup),'Klaim sudah diajukan atau serah terima sedang berlangsung.')
      const evidence=field(b.evidence,'bukti kepemilikan')
      const attachment=image(b.attachment)
      const linkedLostReport = validateLinkedLost(u, b.linkedLostId)
      const previous=i.claims.find(c=>c.state==='Disetujui')
      if(previous){previous.version++;previous.state='Menunggu';previous.waitSince=Date.now();previous.reminder=0;notify(previous.actor,i,'Klaim ditinjau kembali karena ada bukti pesaing.',null,`/klaim/${i.id}/chat?klaim=${previous.id}`)}
      const newClaimId = randomUUID()
      i.claims.push({id:newClaimId,waitSince:Date.now(),version:0,attachment,actor:u.id,linkedLostId:linkedLostReport?.id || null,state:'Menunggu',evidence,reason:'',messages:[]})
      if(linkedLostReport){
        linkedLostReport.inactive = false
        record(linkedLostReport, `Laporan kehilangan dikaitkan dengan pengajuan klaim pada ${i.name}`)
      }
      if(i.claims.length>1){i.arbitration=true;notify('admin',i,'Bandingkan bukti klaim yang bersaing.',null,'/admin')}
      record(i,i.arbitration?'Klaim masuk untuk mediasi':'Klaim diajukan');notify(i.custodian,i,'Klaim baru diterima.',null,`/klaim/${i.id}/chat?klaim=${newClaimId}`);return
    }
    const c=i.claims.find(c=>c.id===b.claim)
    check(c,'Klaim tidak ditemukan.',404)
    const mine=u.id===c.actor, holds=isItemCustodian(u, i), mediator=u.role==='admin' && i.arbitration
    if(action==='link-lost'){
      allow(mine)
      check(c.state==='Menunggu' && !c.pickup,'Hubungan laporan kehilangan hanya dapat diubah sebelum keputusan final.')
      const nextLost = validateLinkedLost(u, b.linkedLostId, c.id)
      c.linkedLostId = nextLost ? nextLost.id : null
      c.version++
      record(i, nextLost ? 'Pengaju memperbarui pengaitan laporan kehilangan pada klaim' : 'Pengaju melepas pengaitan laporan kehilangan pada klaim')
      if (nextLost) record(nextLost, `Laporan kehilangan dikaitkan dengan klaim pada ${i.name}`)
      return
    }
    if(action==='message'){
      // Admin dilarang menulis langsung ke chat asli pengguna; gunakan ruang mediasi resmi (mediation-note)
      if (u.role === 'admin') {
        audit(u, 'chat_write_denied', 'claim', c.id, 'Admin mencoba mengirim pesan di chat privat klaim', 'denied', { reportId: i.id })
      }
      allow(canWriteClaimChat(u,i,c))
      const requestId = b.requestId === undefined ? undefined : field(b.requestId,'ID pengiriman',80)
      if (requestId && c.messages.some(message => message.sender === u.id && message.requestId === requestId)) return
      const attachment = b.image === undefined ? undefined : chatImage(b.image)
      const text = attachment && (b.text === undefined || (typeof b.text === 'string' && !b.text.trim())) ? '' : field(b.text,'pesan')
      c.version++
      c.messages.push({id:randomUUID(),actor:u.id,sender:u.id,requestId,by:mine?'Pengaju':'Penyimpan',text,time:timestamp(),image:attachment})
      c.lastRead=c.lastRead || {}
      c.lastRead[u.id]=c.messages.length
      const claimChatPath = `/chat?klaim=${c.id}&barang=${i.id}`
      for (const recipientId of new Set([c.actor, i.custodian])) {
        if (recipientId === u.id) continue
        upsertChatNotice(recipientId, i, u.name, claimChatPath)
        const acc = accounts.get(recipientId)
        if (process.env.ENABLE_WHATSAPP_NOTIFICATIONS === 'true' && acc?.whatsapp) {
          outbox.enqueue({ recipientId, whatsapp: acc.whatsapp, eventType: 'chat_message', params: [`klaim ${i.name}`], internalPath: claimChatPath })
        }
      }
      return
    }
    if(action==='mediation-note'){
      allow(u.role==='admin' && (i.arbitration || i.complaints.some(x=>!x.result)))
      const text=field(b.text,'catatan mediasi',1000)
      c.mediationNotes=c.mediationNotes || []
      c.mediationNotes.push({id:randomUUID(),by:'Admin',adminName:u.name,text,time:timestamp()})
      for(const recipient of new Set([c.actor, i.custodian])) notify(recipient,i,'Admin mengirim permintaan keterangan pada ruang mediasi.')
      audit(u,'mediation_note','claim',c.id,text,'success',{reportId:i.id})
      return
    }
    if(action==='revoke-approval'){
      allow(u.role==='admin')
      check(c.state==='Disetujui','Hanya klaim yang disetujui dapat dibatalkan persetujuannya.')
      check(!i.returned,'Barang sudah diserahkan, tidak dapat dibatalkan persetujuannya.')
      const reason=field(b.reason,'alasan pembatalan persetujuan',500)
      c.version++;c.state='Menunggu';c.waitSince=Date.now();c.reminder=0;c.waitUntil=0;c.pickup=null;c.decidedBy=u.id
      i.arbitration=true
      c.mediationNotes=c.mediationNotes || []
      c.mediationNotes.push({id:randomUUID(),by:'Admin',adminName:u.name,text:'Persetujuan dibatalkan — '+reason,time:timestamp()})
      record(i,'Admin membatalkan persetujuan klaim sebelum serah terima')
      for(const recipient of new Set([c.actor, i.custodian])) notify(recipient,i,'Persetujuan klaim dibatalkan oleh admin untuk peninjauan ulang.')
      audit(u,'approval_revoked','claim',c.id,reason,'success',{reportId:i.id})
      return
    }
    if(action==='appeal'){
      allow(mine);check(c.state==='Ditolak' && !c.appeal && !i.claims.some(other=>other.pickup),'Keberatan sudah diproses atau serah terima telah dimulai.')
      c.appeal=field(b.reason,'alasan keberatan');c.version++;c.state='Menunggu';c.waitSince=Date.now();c.reminder=0;i.arbitration=true
      for(const other of i.claims)if(other.state==='Disetujui'){other.version++;other.state='Menunggu';other.waitSince=Date.now();other.reminder=0;notify(other.actor,i,'Persetujuan ditinjau kembali karena keberatan.')}
      record(i,'Keberatan diteruskan ke admin');notify('admin',i,'Ada keberatan untuk ditinjau.');return
    }
    if(action==='cancel-claim'){
      allow(mine)
      check(c.state==='Menunggu' && !c.pickup,'Hanya klaim yang masih menunggu dan belum masuk serah terima yang dapat dibatalkan.')
      c.version++;c.state='Dibatalkan';c.reason=b.reason ? field(b.reason,'alasan pembatalan klaim',500) : 'Dibatalkan oleh pengaju'
      record(i,'Pengaju membatalkan pengajuan klaim')
      notify(i.custodian,i,'Pengaju membatalkan klaimnya.',null,`/barang/${i.id}`)
      return
    }
    if(action==='approve' || action==='reject'){
      allow(!mine && (i.arbitration?mediator:holds))
      check(c.state==='Menunggu','Keputusan sudah berubah.')
      check(b.version===c.version,'Berkas klaim berubah. Baca bukti dan pesan terbaru dahulu.')
      if(action==='approve')check(!i.claims.some(other=>other!==c && other.state!=='Ditolak' && other.state!=='Dibatalkan'),'Tinjau dan beri alasan pada setiap klaim pesaing sebelum menyetujui satu pemilik.')
      const reason=field(b.reason,'alasan keputusan')
      const appealWindowMs = currentSettings().appealWindowMinutes * 60_000
      c.version++;c.waitUntil=action==='approve' && i.claims.some(other=>other!==c && other.state==='Ditolak') ? Date.now()+appealWindowMs : 0
      c.state=action==='approve'?'Disetujui':'Ditolak';c.reason=reason;c.decidedBy=u.id
      if (mediator) {
        c.mediationNotes = c.mediationNotes || []
        c.mediationNotes.push({ id: randomUUID(), by: 'Admin', adminName: u.name, text: c.state + ' — ' + reason, time: timestamp() })
        audit(u, action === 'approve' ? 'mediation_approve' : 'mediation_reject', 'claim', c.id, reason, 'success', { reportId: i.id })
      } else {
        c.messages.push({actor:u.id,by:'Penyimpan',text:c.state+' — '+reason,time:timestamp()})
        c.lastRead={...(c.lastRead || {}),[u.id]:c.messages.length}
      }
      record(i,'Keputusan klaim dicatat');notify(c.actor,i,'Klaim '+c.state.toLowerCase()+'. Lihat alasan pada detail.',null,`/klaim/${i.id}/chat?klaim=${c.id}`);return
    }
    check(c.state==='Disetujui','Hanya klaim yang disetujui dapat masuk ke serah terima.')
    check(!i.handoverHeld,'Proses serah terima sedang ditahan oleh admin.')
    check(!i.physicalCheckRequired, 'Selesaikan pemeriksaan fisik sebelum serah terima.')
    if(action==='accept'){
      allow(mine);check(!c.waitUntil || Date.now()>=c.waitUntil,'Masa pengajuan keberatan belum selesai.');check(!c.pickup,'Penerimaan sudah dicatat.')
      const ttlMs = currentSettings().pickupCodeTtlHours * 3_600_000
      c.pickup={code:digits(),attempts:0,expiresAt:Date.now()+ttlMs};record(i,'Pemilik mengonfirmasi pemeriksaan dan penerimaan fisik');notify(i.custodian,i,'Pemilik telah menerima barang.',null,`/serah-terima/${i.id}`);return
    }
    if(action==='renew'){
      allow(mine)
      const expired = codeExpired(c.pickup?.expiresAt)
      check(c.pickup?.attempts>=5 || expired,'Kode masih aktif.')
      const ttlMs = currentSettings().pickupCodeTtlHours * 3_600_000
      c.pickup={code:digits(),attempts:0,expiresAt:Date.now()+ttlMs};return
    }
    check(action==='handover','Tindakan tidak dikenal.',400);allow(holds && !mine)
    check(c.pickup && c.pickup.attempts<5,'Pemilik perlu mengonfirmasi penerimaan atau memperbarui kode.')
    check(!codeExpired(c.pickup.expiresAt),'Kode pengambilan telah kedaluwarsa. Pemilik perlu menerbitkan kode baru.')
    c.pickup.attempts++;check(c.pickup.code===b.code,'Kode pengambilan salah.')
    c.pickup=null;i.returned=true;record(i,'Penyimpan mengonfirmasi penyerahan. Barang dikembalikan.')
    const targetLostId = c.linkedLostId || i.linkedLost
    const lost = targetLostId ? items.find(l => l.id === targetLostId) : null
    if (lost && !lost.archived && !lost.cancelled && !lost.returned && lost.author === c.actor) {
      lost.returned = true
      lost.inactive = false
      record(lost, 'Barang diterima pelapor melalui serah terima temuan terkait')
      notify(lost.author, lost, 'Laporan kehilangan berhasil diselesaikan karena barang telah dikembalikan.')
    }
    for(const recipient of new Set([c.actor,i.author,i.custodian]))notify(recipient,i,'Serah terima selesai.')
    revokeGrantsForReport(i.id, 'Serah terima barang selesai')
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
    allow(personal(u) && isAccountActive(u) && !u.restricted)
    check(peerId && peerId !== u.id, 'Akun tujuan chat tidak valid.', 400)
    const peer = accounts.get(peerId)
    check(peer && personal(peer) && isAccountActive(peer), 'Akun tujuan tidak tersedia.', 404)
    const itemId = Number(b.itemId)
    const item = itemId ? items.find(entry => entry.id === itemId && !entry.archived && !entry.cancelled) : null
    check(item, 'Pilih laporan barang terkait untuk memulai chat.', 400)
    check(!inArchive(item), 'Laporan ini sudah selesai atau diarsipkan. Riwayat percakapan hanya dapat dibaca.', 400)
    const holds = isItemCustodian(u, item)
    check(!item.hiddenFromPublic || holds || item.author === u.id || item.claims.some(claim => claim.actor === u.id), 'Laporan tidak tersedia.', 404)
    if (item.type === 'temuan' && !holds) {
      check(peerId === reportContactId(u, item), 'Hubungi penyimpan barang saat ini.')
    }
    let chat = directChats.find(c => c.itemId === item.id && c.participants.includes(u.id) && c.participants.includes(peerId))
    if (!chat) {
      const peerOwnsOrHolds = reportContactId(u, item) === peerId
      check(peerOwnsOrHolds, 'Chat hanya dapat dimulai ke pelapor atau penyimpan laporan aktif.')
      chat = { id: randomUUID(), participants: [u.id, peerId], itemId: item.id, messages: [], lastRead: {} }
      directChats.push(chat)
    }
    const requestId = b.requestId === undefined ? undefined : field(b.requestId, 'ID pengiriman', 80)
    if (requestId && chat.messages.some(m => m.from === u.id && m.requestId === requestId)) {
      return { id: chat.id }
    }
    const text = b.text ? field(b.text, 'pesan') : ''
    const attachment = image(b.attachment)
    check(text || attachment, 'Tulis pesan atau lampirkan foto.')
    chat.messages.push({ id: randomUUID(), from: u.id, requestId, byName: u.name, role: u.role, text, attachment, time: timestamp() })
    chat.lastRead[u.id] = chat.messages.length
    const directChatPath = `/chat?akun=${u.id}&barang=${item.id}`
    upsertChatNotice(peer.id, item, u.name, directChatPath)
    if (process.env.ENABLE_WHATSAPP_NOTIFICATIONS === 'true' && peer?.whatsapp) {
      outbox.enqueue({ recipientId: peer.id, whatsapp: peer.whatsapp, eventType: 'chat_message', params: [`barang ${item.name}`], internalPath: directChatPath })
    }
    return { id: chat.id }
  }

  function readDirectChat(u, peerId, b = {}) {
    allow(personal(u) && isAccountActive(u))
    const peer = accounts.get(peerId)
    check(peer && isAccountActive(peer) && peer.id !== u.id, 'Akun tujuan tidak tersedia.', 404)
    const itemId = Number(b.itemId)
    for (const chat of directChats) {
      if (chat.participants.includes(u.id) && chat.participants.includes(peerId) && (!itemId || chat.itemId === itemId)) {
        chat.lastRead[u.id] = chat.messages.length
        markChatNoticesRead(u.id, `/chat?akun=${peerId}&barang=${chat.itemId}`)
      }
    }
  }

  const requireAdmin = u => allow(u?.role === 'admin' && isAccountActive(u))

  function adminAccountAction(u, id, b = {}) {
    requireAdmin(u)
    const target = accounts.get(id)
    check(target && target.role !== 'admin', 'Akun tidak ditemukan.', 404)
    const action = field(b.action, 'tindakan akun', 20).toLowerCase()
    check(['warn', 'restrict', 'unrestrict', 'suspend', 'reactivate'].includes(action), 'Tindakan akun tidak valid.', 400)
    const reason = field(b.reason, 'alasan tindakan', 500)
    const now = Date.now()
    const activeCustody = items.filter(it => !it.archived && !it.cancelled && !it.returned && it.custodian === target.id)

    if (action === 'warn') {
      target.warningCount = (target.warningCount || 0) + 1
    } else if (action === 'restrict') {
      target.restricted = true
      target.restrictionReason = reason
    } else if (action === 'unrestrict') {
      target.restricted = false
      target.restrictionReason = ''
    } else if (action === 'suspend') {
      target.status = ACCOUNT_STATUS.SUSPENDED
      target.active = false
      target.reviewReason = reason
      for (const [token, entry] of state.sessions.entries()) {
        const accId = typeof entry === 'string' ? entry : entry.accountId
        if (accId === target.id) state.sessions.delete(token)
      }
      // Jangan hilangkan barang fisik / transaksi aktif: tandai laporan agar admin memantau tindak lanjut
      for (const it of activeCustody) {
        it.physicalCheckRequired = true
        it.physicalCheckNote = `Akun penyimpan (${target.name}) dinonaktifkan; pastikan tanggung jawab barang tetap ditangani.`
        record(it, 'Akun penyimpan ditangguhkan; barang tetap dipertahankan untuk penanganan lanjutan')
      }
    } else if (action === 'reactivate') {
      target.status = ACCOUNT_STATUS.ACTIVE
      target.active = true
      target.restricted = false
      target.restrictionReason = ''
      target.reviewReason = reason
    }

    state.accountWarnings.unshift({
      id: randomUUID(),
      accountId: target.id,
      adminId: u.id,
      actionType: action,
      reason,
      createdAt: now,
    })
    notices.unshift({
      id: target.id, item: null, eventType: 'account_security', internalPath: '/profil',
      text: `Tindakan admin (${action}): ${reason}`, time: timestamp(), read: false,
    })
    if (process.env.ENABLE_WHATSAPP_NOTIFICATIONS === 'true' && target.whatsapp) {
      outbox.enqueue({ recipientId: target.id, whatsapp: target.whatsapp, eventType: 'account_security', params: [`Tindakan akun (${action})`], internalPath: '/profil' })
    }
    audit(u, `account_${action}`, 'account', target.id, reason, 'success', { activeCustodyCount: activeCustody.length })
    return { id: target.id, status: target.status, restricted: Boolean(target.restricted), activeCustodyCount: activeCustody.length }
  }

  function assignStaffService(u, staffId, b = {}) {
    requireAdmin(u)
    const target = accounts.get(staffId)
    check(target && target.role === 'staff', 'Akun petugas tidak ditemukan.', 404)
    const serviceUnitId = b.serviceUnitId ? field(b.serviceUnitId, 'unit layanan', 60) : null
    const reason = field(b.reason, 'alasan penugasan', 500)
    if (serviceUnitId) {
      const svc = state.facultyServices.find(s => s.id === serviceUnitId && s.active)
      check(svc, 'Unit layanan fakultas tidak ditemukan atau tidak aktif.', 404)
    }
    target.serviceUnitId = serviceUnitId
    audit(u, 'staff_service_assigned', 'account', target.id, reason, 'success', { serviceUnitId })
    return { id: target.id, serviceUnitId }
  }

  function createFacultyService(u, b = {}) {
    requireAdmin(u)
    const name = field(b.name, 'nama layanan', 120)
    const storageLocation = field(b.storageLocation, 'lokasi penyimpanan', 160)
    const description = b.description ? field(b.description, 'deskripsi layanan', 400) : ''
    const reason = field(b.reason || 'Penambahan layanan fakultas baru', 'alasan', 500)
    const id = (b.id ? field(b.id, 'ID layanan', 40) : name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || randomUUID()
    check(!state.facultyServices.some(s => s.id === id), 'Layanan dengan ID tersebut sudah ada.', 409)
    let primaryStaffId = b.primaryStaffId || null
    if (primaryStaffId) {
      const st = accounts.get(primaryStaffId)
      check(st && st.role === 'staff' && isAccountActive(st), 'Petugas penanggung jawab harus akun petugas aktif.', 400)
      st.serviceUnitId = id
    }
    const svc = { id, name, storageLocation, description, active: true, primaryStaffId }
    state.facultyServices.push(svc)
    audit(u, 'faculty_service_created', 'service', id, reason, 'success', { name, storageLocation })
    return svc
  }

  function updateFacultyService(u, id, b = {}) {
    requireAdmin(u)
    const svc = state.facultyServices.find(s => s.id === id)
    check(svc, 'Layanan fakultas tidak ditemukan.', 404)
    const name = field(b.name, 'nama layanan', 120)
    const storageLocation = field(b.storageLocation, 'lokasi penyimpanan', 160)
    const description = b.description ? field(b.description, 'deskripsi layanan', 400) : ''
    const reason = field(b.reason, 'alasan perubahan layanan', 500)
    let primaryStaffId = b.primaryStaffId || null
    if (primaryStaffId) {
      const st = accounts.get(primaryStaffId)
      check(st && st.role === 'staff' && isAccountActive(st), 'Petugas penanggung jawab harus akun petugas aktif.', 400)
      st.serviceUnitId = id
    }
    Object.assign(svc, { name, storageLocation, description, primaryStaffId })
    audit(u, 'faculty_service_updated', 'service', id, reason, 'success', { name, storageLocation, primaryStaffId })
    return svc
  }

  function toggleFacultyService(u, id, b = {}) {
    requireAdmin(u)
    const svc = state.facultyServices.find(s => s.id === id)
    check(svc, 'Layanan fakultas tidak ditemukan.', 404)
    const active = Boolean(b.active)
    const reason = field(b.reason, 'alasan perubahan status layanan', 500)
    if (!active) {
      const heldItems = items.filter(it => !it.archived && !it.cancelled && !it.returned && (it.serviceUnitId === id || it.custodian === svc.primaryStaffId || it.custodian === id || it.target === svc.primaryStaffId || it.target === id))
      if (heldItems.length > 0) {
        const transferId = field(b.transferToServiceId, 'layanan tujuan pemindahan barang', 60)
        const targetSvc = state.facultyServices.find(s => s.id === transferId && s.id !== id && s.active)
        check(targetSvc, 'Pilih layanan fakultas aktif lain untuk memindahkan barang titipan.', 400)
        for (const it of heldItems) {
          it.serviceUnitId = targetSvc.id
          if (targetSvc.primaryStaffId) it.custodian = targetSvc.primaryStaffId
          it.storage = targetSvc.storageLocation
          record(it, `Tanggung jawab barang dipindahkan dari ${svc.name} ke ${targetSvc.name}`)
        }
        audit(u, 'faculty_service_custody_transferred', 'service', id, reason, 'success', { transferTo: targetSvc.id, itemCount: heldItems.length })
      }
    }
    svc.active = active
    audit(u, active ? 'faculty_service_activated' : 'faculty_service_deactivated', 'service', id, reason, 'success')
    return svc
  }

  function deleteFacultyService(u, id, b = {}) {
    requireAdmin(u)
    const idx = state.facultyServices.findIndex(s => s.id === id)
    check(idx >= 0, 'Layanan fakultas tidak ditemukan.', 404)
    const svc = state.facultyServices[idx]
    const hasLinkedItems = items.some(it => it.serviceUnitId === id || it.custodian === svc.primaryStaffId || it.custodian === id || it.target === svc.primaryStaffId || it.target === id)
    check(!hasLinkedItems, 'Layanan yang masih memiliki barang titipan atau riwayat transaksi tidak boleh dihapus permanen. Nonaktifkan dan pindahkan barang terlebih dahulu.', 409)
    const reason = field(b.reason || 'Penghapusan layanan tanpa transaksi', 'alasan penghapusan', 500)
    state.facultyServices.splice(idx, 1)
    audit(u, 'faculty_service_deleted', 'service', id, reason, 'success')
    return { deleted: id }
  }

  function grantChatAccess(u, b = {}) {
    requireAdmin(u)
    const reportId = Number(b.reportId)
    const claimId = field(b.claimId, 'ID klaim', 80)
    const caseType = field(b.caseType, 'jenis kasus', 30)
    check(['arbitration', 'appeal', 'complaint', 'sla_escalation'].includes(caseType), 'Jenis kasus akses chat tidak valid.', 400)
    const reason = field(b.reason, 'alasan akses percakapan', 500)
    const item = items.find(entry => entry.id === reportId && !entry.archived && !entry.cancelled)
    const claim = item?.claims.find(entry => entry.id === claimId)
    check(item && claim, 'Laporan atau klaim terkait kasus tidak ditemukan.', 404)

    const validCase =
      (caseType === 'arbitration' && item.arbitration) ||
      (caseType === 'appeal' && Boolean(claim.appeal)) ||
      (caseType === 'complaint' && item.complaints.some(c => !c.result && c.status !== 'RESOLVED')) ||
      (caseType === 'sla_escalation' && (claim.reminder || 0) >= 72)
    if (!validCase) {
      audit(u, 'chat_access_denied', 'claim', claimId, reason, 'denied', { reportId, caseType })
      check(false, 'Tidak terdapat kasus aktif yang sah untuk membuka akses baca percakapan ini.', 403)
    }

    const now = Date.now()
    const expiresAt = now + currentSettings().chatAccessTtlMinutes * 60_000
    const grant = {
      id: randomUUID(),
      adminId: u.id,
      reportId: item.id,
      claimId: claim.id,
      caseType,
      reason,
      grantedAt: now,
      expiresAt,
      revokedAt: null,
      revokedReason: null,
    }
    state.chatAccessGrants.unshift(grant)
    for (const recipient of new Set([claim.actor, item.custodian])) {
      notify(recipient, item, `Admin membuka akses baca sementara percakapan klaim untuk pemeriksaan kasus (${caseType}).`)
    }
    audit(u, 'chat_access_granted', 'claim', claim.id, reason, 'success', { reportId: item.id, caseType, expiresAt })
    return grant
  }

  function revokeChatAccess(u, grantId, b = {}) {
    requireAdmin(u)
    const grant = state.chatAccessGrants.find(g => g.id === grantId)
    check(grant && !grant.revokedAt, 'Izin akses chat tidak ditemukan atau sudah dicabut.', 404)
    const reason = field(b.reason || 'Pemeriksaan selesai', 'alasan pencabutan akses', 500)
    grant.revokedAt = Date.now()
    grant.revokedReason = reason
    audit(u, 'chat_access_revoked', 'claim', grant.claimId, reason, 'success', { grantId: grant.id, reportId: grant.reportId })
    return { id: grant.id, revokedAt: grant.revokedAt }
  }

  function updateSystemSettings(u, b = {}) {
    requireAdmin(u)
    const reason = field(b.reason, 'alasan perubahan pengaturan', 500)
    const clean = validateSettingUpdates(b.settings || {})
    check(Object.keys(clean).length > 0, 'Tidak ada pengaturan valid yang diubah.', 400)
    Object.assign(state.systemSettings, clean)
    audit(u, 'system_settings_updated', 'settings', 'global', reason, 'success', { changedKeys: Object.keys(clean) })
    return { settings: currentSettings() }
  }

  function isCaseParticipant(item, accountId) {
    if (!item || !accountId) return false
    return item.author === accountId || item.custodian === accountId || item.claims.some(cl => cl.actor === accountId)
  }

  function sendCaseMessage(u, reportId, b = {}) {
    allow(Boolean(u) && isAccountActive(u) && !u.restricted)
    const id = Number(reportId)
    const item = items.find(entry => entry.id === id && !entry.archived && !entry.cancelled)
    check(item, 'Laporan terkait kasus tidak ditemukan.', 404)
    const text = b.text ? field(b.text, 'pesan komunikasi kasus', 1000) : ''
    const attachment = image(b.attachment) || null
    check(text || attachment, 'Tulis pesan atau lampirkan foto pendukung.', 400)

    if (u.role === 'admin') {
      const partyId = field(b.partyId, 'pihak penerima', 80)
      check(isCaseParticipant(item, partyId), 'Pihak penerima tidak terkait dengan laporan/kasus ini.', 403)
      const kind = ['admin_request', 'admin_message', 'internal_note'].includes(b.kind) ? b.kind : 'admin_message'
      const deadlineHours = kind === 'admin_request' && b.deadlineHours ? Math.max(1, Math.min(168, Number(b.deadlineHours) || 24)) : null
      const deadlineAt = deadlineHours ? Date.now() + deadlineHours * 3_600_000 : null
      const claimMatch = item.claims.find(cl => cl.actor === partyId)
      const msg = {
        id: randomUUID(),
        reportId: item.id,
        partyId,
        claimId: b.claimId || claimMatch?.id || null,
        senderId: u.id,
        senderRole: 'admin',
        senderName: u.name,
        kind,
        text,
        attachment,
        deadlineAt,
        requestStatus: kind === 'admin_request' ? 'WAITING' : null,
        replyToId: null,
        readByAdmin: true,
        readByUser: kind === 'internal_note',
        time: timestamp(),
        createdAt: Date.now(),
      }
      state.caseMessages.push(msg)
      if (kind !== 'internal_note') {
        const noticeText = kind === 'admin_request'
          ? `Admin meminta keterangan tambahan terkait ${item.name}. Klik untuk menanggapi.`
          : `Admin mengirim pesan resmi terkait kasus ${item.name}.`
        notify(partyId, item, noticeText, null, `/chat?kasus=${item.id}`)
      }
      audit(u, `case_${kind}`, 'report', item.id, text.slice(0, 200), 'success', { partyId, kind })
      return { id: msg.id, kind: msg.kind, requestStatus: msg.requestStatus }
    }

    // User / Staff replying in their OWN private case thread
    allow(personal(u))
    check(isCaseParticipant(item, u.id), 'Anda tidak memiliki akses pada komunikasi kasus ini.', 403)
    const hasCaseContext = Boolean(
      item.arbitration || item.handoverHeld || item.claims.some(cl => cl.appeal) ||
      item.complaints.length > 0 ||
      state.caseMessages.some(m => m.reportId === item.id && m.partyId === u.id && m.kind !== 'internal_note'),
    )
    check(hasCaseContext, 'Belum ada kasus aktif atau permintaan keterangan Admin pada laporan ini.', 400)

    const openReq = b.replyToId
      ? state.caseMessages.find(m => m.id === b.replyToId && m.reportId === item.id && m.partyId === u.id && m.kind === 'admin_request')
      : [...state.caseMessages].reverse().find(m => m.reportId === item.id && m.partyId === u.id && m.kind === 'admin_request' && m.requestStatus === 'WAITING')

    const claimMatch = item.claims.find(cl => cl.actor === u.id)
    const msg = {
      id: randomUUID(),
      reportId: item.id,
      partyId: u.id,
      claimId: claimMatch?.id || null,
      senderId: u.id,
      senderRole: u.role,
      senderName: u.name,
      kind: 'user_reply',
      text,
      attachment,
      deadlineAt: null,
      requestStatus: null,
      replyToId: openReq?.id || null,
      readByAdmin: false,
      readByUser: true,
      time: timestamp(),
      createdAt: Date.now(),
    }
    state.caseMessages.push(msg)
    if (openReq && openReq.requestStatus === 'WAITING') {
      openReq.requestStatus = 'ANSWERED'
    }
    notify('admin', item, `${u.name} mengirim tanggapan pada komunikasi kasus ${item.name}.`, null, '/admin')
    return { id: msg.id, replyToId: msg.replyToId }
  }

  function updateCaseRequestStatus(u, reportId, messageId, b = {}) {
    requireAdmin(u)
    const id = Number(reportId)
    const msg = state.caseMessages.find(m => m.id === messageId && m.reportId === id && m.kind === 'admin_request')
    check(msg, 'Permintaan keterangan tidak ditemukan.', 404)
    const nextStatus = field(b.status, 'status permintaan', 20).toUpperCase()
    check(['REVIEWED', 'CANCELLED', 'WAITING'].includes(nextStatus), 'Status permintaan tidak valid.', 400)
    msg.requestStatus = nextStatus
    audit(u, 'case_request_status', 'report', id, `Status permintaan diubah menjadi ${nextStatus}`, 'success', { messageId, partyId: msg.partyId })
    return { id: msg.id, requestStatus: msg.requestStatus }
  }

  function readCaseMessages(u, reportId, b = {}) {
    allow(Boolean(u) && isAccountActive(u))
    const id = Number(reportId)
    if (u.role === 'admin') {
      const partyId = b.partyId ? String(b.partyId) : null
      for (const m of state.caseMessages) {
        if (m.reportId === id && (!partyId || m.partyId === partyId)) m.readByAdmin = true
      }
      return { ok: true }
    }
    for (const m of state.caseMessages) {
      if (m.reportId === id && m.partyId === u.id && m.kind !== 'internal_note') m.readByUser = true
    }
    return { ok: true }
  }

  function dismissMatch(u, b = {}) {
    allow(personal(u) && isAccountActive(u))
    const lostId = Number(b.lostId), foundId = Number(b.foundId)
    const lost = items.find(i => i.id === lostId && i.type === 'hilang')
    check(lost, 'Laporan kehilangan tidak ditemukan.', 404)
    allow(lost.author === u.id)
    state.dismissedMatches.add(matchKey(lostId, foundId))
    return { ok: true }
  }

  function restoreMatch(u, b = {}) {
    allow(personal(u) && isAccountActive(u))
    const lostId = Number(b.lostId), foundId = Number(b.foundId)
    const lost = items.find(i => i.id === lostId && i.type === 'hilang')
    check(lost, 'Laporan kehilangan tidak ditemukan.', 404)
    allow(lost.author === u.id)
    state.dismissedMatches.delete(matchKey(lostId, foundId))
    return { ok: true }
  }

  const accountSvc = createAccountsService(state, outbox)

  return {
    ...accountSvc,
    dismissMatch,
    restoreMatch,
    sendCaseMessage,
    updateCaseRequestStatus,
    readCaseMessages,
    reviewRegistration(u, id, b) {
      const res = accountSvc.reviewRegistration(u, id, b)
      audit(u, `registration_${b.decision}`, 'account', id, b.reason, 'success', { status: res.status, role: res.role })
      return res
    },
    resolveIdentityDispute(u, id, b) {
      const res = accountSvc.resolveIdentityDispute(u, id, b)
      audit(u, 'identity_dispute_resolved', 'identity_dispute', id, b.resolution, 'success', { suspendAccount: Boolean(b.suspendAccount) })
      return res
    },
    adminAccountAction,
    assignStaffService,
    createFacultyService,
    updateFacultyService,
    toggleFacultyService,
    deleteFacultyService,
    grantChatAccess,
    revokeChatAccess,
    updateSystemSettings,
    create,
    act,
    devOutboxList: () => ({ provider: outbox.provider.name, entries: outbox.list() }),
    devOutboxProcess: async () => ({ processed: await outbox.processDue(), entries: outbox.list() }),
    devOutboxDeliver: id => ({ entry: outbox.markDelivered(id) }),
    devOutboxRetry: async id => ({ entry: await outbox.retryEntry(id) }),
    async reportPhoto(id) {
      const item = reportForPhoto(id)
      check(!item.hiddenFromPublic, 'Foto laporan tidak tersedia.', 404)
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
      const allowed = Boolean(claim && canReadClaimChat(u, item, claim, state.chatAccessGrants))
      if (!allowed && u?.role === 'admin') {
        audit(u, 'chat_access_denied', 'claim', claimId, 'Admin mencoba mengakses lampiran chat tanpa izin kasus aktif', 'denied', { reportId: id })
      }
      check(allowed, 'Gambar tidak tersedia untuk akun ini.', u?.role === 'admin' ? 403 : 404)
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
