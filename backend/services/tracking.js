/**
 * Centralized Status, Custody, Progress Tracker, Next-Action, and Scoped Timeline
 * computation for FindBack FASILKOM-TI.
 *
 * Single source of truth used by reportQueries.js (both in-memory store and PostgreSQL store).
 * Strictly separates:
 *  1. Report Status (business condition)
 *  2. Custody Status (physical responsibility)
 *  3. Visibility Status (public/hidden/archived/cancelled)
 *  4. Claim Status & Progress (per-claimant)
 *  5. Scoped Activity Timeline (public vs private; never leaks sensitive data or pickup codes)
 */

import { personal, hasTransaction, inArchive } from './lifecycle.js'

const PRIVATE_LOG_PATTERNS = [
  /kode\s+\d{4,8}/i,
  /alasan\s*:/i,
  /pengaduan/i,
  /akses\s+baca/i,
  /cbac/i,
  /sinyal\s+duplikat/i,
  /catatan\s+mediasi/i,
]

function parseLogEntry(raw, index) {
  const str = String(raw || '').trim()
  const sep = str.indexOf(' — ')
  let time = ''
  let text = str
  if (sep > 0) {
    time = str.slice(0, sep).trim()
    text = str.slice(sep + 3).trim()
  }
  const lower = text.toLowerCase()
  let category = 'general'
  if (lower.includes('dibuat') || lower.includes('dicatat') || lower.includes('dilaporkan')) category = 'created'
  else if (lower.includes('titipan') || lower.includes('petugas') || lower.includes('penyimpanan')) category = 'custody'
  else if (lower.includes('klaim') || lower.includes('verifikasi') || lower.includes('keputusan')) category = 'claim'
  else if (lower.includes('mediasi') || lower.includes('keberatan') || lower.includes('tahan') || lower.includes('ditahan')) category = 'dispute'
  else if (lower.includes('serah terima') || lower.includes('diterima') || lower.includes('dikembalikan') || lower.includes('ditemukan')) category = 'handover'
  else if (lower.includes('moderasi') || lower.includes('foto') || lower.includes('arsip') || lower.includes('cek fisik')) category = 'moderation'
  else if (lower.includes('pengaduan')) category = 'complaint'

  const isPrivate = PRIVATE_LOG_PATTERNS.some(rx => rx.test(text))
  // Format time cleanly as "DD Mon YYYY · HH.MM WIB" if ISO-like or "DD/MM/YYYY, HH.MM.SS"
  const cleanTime = time.replace(/,\s*/, ' · ') + (time && !/wib/i.test(time) ? ' WIB' : '')

  return {
    id: `log-${index}`,
    title: text,
    time: cleanTime,
    category,
    scope: isPrivate ? 'private' : 'public',
  }
}

export function buildCustodyInfo(item, accounts, unitInfo) {
  if (item.type === 'hilang') return null
  if (item.returned) {
    return {
      code: 'handed_over',
      label: 'Telah diserahkan',
      tone: 'success',
      responsibleName: 'Pemilik sah (serah terima selesai)',
      serviceName: unitInfo?.name || null,
      storageLocation: null,
    }
  }
  const custodianAcc = item.custodian ? accounts.get(item.custodian) : null
  const targetAcc = item.target ? accounts.get(item.target) : null
  if (item.target) {
    return {
      code: 'pending_deposit',
      label: 'Menunggu penitipan',
      tone: 'warning',
      responsibleName: custodianAcc?.name || 'Penemu barang',
      targetName: targetAcc?.name || 'Petugas layanan fakultas',
      serviceName: unitInfo?.name || null,
      storageLocation: item.storage || null,
    }
  }
  if (custodianAcc?.role === 'staff') {
    return {
      code: 'with_staff',
      label: 'Disimpan petugas',
      tone: 'info',
      responsibleName: unitInfo?.name || custodianAcc.name,
      staffName: custodianAcc.name,
      serviceName: unitInfo?.name || custodianAcc.name,
      storageLocation: item.storage || unitInfo?.storageLocation || unitInfo?.location || null,
    }
  }
  return {
    code: 'with_finder',
    label: 'Disimpan penemu',
    tone: 'neutral',
    responsibleName: custodianAcc?.name || 'Penemu barang',
    serviceName: null,
    storageLocation: null,
  }
}

export function buildVisibilityInfo(item) {
  if (item.cancelled) return { code: 'cancelled', label: 'Dibatalkan', tone: 'neutral' }
  if (item.archived || item.inactive) return { code: 'archived', label: 'Diarsipkan', tone: 'neutral' }
  if (item.hiddenFromPublic) return { code: 'hidden', label: 'Disembunyikan dari publik', tone: 'warning' }
  return { code: 'published', label: 'Dipublikasikan', tone: 'success' }
}

export function computeResolution(item, items = []) {
  const lastLog = (item.log || []).at(-1) || ''
  const sep = lastLog.indexOf(' — ')
  const lastTime = sep > 0 ? lastLog.slice(0, sep).trim() : null

  if (item.cancelled) {
    return {
      method: 'cancelled',
      label: 'Dibatalkan oleh pelapor',
      resolvedAt: lastTime,
      hasReturnTransaction: false,
    }
  }
  if (item.archived && !item.returned && !item.inactive) {
    return {
      method: 'archived_moderation',
      label: 'Diarsipkan melalui moderasi',
      resolvedAt: lastTime,
      hasReturnTransaction: false,
    }
  }
  if (item.inactive && !item.returned) {
    return {
      method: 'archived_inactive',
      label: 'Diarsipkan karena tidak aktif',
      resolvedAt: lastTime,
      hasReturnTransaction: false,
    }
  }
  if (item.returned) {
    if (item.type === 'temuan') {
      return {
        method: 'findback_return',
        label: 'Dikembalikan melalui FindBack',
        resolvedAt: lastTime,
        hasReturnTransaction: true,
      }
    }
    const linkedFounds = items.filter(f =>
      !f.archived && !f.cancelled && (
        f.linkedLost === item.id ||
        (f.claims || []).some(c => c.linkedLostId === item.id)
      ),
    )
    const returnedViaFindBack = Boolean(
      linkedFounds.some(f => f.returned) ||
      (item.log || []).some(l => /serah terima/i.test(l)),
    )
    if (returnedViaFindBack) {
      return {
        method: 'findback_return',
        label: 'Dikembalikan melalui FindBack',
        resolvedAt: lastTime,
        hasReturnTransaction: true,
      }
    }
    return {
      method: 'self_found',
      label: 'Ditemukan secara mandiri',
      resolvedAt: lastTime,
      hasReturnTransaction: false,
    }
  }
  return {
    method: null,
    label: null,
    resolvedAt: null,
    hasReturnTransaction: false,
  }
}

export function hasEligibleReturnTransactionForComplaint(item) {
  if (!item || item.cancelled || item.type !== 'temuan') return false
  if (item.returned) return true
  if (item.handoverHeld) return true
  const claims = item.claims || []
  if (claims.some(c => c.state === 'Disetujui')) return true
  if (item.arbitration && claims.some(c => c.state === 'Menunggu')) return true
  return false
}

export function canSubmitReturnComplaint(item, user) {
  if (!personal(user) || user?.restricted) return false
  if (!hasEligibleReturnTransactionForComplaint(item)) return false
  if ((item.complaints || []).some(c => c.actor === user.id && !c.result)) return false
  return true
}

export function buildCapabilities(item, { items = [], user, isAdmin = false, holds = false, reviewer = false, editMode = null, contactPeer = null, now = Date.now() }) {
  const me = user?.id
  const mine = item.author === me
  const archivedOrDone = inArchive(item)
  const approvedClaim = (item.claims || []).find(c => c.state === 'Disetujui')
  const inAppealWindow = Boolean(approvedClaim && approvedClaim.waitUntil && approvedClaim.waitUntil > now)
  const canHandoverActor = Boolean(approvedClaim && (approvedClaim.actor === me || holds))
  const hasActiveTx = item.type === 'hilang' ? hasTransaction(items, item) : false

  return {
    canEditReport: Boolean(editMode),
    canCancelReport: editMode === 'full',
    canSubmitClaim: Boolean(
      personal(user) && !user?.restricted && !item.cancelled && !item.claimsRestricted &&
      !item.handoverHeld && !mine && item.custodian !== me && !item.target && !item.returned &&
      item.type === 'temuan' && !(item.claims || []).some(c => c.actor === me || c.pickup),
    ),
    canContactReporter: Boolean(contactPeer && !archivedOrDone && !item.cancelled),
    canReportFoundForLost: Boolean(
      item.type === 'hilang' && !archivedOrDone && !mine && personal(user) && !user?.restricted,
    ),
    canRequestDeposit: Boolean(
      holds && user?.role === 'user' && !user.restricted && !item.target && !item.returned &&
      !item.handoverHeld && !(item.claims || []).some(c => c.state === 'Disetujui'),
    ),
    canCancelDeposit: Boolean(holds && item.target && !item.returned),
    canReceiveDeposit: Boolean(me && item.target === me && !item.returned),
    canReviewClaim: Boolean(
      !item.returned && !item.target && reviewer && (item.claims || []).some(c => c.state === 'Menunggu'),
    ),
    canPerformHandover: Boolean(
      !item.returned && !item.handoverHeld && !item.physicalCheckRequired && !inAppealWindow && canHandoverActor,
    ),
    canSubmitReturnComplaint: canSubmitReturnComplaint(item, user),
    canCloseAsSelfFound: Boolean(
      item.type === 'hilang' && mine && !item.cancelled && !item.returned && !hasActiveTx,
    ),
    canMarkStillLost: Boolean(
      item.type === 'hilang' && mine && !item.cancelled && !item.returned,
    ),
    canArchive: Boolean(
      isAdmin && !item.cancelled && !(item.complaints || []).length && !hasTransaction(items, item) &&
      !(item.claims || []).length && !item.target && !item.handoverHeld &&
      (item.type === 'hilang' || item.returned),
    ),
  }
}

export function buildClaimTracking(item, claim, now = Date.now()) {
  const closed = Boolean(item.returned)
  const isApproved = claim.state === 'Disetujui'
  const isRejected = claim.state === 'Ditolak'
  const isCancelled = claim.state === 'Dibatalkan'
  const inAppealWindow = Boolean(isApproved && claim.waitUntil && claim.waitUntil > now)
  const inDispute = Boolean(item.handoverHeld || (claim.appeal && claim.state === 'Menunggu'))
  const inMediation = Boolean(item.arbitration && claim.state === 'Menunggu')
  const awaitingCustodianConfirm = Boolean(isApproved && claim.pickup && !closed)

  let claimStatus
  if (closed && isApproved) {
    claimStatus = { code: 'completed', label: 'Selesai', tone: 'success' }
  } else if (isCancelled) {
    claimStatus = { code: 'cancelled', label: 'Dibatalkan', tone: 'neutral' }
  } else if (isRejected) {
    claimStatus = { code: 'rejected', label: 'Ditolak', tone: 'danger' }
  } else if (claim.appeal && claim.state === 'Menunggu') {
    claimStatus = { code: 'appeal_review', label: 'Dalam peninjauan keberatan', tone: 'warning' }
  } else if (item.handoverHeld) {
    claimStatus = { code: 'held', label: 'Dalam sengketa / ditahan', tone: 'danger' }
  } else if (inMediation) {
    claimStatus = { code: 'mediation', label: 'Dalam mediasi', tone: 'warning' }
  } else if (awaitingCustodianConfirm) {
    claimStatus = { code: 'awaiting_confirm', label: 'Menunggu konfirmasi serah terima', tone: 'info' }
  } else if (inAppealWindow) {
    claimStatus = { code: 'temp_approved', label: 'Disetujui sementara (masa keberatan)', tone: 'warning' }
  } else if (isApproved) {
    claimStatus = { code: 'final_approved', label: 'Disetujui final', tone: 'success' }
  } else {
    claimStatus = { code: 'pending_review', label: 'Menunggu verifikasi', tone: 'info' }
  }

  // Adaptive Claim Progress based on actual transaction path
  let steps
  if (isCancelled) {
    steps = [
      { id: 'submit', label: 'Pengajuan', state: 'done' },
      { id: 'cancelled', label: 'Dibatalkan', state: 'failed' },
    ]
  } else if (isRejected) {
    steps = [
      { id: 'submit', label: 'Pengajuan', state: 'done' },
      { id: 'verify', label: 'Verifikasi', state: 'done' },
      { id: 'decide', label: 'Ditolak', state: 'failed' },
    ]
  } else if (closed && isApproved) {
    steps = [
      { id: 'submit', label: 'Pengajuan', state: 'done' },
      { id: 'verify', label: 'Verifikasi', state: 'done' },
      { id: 'decide', label: 'Keputusan', state: 'done' },
      { id: 'handover', label: 'Serah Terima', state: 'done' },
      { id: 'done', label: 'Selesai', state: 'done' },
    ]
  } else if (inDispute || inMediation || inAppealWindow) {
    steps = [
      { id: 'submit', label: 'Pengajuan', state: 'done' },
      { id: 'verify', label: 'Verifikasi', state: inAppealWindow ? 'done' : 'held' },
      { id: 'decide', label: inAppealWindow ? 'Masa Keberatan' : 'Keputusan', state: inAppealWindow ? 'held' : 'upcoming' },
      { id: 'handover', label: 'Serah Terima', state: item.handoverHeld && isApproved ? 'held' : 'upcoming' },
      { id: 'done', label: 'Selesai', state: 'upcoming' },
    ]
  } else if (isApproved) {
    steps = [
      { id: 'submit', label: 'Pengajuan', state: 'done' },
      { id: 'verify', label: 'Verifikasi', state: 'done' },
      { id: 'decide', label: 'Disetujui Final', state: 'done' },
      { id: 'handover', label: awaitingCustodianConfirm ? 'Menunggu Konfirmasi' : 'Serah Terima', state: 'current' },
      { id: 'done', label: 'Selesai', state: 'upcoming' },
    ]
  } else {
    steps = [
      { id: 'submit', label: 'Pengajuan', state: 'done' },
      { id: 'verify', label: 'Verifikasi', state: 'current' },
      { id: 'decide', label: 'Keputusan', state: 'upcoming' },
      { id: 'handover', label: 'Serah Terima', state: 'upcoming' },
      { id: 'done', label: 'Selesai', state: 'upcoming' },
    ]
  }

  return { claimStatus, steps }
}

export function buildReportTracking(item, { items = [], accounts, unitInfo, user, isAdmin, holds, reviewer, now = Date.now() }) {
  const custody = buildCustodyInfo(item, accounts, unitInfo)
  const visibility = buildVisibilityInfo(item)
  const resolution = computeResolution(item, items)

  let reportStatus
  let progress

  if (item.type === 'hilang') {
    const linkedFounds = items.filter(f =>
      !f.archived && !f.cancelled && (
        f.linkedLost === item.id ||
        (f.claims || []).some(c => c.linkedLostId === item.id)
      ),
    )
    const activeClaimOnLinked = linkedFounds.some(f => f.claims.some(c => (c.linkedLostId === item.id || (f.linkedLost === item.id && c.actor === item.author)) && c.state === 'Menunggu'))
    const approvedClaimOnLinked = linkedFounds.some(f => f.claims.some(c => (c.linkedLostId === item.id || (f.linkedLost === item.id && c.actor === item.author)) && c.state === 'Disetujui' && !f.returned))
    const selfFound = resolution.method === 'self_found'

    if (item.cancelled) {
      reportStatus = { code: 'cancelled', label: 'Laporan dibatalkan', tone: 'neutral', summary: 'Pelapor membatalkan laporan kehilangan ini.' }
      progress = {
        mode: 'cancelled',
        caption: 'Laporan telah dibatalkan oleh pelapor.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'searching', label: 'Pencarian', state: 'done' },
          { id: 'cancelled', label: 'Dibatalkan', state: 'failed' },
        ],
      }
    } else if (item.inactive) {
      reportStatus = { code: 'archived', label: 'Diarsipkan', tone: 'neutral', summary: 'Laporan kehilangan tidak aktif dan masuk arsip. Pelapor dapat mengaktifkan kembali jika masih dicari.' }
      progress = {
        mode: 'archived',
        caption: 'Laporan diarsipkan karena tidak ada pembaruan aktif.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'searching', label: 'Pencarian', state: 'done' },
          { id: 'archived', label: 'Diarsipkan', state: 'held' },
        ],
      }
    } else if (item.returned) {
      reportStatus = {
        code: 'found',
        label: 'Berhasil ditemukan',
        tone: 'success',
        summary: selfFound
          ? 'Pelapor mengonfirmasi barang telah ditemukan secara mandiri.'
          : 'Barang telah berhasil dikembalikan kepada pemilik melalui proses FindBack.',
      }
      progress = {
        mode: selfFound ? 'self_found' : 'normal',
        caption: selfFound ? 'Diselesaikan secara mandiri tanpa proses klaim atau serah terima melalui FindBack.' : 'Pengembalian barang telah selesai dikonfirmasi.',
        steps: selfFound
          ? [
              { id: 'reported', label: 'Dilaporkan', state: 'done' },
              { id: 'searching', label: 'Pencarian', state: 'done' },
              { id: 'done', label: 'Ditemukan Mandiri', state: 'done' },
            ]
          : [
              { id: 'reported', label: 'Dilaporkan', state: 'done' },
              { id: 'searching', label: 'Pencarian', state: 'done' },
              { id: 'verify', label: 'Verifikasi', state: 'done' },
              { id: 'pickup', label: 'Pengambilan', state: 'done' },
              { id: 'done', label: 'Selesai', state: 'done' },
            ],
      }
    } else if (approvedClaimOnLinked) {
      reportStatus = { code: 'awaiting_pickup', label: 'Menunggu pengambilan', tone: 'success', summary: 'Klaim pada barang temuan terkait telah disetujui dan menunggu pengambilan.' }
      progress = {
        mode: 'normal',
        caption: 'Klaim disetujui — lanjutkan serah terima barang temuan terkait.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'searching', label: 'Pencarian', state: 'done' },
          { id: 'verify', label: 'Verifikasi', state: 'done' },
          { id: 'pickup', label: 'Pengambilan', state: 'current' },
          { id: 'done', label: 'Selesai', state: 'upcoming' },
        ],
      }
    } else if (activeClaimOnLinked) {
      reportStatus = { code: 'claiming', label: 'Dalam proses klaim', tone: 'info', summary: 'Pelapor sedang menjalani verifikasi klaim pada barang temuan terkait.' }
      progress = {
        mode: 'normal',
        caption: 'Bukti kepemilikan sedang diperiksa pada laporan temuan terkait.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'searching', label: 'Pencarian', state: 'done' },
          { id: 'verify', label: 'Verifikasi', state: 'current' },
          { id: 'pickup', label: 'Pengambilan', state: 'upcoming' },
          { id: 'done', label: 'Selesai', state: 'upcoming' },
        ],
      }
    } else {
      reportStatus = { code: 'searching', label: 'Masih dicari', tone: 'info', summary: 'Barang belum ditemukan kembali. Periksa rekomendasi barang temuan secara berkala.' }
      progress = {
        mode: 'normal',
        caption: 'Laporan aktif dalam pencarian. Rekomendasi kecocokan tidak otomatis mengubah kepemilikan.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'searching', label: 'Pencarian', state: 'current' },
          { id: 'verify', label: 'Verifikasi', state: 'upcoming' },
          { id: 'pickup', label: 'Pengambilan', state: 'upcoming' },
          { id: 'done', label: 'Selesai', state: 'upcoming' },
        ],
      }
    }
  } else {
    // BARANG TEMUAN
    const approvedClaim = item.claims.find(c => c.state === 'Disetujui')
    const pendingClaims = item.claims.filter(c => c.state === 'Menunggu')
    const hasAppeal = item.claims.some(c => c.appeal && c.state === 'Menunggu')
    const inAppealWindow = Boolean(approvedClaim && approvedClaim.waitUntil && approvedClaim.waitUntil > now)
    const awaitingConfirm = Boolean(approvedClaim && approvedClaim.pickup && !item.returned)

    if (item.cancelled) {
      reportStatus = { code: 'cancelled', label: 'Laporan dibatalkan', tone: 'neutral', summary: 'Laporan temuan telah dibatalkan oleh pelapor.' }
      progress = {
        mode: 'cancelled',
        caption: 'Laporan temuan dibatalkan.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'cancelled', label: 'Dibatalkan', state: 'failed' },
        ],
      }
    } else if (item.returned) {
      reportStatus = { code: 'returned', label: 'Dikembalikan', tone: 'success', summary: 'Barang telah berhasil diserahkan kembali kepada pemilik sah.' }
      progress = {
        mode: 'normal',
        caption: 'Serah terima telah selesai dikonfirmasi oleh kedua pihak.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'available', label: 'Tersedia', state: 'done' },
          { id: 'verify', label: 'Verifikasi', state: 'done' },
          { id: 'handover', label: 'Serah Terima', state: 'done' },
          { id: 'done', label: 'Dikembalikan', state: 'done' },
        ],
      }
    } else if (item.handoverHeld || hasAppeal) {
      reportStatus = {
        code: 'dispute',
        label: 'Dalam sengketa',
        tone: 'danger',
        summary: item.handoverHeld
          ? 'Proses serah terima ditahan sementara oleh Admin hingga pemeriksaan selesai.'
          : 'Terdapat keberatan kepemilikan yang sedang ditinjau oleh Admin.',
      }
      progress = {
        mode: 'held',
        caption: 'Pengembalian ditahan sementara karena sengketa/keberatan.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'available', label: 'Tersedia', state: 'done' },
          { id: 'verify', label: 'Sengketa / Tinjauan', state: 'held' },
          { id: 'handover', label: 'Serah Terima', state: 'upcoming' },
          { id: 'done', label: 'Selesai', state: 'upcoming' },
        ],
      }
    } else if (inAppealWindow) {
      reportStatus = { code: 'appeal_window', label: 'Masa keberatan', tone: 'warning', summary: 'Keputusan sementara telah diberikan. Serah terima menunggu masa keberatan berakhir.' }
      progress = {
        mode: 'held',
        caption: 'Menunggu masa keberatan berakhir sebelum serah terima final.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'available', label: 'Tersedia', state: 'done' },
          { id: 'verify', label: 'Masa Keberatan', state: 'held' },
          { id: 'handover', label: 'Serah Terima', state: 'upcoming' },
          { id: 'done', label: 'Selesai', state: 'upcoming' },
        ],
      }
    } else if (awaitingConfirm) {
      reportStatus = { code: 'awaiting_confirm', label: 'Menunggu konfirmasi', tone: 'info', summary: 'Pemilik telah mengonfirmasi penerimaan. Menunggu konfirmasi penyerahan oleh penyimpan.' }
      progress = {
        mode: 'normal',
        caption: 'Serah terima sedang menunggu konfirmasi kode dari penyimpan.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'available', label: 'Tersedia', state: 'done' },
          { id: 'verify', label: 'Verifikasi', state: 'done' },
          { id: 'handover', label: 'Menunggu Konfirmasi', state: 'current' },
          { id: 'done', label: 'Selesai', state: 'upcoming' },
        ],
      }
    } else if (approvedClaim) {
      reportStatus = { code: 'awaiting_pickup', label: 'Menunggu pengambilan', tone: 'success', summary: 'Klaim memperoleh persetujuan final dan siap masuk ke tahap serah terima.' }
      progress = {
        mode: 'normal',
        caption: 'Klaim disetujui final — lakukan serah terima fisik dengan kode sekali pakai.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'available', label: 'Tersedia', state: 'done' },
          { id: 'verify', label: 'Verifikasi', state: 'done' },
          { id: 'handover', label: 'Serah Terima', state: 'current' },
          { id: 'done', label: 'Selesai', state: 'upcoming' },
        ],
      }
    } else if (item.arbitration && pendingClaims.length > 0) {
      reportStatus = { code: 'mediation', label: 'Dalam mediasi', tone: 'warning', summary: 'Terdapat persaingan klaim yang sedang diperiksa oleh Admin berdasarkan bukti.' }
      progress = {
        mode: 'held',
        caption: 'Persaingan klaim sedang dimediasi oleh Admin.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'available', label: 'Tersedia', state: 'done' },
          { id: 'verify', label: 'Mediasi Admin', state: 'held' },
          { id: 'handover', label: 'Serah Terima', state: 'upcoming' },
          { id: 'done', label: 'Selesai', state: 'upcoming' },
        ],
      }
    } else if (pendingClaims.length > 0) {
      reportStatus = { code: 'verifying', label: 'Dalam verifikasi', tone: 'info', summary: 'Bukti kepemilikan dari pengaju klaim sedang diperiksa.' }
      progress = {
        mode: 'normal',
        caption: 'Pemeriksaan bukti kepemilikan sedang berlangsung.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'available', label: 'Tersedia', state: 'done' },
          { id: 'verify', label: 'Verifikasi', state: 'current' },
          { id: 'handover', label: 'Serah Terima', state: 'upcoming' },
          { id: 'done', label: 'Selesai', state: 'upcoming' },
        ],
      }
    } else if (item.physicalCheckRequired) {
      reportStatus = { code: 'physical_check', label: 'Perlu pemeriksaan', tone: 'warning', summary: 'Keberadaan atau kondisi fisik barang memerlukan pemeriksaan lebih lanjut.' }
      progress = {
        mode: 'held',
        caption: 'Barang ditandai memerlukan pemeriksaan keberadaan fisik.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'available', label: 'Cek Fisik', state: 'held' },
          { id: 'verify', label: 'Verifikasi', state: 'upcoming' },
          { id: 'handover', label: 'Serah Terima', state: 'upcoming' },
          { id: 'done', label: 'Selesai', state: 'upcoming' },
        ],
      }
    } else {
      reportStatus = { code: 'available', label: 'Tersedia', tone: 'success', summary: 'Barang temuan tersedia dan dapat menerima pengajuan klaim kepemilikan.' }
      progress = {
        mode: 'normal',
        caption: 'Menunggu pemilik sah mengajukan klaim dengan bukti kepemilikan.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'available', label: 'Tersedia', state: 'current' },
          { id: 'verify', label: 'Verifikasi', state: 'upcoming' },
          { id: 'handover', label: 'Serah Terima', state: 'upcoming' },
          { id: 'done', label: 'Selesai', state: 'upcoming' },
        ],
      }
    }
  }

  // Contextual Next Action guidance for the current viewer
  let nextAction = { title: reportStatus.label, description: reportStatus.summary, tone: reportStatus.tone }
  if (item.target && user?.id === item.author) {
    nextAction = { title: 'Serahkan barang ke petugas', description: 'Tunjukkan kode penitipan 6 digit saat menyerahkan barang ke layanan fakultas.', tone: 'warning' }
  } else if (item.target && user?.id === item.target) {
    nextAction = { title: 'Konfirmasi penerimaan titipan', description: 'Masukkan kode penitipan 6 digit dari penemu untuk mencatat barang ke inventaris.', tone: 'warning' }
  } else if (!item.returned && reviewer && item.claims.some(c => c.state === 'Menunggu')) {
    nextAction = { title: 'Periksa pengajuan klaim', description: 'Tinjau bukti kepemilikan pengaju dan berikan keputusan beralasan.', tone: 'info' }
  } else if (!item.returned && !item.handoverHeld && item.claims.some(c => c.state === 'Disetujui' && (c.actor === user?.id || holds))) {
    nextAction = { title: 'Lanjutkan serah terima', description: 'Lakukan verifikasi fisik dan konfirmasi kode pengambilan 6 digit secara langsung.', tone: 'success' }
  }

  // Scoped Activity Timeline (newest-first, strict public/private filtering)
  const canSeePrivateTimeline = Boolean(
    isAdmin || holds || user?.id === item.author || item.claims.some(c => c.actor === user?.id),
  )
  const timeline = (item.log || [])
    .map((entry, idx) => parseLogEntry(entry, idx))
    .filter(entry => canSeePrivateTimeline || entry.scope === 'public')
    .reverse()

  return {
    reportStatus,
    resolution,
    custody,
    visibility,
    progress,
    nextAction,
    timeline,
  }
}
