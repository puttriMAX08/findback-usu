import { services, personal, inArchive, matching, hasTransaction, canReadClaimChat } from './lifecycle.js'
import { publicUser, selfUser } from './accounts.js'
import { CATS } from '../config/categories.js'
import { dateLabel, reportToday, futureReportDateError } from '../utils/reportDate.js'
import { AREA, LOKASI_PRESET, inArea } from '../config/locations.js'
import { IDENTITY_TYPES, REQUESTABLE_ROLES, accountStatus, isAccountActive, isRegistrationProofEnabled } from '../utils/registration.js'
import { PREFERENCE_EVENTS } from '../config/waTemplates.js'
import { isDevOutboxEnabled } from './whatsappProvider.js'

const recommendationScore = 40
export const matchNoticeScore = 60
export const matchKey = (lost, found) => `${lost}:${found}`
const storageLocations = [
  ...Object.values(services).map(service => service.location),
  'Ruang administrasi Fasilkom-TI',
  'Meja layanan perpustakaan Fasilkom-TI',
]

export function createReportQueries({ accounts, items, notices, directChats = [], duplicateSignals = [], identityDisputes = [], notificationPrefs = new Map() }) {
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
  function view(i,u,today) {
    const me=u?.id, mine=i.author===me, holds=!i.cancelled && i.custodian===me
    const mediator=u?.role==='admin' && (i.arbitration || i.complaints.some(c=>!c.result))
    const reviewer=i.arbitration?mediator:holds
    const involved=holds || mediator
    const {id,type,name,cat,color,loc,date,desc,log,linkedLost}=i
    const hasPhoto = Boolean(i.photo)
    const moderated = Boolean(i.hasModeratedPhoto || i.moderatedPhoto)
    const photo = hasPhoto && !i.cancelled && (!i.photoReviewRequired || moderated)
      ? `/api/items/${id}/photo?v=${i.photoRevision || 0}` : undefined
    const related=type==='hilang'?items.filter(f=>f.linkedLost===id && canSeeReport(f,u)).map(f=>({id:f.id,name:f.name})):[]
    const linked=items.find(l=>l.id===linkedLost)
    const mode=editMode(i,u)
    const contactAccount=u && !i.cancelled ? (i.custodian && i.custodian!==u.id ? accounts.get(i.custodian) : (i.author!==u.id ? accounts.get(i.author) : null)) : null
    const contactPeer=contactAccount?.active ? publicUser(contactAccount) : null
    return {id,type,name,cat,color,loc,date,dateLabel:dateLabel(date,today),desc,log,linkedLost:linked && canSeeReport(linked,u)?linkedLost:undefined,photo,related,contactPeer,
      cancelled:!!i.cancelled, editMode:mode, canCancelReport:mode==='full', reportVersion:mode?(i.reportVersion || 0):undefined,
      editSecret:mode==='full'?i.secret:undefined, hasReportPhoto:mode==='full'?hasPhoto:undefined,
      photoModeration:u?.role==='admin' && !i.cancelled && (hasPhoto || i.photoReviewRequired)
        ? {hasPhoto, moderated, pending:hasPhoto && i.photoReviewRequired && !moderated} : undefined,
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
        unread:me ? c.messages.slice(c.lastRead?.[me] ?? 0).filter(m=>(m.actor ?? m.sender)!==me).length : 0,
        messages:c.messages.map(({id,by,text,time,image})=>({id,by,text,time,hasImage:image && canReadClaimChat(u,i,c)?true:undefined})), pickup:!!c.pickup, locked:c.pickup?.attempts>=5, code:c.actor===me?c.pickup?.code:undefined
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
  function snapshot(u) {
    const matches=personal(u) ? items.filter(i=>i.author===u.id && i.type==='hilang')
      .flatMap(matchesFor)
      .map(({lost,found,score,reasons})=>({lost:lost.id,found:found.id,score,reasons}))
      .sort((a,b)=>b.score-a.score || b.found-a.found || a.lost-b.lost) : []
    const activeMatchNotices=new Set(matches.filter(m=>m.score>=matchNoticeScore).map(m=>matchKey(m.lost,m.found)))
    const today = reportToday()
    const catalog = {
      categories: CATS,
      locations: LOKASI_PRESET,
      storageLocations,
      areas: AREA.map(({id, label}) => ({id, label})),
      identityTypes: IDENTITY_TYPES,
      requestableRoles: REQUESTABLE_ROLES,
      notificationEvents: PREFERENCE_EVENTS,
      features: { registrationProof: isRegistrationProofEnabled(), devWaOutbox: isDevOutboxEnabled() },
      today,
      futureReportDateError,
    }
    const itemViews = items.filter(i=>canSeeReport(i,u)).map(i=>view(i,u,today))
    const myDirectChats = u ? directChats
      .filter(c => c.participants.includes(u.id))
      .map(c => {
        const peerId = c.participants.find(id => id !== u.id)
        const peer = accounts.get(peerId)
        if (!peer) return null
        const readAt = c.lastRead?.[u.id] ?? 0
        const unread = c.messages.slice(readAt).filter(m => m.from !== u.id).length
        return {
          id: c.id,
          peer: publicUser(peer),
          itemId: c.itemId,
          unread,
          messages: c.messages.map(({ id, from, byName, role, text, attachment, time }) => ({
            id, mine: from === u.id, byName, role, text, attachment, time,
          })),
        }
      })
      .filter(Boolean)
      .sort((a, b) => (b.unread - a.unread) || (b.messages.length - a.messages.length)) : []
    const chatUnread = myDirectChats.reduce((sum, chat) => sum + chat.unread, 0) +
      itemViews.reduce((sum, item) => sum + item.claims.reduce((s, c) => s + (c.unread || 0), 0), 0)
    const isAdmin = u?.role === 'admin' && isAccountActive(u)
    const registrations = isAdmin
      ? [...accounts.values()]
        .filter(a => a.role !== 'admin')
        .map(a => {
          const status = accountStatus(a)
          const signals = duplicateSignals
            .filter(s => s.matchedAccountId === a.id || (a.identityNumber && s.identityNumber === a.identityNumber) || (a.whatsapp && s.whatsapp === a.whatsapp))
            .map(({ id, attemptedName, signalType, identityNumber, whatsapp, createdAt }) => ({ id, attemptedName, signalType, identityNumber, whatsapp, createdAt }))
          return {
            id: a.id,
            name: a.name,
            email: a.email,
            identityType: a.identityType || (a.nim ? 'NIM' : null),
            identityNumber: a.identityNumber || a.nim || null,
            whatsapp: a.whatsapp || null,
            role: a.role,
            requestedRole: a.requestedRole || a.role,
            status,
            active: status === 'ACTIVE',
            reviewReason: a.reviewReason || '',
            reviewedBy: a.reviewedBy || null,
            resubmitCount: a.resubmitCount || 0,
            proofAttachment: status === 'PENDING_APPROVAL' ? (a.proofAttachment || null) : null,
            duplicateSignals: signals,
          }
        })
        .sort((a, b) => {
          const order = { PENDING_APPROVAL: 0, PENDING_OTP: 1, REJECTED: 2, SUSPENDED: 3, ACTIVE: 4 }
          return (order[a.status] ?? 9) - (order[b.status] ?? 9) || a.name.localeCompare(b.name)
        })
      : []
    const myNotices = notices
      .filter(n => n.id === u?.id && (!n.matchKey || activeMatchNotices.has(n.matchKey)))
      .map(({ matchKey, ...notice }) => ({
        ...notice,
        item: notice.item ?? null,
        eventType: notice.eventType || 'general',
        internalPath: notice.internalPath || (notice.item ? `/barang/${notice.item}` : '/notifikasi'),
        read: Boolean(notice.read),
      }))
    const unreadNotices = myNotices.filter(n => !n.read).length
    const myNotificationPrefs = u
      ? PREFERENCE_EVENTS.map(ev => {
          const saved = notificationPrefs.get(`${u.id}:${ev.eventType}`)
          return {
            ...ev,
            waEnabled: ev.mandatory ? true : (saved ? saved.waEnabled : true),
            inAppEnabled: ev.mandatory ? true : (saved ? saved.inAppEnabled : true),
          }
        })
      : []

    return {
      catalog,
      matches,
      staffOptions: u ? [...accounts.values()].filter(a => a.role === 'staff' && isAccountActive(a)).map(publicUser) : [],
      user: u ? selfUser(u) : null,
      items: itemViews,
      directChats: myDirectChats,
      chatUnread,
      unreadNotices,
      notificationPrefs: myNotificationPrefs,
      registrations,
      identityDisputes: isAdmin ? identityDisputes.map(d => ({
        id: d.id,
        matchedAccountId: d.matchedAccountId,
        matchedAccountName: d.matchedAccountName || accounts.get(d.matchedAccountId)?.name || null,
        reporterName: d.reporterName,
        identityType: d.identityType,
        identityNumber: d.identityNumber,
        contactWhatsapp: d.contactWhatsapp,
        description: d.description,
        status: d.status,
        resolution: d.resolution || '',
        resolvedBy: d.resolvedBy || null,
      })) : [],
      accounts: isAdmin ? registrations.filter(a => a.role === 'staff' || a.requestedRole === 'staff') : [],
      notices: myNotices,
    }
  }

  function search(u, filters) {
    const query = typeof filters.q === 'string' ? filters.q.trim().toLowerCase() : ''
    const archive = filters.archive === 'true'
    return items
      .filter(i => canSeeReport(i, u) && !i.cancelled && inArchive(i) === archive &&
        (!filters.type || i.type === filters.type) &&
        (!filters.cat || i.cat === filters.cat) &&
        (!filters.date || i.date === filters.date) &&
        (!filters.area || inArea(i.loc, filters.area)) &&
        (i.name + ' ' + i.loc).toLowerCase().includes(query))
      .map(i => i.id)
  }

  return { editMode, matchesFor, snapshot, search }
}
