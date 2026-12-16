// Proyeksi data laporan, pencarian, notifikasi, dan snapshot state sesuai hak akses (RBAC/CBAC)
import { services, personal, inArchive, matching, matchTier, hasTransaction, canReadClaimChat, hasActiveChatGrant, isItemCustodian, reportContactId, codeExpired } from './lifecycle.js'
import { publicUser, selfUser } from './accounts.js'
import { CATS } from '../config/categories.js'
import { dateLabel, reportToday, futureReportDateError } from '../utils/reportDate.js'
import { AREA, LOKASI_PRESET, inArea } from '../config/locations.js'
import { IDENTITY_TYPES, REQUESTABLE_ROLES, USER_TYPES, STUDY_PROGRAMS, accountStatus, isAccountActive, isRegistrationProofEnabled } from '../utils/registration.js'
import { PREFERENCE_EVENTS } from '../config/waTemplates.js'
import { isDevOutboxEnabled } from './whatsappProvider.js'
import { MODERATION_CATEGORIES, COMPLAINT_CATEGORIES, SETTINGS_META, resolveSettings } from '../config/settings.js'
import { buildReportTracking, buildClaimTracking, buildCapabilities } from './tracking.js'

const recommendationScore = 40

// Older admin alerts only stored a generic route. Match complete templates
// and leave duplicate names or unrelated requests for manual review.
function registrationReviewed(notice, registrations) {
  if (notice.eventType !== 'admin_registration_queue') return false
  const path = notice.internalPath || '/admin'
  let matches
  if (path.startsWith('/admin/pengguna?pendaftaran=')) {
    const id = new URLSearchParams(path.split('?')[1]).get('pendaftaran')
    matches = registrations.filter(r => r.id === id)
  } else if (path === '/admin' || path === '/admin/pengguna' || path === '/notifikasi') {
    const text = notice.text || ''
    const name = text.match(/^(?:Pendaftaran baru|Pengajuan ulang pendaftaran) dari (.+) menunggu verifikasi admin\.$/)?.[1]
      || text.match(/^Pendaftaran baru dari (.+) \([^()]+\) menunggu verifikasi identitas\.$/)?.[1]
      || text.match(/^Pengajuan ulang pendaftaran dari (.+) menunggu verifikasi\.$/)?.[1]
      || text.match(/^Perbaikan pendaftaran dari (.+) telah dikirim ulang untuk verifikasi\.$/)?.[1]
      || text.match(/^(.+) mengirim perbaikan data pendaftaran untuk diverifikasi ulang\.$/)?.[1]
      || text.match(/^(.+) mengganti nomor WhatsApp dan menunggu persetujuan ulang\.$/)?.[1]
    if (!name) return false
    matches = registrations.filter(r => r.name === name)
  } else return false
  return matches.length === 1 && ['ACTIVE', 'REJECTED', 'NEEDS_REVISION', 'SUSPENDED'].includes(matches[0].status)
}
export const matchNoticeScore = 60
export const matchKey = (lost, found) => `${lost}:${found}`

export function createReportQueries({
  accounts,
  items,
  notices,
  directChats = [],
  duplicateSignals = [],
  identityDisputes = [],
  dataChangeRequests = [],
  recoveryRequests = [],
  notificationPrefs = new Map(),
  facultyServices = null,
  accountWarnings = [],
  chatAccessGrants = [],
  auditLogs = [],
  systemSettings = {},
  dismissedMatches = new Set(),
  caseMessages = [],
}) {
  const settings = resolveSettings(systemSettings)
  const activeServicesList = facultyServices && facultyServices.length
    ? facultyServices
    : Object.entries(services).map(([id, s]) => ({
        id,
        name: s.name,
        storageLocation: s.location,
        description: '',
        active: true,
        primaryStaffId: accounts.has(id) ? id : null,
      }))
  const serviceById = new Map(activeServicesList.map(s => [s.id, s]))
  const storageLocations = [
    ...new Set([
      ...activeServicesList.filter(s => s.active).map(s => s.storageLocation),
      'Ruang administrasi Fasilkom-TI',
      'Meja layanan perpustakaan Fasilkom-TI',
    ]),
  ]

  function status(i) {
    if (i.cancelled) return 'Laporan dibatalkan'
    if (i.inactive) return 'Diarsipkan karena tidak aktif'
    if (i.returned) return i.type === 'hilang' ? 'Sudah ditemukan' : 'Dikembalikan'
    if (i.handoverHeld) return 'Serah terima ditahan'
    if (i.target) return 'Menunggu diserahkan'
    if (i.claims.some(c => c.state === 'Disetujui')) return 'Klaim disetujui'
    if (i.claims.some(c => c.state === 'Menunggu')) return i.arbitration ? 'Dalam mediasi' : 'Klaim diproses'
    if (i.type === 'hilang') return 'Dicari'
    return accounts.get(i.custodian)?.role === 'staff' ? 'Dititipkan ke petugas' : 'Disimpan penemu'
  }

  function isParticipant(i, u) {
    if (!u) return false
    return i.author === u.id || i.custodian === u.id || i.target === u.id || i.claims.some(c => c.actor === u.id)
  }

  function canSeeReport(i, u) {
    if (i.archived) return false
    if (i.cancelled && i.author !== u?.id && u?.role !== 'admin') return false
    if (i.hiddenFromPublic && u?.role !== 'admin' && !isParticipant(i, u)) return false
    return true
  }

  function editMode(i, u) {
    if (!personal(u) || i.author !== u.id || i.cancelled || i.returned) return null
    if (i.type === 'temuan' && i.custodian !== i.author) return i.hiddenFromPublic ? 'limited' : null
    const related = i.type === 'hilang' ? items.filter(found => !found.archived && !inArchive(found) &&
      (found.linkedLost === i.id || found.claims.some(claim => claim.linkedLostId === i.id))) : []
    if ([i, ...related].some(item => item.claims.some(c => c.state === 'Disetujui'))) return i.hiddenFromPublic ? 'limited' : null
    if (i.target || i.claims.length || hasTransaction(related, i)) return 'limited'
    return 'full'
  }

  function view(i, u, today) {
    const me = u?.id
    const mine = i.author === me
    const holds = isItemCustodian(u, i)
    const isAdmin = u?.role === 'admin' && isAccountActive(u)
    const mediator = isAdmin && (i.arbitration || i.complaints.some(c => !c.result && c.status !== 'RESOLVED'))
    const reviewer = i.arbitration ? mediator : holds
    const involved = holds || mediator
    const { id, type, name, cat, color, loc, date, desc, log, linkedLost } = i
    const hasPhoto = Boolean(i.photo)
    const moderated = Boolean(i.hasModeratedPhoto || i.moderatedPhoto)
    const photo = hasPhoto && !i.cancelled && !i.hiddenFromPublic && (!i.photoReviewRequired || moderated)
      ? `/api/items/${id}/photo?v=${i.photoRevision || 0}` : undefined
    const related = type === 'hilang' ? items.filter(f => f.linkedLost === id && canSeeReport(f, u)).map(f => ({ id: f.id, name: f.name })) : []
    const linked = items.find(l => l.id === linkedLost)
    const mode = editMode(i, u)
    const contactAccount = accounts.get(reportContactId(u, i))
    const contactPeer = contactAccount && isAccountActive(contactAccount) ? {
      ...publicUser(contactAccount), relationship: i.type === 'hilang' ? 'pelapor'
        : holds ? 'penemu' : contactAccount.role === 'staff' ? 'petugas' : 'penemu',
    } : null
    const unitInfo = serviceById.get(i.serviceUnitId || i.target || i.custodian) || services[i.target || i.custodian]
    const now = Date.now()
    const depositExpired = codeExpired(i.depositExpiresAt, now)
    const depositLocked = i.depositAttempts >= 5
    const tracking = buildReportTracking(i, { items, accounts, unitInfo, user: u, isAdmin, holds, reviewer, now })
    const capabilities = buildCapabilities(i, { items, user: u, isAdmin, holds, reviewer, editMode: mode, contactPeer, now })
    const canSeeStorage = holds || mediator || isAdmin || Boolean(me && i.claims.some(c => c.actor === me && c.state === 'Disetujui'))
    if (tracking.custody && !canSeeStorage) tracking.custody.storageLocation = null
    const visibleLogIds = new Set(tracking.timeline.map(entry => entry.id))

    return {
      id, type, name, cat, color, loc, date, dateLabel: dateLabel(date, today), desc,
      log: isAdmin ? log : log.filter((_, index) => visibleLogIds.has(`log-${index}`)), tracking,
      resolution: tracking.resolution,
      capabilities,
      linkedLost: linked && canSeeReport(linked, u) ? linkedLost : undefined,
      photo, related, contactPeer,
      cancelled: !!i.cancelled,
      editMode: mode,
      canCancelReport: mode === 'full',
      reportVersion: mode || isAdmin ? (i.reportVersion || 0) : undefined,
      editSecret: mode === 'full' ? i.secret : undefined,
      hasReportPhoto: mode === 'full' ? hasPhoto : undefined,
      photoModeration: isAdmin && !i.cancelled && (hasPhoto || i.photoReviewRequired)
        ? { hasPhoto, moderated, pending: hasPhoto && i.photoReviewRequired && !moderated } : undefined,
      inArchive: inArchive(i),
      returned: !!i.returned,
      inactive: !!i.inactive,
      hiddenFromPublic: !!i.hiddenFromPublic,
      hiddenReason: (isAdmin || mine) ? (i.hiddenReason || '') : undefined,
      claimsRestricted: !!i.claimsRestricted,
      claimsRestrictedReason: (isAdmin || mine || holds) ? (i.claimsRestrictedReason || '') : undefined,
      handoverHeld: !!i.handoverHeld,
      handoverHoldReason: (isAdmin || involved || i.claims.some(c => c.actor === me)) ? (i.handoverHoldReason || '') : undefined,
      physicalCheckRequired: !!i.physicalCheckRequired,
      physicalCheckNote: (isAdmin || holds) ? (i.physicalCheckNote || '') : undefined,
      moderationCategory: isAdmin ? (i.moderationCategory || null) : undefined,
      serviceUnitId: i.serviceUnitId || null,
      service: unitInfo?.name,
      storage: canSeeStorage ? i.storage || (i.target ? undefined : (unitInfo?.storageLocation || unitInfo?.location)) : undefined,
      canComplain: capabilities.canSubmitReturnComplaint,
      complaints: i.complaints
        .filter(c => c.actor === me || isAdmin)
        .map(({ id: cid, text, result, category, status: cStatus, notes, resolvedBy }) => ({
          id: cid, text, result, category: category || 'salah_pengembalian',
          status: cStatus || (result ? 'RESOLVED' : 'OPEN'),
          notes: notes || [],
          resolvedBy: resolvedBy || null,
        })),
      status: status(i),
      owner: mine ? 'saya' : '',
      authorName: isAdmin ? (accounts.get(i.author)?.name || i.author) : undefined,
      custodianId: i.custodian || null,
      keeper: accounts.get(i.custodian)?.name,
      holder: i.custodian ? (accounts.get(i.custodian)?.role === 'staff' ? 'petugas' : 'penemu') : '',
      target: accounts.get(i.target)?.name,
      deposit: mine && !depositExpired && !depositLocked ? i.deposit : null,
      depositExpired: Boolean((mine || i.target === me) && depositExpired),
      depositLocked: Boolean((mine || i.target === me) && depositLocked),
      receive: !!me && i.target === me,
      holds,
      secret: involved ? i.secret : undefined,
      canClaim: capabilities.canSubmitClaim,
      canDeposit: capabilities.canRequestDeposit,
      reviewer,
      arbitration: i.arbitration,
      handoverStarted: i.claims.some(c => c.pickup),
      appealUntil: i.claims.some(c => c.actor === me) ? i.claims.find(c => c.state === 'Disetujui')?.waitUntil : undefined,
      canArchive: capabilities.canArchive,
      potentialLostCount: i.type === 'temuan' && !i.returned && !i.cancelled && (holds || isAdmin)
        ? items.filter(l => l.type === 'hilang' && !l.hiddenFromPublic && !l.cancelled && !l.archived && (matching(l, i)?.score || 0) >= recommendationScore).length
        : 0,
      lastActivity: i.lastActivity,
      claims: i.claims.filter(c => involved || c.actor === me).map(c => {
        const canRead = canReadClaimChat(u, i, c, chatAccessGrants, now)
        const activeGrant = isAdmin && hasActiveChatGrant(u, i, c, chatAccessGrants, now)
          ? chatAccessGrants.find(g => g.adminId === u.id && g.claimId === c.id && g.reportId === i.id && !g.revokedAt && g.expiresAt > now)
          : null
        const claimTracking = buildClaimTracking(i, c, now)
        return {
          id: c.id,
          mine: c.actor === me,
          linkedLostId: c.linkedLostId || null,
          claimantId: (isAdmin || holds || c.actor === me) ? c.actor : undefined,
          claimantName: (isAdmin || holds) ? (accounts.get(c.actor)?.name || c.actor) : undefined,
          state: c.state,
          claimStatus: claimTracking.claimStatus,
          claimSteps: claimTracking.steps,
          waitSince: c.waitSince,
          waitUntil: c.waitUntil,
          reminder: c.reminder || 0,
          version: c.version,
          attachment: c.attachment,
          evidence: c.evidence,
          reason: c.reason,
          appeal: c.appeal,
          decidedBy: isAdmin ? (c.decidedBy || null) : undefined,
          mediationNotes: c.mediationNotes || [],
          unread: me && canRead && !isAdmin ? c.messages.slice(c.lastRead?.[me] ?? 0).filter(m => (m.actor ?? m.sender) !== me).length : 0,
          messageCount: c.messages.length,
          lastMessageAt: c.messages.at(-1)?.time || null,
          chatAccessGranted: isAdmin ? Boolean(activeGrant) : canRead,
          chatAccessExpiresAt: activeGrant ? activeGrant.expiresAt : undefined,
          chatReadOnly: isAdmin,
          messages: canRead
            ? c.messages.map(({ id: mid, by, text, time, image }) => ({ id: mid, by, text, time, hasImage: image && canRead ? true : undefined }))
            : [],
          pickup: !!c.pickup,
          pickupExpired: codeExpired(c.pickup?.expiresAt, now),
          locked: c.pickup?.attempts >= 5,
          // Kode pengambilan HANYA untuk pemilik sah (c.actor === me), TIDAK PERNAH untuk Admin!
          code: c.actor === me && !i.handoverHeld && !i.physicalCheckRequired && !codeExpired(c.pickup?.expiresAt, now) && !(c.pickup?.attempts >= 5) ? c.pickup?.code : undefined,
        }
      }),
    }
  }

  function matchesFor(report) {
    if (report.hiddenFromPublic) return []
    const foundReport = report.type === 'temuan'
    const matches = []
    for (const candidate of items) {
      if (candidate.hiddenFromPublic) continue
      const lost = foundReport ? candidate : report
      const found = foundReport ? report : candidate
      const result = matching(lost, found)
      if (result && result.score >= recommendationScore) matches.push({ lost, found, ...result })
    }
    return matches
  }

  function snapshot(sessionActor) {
    const u = sessionActor && isAccountActive(sessionActor) ? sessionActor : null
    const rawMatches = personal(u) ? items.filter(i => i.author === u.id && i.type === 'hilang')
      .flatMap(matchesFor)
      .map(({ lost, found, score, reasons }) => ({ lost: lost.id, found: found.id, score, tier: matchTier(score), reasons }))
      .sort((a, b) => b.score - a.score || b.found - a.found || a.lost - b.lost) : []
    const matches = rawMatches.filter(m => !dismissedMatches.has(matchKey(m.lost, m.found)))
    const dismissedMatchesList = rawMatches.filter(m => dismissedMatches.has(matchKey(m.lost, m.found)))
    const activeMatchNotices = new Set(matches.filter(m => m.score >= matchNoticeScore).map(m => matchKey(m.lost, m.found)))
    const today = reportToday()
    const catalog = {
      categories: CATS,
      locations: LOKASI_PRESET,
      storageLocations,
      areas: AREA.map(({ id, label }) => ({ id, label })),
      identityTypes: IDENTITY_TYPES,
      requestableRoles: REQUESTABLE_ROLES,
      userTypes: USER_TYPES,
      studyPrograms: STUDY_PROGRAMS,
      notificationEvents: PREFERENCE_EVENTS,
      moderationCategories: MODERATION_CATEGORIES,
      complaintCategories: COMPLAINT_CATEGORIES,
      settingsMeta: SETTINGS_META,
      features: { registrationProof: isRegistrationProofEnabled(), devWaOutbox: isDevOutboxEnabled() },
      today,
      futureReportDateError,
    }
    const itemViews = items.filter(i => canSeeReport(i, u)).map(i => view(i, u, today))
    const isAdmin = u?.role === 'admin' && isAccountActive(u)

    // Admin tidak punya menu chat bebas pengguna — hanya chat yang pesertanya benar-benar u.id (untuk user/staff)
    const myDirectChats = u && !isAdmin ? directChats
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

    const myCaseThreads = u && !isAdmin ? (() => {
      const byReport = new Map()
      const nowMs = Date.now()
      for (const m of caseMessages) {
        if (m.partyId !== u.id || m.kind === 'internal_note') continue
        if (!byReport.has(m.reportId)) byReport.set(m.reportId, [])
        byReport.get(m.reportId).push({
          ...m,
          mine: m.senderId === u.id,
          overdue: Boolean(m.kind === 'admin_request' && m.requestStatus === 'WAITING' && m.deadlineAt && nowMs > m.deadlineAt),
        })
      }
      return [...byReport.entries()].map(([reportId, msgs]) => {
        const rep = items.find(x => x.id === reportId)
        return {
          reportId,
          itemName: rep?.name || `Laporan #${reportId}`,
          partyId: u.id,
          unread: msgs.filter(m => !m.readByUser).length,
          openRequests: msgs.filter(m => m.kind === 'admin_request' && m.requestStatus === 'WAITING').length,
          messages: msgs,
        }
      }).sort((a, b) => (b.unread - a.unread) || (b.openRequests - a.openRequests))
    })() : []

    const chatUnread = myDirectChats.reduce((sum, chat) => sum + chat.unread, 0) +
      myCaseThreads.reduce((sum, ct) => sum + ct.unread, 0) +
      itemViews.reduce((sum, item) => sum + item.claims.reduce((s, c) => s + (c.unread || 0), 0), 0)

    const allAccounts = [...accounts.values()]
    const registrations = isAdmin
      ? allAccounts
        .filter(a => a.role !== 'admin')
        .map(a => {
          const st = accountStatus(a)
          const signals = duplicateSignals
            .filter(s => s.matchedAccountId === a.id || (a.identityNumber && s.identityNumber === a.identityNumber) || (a.whatsapp && s.whatsapp === a.whatsapp))
            .map(({ id, attemptedName, signalType, identityNumber, whatsapp, createdAt }) => ({ id, attemptedName, signalType, identityNumber, whatsapp, createdAt }))
          const warnings = accountWarnings
            .filter(w => w.accountId === a.id)
            .slice(0, 20)
            .map(({ id, actionType, reason, adminId, createdAt }) => ({
              id, actionType, reason, adminName: accounts.get(adminId)?.name || adminId, createdAt,
            }))
          const activeCustodyCount = items.filter(it => !it.archived && !it.cancelled && !it.returned && it.custodian === a.id).length
          return {
            id: a.id,
            name: a.name,
            email: a.email,
            identityType: a.identityType || (a.nim ? 'NIM' : null),
            identityNumber: a.identityNumber || a.nim || null,
            whatsapp: a.whatsapp || null,
            role: a.role,
            requestedRole: a.requestedRole || a.role,
            status: st,
            active: st === 'ACTIVE',
            restricted: Boolean(a.restricted),
            restrictionReason: a.restrictionReason || '',
            warningCount: a.warningCount || warnings.filter(w => w.actionType === 'warn').length,
            serviceUnitId: a.serviceUnitId || null,
            activeCustodyCount,
            reviewReason: a.reviewReason || '',
            reviewedBy: a.reviewedBy || null,
            resubmitCount: a.resubmitCount || 0,
            proofAttachment: st === 'PENDING_APPROVAL' ? (a.proofAttachment || null) : null,
            duplicateSignals: signals,
            warnings,
          }
        })
        .sort((a, b) => {
          const order = { PENDING_APPROVAL: 0, PENDING_OTP: 1, REJECTED: 2, SUSPENDED: 3, ACTIVE: 4 }
          return (order[a.status] ?? 9) - (order[b.status] ?? 9) || a.name.localeCompare(b.name)
        })
      : []

    const myNotices = notices
      .filter(n => n.id === sessionActor?.id && (!n.matchKey || activeMatchNotices.has(n.matchKey)))
      .map(({ matchKey, ...notice }) => ({
        ...notice,
        item: notice.item ?? null,
        eventType: notice.eventType || 'general',
        internalPath: notice.internalPath || (notice.item ? `/barang/${notice.item}` : '/notifikasi'),
        read: Boolean(notice.read || (isAdmin && registrationReviewed(notice, registrations))),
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

    let adminData = null
    if (isAdmin) {
      const visibleItems = items.filter(i => !i.archived && !i.cancelled)
      const now = Date.now()
      const staleFoundThresholdMs = settings.foundPhysicalCheckDays * 86_400_000
      const physicalCheckItems = visibleItems.filter(i =>
        i.type === 'temuan' && !i.returned && (i.physicalCheckRequired || (now - (i.lastActivity || now)) >= staleFoundThresholdMs),
      )
      const metrics = {
        usersTotal: allAccounts.filter(a => a.role === 'user').length,
        staffActive: allAccounts.filter(a => a.role === 'staff' && accountStatus(a) === 'ACTIVE').length,
        staffPending: allAccounts.filter(a => (a.role === 'staff' || a.requestedRole === 'staff') && accountStatus(a) === 'PENDING_APPROVAL').length,
        lostReports: visibleItems.filter(i => i.type === 'hilang').length,
        foundReports: visibleItems.filter(i => i.type === 'temuan').length,
        depositedItems: visibleItems.filter(i => i.type === 'temuan' && !i.returned && (i.target || accounts.get(i.custodian)?.role === 'staff')).length,
        returnedItems: visibleItems.filter(i => i.returned && i.type === 'temuan').length,
        activeReports: visibleItems.filter(i => !inArchive(i)).length,
        pendingClaims: visibleItems.reduce((sum, i) => sum + i.claims.filter(c => c.state === 'Menunggu').length, 0),
        competingClaims: visibleItems.filter(i => !i.returned && i.arbitration && i.claims.some(c => c.state === 'Menunggu')).length,
        openAppeals: visibleItems.reduce((sum, i) => sum + i.claims.filter(c => Boolean(c.appeal) && c.state === 'Menunggu').length, 0),
        openComplaints: visibleItems.reduce((sum, i) => sum + i.complaints.filter(c => !c.result && c.status !== 'RESOLVED').length, 0),
        overdueClaims: visibleItems.reduce((sum, i) => sum + i.claims.filter(c => c.state === 'Menunggu' && (c.reminder || 0) >= 24).length, 0),
        physicalCheckItems: physicalCheckItems.length,
      }
      const facultyServicesView = activeServicesList.map(svc => {
        const stored = visibleItems.filter(i => i.type === 'temuan' && !i.returned && (i.serviceUnitId === svc.id || i.custodian === svc.primaryStaffId || i.custodian === svc.id))
        const pendingIn = visibleItems.filter(i => i.type === 'temuan' && !i.returned && i.target &&
          (i.target === svc.primaryStaffId || i.target === svc.id || accounts.get(i.target)?.serviceUnitId === svc.id))
        const returnedVia = visibleItems.filter(i => i.type === 'temuan' && i.returned && (i.serviceUnitId === svc.id || i.custodian === svc.primaryStaffId || i.custodian === svc.id))
        return {
          ...svc,
          primaryStaffName: svc.primaryStaffId ? (accounts.get(svc.primaryStaffId)?.name || svc.primaryStaffId) : null,
          activeItemCount: stored.length,
          pendingDepositCount: pendingIn.length,
          returnedCount: returnedVia.length,
        }
      })
      const activeGrantsView = chatAccessGrants.slice(0, 50).map(g => ({
        id: g.id,
        adminId: g.adminId,
        adminName: accounts.get(g.adminId)?.name || g.adminId,
        reportId: g.reportId,
        claimId: g.claimId,
        caseType: g.caseType,
        reason: g.reason,
        grantedAt: g.grantedAt,
        expiresAt: g.expiresAt,
        revokedAt: g.revokedAt || null,
        revokedReason: g.revokedReason || null,
        active: !g.revokedAt && g.expiresAt > now,
      }))
      adminData = {
        metrics,
        facultyServices: facultyServicesView,
        settings,
        chatAccessGrants: activeGrantsView,
        auditLogs: auditLogs.slice(0, 200).map(l => ({
          ...l,
          actorName: l.actorId ? (accounts.get(l.actorId)?.name || l.actorId) : 'Sistem',
        })),
        physicalCheckIds: physicalCheckItems.map(i => i.id),
        dataChangeRequests: dataChangeRequests.slice(0, 100).map(({ id, accountId, accountName, fieldName, oldValue, newValue, reason, status, reviewReason, createdAt }) => ({
          id, accountId, accountName, fieldName, oldValue, newValue, reason, status, reviewReason, createdAt,
        })),
        recoveryRequests: recoveryRequests.slice(0, 100).map(({ id, accountId, accountName, identityNumber, email, note, status, reviewReason, tokenExpiresAt, createdAt }) => ({
          id, accountId, accountName, identityNumber, email, note, status, reviewReason, tokenExpiresAt, createdAt,
        })),
        caseMessages: caseMessages.map(m => ({
          ...m,
          partyName: accounts.get(m.partyId)?.name || m.partyId,
          partyRole: accounts.get(m.partyId)?.role || 'user',
          overdue: Boolean(m.kind === 'admin_request' && m.requestStatus === 'WAITING' && m.deadlineAt && now > m.deadlineAt),
        })),
      }
    }

    const myDataChangeRequests = u ? dataChangeRequests
      .filter(r => r.accountId === u.id)
      .map(({ id, fieldName, oldValue, newValue, reason, status, reviewReason, createdAt }) => ({
        id, fieldName, oldValue, newValue, reason, status, reviewReason, createdAt,
      })) : []

    return {
      catalog,
      matches,
      dismissedMatches: dismissedMatchesList,
      staffOptions: u ? allAccounts.filter(a => a.role === 'staff' && isAccountActive(a) && !a.restricted).map(publicUser) : [],
      user: selfUser(sessionActor),
      items: itemViews,
      directChats: myDirectChats,
      caseThreads: myCaseThreads,
      chatUnread,
      unreadNotices,
      notificationPrefs: myNotificationPrefs,
      myDataChangeRequests,
      registrations,
      adminData,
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
      .filter(i => canSeeReport(i, u) && !i.hiddenFromPublic && !i.cancelled && inArchive(i) === archive &&
        (!filters.type || i.type === filters.type) &&
        (!filters.cat || i.cat === filters.cat) &&
        (!filters.date || i.date === filters.date) &&
        (!filters.area || inArea(i.loc, filters.area)) &&
        (i.name + ' ' + i.loc).toLowerCase().includes(query))
      .map(i => i.id)
  }

  return { editMode, matchesFor, snapshot, search }
}
