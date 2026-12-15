import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import {
  FileText, Scale, ShieldAlert, Users, Building2, History, Settings,
  AlertTriangle, Lock, ExternalLink, Plus, CheckCircle2, Eye, SlidersHorizontal, ImageOff, X,
} from 'lucide-react'
import { PageHeader, StatusBadge, EmptyState, PaginationBar } from '../../components/admin/AdminPrimitives'
import PhotoModeration from '../../components/PhotoModeration'
import { BrowserAlertToggle } from '../../components/LiveAlerts'

const STATUS_LABELS = {
  PENDING_APPROVAL: 'Menunggu verifikasi',
  PENDING_OTP: 'Menunggu verifikasi',
  NEEDS_REVISION: 'Membutuhkan perbaikan',
  ACTIVE: 'Aktif',
  REJECTED: 'Ditolak',
  SUSPENDED: 'Ditangguhkan',
}

const STATUS_TONES = {
  PENDING_APPROVAL: 'warning',
  PENDING_OTP: 'warning',
  NEEDS_REVISION: 'info',
  ACTIVE: 'success',
  REJECTED: 'danger',
  SUSPENDED: 'danger',
}

function formatDateTime(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return String(iso)
  }
}

/* ==========================================================================
   1. LAPORAN BARANG (Table + Search/Filter + Pagination + Detail & Moderation Dialog + Photo Blur)
   ========================================================================== */
export function AdminReportsSection({ initialReportId, notices = [], markNotificationsRead, items = [], catalog, act, savePhotoModeration, onFeedback }) {
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [dialogState, setDialogState] = useState(null) // { id, tab: 'detail' | 'moderate' }
  const [photoTargetId, setPhotoTargetId] = useState(null)

  const [mode, setMode] = useState('hide')
  const [category, setCategory] = useState('perlu_pemeriksaan')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const filtered = items.filter(i => {
    if (typeFilter && i.type !== typeFilter) return false
    if (statusFilter === 'active' && i.inArchive) return false
    if (statusFilter === 'archive' && !i.inArchive) return false
    if (statusFilter === 'hidden' && !i.hiddenFromPublic) return false
    if (statusFilter === 'held' && !i.handoverHeld) return false
    if (statusFilter === 'physical' && !i.physicalCheckRequired) return false
    if (statusFilter === 'photo_pending' && !i.photoModeration?.pending) return false
    if (query.trim()) {
      const hay = `${i.name} ${i.loc} ${i.cat} ${i.authorName || ''} ${i.status}`.toLowerCase()
      if (!hay.includes(query.trim().toLowerCase())) return false
    }
    return true
  })

  const pageSize = 10
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paged = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)
  const selected = dialogState ? items.find(i => i.id === dialogState.id) || null : null
  const photoTarget = photoTargetId ? items.find(i => i.id === photoTargetId) || null : null

  useEffect(() => {
    if (!dialogState || photoTargetId) return
    function onKey(e) {
      if (e.key === 'Escape') setDialogState(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialogState, photoTargetId])

  useEffect(() => {
    const report = items.find(i => i.id === initialReportId)
    if (report) openDialog(report, 'detail', false)
  }, [initialReportId])

  function openDialog(item, tab = 'detail', markRead = true) {
    if (markRead) {
      for (const n of notices) {
        if (!n.read && n.item === item.id && n.eventType === 'report_revision' && n.noticeId != null) {
          markNotificationsRead?.(n.noticeId)
        }
      }
    }
    setDialogState({ id: item.id, tab, version: item.reportVersion })
    setMode(item.hiddenFromPublic ? 'unhide' : 'hide')
    setCategory(item.hiddenFromPublic ? 'layak_tayang' : 'perlu_pemeriksaan')
    setReason('')
  }

  async function submitModeration(e) {
    e.preventDefault()
    if (!selected || !reason.trim() || busy) return
    if (mode === 'archive' && !window.confirm(`Arsipkan laporan "${selected.name}"?`)) return
    setBusy(true)
    try {
      let ok = false
      if (mode === 'hold-handover' || mode === 'release-handover' || mode === 'archive') {
        ok = await act(selected.id, mode, { reason: reason.trim() })
      } else {
        ok = await act(selected.id, 'moderate-report', { mode, category, version: dialogState.version, reason: reason.trim() })
      }
      if (ok) {
        setReason('')
        onFeedback(`Tindakan moderasi pada "${selected.name}" berhasil dicatat.`)
        setDialogState(null)
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleSavePhotoModeration(id, body) {
    await savePhotoModeration(id, body)
    onFeedback('Moderasi blur foto berhasil disimpan dan dicatat di riwayat.')
  }

  return (
    <>
      <PageHeader
        title="Laporan Barang"
        subtitle="Pantau detail laporan, moderasi status, dan sensor blur informasi sensitif pada foto barang."
      />

      <section className="adm-panel">
        <div className="adm-filter-bar">
          <input
            className="adm-input adm-search-input"
            value={query}
            onChange={e => { setQuery(e.target.value); setPage(1) }}
            placeholder="Cari nama barang, lokasi, kategori, atau pelapor…"
            aria-label="Cari laporan barang"
          />
          <select
            className="adm-select"
            value={typeFilter}
            onChange={e => { setTypeFilter(e.target.value); setPage(1) }}
            aria-label="Filter jenis laporan"
          >
            <option value="">Semua jenis</option>
            <option value="hilang">Hilang</option>
            <option value="temuan">Temuan</option>
          </select>
          <select
            className="adm-select"
            value={statusFilter}
            onChange={e => { setStatusFilter(e.target.value); setPage(1) }}
            aria-label="Filter status moderasi"
          >
            <option value="all">Semua status ({items.length})</option>
            <option value="active">Aktif</option>
            <option value="archive">Arsip / Selesai</option>
            <option value="photo_pending">Perlu blur foto</option>
            <option value="hidden">Disembunyikan</option>
            <option value="held">Serah terima ditahan</option>
            <option value="physical">Perlu cek fisik</option>
          </select>
        </div>

        {paged.length > 0 ? (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Barang</th>
                  <th>Jenis</th>
                  <th>Pelapor</th>
                  <th>Lokasi</th>
                  <th>Tanggal</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {paged.map(item => (
                  <tr key={item.id}>
                    <td>
                      <button
                        type="button"
                        className="adm-cell-title"
                        style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left' }}
                        onClick={() => openDialog(item, 'detail')}
                      >
                        {item.name}
                      </button>
                      <span className="adm-cell-sub">{item.cat}</span>
                    </td>
                    <td>
                      <StatusBadge tone={item.type === 'hilang' ? 'info' : 'success'}>
                        {item.type === 'hilang' ? 'Hilang' : 'Temuan'}
                      </StatusBadge>
                    </td>
                    <td>{item.authorName || '—'}</td>
                    <td>{item.loc}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{item.dateLabel || item.date}</td>
                    <td>
                      <div className="adm-row" style={{ gap: 4 }}>
                        <StatusBadge tone={item.returned ? 'success' : item.inArchive ? 'neutral' : 'info'}>
                          {item.status}
                        </StatusBadge>
                        {item.photoModeration?.pending && <StatusBadge tone="danger">Perlu blur foto</StatusBadge>}
                        {item.photoModeration?.moderated && <StatusBadge tone="success">Foto diblur</StatusBadge>}
                        {notices.some(n => n.item === item.id && !n.read && n.eventType === 'report_revision') && <StatusBadge tone="info">Revisi baru</StatusBadge>}
                        {item.hiddenFromPublic && <StatusBadge tone="warning">Tersembunyi</StatusBadge>}
                        {item.claimsRestricted && <StatusBadge tone="warning">Klaim dibatasi</StatusBadge>}
                        {item.handoverHeld && <StatusBadge tone="danger">Ditahan</StatusBadge>}
                        {item.physicalCheckRequired && <StatusBadge tone="warning">Cek fisik</StatusBadge>}
                      </div>
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div className="adm-row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                        <button
                          type="button"
                          className="adm-btn is-secondary is-sm"
                          onClick={() => openDialog(item, 'detail')}
                        >
                          <Eye size={13} /> Detail
                        </button>
                        {item.photoModeration?.hasPhoto && (
                          <button
                            type="button"
                            className={`adm-btn is-sm ${item.photoModeration.pending ? 'is-primary' : 'is-secondary'}`}
                            onClick={() => setPhotoTargetId(item.id)}
                          >
                            <ImageOff size={13} /> Blur Foto
                          </button>
                        )}
                        <button
                          type="button"
                          className="adm-btn is-secondary is-sm"
                          onClick={() => openDialog(item, 'moderate')}
                        >
                          <SlidersHorizontal size={13} /> Moderasi
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={FileText} message="Tidak ada laporan yang cocok dengan filter." />
        )}

        <PaginationBar
          page={safePage}
          totalPages={totalPages}
          totalItems={filtered.length}
          onPage={setPage}
        />
      </section>

      {selected && (
        <div
          className="adm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="adm-report-dialog-title"
          onClick={e => { if (e.target === e.currentTarget && !busy) setDialogState(null) }}
        >
          <div className="adm-modal">
            <div className="adm-modal-head">
              <div>
                <h2 id="adm-report-dialog-title">{selected.name}</h2>
                <p>
                  Laporan #{selected.id} · {selected.type === 'hilang' ? 'Barang Hilang' : 'Barang Temuan'} · {selected.cat}
                </p>
              </div>
              <button
                type="button"
                className="adm-icon-btn"
                aria-label="Tutup dialog"
                disabled={busy}
                onClick={() => setDialogState(null)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="adm-subtabs" role="tablist">
              <button
                type="button"
                className={`adm-subtab${dialogState.tab === 'detail' ? ' is-active' : ''}`}
                onClick={() => setDialogState(s => ({ ...s, tab: 'detail' }))}
              >
                <Eye size={14} /> Detail Laporan
              </button>
              <button
                type="button"
                className={`adm-subtab${dialogState.tab === 'moderate' ? ' is-active' : ''}`}
                onClick={() => setDialogState(s => ({ ...s, tab: 'moderate' }))}
              >
                <SlidersHorizontal size={14} /> Moderasi Laporan
              </button>
            </div>

            <div className="adm-modal-body">
              {dialogState.tab === 'detail' && (
                <>
                  <div className="adm-detail-hero">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div className="adm-detail-photo">
                        {selected.photo ? (
                          <img src={selected.photo} alt={selected.name} />
                        ) : (
                          <span style={{ fontSize: 12.5 }}>Tidak ada foto</span>
                        )}
                      </div>
                      {selected.photoModeration?.hasPhoto && (
                        <button
                          type="button"
                          className={`adm-btn is-sm ${selected.photoModeration.pending ? 'is-primary' : 'is-secondary'}`}
                          onClick={() => setPhotoTargetId(selected.id)}
                        >
                          <ImageOff size={13} />
                          {selected.photoModeration.moderated ? 'Ubah Blur Foto' : 'Moderasi Blur Foto'}
                        </button>
                      )}
                    </div>

                    <div className="adm-detail-meta">
                      <div className="adm-meta-item">
                        <span>Status</span>
                        <strong>{selected.status}</strong>
                      </div>
                      <div className="adm-meta-item">
                        <span>Tanggal Kejadian</span>
                        <strong>{selected.dateLabel || selected.date || '—'}</strong>
                      </div>
                      <div className="adm-meta-item">
                        <span>Lokasi Kejadian</span>
                        <strong>{selected.loc || '—'}</strong>
                      </div>
                      <div className="adm-meta-item">
                        <span>Warna</span>
                        <strong>{selected.color || '—'}</strong>
                      </div>
                      <div className="adm-meta-item">
                        <span>Pelapor</span>
                        <strong>{selected.authorName || '—'}</strong>
                      </div>
                      <div className="adm-meta-item">
                        <span>Penyimpan Tercatat</span>
                        <strong>{selected.keeper || '—'}</strong>
                      </div>
                      <div className="adm-meta-item">
                        <span>Lokasi Penyimpanan</span>
                        <strong>{selected.storage || '—'}</strong>
                      </div>
                      <div className="adm-meta-item">
                        <span>Layanan Kampus</span>
                        <strong>{selected.service || selected.target || '—'}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="adm-detail-box">
                    <h3>Deskripsi Laporan</h3>
                    <p>{selected.desc || 'Tidak ada deskripsi tambahan.'}</p>
                  </div>

                  {selected.secret && (
                    <div className="adm-detail-box">
                      <h3>Ciri Khusus untuk Verifikasi (Privat)</h3>
                      <p>{selected.secret}</p>
                    </div>
                  )}

                  {(selected.hiddenReason || selected.handoverHoldReason || selected.physicalCheckNote) && (
                    <div className="adm-detail-box" style={{ background: 'var(--adm-warn-bg)', borderColor: 'rgba(180, 83, 9, 0.25)' }}>
                      <h3>Catatan Moderasi Aktif</h3>
                      {selected.hiddenReason && <p><strong>Disembunyikan:</strong> {selected.hiddenReason}</p>}
                      {selected.handoverHoldReason && <p><strong>Serah terima ditahan:</strong> {selected.handoverHoldReason}</p>}
                      {selected.physicalCheckNote && <p><strong>Cek fisik:</strong> {selected.physicalCheckNote}</p>}
                    </div>
                  )}

                  {selected.claims?.length > 0 && (
                    <div className="adm-detail-box">
                      <h3>Klaim Terkait ({selected.claims.length})</h3>
                      <ul className="adm-activity-list">
                        {selected.claims.map((c, idx) => (
                          <li key={c.id} className="adm-activity-item">
                            <div>
                              <strong>Klaim #{idx + 1} · {c.claimantName || 'Pengaju'}</strong>
                              <span className="adm-cell-sub">
                                Chat: {c.messageCount || 0} pesan ({c.chatAccessGranted ? 'Akses CBAC aktif' : 'Terkunci CBAC'})
                              </span>
                            </div>
                            <div className="adm-row">
                              <StatusBadge tone={c.state === 'Disetujui' ? 'success' : c.state === 'Ditolak' ? 'danger' : 'warning'}>
                                {c.state}
                              </StatusBadge>
                              <Link className="adm-btn is-secondary is-sm" to={`/klaim/${selected.id}/chat?klaim=${c.id}`}>
                                Berkas
                              </Link>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {selected.log?.length > 0 && (
                    <div className="adm-detail-box">
                      <h3>Riwayat Laporan</h3>
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                        {selected.log.map((entry, idx) => <li key={idx}>{entry}</li>)}
                      </ul>
                    </div>
                  )}
                </>
              )}

              {dialogState.tab === 'moderate' && (
                <>
                  {selected.photoModeration?.hasPhoto && (
                    <div className="adm-detail-box" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      <div>
                        <h3 style={{ marginBottom: 2 }}>Moderasi Blur Foto (Mosaik Sensitif)</h3>
                        <p style={{ fontSize: 12.5, color: 'var(--adm-text-secondary)' }}>
                          {selected.photoModeration.pending
                            ? 'Foto laporan ini membutuhkan penyensoran informasi sensitif sebelum tampil aman.'
                            : selected.photoModeration.moderated
                              ? 'Foto sudah dimoderasi dengan blur mosaik. Anda dapat memperbarui area blur bila diperlukan.'
                              : 'Foto tersedia. Gunakan editor blur untuk menutupi KTM, nomor identitas, atau wajah.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="adm-btn is-primary is-sm"
                        onClick={() => setPhotoTargetId(selected.id)}
                      >
                        <ImageOff size={14} /> Buka Editor Blur Foto
                      </button>
                    </div>
                  )}

                  <form id="adm-mod-form" onSubmit={submitModeration} className="adm-form-grid">
                    <div className="adm-field">
                      <label htmlFor="adm-mod-mode">Tindakan moderasi</label>
                      <select
                        id="adm-mod-mode"
                        className="adm-select"
                        value={mode}
                        onChange={e => {
                          setMode(e.target.value)
                          setCategory(e.target.value === 'unhide' ? 'layak_tayang' : 'perlu_pemeriksaan')
                        }}
                      >
                        <option value={selected.hiddenFromPublic ? 'unhide' : 'hide'}>
                          {selected.hiddenFromPublic ? 'Tampilkan kembali ke publik' : 'Sembunyikan dari publik'}
                        </option>
                        <option value={selected.claimsRestricted ? 'unrestrict-claims' : 'restrict-claims'}>
                          {selected.claimsRestricted ? 'Buka penerimaan klaim baru' : 'Batasi penerimaan klaim baru'}
                        </option>
                        {selected.type === 'temuan' && !selected.inArchive && (
                          <option value={selected.handoverHeld ? 'release-handover' : 'hold-handover'}>
                            {selected.handoverHeld ? 'Cabut penahanan serah terima' : 'Tahan serah terima'}
                          </option>
                        )}
                        {selected.type === 'temuan' && !selected.inArchive && (
                          <option value={selected.physicalCheckRequired ? 'clear-physical-check' : 'flag-physical-check'}>
                            {selected.physicalCheckRequired ? 'Tandai cek fisik selesai' : 'Tandai perlu cek fisik'}
                          </option>
                        )}
                        {selected.canArchive && <option value="archive">Arsipkan laporan</option>}
                      </select>
                    </div>

                    <div className="adm-field">
                      <label htmlFor="adm-mod-cat">Kategori moderasi</label>
                      <select
                        id="adm-mod-cat"
                        className="adm-select"
                        value={category}
                        onChange={e => setCategory(e.target.value)}
                      >
                        {(catalog?.moderationCategories || []).filter(c => !!c.restore === (mode === 'unhide')).map(c => (
                          <option key={c.id} value={c.id}>{c.label}</option>
                        ))}
                      </select>
                    </div>

                    <div className="adm-field" style={{ gridColumn: '1 / -1' }}>
                      <label htmlFor="adm-mod-reason">{['hide', 'unhide'].includes(mode) ? 'Pesan untuk pelapor (wajib, juga tercatat di log audit)' : 'Alasan moderasi (wajib dicatat di log audit)'}</label>
                      <textarea
                        id="adm-mod-reason"
                        className="adm-textarea"
                        rows={3}
                        value={reason}
                        onChange={e => setReason(e.target.value)}
                        maxLength={500}
                        placeholder="Jelaskan dasar keputusan moderasi secara objektif…"
                        required
                      />
                    </div>
                  </form>
                </>
              )}
            </div>

            <div className="adm-modal-foot">
              <Link className="adm-btn is-secondary is-sm" style={{ marginRight: 'auto' }} to={`/barang/${selected.id}`}>
                Buka halaman publik <ExternalLink size={13} />
              </Link>
              <button
                type="button"
                className="adm-btn is-secondary"
                disabled={busy}
                onClick={() => setDialogState(null)}
              >
                Tutup
              </button>
              {dialogState.tab === 'detail' ? (
                <button
                  type="button"
                  className="adm-btn is-primary"
                  onClick={() => setDialogState(s => ({ ...s, tab: 'moderate' }))}
                >
                  <SlidersHorizontal size={14} /> Moderasi laporan
                </button>
              ) : (
                <button
                  type="submit"
                  form="adm-mod-form"
                  className="adm-btn is-primary"
                  disabled={busy || !reason.trim()}
                >
                  Terapkan tindakan
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {photoTarget && (
        <PhotoModeration
          item={photoTarget}
          onSave={handleSavePhotoModeration}
          onClose={() => setPhotoTargetId(null)}
        />
      )}
    </>
  )
}

/* ==========================================================================
   2. MEDIASI & KEBERATAN (Case table without exposing evidence + Case detail)
   ========================================================================== */
export function AdminMediationSection({ items = [], chatGrants = [], act, revokeChatAccess, onFeedback }) {
  const cases = items.filter(i => !i.inArchive && (i.arbitration || i.claims.some(c => c.appeal) || i.handoverHeld))
  const [selectedId, setSelectedId] = useState(cases[0]?.id || null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (selectedId && !cases.some(c => c.id === selectedId)) {
      setSelectedId(cases[0]?.id || null)
    }
  }, [cases.length, selectedId])

  const selected = cases.find(c => c.id === selectedId) || null

  async function toggleHold() {
    if (!selected || !reason.trim() || busy) return
    setBusy(true)
    try {
      const action = selected.handoverHeld ? 'release-handover' : 'hold-handover'
      const ok = await act(selected.id, action, { reason: reason.trim() })
      if (ok) {
        setReason('')
        onFeedback(`Status penahanan serah terima "${selected.name}" diperbarui.`)
      }
    } finally {
      setBusy(false)
    }
  }

  async function rejectAll() {
    if (!selected || !reason.trim() || busy) return
    if (!window.confirm(`Tolak seluruh klaim menunggu pada "${selected.name}"?`)) return
    setBusy(true)
    try {
      const ok = await act(selected.id, 'reject-all-claims', { reason: reason.trim() })
      if (ok) {
        setReason('')
        onFeedback(`Seluruh klaim menunggu pada "${selected.name}" telah ditolak.`)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Mediasi & Keberatan"
        subtitle="Selesaikan persaingan klaim dan keberatan berdasarkan bukti. Bukti rahasia hanya tampil di detail kasus."
      />

      <section className="adm-panel">
        <div className="adm-panel-head">
          <div>
            <h2>Daftar Kasus Aktif</h2>
            <p>{cases.length} kasus mediasi, keberatan, atau penahanan serah terima.</p>
          </div>
        </div>

        {cases.length > 0 ? (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Barang</th>
                  <th>Penyimpan</th>
                  <th>Jumlah Klaim</th>
                  <th>Kondisi Kasus</th>
                  <th style={{ textAlign: 'right' }}>Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {cases.map(item => {
                  const hasAppeal = item.claims.some(c => c.appeal)
                  const isOpen = selected?.id === item.id
                  return (
                    <tr key={item.id}>
                      <td>
                        <strong className="adm-cell-title">{item.name}</strong>
                        <span className="adm-cell-sub">{item.storage || item.loc}</span>
                      </td>
                      <td>{item.keeper || '—'}</td>
                      <td>{item.claims.length} pengaju</td>
                      <td>
                        <div className="adm-row" style={{ gap: 4 }}>
                          {item.arbitration && <StatusBadge tone="danger">Persaingan klaim</StatusBadge>}
                          {hasAppeal && <StatusBadge tone="warning">Keberatan</StatusBadge>}
                          {item.handoverHeld && <StatusBadge tone="danger">Serah terima ditahan</StatusBadge>}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className={`adm-btn is-sm ${isOpen ? 'is-primary' : 'is-secondary'}`}
                          onClick={() => setSelectedId(isOpen ? null : item.id)}
                        >
                          {isOpen ? 'Sedang diperiksa' : 'Periksa kasus'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={Scale}
            message="Tidak ada kasus mediasi atau keberatan aktif."
            sub="Kasus persaingan klaim atau pengajuan keberatan akan otomatis muncul di sini."
          />
        )}

        {selected && (
          <div className="adm-inspector">
            <div className="adm-row" style={{ justifyContent: 'space-between' }}>
              <div>
                <strong style={{ fontSize: 15 }}>Detail Kasus · {selected.name}</strong>
                <span className="adm-cell-sub">
                  Penyimpan: {selected.keeper || '—'} · Lokasi simpan: {selected.storage || selected.loc} · Status: {selected.status}
                </span>
              </div>
              <Link className="adm-btn is-secondary is-sm" to={`/barang/${selected.id}`}>
                Buka detail barang <ExternalLink size={13} />
              </Link>
            </div>

            {selected.secret && (
              <div className="adm-banner" style={{ background: 'var(--adm-surface)' }}>
                <span><strong>Ciri khusus dari penemu (privat):</strong> {selected.secret}</span>
              </div>
            )}

            <div className="adm-grid-equal">
              {selected.claims.map((c, idx) => (
                <div key={c.id} className="adm-panel">
                  <div className="adm-panel-head">
                    <div>
                      <h2>Klaim #{idx + 1} · {c.claimantName || 'Pengaju'}</h2>
                      <p>Chat: {c.messageCount || 0} pesan ({c.chatAccessGranted ? 'Akses CBAC aktif' : 'Terkunci CBAC'})</p>
                    </div>
                    <div className="adm-row" style={{ gap: 4 }}>
                      <StatusBadge tone={c.state === 'Disetujui' ? 'success' : c.state === 'Ditolak' ? 'danger' : 'warning'}>
                        {c.state}
                      </StatusBadge>
                      {c.appeal && <StatusBadge tone="danger">Keberatan</StatusBadge>}
                      {c.reminder >= 24 && <StatusBadge tone="warning">SLA {c.reminder}j</StatusBadge>}
                    </div>
                  </div>
                  <div className="adm-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div>
                      <span className="adm-cell-sub">Bukti kepemilikan</span>
                      <p style={{ margin: '3px 0 0', fontSize: 13.5 }}>{c.evidence}</p>
                    </div>
                    {c.appeal && (
                      <div>
                        <span className="adm-cell-sub">Alasan keberatan</span>
                        <p style={{ margin: '3px 0 0', fontSize: 13.5 }}>{c.appeal}</p>
                      </div>
                    )}
                    {c.reason && (
                      <div>
                        <span className="adm-cell-sub">Keputusan terakhir</span>
                        <p style={{ margin: '3px 0 0', fontSize: 13 }}>{c.reason}</p>
                      </div>
                    )}
                    <div>
                      <Link className="adm-btn is-primary is-sm" to={`/klaim/${selected.id}/chat?klaim=${c.id}`}>
                        Buka berkas &amp; ruang mediasi
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="adm-field">
              <label>Tindakan tingkat kasus (alasan wajib dicatat)</label>
              <div className="adm-row">
                <input
                  className="adm-input"
                  style={{ flex: 1, minWidth: 220 }}
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  maxLength={500}
                  placeholder="Alasan penahanan serah terima atau penolakan seluruh klaim…"
                />
                <button
                  type="button"
                  className="adm-btn is-secondary"
                  disabled={busy || !reason.trim()}
                  onClick={toggleHold}
                >
                  {selected.handoverHeld ? 'Cabut penahanan serah terima' : 'Tahan serah terima'}
                </button>
                {selected.claims.some(c => c.state === 'Menunggu') && (
                  <button
                    type="button"
                    className="adm-btn is-danger"
                    disabled={busy || !reason.trim()}
                    onClick={rejectAll}
                  >
                    Tolak semua klaim menunggu
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {chatGrants.length > 0 && (
        <section className="adm-panel">
          <div className="adm-panel-head">
            <div>
              <h2>Izin Akses Baca Chat Berbasis Kasus (CBAC)</h2>
              <p>Akses baca sementara terhadap percakapan terkait kasus aktif. Seluruh akses dicatat di audit log.</p>
            </div>
          </div>
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Admin</th>
                  <th>Laporan</th>
                  <th>Jenis Kasus</th>
                  <th>Alasan Akses</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {chatGrants.map(g => (
                  <tr key={g.id}>
                    <td><strong>{g.adminName}</strong></td>
                    <td>#{g.reportId}</td>
                    <td><StatusBadge tone="info">{g.caseType}</StatusBadge></td>
                    <td>{g.reason}</td>
                    <td>
                      <StatusBadge tone={g.active ? 'warning' : 'neutral'}>
                        {g.active ? 'Aktif' : 'Dicabut / Berakhir'}
                      </StatusBadge>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {g.active && (
                        <button
                          type="button"
                          className="adm-btn is-danger is-sm"
                          onClick={async () => {
                            if (await revokeChatAccess(g.id, { reason: 'Dicabut manual dari dasbor admin' })) {
                              onFeedback('Akses baca chat dicabut.')
                            }
                          }}
                        >
                          Cabut akses
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  )
}

/* ==========================================================================
   3. PENGADUAN (Barang & Layanan + Sengketa Identitas)
   ========================================================================== */
export function AdminComplaintsSection({ items = [], identityDisputes = [], act, resolveIdentityDispute, onFeedback }) {
  const [subtab, setSubtab] = useState('item')
  const [selectedComplaintId, setSelectedComplaintId] = useState(null)
  const [selectedDisputeId, setSelectedDisputeId] = useState(null)

  const [note, setNote] = useState('')
  const [resolution, setResolution] = useState('')
  const [suspendAccount, setSuspendAccount] = useState(false)
  const [busy, setBusy] = useState(false)

  const complaintPairs = items.flatMap(i => (i.complaints || []).map(c => ({ item: i, complaint: c })))
  const openComplaints = complaintPairs.filter(p => !p.complaint.result && p.complaint.status !== 'RESOLVED')
  const openDisputes = identityDisputes.filter(d => d.status === 'OPEN')

  const selectedPair = complaintPairs.find(p => p.complaint.id === selectedComplaintId) || null
  const selectedDispute = identityDisputes.find(d => d.id === selectedDisputeId) || null

  async function addNote(e) {
    e.preventDefault()
    if (!selectedPair || !note.trim() || busy) return
    setBusy(true)
    try {
      const ok = await act(selectedPair.item.id, 'complaint-note', { id: selectedPair.complaint.id, note: note.trim() })
      if (ok) { setNote(''); onFeedback('Catatan pemeriksaan pengaduan ditambahkan.') }
    } finally { setBusy(false) }
  }

  async function resolveComplaint(e) {
    e.preventDefault()
    if (!selectedPair || !resolution.trim() || busy) return
    setBusy(true)
    try {
      const ok = await act(selectedPair.item.id, 'resolve-complaint', { id: selectedPair.complaint.id, reason: resolution.trim() })
      if (ok) { setResolution(''); onFeedback('Penyelesaian pengaduan tercatat.') }
    } finally { setBusy(false) }
  }

  async function submitDispute(e) {
    e.preventDefault()
    if (!selectedDispute || !resolution.trim() || busy) return
    setBusy(true)
    try {
      const ok = await resolveIdentityDispute(selectedDispute.id, { resolution: resolution.trim(), suspendAccount })
      if (ok) { setResolution(''); setSuspendAccount(false); onFeedback('Sengketa identitas telah diselesaikan.') }
    } finally { setBusy(false) }
  }

  return (
    <>
      <PageHeader
        title="Pengaduan"
        subtitle="Tangani pengaduan transaksi, kesalahan pengembalian, pelanggaran etika, dan sengketa identitas."
      />

      <section className="adm-panel">
        <div className="adm-subtabs" role="tablist">
          <button
            type="button"
            className={`adm-subtab${subtab === 'item' ? ' is-active' : ''}`}
            onClick={() => { setSubtab('item'); setResolution(''); setNote('') }}
          >
            Pengaduan Barang &amp; Layanan <span>{openComplaints.length}</span>
          </button>
          <button
            type="button"
            className={`adm-subtab${subtab === 'identity' ? ' is-active' : ''}`}
            onClick={() => { setSubtab('identity'); setResolution('') }}
          >
            Sengketa Identitas <span>{openDisputes.length}</span>
          </button>
        </div>

        {subtab === 'item' && (
          <>
            {complaintPairs.length > 0 ? (
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Barang</th>
                      <th>Kategori</th>
                      <th>Ringkasan Pengaduan</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Tindakan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {complaintPairs.map(({ item, complaint }) => {
                      const resolved = Boolean(complaint.result || complaint.status === 'RESOLVED')
                      const isOpen = selectedComplaintId === complaint.id
                      return (
                        <tr key={complaint.id}>
                          <td>
                            <Link to={`/barang/${item.id}`} className="adm-cell-title">{item.name}</Link>
                          </td>
                          <td><StatusBadge tone="neutral">{complaint.category}</StatusBadge></td>
                          <td style={{ maxWidth: 340 }}>{complaint.text}</td>
                          <td>
                            <StatusBadge tone={resolved ? 'success' : 'danger'}>
                              {resolved ? 'Selesai' : complaint.status || 'Terbuka'}
                            </StatusBadge>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              type="button"
                              className="adm-btn is-secondary is-sm"
                              onClick={() => { setSelectedComplaintId(isOpen ? null : complaint.id); setNote(''); setResolution('') }}
                            >
                              {isOpen ? 'Tutup' : 'Tinjau'}
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState icon={ShieldAlert} message="Belum ada pengaduan barang atau layanan." />
            )}

            {selectedPair && (
              <div className="adm-inspector">
                <div>
                  <strong style={{ fontSize: 15 }}>Pemeriksaan Pengaduan · {selectedPair.item.name}</strong>
                  <p style={{ margin: '4px 0 0', fontSize: 13.5 }}>{selectedPair.complaint.text}</p>
                </div>

                {selectedPair.complaint.notes?.length > 0 && (
                  <div>
                    <span className="adm-cell-sub" style={{ marginBottom: 6 }}>Catatan pemeriksaan</span>
                    <ul className="adm-activity-list">
                      {selectedPair.complaint.notes.map((n, idx) => (
                        <li key={idx} className="adm-activity-item">
                          <span><strong>{n.by}</strong>: {n.text}</span>
                          <span className="adm-cell-sub">{n.time}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {selectedPair.complaint.result ? (
                  <div className="adm-banner is-success">
                    <span><strong>Keputusan akhir:</strong> {selectedPair.complaint.result}</span>
                  </div>
                ) : (
                  <div className="adm-form-grid">
                    <form onSubmit={addNote} className="adm-field">
                      <label>Tambah catatan pemeriksaan internal</label>
                      <div className="adm-row">
                        <input
                          className="adm-input"
                          style={{ flex: 1 }}
                          value={note}
                          onChange={e => setNote(e.target.value)}
                          maxLength={500}
                          placeholder="Catat hasil klarifikasi atau temuan…"
                        />
                        <button className="adm-btn is-secondary" disabled={busy || !note.trim()}>Simpan catatan</button>
                      </div>
                    </form>
                    <form onSubmit={resolveComplaint} className="adm-field">
                      <label>Keputusan &amp; penyelesaian akhir (wajib alasan)</label>
                      <div className="adm-row">
                        <input
                          className="adm-input"
                          style={{ flex: 1 }}
                          value={resolution}
                          onChange={e => setResolution(e.target.value)}
                          maxLength={500}
                          placeholder="Hasil pemeriksaan & tindak lanjut…"
                          required
                        />
                        <button className="adm-btn is-primary" disabled={busy || !resolution.trim()}>Selesaikan</button>
                      </div>
                    </form>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {subtab === 'identity' && (
          <>
            {identityDisputes.length > 0 ? (
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Pelapor</th>
                      <th>Identitas Disengketakan</th>
                      <th>Akun Terdaftar</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Tindakan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {identityDisputes.map(d => {
                      const isOpen = selectedDisputeId === d.id
                      return (
                        <tr key={d.id}>
                          <td>
                            <strong>{d.reporterName}</strong>
                            <span className="adm-cell-sub">WA: +{d.contactWhatsapp}</span>
                          </td>
                          <td>{d.identityType}: {d.identityNumber}</td>
                          <td>{d.matchedAccountName || '—'}</td>
                          <td>
                            <StatusBadge tone={d.status === 'OPEN' ? 'danger' : 'success'}>
                              {d.status === 'OPEN' ? 'Terbuka' : 'Selesai'}
                            </StatusBadge>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              type="button"
                              className="adm-btn is-secondary is-sm"
                              onClick={() => { setSelectedDisputeId(isOpen ? null : d.id); setResolution(''); setSuspendAccount(false) }}
                            >
                              {isOpen ? 'Tutup' : 'Tinjau'}
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState icon={CheckCircle2} message="Belum ada laporan sengketa identitas." />
            )}

            {selectedDispute && (
              <div className="adm-inspector">
                <div>
                  <strong style={{ fontSize: 15 }}>Sengketa Identitas · {selectedDispute.reporterName}</strong>
                  <p style={{ margin: '4px 0 0', fontSize: 13.5 }}>{selectedDispute.description}</p>
                </div>
                {selectedDispute.resolution ? (
                  <div className="adm-banner is-success">
                    <span><strong>Hasil pemeriksaan:</strong> {selectedDispute.resolution}</span>
                  </div>
                ) : (
                  <form onSubmit={submitDispute} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="adm-field">
                      <label>Hasil pemeriksaan &amp; tindak lanjut (wajib)</label>
                      <input
                        className="adm-input"
                        value={resolution}
                        onChange={e => setResolution(e.target.value)}
                        maxLength={500}
                        placeholder="Jelaskan hasil verifikasi identitas…"
                        required
                      />
                    </div>
                    {selectedDispute.matchedAccountId && (
                      <label className="adm-row" style={{ fontSize: 13, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={suspendAccount}
                          onChange={e => setSuspendAccount(e.target.checked)}
                        />
                        Tangguhkan akun terdaftar ({selectedDispute.matchedAccountName}) dan cabut seluruh sesinya
                      </label>
                    )}
                    <div>
                      <button className="adm-btn is-primary" disabled={busy || !resolution.trim()}>
                        Catat penyelesaian sengketa
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </>
        )}
      </section>
    </>
  )
}

/* ==========================================================================
   4. PENGGUNA & PETUGAS (Subtabs + Search + Table + Account Inspector)
   ========================================================================== */
export function AdminUsersSection({
  registrations = [],
  facultyServices = [],
  dataChangeRequests = [],
  recoveryRequests = [],
  initialTab = 'pending',
  reviewRegistration,
  adminAccountAction,
  assignStaffService,
  reviewDataChangeRequest,
  reviewRecoveryRequest,
  onFeedback,
}) {
  const [subtab, setSubtab] = useState(initialTab)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState(null)

  const [reason, setReason] = useState('')
  const [serviceId, setServiceId] = useState('')
  const [issuedRecovery, setIssuedRecovery] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setSubtab(initialTab)
    setPage(1)
  }, [initialTab])

  const counts = {
    pending: registrations.filter(r => r.status === 'PENDING_APPROVAL' || r.status === 'PENDING_OTP').length,
    revision: registrations.filter(r => r.status === 'NEEDS_REVISION').length,
    users: registrations.filter(r => r.role !== 'staff' && r.requestedRole !== 'staff' && r.status === 'ACTIVE').length,
    staff: registrations.filter(r => (r.role === 'staff' || r.requestedRole === 'staff') && r.status === 'ACTIVE').length,
    inactive: registrations.filter(r => r.status === 'SUSPENDED' || r.status === 'REJECTED').length,
    changes: dataChangeRequests.filter(r => r.status === 'PENDING').length,
    recovery: recoveryRequests.filter(r => r.status === 'PENDING').length,
  }

  const filtered = registrations.filter(r => {
    const isStaff = r.role === 'staff' || r.requestedRole === 'staff'
    if (subtab === 'pending' && r.status !== 'PENDING_APPROVAL' && r.status !== 'PENDING_OTP') return false
    if (subtab === 'revision' && r.status !== 'NEEDS_REVISION') return false
    if (subtab === 'users' && (isStaff || r.status !== 'ACTIVE')) return false
    if (subtab === 'staff' && (!isStaff || r.status !== 'ACTIVE')) return false
    if (subtab === 'inactive' && r.status !== 'SUSPENDED' && r.status !== 'REJECTED') return false
    if (query.trim()) {
      const hay = `${r.name} ${r.email || ''} ${r.identityNumber || ''} ${r.whatsapp || ''}`.toLowerCase()
      if (!hay.includes(query.trim().toLowerCase())) return false
    }
    return true
  })

  const pageSize = 10
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paged = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)
  const selected = filtered.find(r => r.id === selectedId) || null

  function toggleSelect(reg) {
    if (selectedId === reg.id) {
      setSelectedId(null)
      return
    }
    setSelectedId(reg.id)
    setServiceId(reg.serviceUnitId || '')
    setReason('')
  }

  async function doReview(decision) {
    if (!selected || !reason.trim() || busy) return
    setBusy(true)
    try {
      const ok = await reviewRegistration(selected.id, {
        decision,
        reason: reason.trim(),
        serviceUnitId: serviceId || undefined,
      })
      if (ok) {
        const targetName = selected.name
        const isStaffAccount = selected.role === 'staff' || selected.requestedRole === 'staff'
        setReason('')
        setSelectedId(null)
        if (decision === 'approve') {
          onFeedback(`Akun ${targetName} telah disetujui dan berstatus Aktif (${isStaffAccount ? 'tab Petugas' : 'tab Pengguna Aktif'}).`)
        } else if (decision === 'request_revision') {
          onFeedback(`Permintaan perbaikan data untuk ${targetName} telah dikirim.`)
        } else {
          onFeedback(`Pendaftaran ${targetName} telah ditolak.`)
        }
      }
    } finally { setBusy(false) }
  }

  async function doReviewChange(reqItem, decision) {
    const note = window.prompt(`Alasan keputusan (${decision}) untuk perubahan ${reqItem.fieldName} milik ${reqItem.accountName}:`)
    if (!note || !note.trim() || busy) return
    setBusy(true)
    try {
      const ok = await reviewDataChangeRequest(reqItem.id, { decision, reason: note.trim() })
      if (ok) onFeedback(`Permintaan perubahan data (${reqItem.fieldName}) telah ${decision === 'approve' ? 'disetujui' : 'ditolak'}.`)
    } finally { setBusy(false) }
  }

  async function doReviewRecovery(reqItem, decision) {
    const note = window.prompt(`Alasan keputusan (${decision}) pemulihan sandi untuk ${reqItem.accountName}:`)
    if (!note || !note.trim() || busy) return
    setBusy(true)
    try {
      const res = await reviewRecoveryRequest(reqItem.id, { decision, reason: note.trim() })
      if (res?.recoveryToken) {
        setIssuedRecovery({ name: reqItem.accountName, token: res.recoveryToken, expiresAt: res.expiresAt })
        onFeedback(`Kode pemulihan sekali pakai untuk ${reqItem.accountName} diterbitkan (berlaku 30 menit).`)
      } else if (res) {
        onFeedback(`Permintaan pemulihan untuk ${reqItem.accountName} ditolak.`)
      }
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (!selectedId) return
    const onKey = e => { if (e.key === 'Escape' && !busy) setSelectedId(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedId, busy])

  async function doAction(action) {
    if (!selected || !reason.trim() || busy) return
    if (action === 'suspend' && !window.confirm(`Tangguhkan akun ${selected.name}? Semua sesi aktif akan dicabut.`)) return
    setBusy(true)
    try {
      const ok = await adminAccountAction(selected.id, { action, reason: reason.trim() })
      if (ok) {
        const targetName = selected.name
        setReason('')
        setSelectedId(null)
        onFeedback(`Tindakan (${action}) pada ${targetName} berhasil dicatat.`)
      }
    } finally { setBusy(false) }
  }

  async function doAssignService(e) {
    e.preventDefault()
    if (!selected || !reason.trim() || busy) return
    setBusy(true)
    try {
      const ok = await assignStaffService(selected.id, { serviceUnitId: serviceId || null, reason: reason.trim() })
      if (ok) {
        const targetName = selected.name
        setReason('')
        setSelectedId(null)
        onFeedback(`Penugasan unit layanan untuk ${targetName} diperbarui.`)
      }
    } finally { setBusy(false) }
  }

  return (
    <>
      <PageHeader
        title="Pengguna & Petugas"
        subtitle="Kelola persetujuan pendaftaran, pembatasan akun, peringatan, dan penugasan petugas fakultas."
      />

      <section className="adm-panel">
        <div className="adm-subtabs" role="tablist">
          {[
            ['pending', 'Menunggu Verifikasi', counts.pending],
            ['revision', 'Perlu Perbaikan', counts.revision],
            ['users', 'Pengguna Aktif', counts.users],
            ['staff', 'Petugas', counts.staff],
            ['inactive', 'Dibatasi / Ditolak', counts.inactive],
            ['changes', 'Perubahan Data', counts.changes],
            ['recovery', 'Pemulihan Akun', counts.recovery],
          ].map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              className={`adm-subtab${subtab === id ? ' is-active' : ''}`}
              onClick={() => { setSubtab(id); setPage(1); setSelectedId(null) }}
            >
              {label} {count > 0 && <span>{count}</span>}
            </button>
          ))}
        </div>

        {issuedRecovery && (
          <div className="adm-banner is-success" style={{ margin: 14 }}>
            <span>
              <strong>Kode pemulihan sekali pakai untuk {issuedRecovery.name}:</strong>{' '}
              <code>{issuedRecovery.token}</code> (berlaku 30 menit — serahkan melalui kanal terverifikasi kampus; kode tidak ditampilkan ulang).
            </span>
            <button type="button" className="adm-btn is-secondary is-sm" onClick={() => setIssuedRecovery(null)}>Tutup</button>
          </div>
        )}

        {subtab === 'changes' ? (
          dataChangeRequests.length > 0 ? (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Pengguna</th>
                    <th>Data Diubah</th>
                    <th>Nilai Baru</th>
                    <th>Alasan</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Tindakan</th>
                  </tr>
                </thead>
                <tbody>
                  {dataChangeRequests.map(req => (
                    <tr key={req.id}>
                      <td><strong>{req.accountName}</strong></td>
                      <td>{req.fieldName}</td>
                      <td>{req.newValue}</td>
                      <td>{req.reason}</td>
                      <td><StatusBadge tone={req.status === 'APPROVED' ? 'success' : req.status === 'REJECTED' ? 'danger' : 'warning'}>{req.status}</StatusBadge></td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {req.status === 'PENDING' && (
                          <div className="adm-row" style={{ justifyContent: 'flex-end' }}>
                            <button type="button" className="adm-btn is-primary is-sm" disabled={busy} onClick={() => doReviewChange(req, 'approve')}>Setujui</button>
                            <button type="button" className="adm-btn is-danger is-sm" disabled={busy} onClick={() => doReviewChange(req, 'reject')}>Tolak</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState icon={Users} message="Belum ada permintaan perubahan data." />
        ) : subtab === 'recovery' ? (
          recoveryRequests.length > 0 ? (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Akun</th>
                    <th>Identitas &amp; Email</th>
                    <th>Keterangan</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Tindakan</th>
                  </tr>
                </thead>
                <tbody>
                  {recoveryRequests.map(req => (
                    <tr key={req.id}>
                      <td><strong>{req.accountName}</strong></td>
                      <td>{req.identityNumber || '—'} · {req.email}</td>
                      <td>{req.note || '—'}</td>
                      <td><StatusBadge tone={req.status === 'COMPLETED' || req.status === 'APPROVED' ? 'success' : req.status === 'REJECTED' ? 'danger' : 'warning'}>{req.status}</StatusBadge></td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {req.status === 'PENDING' && (
                          <div className="adm-row" style={{ justifyContent: 'flex-end' }}>
                            <button type="button" className="adm-btn is-primary is-sm" disabled={busy} onClick={() => doReviewRecovery(req, 'approve')}>Terbitkan Kode Reset</button>
                            <button type="button" className="adm-btn is-danger is-sm" disabled={busy} onClick={() => doReviewRecovery(req, 'reject')}>Tolak</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState icon={Users} message="Belum ada permintaan pemulihan akun." />
        ) : (
        <>
        <div className="adm-filter-bar">
          <input
            className="adm-input adm-search-input"
            value={query}
            onChange={e => { setQuery(e.target.value); setPage(1) }}
            placeholder="Cari nama, NIM/NIP, email, atau nomor WhatsApp…"
            aria-label="Cari akun pengguna"
          />
        </div>

        {paged.length > 0 ? (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Nama &amp; Identitas</th>
                  <th>Peran</th>
                  <th>Status</th>
                  <th>Indikator</th>
                  <th style={{ textAlign: 'right' }}>Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {paged.map(reg => {
                  const isStaff = reg.role === 'staff' || reg.requestedRole === 'staff'
                  return (
                    <tr key={reg.id}>
                      <td>
                        <strong style={{ fontWeight: 600 }}>{reg.name}</strong>
                        <span className="adm-cell-sub">
                          {reg.identityType ? `${reg.identityType}: ${reg.identityNumber}` : 'Tanpa nomor identitas'}
                          {reg.whatsapp ? ` · +${reg.whatsapp}` : ''}
                        </span>
                      </td>
                      <td>
                        <StatusBadge tone={isStaff ? 'info' : 'neutral'}>
                          {isStaff ? 'Petugas' : 'Pengguna'}
                        </StatusBadge>
                      </td>
                      <td>
                        <StatusBadge tone={STATUS_TONES[reg.status] || 'neutral'}>
                          {STATUS_LABELS[reg.status] || reg.status}
                        </StatusBadge>
                      </td>
                      <td>
                        <div className="adm-row" style={{ gap: 4 }}>
                          {reg.restricted && <StatusBadge tone="danger"><Lock size={11} /> Dibatasi</StatusBadge>}
                          {reg.warningCount > 0 && <StatusBadge tone="warning">{reg.warningCount} peringatan</StatusBadge>}
                          {reg.duplicateSignals?.length > 0 && (
                            <StatusBadge tone="warning"><AlertTriangle size={11} /> {reg.duplicateSignals.length} duplikat</StatusBadge>
                          )}
                          {reg.activeCustodyCount > 0 && (
                            <StatusBadge tone="info">{reg.activeCustodyCount} barang aktif</StatusBadge>
                          )}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="adm-btn is-secondary is-sm"
                          onClick={() => toggleSelect(reg)}
                        >
                          Kelola
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Users} message="Tidak ada akun dalam daftar ini." />
        )}

        <PaginationBar
          page={safePage}
          totalPages={totalPages}
          totalItems={filtered.length}
          onPage={setPage}
        />
        </>
        )}
      </section>

      {selected && (
        <div
          className="adm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="adm-user-dialog-title"
          onClick={e => { if (e.target === e.currentTarget && !busy) setSelectedId(null) }}
        >
          <div className="adm-modal">
            <div className="adm-modal-head">
              <div>
                <h2 id="adm-user-dialog-title">Detail Akun · {selected.name}</h2>
                <p>
                  {selected.email || 'Tanpa email'}
                  {selected.identityType ? ` · ${selected.identityType}: ${selected.identityNumber}` : ''}
                  {selected.whatsapp ? ` · +${selected.whatsapp}` : ''}
                  {selected.resubmitCount > 0 ? ` · Pengajuan ulang #${selected.resubmitCount}` : ''}
                </p>
              </div>
              <button
                type="button"
                className="adm-icon-btn"
                aria-label="Tutup dialog"
                disabled={busy}
                onClick={() => setSelectedId(null)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="adm-modal-body">
              <div className="adm-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <StatusBadge tone={(selected.role === 'staff' || selected.requestedRole === 'staff') ? 'info' : 'neutral'}>
                  {(selected.role === 'staff' || selected.requestedRole === 'staff') ? 'Petugas' : 'Pengguna'}
                </StatusBadge>
                <StatusBadge tone={STATUS_TONES[selected.status] || 'neutral'}>
                  {STATUS_LABELS[selected.status] || selected.status}
                </StatusBadge>
                {selected.restricted && <StatusBadge tone="danger"><Lock size={11} /> Dibatasi</StatusBadge>}
                {selected.activeCustodyCount > 0 && (
                  <StatusBadge tone="info">{selected.activeCustodyCount} barang aktif</StatusBadge>
                )}
              </div>

              {selected.reviewReason && (
                <div className="adm-detail-box">
                  <h3>Catatan Terakhir Admin</h3>
                  <p>{selected.reviewReason}</p>
                </div>
              )}

              {selected.duplicateSignals?.length > 0 && (
                <div className="adm-banner" style={{ background: 'var(--adm-warn-bg)', color: 'var(--adm-warn-ink)' }}>
                  <div>
                    <strong>Sinyal duplikat (tinjauan manual, bukan sanksi otomatis):</strong>
                    <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                      {selected.duplicateSignals.slice(0, 3).map(s => (
                        <li key={s.id}>Percobaan duplikat ({s.signalType}) oleh "{s.attemptedName}"</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {selected.warnings?.length > 0 && (
                <div>
                  <span className="adm-cell-sub" style={{ marginBottom: 4 }}>Riwayat peringatan &amp; tindakan ({selected.warnings.length})</span>
                  <ul className="adm-activity-list">
                    {selected.warnings.map(w => (
                      <li key={w.id} className="adm-activity-item">
                        <span><strong>{w.actionType}</strong> oleh {w.adminName} — {w.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {selected.proofAttachment && (
                <details>
                  <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>
                    Lihat bukti status privat (otomatis dihapus setelah keputusan)
                  </summary>
                  <img
                    src={selected.proofAttachment}
                    alt={`Bukti status ${selected.name}`}
                    style={{ maxWidth: 320, borderRadius: 6, marginTop: 8, border: '1px solid var(--adm-border)' }}
                  />
                </details>
              )}

              {(selected.status === 'PENDING_APPROVAL' || selected.status === 'PENDING_OTP' || selected.status === 'NEEDS_REVISION') &&
                (selected.role === 'staff' || selected.requestedRole === 'staff') &&
                facultyServices.length > 0 && (
                <div className="adm-field">
                  <label>Tetapkan unit layanan fakultas saat menyetujui (opsional)</label>
                  <select className="adm-select" value={serviceId} onChange={e => setServiceId(e.target.value)}>
                    <option value="">— Pilih unit layanan fakultas —</option>
                    {facultyServices.filter(s => s.active).map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="adm-field">
                <label>Alasan keputusan / tindakan administratif (wajib)</label>
                <input
                  className="adm-input"
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  maxLength={500}
                  placeholder="Tuliskan alasan yang jelas dan objektif…"
                />
                <div className="adm-row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                  {(selected.status === 'PENDING_APPROVAL' || selected.status === 'PENDING_OTP' || selected.status === 'NEEDS_REVISION') && (
                    <>
                      <button type="button" className="adm-btn is-primary" disabled={busy || !reason.trim()} onClick={() => doReview('approve')}>
                        Setujui akun
                      </button>
                      {selected.status !== 'NEEDS_REVISION' && (
                        <button type="button" className="adm-btn is-secondary" disabled={busy || !reason.trim()} onClick={() => doReview('request_revision')}>
                          Minta perbaikan
                        </button>
                      )}
                      <button type="button" className="adm-btn is-danger" disabled={busy || !reason.trim()} onClick={() => doReview('reject')}>
                        Tolak pendaftaran
                      </button>
                    </>
                  )}
                  {selected.status === 'ACTIVE' && (
                    <>
                      <button type="button" className="adm-btn is-secondary" disabled={busy || !reason.trim()} onClick={() => doAction('warn')}>
                        Beri peringatan
                      </button>
                      {selected.restricted ? (
                        <button type="button" className="adm-btn is-secondary" disabled={busy || !reason.trim()} onClick={() => doAction('unrestrict')}>
                          Cabut batasan
                        </button>
                      ) : (
                        <button type="button" className="adm-btn is-secondary" disabled={busy || !reason.trim()} onClick={() => doAction('restrict')}>
                          Batasi akun
                        </button>
                      )}
                      <button type="button" className="adm-btn is-danger" disabled={busy || !reason.trim()} onClick={() => doAction('suspend')}>
                        Tangguhkan akun
                      </button>
                    </>
                  )}
                  {(selected.status === 'SUSPENDED' || selected.status === 'REJECTED') && (
                    <button type="button" className="adm-btn is-primary" disabled={busy || !reason.trim()} onClick={() => doAction('reactivate')}>
                      Aktifkan kembali
                    </button>
                  )}
                </div>
              </div>

              {selected.role === 'staff' && selected.status === 'ACTIVE' && facultyServices.length > 0 && (
                <form onSubmit={doAssignService} className="adm-field">
                  <label>Penugasan unit layanan fakultas (gunakan kolom alasan di atas)</label>
                  <div className="adm-row">
                    <select className="adm-select" value={serviceId} onChange={e => setServiceId(e.target.value)}>
                      <option value="">— Tanpa unit layanan —</option>
                      {facultyServices.filter(s => s.active).map(s => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                    <button className="adm-btn is-secondary" disabled={busy || !reason.trim()}>
                      Tetapkan unit layanan
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

/* ==========================================================================
   5. LAYANAN FAKULTAS (Dedicated Page: Table + Inspector + Add Form)
   ========================================================================== */
export function AdminServicesSection({
  facultyServices = [],
  registrations = [],
  createFacultyService,
  updateFacultyService,
  toggleFacultyService,
  deleteFacultyService,
  onFeedback,
}) {
  const activeStaff = registrations.filter(r => r.role === 'staff' && r.status === 'ACTIVE')
  const [selectedId, setSelectedId] = useState(null)
  const [edit, setEdit] = useState({ name: '', storageLocation: '', primaryStaffId: '', transferTo: '', reason: '' })
  const [newSvc, setNewSvc] = useState({ name: '', storageLocation: '', description: '', primaryStaffId: '' })
  const [busy, setBusy] = useState(false)

  const selected = facultyServices.find(s => s.id === selectedId) || null

  function toggleSelect(svc) {
    if (selectedId === svc.id) {
      setSelectedId(null)
      return
    }
    setSelectedId(svc.id)
    setEdit({
      name: svc.name,
      storageLocation: svc.storageLocation,
      primaryStaffId: svc.primaryStaffId || '',
      transferTo: '',
      reason: '',
    })
  }

  useEffect(() => {
    if (!selectedId) return
    const onKey = e => { if (e.key === 'Escape' && !busy) setSelectedId(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedId, busy])

  async function saveUpdate(e) {
    e.preventDefault()
    if (!selected || !edit.reason.trim() || busy) return
    setBusy(true)
    try {
      const ok = await updateFacultyService(selected.id, {
        name: edit.name,
        storageLocation: edit.storageLocation,
        primaryStaffId: edit.primaryStaffId || null,
        reason: edit.reason.trim(),
      })
      if (ok) {
        const updatedName = edit.name
        setEdit(v => ({ ...v, reason: '' }))
        setSelectedId(null)
        onFeedback(`Layanan "${updatedName}" diperbarui.`)
      }
    } finally { setBusy(false) }
  }

  async function doToggle() {
    if (!selected || !edit.reason.trim() || busy) return
    setBusy(true)
    try {
      const ok = await toggleFacultyService(selected.id, {
        active: !selected.active,
        transferToServiceId: edit.transferTo || undefined,
        reason: edit.reason.trim(),
      })
      if (ok) {
        const targetName = selected.name
        setEdit(v => ({ ...v, reason: '', transferTo: '' }))
        setSelectedId(null)
        onFeedback(`Status layanan "${targetName}" diperbarui.`)
      }
    } finally { setBusy(false) }
  }

  async function doDelete() {
    if (!selected || busy) return
    if (!window.confirm(`Hapus permanen layanan "${selected.name}"?`)) return
    setBusy(true)
    try {
      const ok = await deleteFacultyService(selected.id, { reason: edit.reason.trim() || 'Penghapusan layanan tanpa transaksi' })
      if (ok) { setSelectedId(null); onFeedback(`Layanan "${selected.name}" dihapus.`) }
    } finally { setBusy(false) }
  }

  async function addService(e) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const ok = await createFacultyService({ ...newSvc, reason: 'Penambahan layanan fakultas melalui dasbor admin' })
      if (ok) {
        setNewSvc({ name: '', storageLocation: '', description: '', primaryStaffId: '' })
        onFeedback('Layanan fakultas baru berhasil ditambahkan.')
      }
    } finally { setBusy(false) }
  }

  return (
    <>
      <PageHeader
        title="Layanan Fakultas"
        subtitle="Kelola lokasi penitipan dan pengambilan barang. Penonaktifan layanan mewajibkan pemindahan barang aktif."
      />

      <section className="adm-panel">
        <div className="adm-panel-head">
          <div>
            <h2>Daftar Unit Layanan</h2>
            <p>{facultyServices.filter(s => s.active).length} dari {facultyServices.length} layanan berstatus aktif.</p>
          </div>
        </div>

        {facultyServices.length > 0 ? (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Nama Layanan</th>
                  <th>Lokasi Penyimpanan</th>
                  <th>Petugas PJ</th>
                  <th>Inventaris</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {facultyServices.map(svc => {
                  const staffName = activeStaff.find(s => s.id === svc.primaryStaffId)?.name || '—'
                  return (
                    <tr key={svc.id}>
                      <td><strong>{svc.name}</strong></td>
                      <td>{svc.storageLocation}</td>
                      <td>{staffName}</td>
                      <td>
                        <span className="adm-cell-sub" style={{ color: 'var(--adm-text)' }}>
                          {svc.activeItemCount} disimpan · {svc.pendingDepositCount} menunggu · {svc.returnedCount} selesai
                        </span>
                      </td>
                      <td>
                        <StatusBadge tone={svc.active ? 'success' : 'neutral'}>
                          {svc.active ? 'Aktif' : 'Nonaktif'}
                        </StatusBadge>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="adm-btn is-secondary is-sm"
                          onClick={() => toggleSelect(svc)}
                        >
                          Kelola
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Building2} message="Belum ada layanan fakultas terdaftar." />
        )}
      </section>

      {selected && (
        <div
          className="adm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="adm-service-dialog-title"
          onClick={e => { if (e.target === e.currentTarget && !busy) setSelectedId(null) }}
        >
          <div className="adm-modal">
            <div className="adm-modal-head">
              <div>
                <h2 id="adm-service-dialog-title">Kelola Layanan · {selected.name}</h2>
                <p>
                  {selected.storageLocation} · {selected.activeItemCount} disimpan · {selected.pendingDepositCount} menunggu · {selected.returnedCount} selesai
                </p>
              </div>
              <button
                type="button"
                className="adm-icon-btn"
                aria-label="Tutup dialog"
                disabled={busy}
                onClick={() => setSelectedId(null)}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={saveUpdate} className="adm-modal-body">
              <div className="adm-row" style={{ gap: 6 }}>
                <StatusBadge tone={selected.active ? 'success' : 'neutral'}>
                  {selected.active ? 'Aktif' : 'Nonaktif'}
                </StatusBadge>
              </div>

              <div className="adm-form-grid">
                <div className="adm-field">
                  <label>Nama layanan</label>
                  <input className="adm-input" value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} required />
                </div>
                <div className="adm-field">
                  <label>Lokasi penyimpanan</label>
                  <input className="adm-input" value={edit.storageLocation} onChange={e => setEdit({ ...edit, storageLocation: e.target.value })} required />
                </div>
                <div className="adm-field">
                  <label>Petugas penanggung jawab</label>
                  <select className="adm-select" value={edit.primaryStaffId} onChange={e => setEdit({ ...edit, primaryStaffId: e.target.value })}>
                    <option value="">— Belum ditetapkan —</option>
                    {activeStaff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div className="adm-field">
                  <label>Alasan perubahan (wajib)</label>
                  <input
                    className="adm-input"
                    value={edit.reason}
                    onChange={e => setEdit({ ...edit, reason: e.target.value })}
                    maxLength={500}
                    placeholder="Contoh: Pembaruan jadwal atau rotasi petugas"
                    required
                  />
                </div>
                {selected.active && selected.activeItemCount > 0 && (
                  <div className="adm-field" style={{ gridColumn: '1 / -1' }}>
                    <label>Pindahkan {selected.activeItemCount} barang aktif ke layanan lain (wajib sebelum menonaktifkan)</label>
                    <select className="adm-select" value={edit.transferTo} onChange={e => setEdit({ ...edit, transferTo: e.target.value })}>
                      <option value="">— Pilih layanan tujuan —</option>
                      {facultyServices.filter(o => o.id !== selected.id && o.active).map(o => (
                        <option key={o.id} value={o.id}>{o.name} ({o.storageLocation})</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="adm-row" style={{ flexWrap: 'wrap' }}>
                <button className="adm-btn is-primary" disabled={busy || !edit.reason.trim()}>Simpan perubahan</button>
                <button type="button" className="adm-btn is-secondary" disabled={busy || !edit.reason.trim()} onClick={doToggle}>
                  {selected.active ? 'Nonaktifkan layanan' : 'Aktifkan layanan'}
                </button>
                <button type="button" className="adm-btn is-danger" disabled={busy} onClick={doDelete}>
                  Hapus permanen
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <section className="adm-panel">
        <div className="adm-panel-head">
          <div>
            <h2>Tambah Layanan Fakultas Baru</h2>
            <p>Daftarkan pos satpam atau meja layanan penitipan resmi di lingkungan FASILKOM-TI.</p>
          </div>
        </div>
        <form onSubmit={addService} className="adm-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="adm-form-grid">
            <div className="adm-field">
              <label>Nama layanan</label>
              <input
                className="adm-input"
                value={newSvc.name}
                onChange={e => setNewSvc({ ...newSvc, name: e.target.value })}
                placeholder="Contoh: Meja Informasi Gedung C"
                required
              />
            </div>
            <div className="adm-field">
              <label>Lokasi penyimpanan</label>
              <input
                className="adm-input"
                value={newSvc.storageLocation}
                onChange={e => setNewSvc({ ...newSvc, storageLocation: e.target.value })}
                placeholder="Contoh: Lobi Gedung C Fasilkom-TI"
                required
              />
            </div>
            <div className="adm-field">
              <label>Petugas penanggung jawab</label>
              <select
                className="adm-select"
                value={newSvc.primaryStaffId}
                onChange={e => setNewSvc({ ...newSvc, primaryStaffId: e.target.value })}
              >
                <option value="">— Opsional —</option>
                {activeStaff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="adm-field">
              <label>Deskripsi singkat</label>
              <input
                className="adm-input"
                value={newSvc.description}
                onChange={e => setNewSvc({ ...newSvc, description: e.target.value })}
                placeholder="Jam operasional atau keterangan layanan"
              />
            </div>
          </div>
          <div>
            <button className="adm-btn is-primary" disabled={busy}>
              <Plus size={14} /> Tambah layanan
            </button>
          </div>
        </form>
      </section>
    </>
  )
}

/* ==========================================================================
   6. RIWAYAT AKTIVITAS (Immutable Audit Log Table + Filters + Pagination)
   ========================================================================== */
export function AdminAuditSection({ auditLogs = [] }) {
  const [query, setQuery] = useState('')
  const [outcomeFilter, setOutcomeFilter] = useState('')
  const [page, setPage] = useState(1)

  const filtered = auditLogs.filter(l => {
    if (outcomeFilter && l.outcome !== outcomeFilter) return false
    if (query.trim()) {
      const hay = `${l.actorName} ${l.actorRole} ${l.action} ${l.targetType} ${l.targetId || ''} ${l.reason || ''} ${l.outcome}`.toLowerCase()
      if (!hay.includes(query.trim().toLowerCase())) return false
    }
    return true
  })

  const pageSize = 15
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paged = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)

  return (
    <>
      <PageHeader
        title="Riwayat Aktivitas"
        subtitle="Catatan audit permanen (immutable). Tidak menyimpan sandi, token, OTP, kode pengambilan, atau isi chat pribadi."
      />

      <section className="adm-panel">
        <div className="adm-filter-bar">
          <input
            className="adm-input adm-search-input"
            value={query}
            onChange={e => { setQuery(e.target.value); setPage(1) }}
            placeholder="Cari aktor, jenis tindakan, objek, atau alasan…"
            aria-label="Cari catatan audit"
          />
          <select
            className="adm-select"
            value={outcomeFilter}
            onChange={e => { setOutcomeFilter(e.target.value); setPage(1) }}
            aria-label="Filter hasil audit"
          >
            <option value="">Semua hasil</option>
            <option value="success">Berhasil</option>
            <option value="denied">Ditolak</option>
          </select>
        </div>

        {paged.length > 0 ? (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Aktor</th>
                  <th>Tindakan</th>
                  <th>Objek</th>
                  <th>Alasan</th>
                  <th>Hasil</th>
                </tr>
              </thead>
              <tbody>
                {paged.map(log => (
                  <tr key={log.id}>
                    <td style={{ whiteSpace: 'nowrap', fontSize: 12.5, color: 'var(--adm-text-muted)' }}>
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td>
                      <strong>{log.actorName}</strong>
                      <span className="adm-cell-sub">{log.actorRole}</span>
                    </td>
                    <td style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12.5 }}>
                      {log.action}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {log.targetType}#{log.targetId || '—'}
                    </td>
                    <td style={{ maxWidth: 320 }}>{log.reason || '—'}</td>
                    <td>
                      <StatusBadge tone={log.outcome === 'denied' ? 'danger' : 'success'}>
                        {log.outcome === 'denied' ? 'Ditolak' : 'Berhasil'}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={History} message="Belum ada catatan aktivitas yang cocok." />
        )}

        <PaginationBar
          page={safePage}
          totalPages={totalPages}
          totalItems={filtered.length}
          onPage={setPage}
        />
      </section>
    </>
  )
}

/* ==========================================================================
   7. PENGATURAN SISTEM (Grouped Policy Cards + Mandatory Reason Bar)
   ========================================================================== */
const SETTINGS_GROUPS = [
  {
    id: 'claims',
    title: 'Pengaturan Klaim & SLA Pengingat',
    desc: 'Batas waktu respons penemu/petugas serta jadwal eskalasi otomatis ke Admin.',
    keys: ['claimReminderFirstHours', 'claimReminderSecondHours', 'claimEscalationHours'],
  },
  {
    id: 'appeals',
    title: 'Pengaturan Keberatan & Privasi Chat',
    desc: 'Durasi pengajuan keberatan kepemilikan dan masa berlaku izin baca chat berbasis kasus.',
    keys: ['appealWindowMinutes', 'chatAccessTtlMinutes'],
  },
  {
    id: 'handover',
    title: 'Pengaturan Penitipan & Pengembalian',
    desc: 'Masa berlaku kode sekali pakai untuk penitipan ke petugas dan pengambilan barang.',
    keys: ['depositCodeTtlHours', 'pickupCodeTtlHours'],
  },
  {
    id: 'archive',
    title: 'Pengaturan Pengarsipan & Cek Fisik',
    desc: 'Evaluasi laporan kehilangan tidak aktif dan jadwal pemeriksaan fisik barang temuan lama.',
    keys: ['lostReminderFirstDays', 'lostReminderSecondDays', 'lostArchiveDays', 'foundPhysicalCheckDays'],
  },
  {
    id: 'notifications',
    title: 'Pengaturan Notifikasi',
    desc: 'Batas pengiriman notifikasi utilitas WhatsApp per jam untuk mencegah spam.',
    keys: ['waHourlyLimit'],
  },
]

export function AdminSettingsSection({ catalog, settings = {}, updateSystemSettings, onFeedback }) {
  const [draft, setDraft] = useState(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const current = draft || settings
  const metaList = catalog?.settingsMeta || []
  const metaByKey = Object.fromEntries(metaList.map(m => [m.key, m]))
  const assignedKeys = new Set(SETTINGS_GROUPS.flatMap(g => g.keys))
  const extraMetas = metaList.filter(m => !assignedKeys.has(m.key))

  const groups = [
    ...SETTINGS_GROUPS.map(g => ({
      ...g,
      items: g.keys.map(k => metaByKey[k]).filter(Boolean),
    })).filter(g => g.items.length > 0),
    ...(extraMetas.length > 0
      ? [{ id: 'other', title: 'Pengaturan Lainnya', desc: 'Parameter kebijakan tambahan.', items: extraMetas }]
      : []),
  ]

  async function save(e) {
    e.preventDefault()
    if (!reason.trim() || busy) return
    setBusy(true)
    try {
      const ok = await updateSystemSettings({ settings: current, reason: reason.trim() })
      if (ok) {
        setReason('')
        setDraft(null)
        onFeedback('Pengaturan kebijakan sistem berhasil diperbarui dan dicatat di audit log.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Pengaturan"
        subtitle="Konfigurasi kebijakan operasional terpusat. Perubahan berlaku untuk transaksi baru tanpa memangkas hak transaksi aktif."
      />

      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="adm-grid-equal">
          {groups.map(group => (
            <section key={group.id} className="adm-panel">
              <div className="adm-panel-head">
                <div>
                  <h2>{group.title}</h2>
                  <p>{group.desc}</p>
                </div>
              </div>
              <div className="adm-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {group.items.map(meta => (
                  <div key={meta.key} className="adm-field">
                    <label htmlFor={`set-${meta.key}`}>{meta.label}</label>
                    <input
                      id={`set-${meta.key}`}
                      className="adm-input"
                      type="number"
                      min={meta.min}
                      max={meta.max}
                      value={current[meta.key] ?? ''}
                      onChange={e => setDraft({ ...current, [meta.key]: Number(e.target.value) })}
                      required
                    />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>

        <section className="adm-panel">
          <div className="adm-panel-body">
            <div className="adm-field">
              <label htmlFor="settings-reason">Alasan perubahan kebijakan (wajib dicatat di audit log)</label>
              <div className="adm-row">
                <input
                  id="settings-reason"
                  className="adm-input"
                  style={{ flex: 1, minWidth: 240 }}
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  maxLength={500}
                  placeholder="Contoh: Penyesuaian SLA pengingat selama masa ujian semester"
                  required
                />
                {draft && (
                  <button type="button" className="adm-btn is-secondary" onClick={() => setDraft(null)}>
                    Batalkan draf
                  </button>
                )}
                <button className="adm-btn is-primary" disabled={busy || !reason.trim()}>
                  <Settings size={14} /> Simpan pengaturan
                </button>
              </div>
            </div>
          </div>
        </section>
      </form>
    </>
  )
}

/* ============================================================================
   8. NOTIFIKASI ADMINISTRATIF (TERINTEGRASI DI DASHBOARD ADMIN)
   ============================================================================ */

function classifyAdminNotice(n) {
  const ev = n.eventType || ''
  const txt = (n.text || '').toLowerCase()
  if (txt.includes('sengketa identitas')) return { cat: 'complaints', label: 'Pengaduan', target: 'complaints', tone: 'danger' }
  if (ev.includes('registration') || ev.includes('account') || txt.includes('pendaftaran') || txt.includes('akun') || txt.includes('pemulihan') || txt.includes('perubahan data')) {
    return { cat: 'accounts', label: 'Akun & Verifikasi', target: 'users', tone: 'warning' }
  }
  if (ev.includes('dispute') || txt.includes('mediasi') || txt.includes('pesaing') || txt.includes('bersaing') || txt.includes('keberatan')) {
    return { cat: 'mediation', label: 'Mediasi', target: 'mediation', tone: 'danger' }
  }
  if (txt.includes('pengaduan') || txt.includes('sengketa identitas')) {
    return { cat: 'complaints', label: 'Pengaduan', target: 'complaints', tone: 'danger' }
  }
  return { cat: 'reports', label: 'Laporan & Operasional', target: 'reports', tone: 'info' }
}

export function AdminNotificationsSection({
  notices = [],
  unreadNotices = 0,
  markNotificationsRead,
  onNavigate,
  onFeedback,
}) {
  const [filter, setFilter] = useState('unread')
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState(false)

  const filtered = notices.filter(n => {
    if (filter === 'unread') return !n.read
    if (filter === 'all') return true
    return classifyAdminNotice(n).cat === filter
  })

  const PAGE_SIZE = 10
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  async function markAll() {
    if (!markNotificationsRead || busy || unreadNotices === 0) return
    setBusy(true)
    try {
      const ok = await markNotificationsRead()
      if (ok && onFeedback) onFeedback('Semua notifikasi administratif telah ditandai dibaca.')
    } finally {
      setBusy(false)
    }
  }

  async function markOne(n) {
    if (n.read) return true
    if (!markNotificationsRead || busy || n.noticeId == null) return false
    setBusy(true)
    try {
      return await markNotificationsRead(n.noticeId)
    } finally {
      setBusy(false)
    }
  }

  async function openNotice(n, target) {
    if (!await markOne(n)) return
    const tab = n.internalPath?.includes('?pemulihan=') ? 'recovery'
      : n.internalPath?.includes('?perubahan=') ? 'changes' : 'pending'
    if (onNavigate) onNavigate(target, target === 'reports' ? n.item : target === 'users' ? tab : undefined)
  }

  return (
    <>
      <PageHeader
        title="Notifikasi Administratif"
        subtitle="Pantau pendaftaran baru, eskalasi mediasi, pengaduan, dan aktivitas operasional langsung dari Dashboard Admin."
        action={
          <div className="adm-row" style={{ flexWrap: 'wrap' }}>
            <BrowserAlertToggle compact />
            <button
              type="button"
              className="adm-btn is-secondary"
              disabled={busy || unreadNotices === 0}
              onClick={markAll}
            >
              <CheckCircle2 size={14} /> {busy ? 'Menandai…' : `Tandai semua dibaca${unreadNotices > 0 ? ` (${unreadNotices})` : ''}`}
            </button>
          </div>
        }
      />

      <div className="adm-tabs" role="tablist" style={{ marginBottom: 14 }}>
        {[
          { id: 'unread', label: `Belum dibaca (${unreadNotices})` },
          { id: 'all', label: `Semua (${notices.length})` },
          { id: 'accounts', label: 'Akun & Verifikasi' },
          { id: 'mediation', label: 'Mediasi' },
          { id: 'complaints', label: 'Pengaduan' },
          { id: 'reports', label: 'Laporan' },
        ].map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={filter === t.id}
            className={`adm-tab${filter === t.id ? ' is-active' : ''}`}
            onClick={() => { setFilter(t.id); setPage(1) }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <section className="adm-panel">
        <div className="adm-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.length === 0 ? (
            <EmptyState
              message={filter === 'unread' ? 'Semua notifikasi sudah dibaca' : 'Tidak ada notifikasi'}
              sub={filter === 'unread' ? 'Buka tab Semua untuk melihat riwayat.' : 'Belum ada notifikasi pada kategori ini.'}
            />
          ) : (
            paged.map((n, idx) => {
              const info = classifyAdminNotice(n)
              return (
                <article
                  key={n.noticeId || `${n.time}-${idx}`}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap',
                    padding: '12px 14px',
                    borderRadius: 10,
                    border: `1px solid ${n.read ? 'var(--adm-border)' : 'var(--adm-brand)'}`,
                    background: n.read ? 'transparent' : 'rgba(16, 185, 129, 0.06)',
                  }}
                >
                  <div style={{ flex: '1 1 280px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                      <StatusBadge tone={info.tone}>{info.label}</StatusBadge>
                      <StatusBadge tone={n.read ? 'neutral' : 'success'}>{n.read ? 'Sudah dibaca' : 'Belum dibaca'}</StatusBadge>
                      <small style={{ color: 'var(--adm-muted)' }}>{n.time}</small>
                    </div>
                    <p style={{ margin: 0, fontWeight: n.read ? 400 : 600, fontSize: '0.9rem' }}>{n.text}</p>
                  </div>
                  <div className="adm-row" style={{ gap: 8 }}>
                    {!n.read && (
                      <button
                        type="button"
                        className="adm-btn is-secondary"
                        disabled={busy}
                        onClick={() => markOne(n)}
                      >
                        <CheckCircle2 size={13} /> Tandai sudah dibaca
                      </button>
                    )}
                    <button
                      type="button"
                      className="adm-btn is-primary"
                      disabled={busy}
                      onClick={() => openNotice(n, info.target)}
                    >
                      Tinjau
                    </button>
                  </div>
                </article>
              )
            })
          )}
        </div>
        <PaginationBar
          page={safePage}
          totalPages={totalPages}
          totalItems={filtered.length}
          onPage={setPage}
        />
      </section>
    </>
  )
}
