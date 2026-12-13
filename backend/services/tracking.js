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

export function buildClaimTracking(item, claim, now = Date.now()) {
  const closed = Boolean(item.returned)
  const isApproved = claim.state === 'Disetujui'
  const isRejected = claim.state === 'Ditolak'
  const isCancelled = claim.state === 'Dibatalkan'
  const inAppealWindow = Boolean(isApproved && claim.waitUntil && claim.waitUntil > now)
  const inDispute = Boolean(item.handoverHeld || claim.appeal)
  const inMediation = Boolean(item.arbitration && claim.state === 'Menunggu')
  const awaitingCustodianConfirm = Boolean(isApproved && claim.pickup && !closed)

  let claimStatus
  if (closed && isApproved) {
    claimStatus = { code: 'completed', label: 'Selesai', tone: 'success' }
  } else if (isCancelled) {
    claimStatus = { code: 'cancelled', label: 'Dibatalkan', tone: 'neutral' }
  } else if (isRejected) {
    claimStatus = { code: 'rejected', label: 'Ditolak', tone: 'danger' }
  } else if (claim.appeal) {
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

  // 5-step Claim Progress: Pengajuan -> Verifikasi -> Keputusan -> Serah Terima -> Selesai
  let steps
  if (isCancelled) {
    steps = [
      { id: 'submit', label: 'Pengajuan', state: 'done' },
      { id: 'verify', label: 'Dibatalkan', state: 'failed' },
      { id: 'decide', label: 'Keputusan', state: 'upcoming' },
      { id: 'handover', label: 'Serah Terima', state: 'upcoming' },
      { id: 'done', label: 'Selesai', state: 'upcoming' },
    ]
  } else if (isRejected) {
    steps = [
      { id: 'submit', label: 'Pengajuan', state: 'done' },
      { id: 'verify', label: 'Verifikasi', state: 'done' },
      { id: 'decide', label: 'Ditolak', state: 'failed' },
      { id: 'handover', label: 'Serah Terima', state: 'upcoming' },
      { id: 'done', label: 'Selesai', state: 'upcoming' },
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
    const returnedViaFindBack = Boolean(
      linkedFounds.some(f => f.returned) ||
      (item.log || []).some(l => /serah terima/i.test(l)),
    )
    const selfFound = Boolean(item.returned && !returnedViaFindBack)

    if (item.cancelled) {
      reportStatus = { code: 'cancelled', label: 'Laporan dibatalkan', tone: 'neutral', summary: 'Pelapor membatalkan laporan kehilangan ini.' }
      progress = {
        mode: 'cancelled',
        caption: 'Laporan telah dibatalkan oleh pelapor.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'searching', label: 'Pencarian', state: 'failed' },
          { id: 'verify', label: 'Verifikasi', state: 'upcoming' },
          { id: 'pickup', label: 'Pengambilan', state: 'upcoming' },
          { id: 'done', label: 'Selesai', state: 'upcoming' },
        ],
      }
    } else if (item.inactive) {
      reportStatus = { code: 'archived', label: 'Diarsipkan', tone: 'neutral', summary: 'Laporan kehilangan tidak aktif dan masuk arsip. Pelapor dapat mengaktifkan kembali jika masih dicari.' }
      progress = {
        mode: 'archived',
        caption: 'Laporan diarsipkan karena tidak ada pembaruan aktif.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'searching', label: 'Diarsipkan', state: 'held' },
          { id: 'verify', label: 'Verifikasi', state: 'upcoming' },
          { id: 'pickup', label: 'Pengambilan', state: 'upcoming' },
          { id: 'done', label: 'Selesai', state: 'upcoming' },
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
        caption: selfFound ? 'Diselesaikan secara mandiri tanpa proses klaim & serah terima sistem.' : 'Pengembalian barang telah selesai dikonfirmasi.',
        steps: selfFound
          ? [
              { id: 'reported', label: 'Dilaporkan', state: 'done' },
              { id: 'searching', label: 'Pencarian', state: 'done' },
              { id: 'verify', label: 'Verifikasi', state: 'skipped' },
              { id: 'pickup', label: 'Pengambilan', state: 'skipped' },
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
    const hasAppeal = item.claims.some(c => c.appeal)
    const inAppealWindow = Boolean(approvedClaim && approvedClaim.waitUntil && approvedClaim.waitUntil > now)
    const awaitingConfirm = Boolean(approvedClaim && approvedClaim.pickup && !item.returned)

    if (item.cancelled) {
      reportStatus = { code: 'cancelled', label: 'Laporan dibatalkan', tone: 'neutral', summary: 'Laporan temuan telah dibatalkan oleh pelapor.' }
      progress = {
        mode: 'cancelled',
        caption: 'Laporan temuan dibatalkan.',
        steps: [
          { id: 'reported', label: 'Dilaporkan', state: 'done' },
          { id: 'available', label: 'Dibatalkan', state: 'failed' },
          { id: 'verify', label: 'Verifikasi', state: 'upcoming' },
          { id: 'handover', label: 'Serah Terima', state: 'upcoming' },
          { id: 'done', label: 'Selesai', state: 'upcoming' },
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
          { id: 'done', label: 'Selesai', state: 'done' },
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
    custody,
    visibility,
    progress,
    nextAction,
    timeline,
  }
}
