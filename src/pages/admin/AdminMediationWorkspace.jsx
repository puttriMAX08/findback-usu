import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Scale, ExternalLink, Lock, MessageSquare, CheckCircle2, Clock,
  AlertTriangle, Send, FileText, ShieldAlert, History, Paperclip, X,
} from 'lucide-react'
import { PageHeader, StatusBadge, EmptyState, PaginationBar } from '../../components/admin/AdminPrimitives'
import { readImageFile } from '../../components/chatImage'

const REQ_STATUS_META = {
  WAITING: { label: 'Menunggu jawaban', tone: 'warning' },
  ANSWERED: { label: 'Sudah dijawab', tone: 'info' },
  REVIEWED: { label: 'Selesai diperiksa', tone: 'success' },
  CANCELLED: { label: 'Dibatalkan', tone: 'neutral' },
}

export default function AdminMediationWorkspace({
  evidenceId,
  rememberEvidence,
  items = [],
  chatGrants = [],
  caseMessages = [],
  act,
  grantChatAccess,
  revokeChatAccess,
  sendCaseMessage,
  updateCaseRequestStatus,
  readCaseMessages,
  onFeedback,
}) {
  const cases = useMemo(
    () => items.filter(i => !i.inArchive && (i.arbitration || i.claims.some(c => c.appeal) || i.handoverHeld)),
    [items],
  )
  const [selectedId, setSelectedId] = useState(evidenceId || null)
  const [activeTab, setTab] = useState(evidenceId ? 'evidence' : 'overview')
  const [page, setPage] = useState(1)
  const scrollRef = useRef(null)
  function setActiveTab(tab) {
    setTab(tab)
    rememberEvidence(tab === 'evidence' ? selectedId : null)
  }
  function closeDialog() {
    if (busy) return
    setSelectedId(null)
    rememberEvidence(null)
  }
  useEffect(() => {
    if (evidenceId) {
      setSelectedId(evidenceId)
      setTab('evidence')
    }
  }, [evidenceId])
  useEffect(() => {
    if (!selectedId) return
    const onKey = e => { if (e.key === 'Escape' && !busy) closeDialog() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedId, busy])
  const [holdReason, setHoldReason] = useState('')
  const [busy, setBusy] = useState(false)

  // Private chat inspection form state
  const [inspectClaimId, setInspectClaimId] = useState('')
  const [inspectReason, setInspectReason] = useState('')

  // Case communication state (per party)
  const [selectedPartyId, setSelectedPartyId] = useState('')
  const [commKind, setCommKind] = useState('admin_message')
  const [drafts, setDrafts] = useState({})
  const draftKey = JSON.stringify([selectedId, selectedPartyId, commKind])
  const { text: commText = '', attachment, reading, error } = drafts[draftKey] || {}
  const imageInput = useRef(null)
  function updateDraft(fields) {
    setDrafts(prev => ({ ...prev, [draftKey]: { ...prev[draftKey], ...fields } }))
  }

  async function selectImage(event) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || busy || reading) return
    updateDraft({ reading: true, error: '', attachment: null })
    try {
      const photo = await readImageFile(file, 'case')
      updateDraft({ attachment: photo, reading: false })
    } catch (err) {
      updateDraft({ reading: false, error: err instanceof DOMException ? 'Gambar tidak dapat dibaca.' : err.message })
    }
  }
  const [commDeadline, setCommDeadline] = useState(24)

  // Atomic mediation decision state
  const [outcome, setOutcome] = useState('approve_one') // approve_one | reject_all | continue_review
  const [selectedClaimId, setSelectedClaimId] = useState('')
  const [reasonsByClaim, setReasonsByClaim] = useState({})
  const [continueNote, setContinueNote] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    if (selectedId && !cases.some(c => c.id === selectedId)) {
      setSelectedId(null)
      rememberEvidence(null)
    }
  }, [cases, selectedId])

  const PAGE_SIZE = 10
  const totalPages = Math.max(1, Math.ceil(cases.length / PAGE_SIZE))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const pagedCases = cases.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const selected = cases.find(c => c.id === selectedId) || null
  const pendingClaims = useMemo(
    () => (selected?.claims || []).filter(c => c.state === 'Menunggu'),
    [selected],
  )

  // Build eligible parties for private case communication
  const parties = useMemo(() => {
    if (!selected) return []
    const list = []
    const seen = new Set()
    selected.claims.forEach((c, idx) => {
      if (c.claimantId && !seen.has(c.claimantId)) {
        seen.add(c.claimantId)
        list.push({
          id: c.claimantId,
          claimId: c.id,
          name: c.claimantName || `Pengaju #${idx + 1}`,
          roleLabel: `Pengaju Klaim #${idx + 1}`,
          state: c.state,
        })
      }
    })
    if (selected.custodianId && !seen.has(selected.custodianId)) {
      seen.add(selected.custodianId)
      list.push({
        id: selected.custodianId,
        claimId: null,
        name: selected.keeper || 'Penyimpan Barang',
        roleLabel: selected.holder === 'petugas' ? 'Petugas Penyimpan' : 'Penemu Barang',
        state: 'Penyimpan',
      })
    }
    return list
  }, [selected])

  useEffect(() => {
    if (!parties.some(p => p.id === selectedPartyId)) {
      setSelectedPartyId(parties[0]?.id || '')
    }
  }, [parties, selectedPartyId])

  useEffect(() => {
    setConfirmOpen(false)
    setSelectedClaimId('')
    setReasonsByClaim({})
    setContinueNote('')
  }, [selectedId])

  const caseMsgsForSelected = useMemo(
    () => (selected ? caseMessages.filter(m => m.reportId === selected.id) : []),
    [caseMessages, selected],
  )

  const partyMsgs = useMemo(
    () => caseMsgsForSelected.filter(m => m.partyId === selectedPartyId),
    [caseMsgsForSelected, selectedPartyId],
  )
  const party = parties.find(p => p.id === selectedPartyId)
  useEffect(() => {
    const log = scrollRef.current
    if (log) log.scrollTop = log.scrollHeight
  }, [activeTab, selectedId, selectedPartyId, partyMsgs.at(-1)?.id])

  useEffect(() => {
    if (activeTab === 'comm' && selected && selectedPartyId && readCaseMessages) {
      const hasUnread = partyMsgs.some(m => !m.readByAdmin)
      if (hasUnread) readCaseMessages(selected.id, { partyId: selectedPartyId })
    }
  }, [activeTab, selected, selectedPartyId, partyMsgs, readCaseMessages])

  const activeGrants = useMemo(
    () => (selected ? chatGrants.filter(g => g.reportId === selected.id && g.active) : []),
    [chatGrants, selected],
  )

  // Live validation checklist for Atomic Decision
  const missingRequirements = useMemo(() => {
    if (!selected) return []
    const issues = []
    if (outcome === 'continue_review') {
      if (!continueNote.trim()) issues.push('Isi catatan alasan melanjutkan pemeriksaan.')
      return issues
    }
    if (pendingClaims.length === 0) {
      issues.push('Tidak ada klaim berstatus Menunggu untuk diputuskan.')
      return issues
    }
    if (outcome === 'approve_one') {
      if (!selectedClaimId || !pendingClaims.some(c => c.id === selectedClaimId)) {
        issues.push('Pilih satu Klaim Terpilih yang akan disetujui sementara.')
      }
    }
    pendingClaims.forEach((c, idx) => {
      if (!(reasonsByClaim[c.id] || '').trim()) {
        issues.push(`Lengkapi alasan keputusan untuk Klaim #${idx + 1} (${c.claimantName || 'Pengaju'}).`)
      }
    })
    return issues
  }, [selected, outcome, pendingClaims, selectedClaimId, reasonsByClaim, continueNote])

  async function toggleHold() {
    if (!selected || !holdReason.trim() || busy) return
    setBusy(true)
    try {
      const action = selected.handoverHeld ? 'release-handover' : 'hold-handover'
      const ok = await act(selected.id, action, { reason: holdReason.trim() })
      if (ok) {
        setHoldReason('')
        onFeedback(`Status penahanan serah terima "${selected.name}" diperbarui.`)
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleSendComm(e) {
    e.preventDefault()
    if (!selected || !party || (!commText.trim() && !attachment) || busy || reading || !sendCaseMessage) return
    setBusy(true)
    try {
      const ok = await sendCaseMessage(selected.id, {
        partyId: selectedPartyId,
        claimId: party?.claimId || null,
        kind: commKind,
        text: commText.trim(),
        attachment: attachment?.dataUrl,
        deadlineHours: commKind === 'admin_request' ? Number(commDeadline) || 24 : undefined,
      })
      if (ok) {
        updateDraft({ text: '', attachment: null, error: '' })
        onFeedback(
          commKind === 'internal_note'
            ? 'Catatan internal Admin disimpan.'
            : commKind === 'admin_request'
              ? `Permintaan keterangan resmi dikirim kepada ${party?.name || 'pengguna'}.`
              : `Pesan resmi dikirim kepada ${party?.name || 'pengguna'}.`,
        )
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleMarkRequest(msgId, status) {
    if (!selected || !updateCaseRequestStatus || busy) return
    setBusy(true)
    try {
      const ok = await updateCaseRequestStatus(selected.id, msgId, { status })
      if (ok) onFeedback(`Status permintaan keterangan diperbarui (${REQ_STATUS_META[status]?.label || status}).`)
    } finally {
      setBusy(false)
    }
  }

  async function handleRequestPrivateChat(e) {
    e.preventDefault()
    if (!selected || !inspectClaimId || !inspectReason.trim() || busy || !grantChatAccess) return
    setBusy(true)
    try {
      const hasAppeal = selected.claims.some(c => c.appeal)
      const ok = await grantChatAccess({
        reportId: selected.id,
        claimId: inspectClaimId,
        caseType: hasAppeal ? 'appeal' : 'arbitration',
        reason: inspectReason.trim(),
      })
      if (ok) {
        setInspectReason('')
        onFeedback('Akses pemeriksaan percakapan privat (baca-saja sementara) diberikan dan tercatat di audit log.')
      }
    } finally {
      setBusy(false)
    }
  }

  async function publishAtomicDecision() {
    if (!selected || missingRequirements.length > 0 || busy) return
    setBusy(true)
    try {
      const decisions = {}
      for (const c of pendingClaims) {
        decisions[c.id] = { reason: (reasonsByClaim[c.id] || '').trim(), version: c.version }
      }
      const payload = outcome === 'continue_review'
        ? { outcome, summaryNote: continueNote.trim() }
        : { outcome, selectedClaimId: outcome === 'approve_one' ? selectedClaimId : undefined, decisions }
      const ok = await act(selected.id, 'mediation-decision', payload)
      if (ok) {
        setConfirmOpen(false)
        setReasonsByClaim({})
        setSelectedClaimId('')
        setContinueNote('')
        onFeedback(
          outcome === 'approve_one'
            ? 'Keputusan mediasi dipublikasikan secara atomik: klaim terpilih disetujui sementara & klaim pesaing ditolak.'
            : outcome === 'reject_all'
              ? 'Seluruh klaim pada kasus mediasi ini telah ditolak secara atomik.'
              : 'Status pemeriksaan lanjutan dicatat pada kasus mediasi.',
        )
      }
    } finally {
      setBusy(false)
    }
  }

  const unreadCommTotal = caseMsgsForSelected.filter(m => !m.readByAdmin).length
  const openReqsTotal = caseMsgsForSelected.filter(m => m.kind === 'admin_request' && m.requestStatus === 'WAITING').length

  return (
    <>
      <PageHeader
        title="Mediasi & Keberatan"
        subtitle="Kelola persaingan klaim, keberatan kepemilikan, komunikasi dua arah per pihak, dan keputusan mediasi atomik."
      />

      <section className="adm-panel" style={{ marginBottom: 16 }}>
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
                  <th>Kasus &amp; Barang</th>
                  <th>Penanggung Jawab</th>
                  <th>Pengaju</th>
                  <th>Kondisi Kasus</th>
                  <th style={{ textAlign: 'right' }}>Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {pagedCases.map(item => {
                  const hasAppeal = item.claims.some(c => c.appeal)
                  const pendingCount = item.claims.filter(c => c.state === 'Menunggu').length
                  return (
                    <tr key={item.id}>
                      <td>
                        <strong className="adm-cell-title">#MED-{item.id} · {item.name}</strong>
                        <span className="adm-cell-sub">{item.storage || item.loc}</span>
                      </td>
                      <td>{item.keeper || '—'}</td>
                      <td>{item.claims.length} total ({pendingCount} menunggu)</td>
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
                          className="adm-btn is-sm is-secondary"
                          onClick={() => { setSelectedId(item.id); setActiveTab('overview') }}
                        >
                          Periksa kasus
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
        <PaginationBar
          page={safePage}
          totalPages={totalPages}
          totalItems={cases.length}
          onPage={setPage}
        />
      </section>

      {Boolean(evidenceId) && !selected && <p role="status">Kasus ini sudah tidak ada di daftar mediasi aktif.</p>}
      {selected && (
        <div
          className="adm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="adm-mediation-dialog-title"
          onClick={e => { if (e.target === e.currentTarget && !busy) closeDialog() }}
        >
          <div className="adm-modal is-wide">
            {/* CASE HEADER */}
            <div className="adm-modal-head" style={{ flexWrap: 'wrap', gap: 12 }}>
              <div>
                <div className="adm-row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <h2 id="adm-mediation-dialog-title" style={{ margin: 0 }}>#MED-{selected.id} · {selected.name}</h2>
                  <StatusBadge tone="info">{selected.status}</StatusBadge>
                  {selected.handoverHeld && <StatusBadge tone="danger">Serah terima ditahan</StatusBadge>}
                </div>
                <p style={{ marginTop: 4 }}>
                  Penanggung jawab: <strong>{selected.keeper || '—'}</strong> · Lokasi: {selected.storage || selected.loc} · {selected.claims.length} pengaju ({pendingClaims.length} menunggu keputusan)
                </p>
              </div>
              <div className="adm-row" style={{ gap: 8, alignItems: 'center' }}>
                <Link state={{ mediationId: selected.id }} className="adm-btn is-secondary is-sm" to={`/barang/${selected.id}`}>
                  Detail barang <ExternalLink size={13} />
                </Link>
                <button
                  type="button"
                  className="adm-icon-btn"
                  aria-label="Tutup dialog mediasi"
                  disabled={busy}
                  onClick={closeDialog}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* 5 STRUCTURED TABS */}
            <div className="adm-tabs is-bar" role="tablist" style={{ flexShrink: 0 }}>
              {[
                { id: 'overview', label: '1. Ringkasan', icon: FileText },
                { id: 'evidence', label: `2. Bukti & Klaim (${selected.claims.length})`, icon: Scale },
                { id: 'comm', label: `3. Komunikasi${unreadCommTotal > 0 ? ` (${unreadCommTotal} baru)` : openReqsTotal > 0 ? ` (${openReqsTotal} tunggu)` : ''}`, icon: MessageSquare },
                { id: 'decision', label: `4. Keputusan${pendingClaims.length > 0 ? ` (${pendingClaims.length})` : ''}`, icon: CheckCircle2 },
                { id: 'history', label: '5. Riwayat', icon: History },
              ].map(t => {
                const Icon = t.icon
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === t.id}
                    className={`adm-tab${activeTab === t.id ? ' is-active' : ''}`}
                    onClick={() => setActiveTab(t.id)}
                  >
                    <Icon size={14} />
                    {t.label}
                  </button>
                )
              })}
            </div>

            <div className="adm-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* TAB 1: RINGKASAN */}
            {activeTab === 'overview' && (
              <>
                <div className="adm-grid-equal">
                  <div className="adm-panel">
                    <div className="adm-panel-head"><h2>Informasi Barang</h2></div>
                    <div className="adm-panel-body" style={{ display: 'grid', gap: 8, fontSize: 13.5 }}>
                      <div><span className="adm-cell-sub">Kategori &amp; Warna</span><div><strong>{selected.cat}</strong> · {selected.color}</div></div>
                      <div><span className="adm-cell-sub">Lokasi Temuan</span><div>{selected.loc}</div></div>
                      <div><span className="adm-cell-sub">Tanggal</span><div>{selected.dateLabel || selected.date}</div></div>
                      <div><span className="adm-cell-sub">Deskripsi Publik</span><div>{selected.desc || '—'}</div></div>
                      {selected.secret && (
                        <div className="adm-banner" style={{ marginTop: 4 }}>
                          <span><strong>Ciri khusus dari penemu (privat):</strong> {selected.secret}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="adm-panel">
                    <div className="adm-panel-head"><h2>Penahanan Serah Terima</h2></div>
                    <div className="adm-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <p style={{ margin: 0, fontSize: 13.5 }}>
                        {selected.handoverHeld
                          ? `Serah terima sedang DITAHAN. Alasan: ${selected.handoverHoldReason || 'Pemeriksaan mediasi'}`
                          : 'Serah terima tidak ditahan secara manual. Pada kasus persaingan klaim, masa keberatan tetap menahan serah terima otomatis hingga selesai.'}
                      </p>
                      <div className="adm-field">
                        <label>Alasan tindakan penahanan / pencabutan (wajib)</label>
                        <input
                          className="adm-input"
                          value={holdReason}
                          onChange={e => setHoldReason(e.target.value)}
                          placeholder="Contoh: Menunggu pemeriksaan bukti tambahan dari kedua pengaju"
                        />
                      </div>
                      <div className="adm-row">
                        <button
                          type="button"
                          className={`adm-btn is-sm ${selected.handoverHeld ? 'is-primary' : 'is-danger'}`}
                          disabled={!holdReason.trim() || busy}
                          onClick={toggleHold}
                        >
                          <ShieldAlert size={14} /> {selected.handoverHeld ? 'Cabut penahanan serah terima' : 'Tahan serah terima'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* TAB 2: BUKTI & KLAIM + PEMERIKSAAN PERCAKAPAN PRIVAT */}
            {activeTab === 'evidence' && (
              <>
                <div className="adm-grid-equal">
                  {selected.claims.map((c, idx) => (
                    <div key={c.id} className="adm-panel">
                      <div className="adm-panel-head">
                        <div>
                          <h2>Klaim #{idx + 1} · {c.claimantName || 'Pengaju'}</h2>
                          <p>Status: {c.claimStatus?.label || c.state}</p>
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
                          <p style={{ margin: '4px 0 0', fontSize: 13.5 }}>{c.evidence}</p>
                        </div>
                        {c.attachment && (
                          <div>
                            <span className="adm-cell-sub">Lampiran foto bukti</span>
                            <img src={c.attachment} alt={`Bukti klaim ${idx + 1}`} style={{ marginTop: 6, maxHeight: 180, borderRadius: 8, border: '1px solid var(--adm-border)', objectFit: 'contain' }} />
                          </div>
                        )}
                        {c.appeal && (
                          <div className="adm-banner">
                            <span><strong>Alasan keberatan:</strong> {c.appeal}</span>
                          </div>
                        )}
                        {c.reason && (
                          <div>
                            <span className="adm-cell-sub">Alasan keputusan terakhir</span>
                            <p style={{ margin: '3px 0 0', fontSize: 13 }}>{c.reason}</p>
                          </div>
                        )}
                        <div className="adm-row" style={{ gap: 8 }}>
                          {c.claimantId && (
                            <button
                              type="button"
                              className="adm-btn is-secondary is-sm"
                              onClick={() => { setSelectedPartyId(c.claimantId); setCommKind('admin_request'); setActiveTab('comm') }}
                            >
                              <MessageSquare size={13} /> Minta keterangan
                            </button>
                          )}
                          <Link state={{ mediationId: selected.id }} className="adm-btn is-secondary is-sm" to={`/klaim/${selected.id}/chat?klaim=${c.id}`}>
                            Buka berkas klaim <ExternalLink size={12} />
                          </Link>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* PEMERIKSAAN PERCAKAPAN PRIVAT (TERPISAH DARI KOMUNIKASI RESMI) */}
                <div className="adm-panel">
                  <div className="adm-panel-head">
                    <div>
                      <h2><Lock size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />Pemeriksaan Percakapan Privat</h2>
                      <p>Hanya ajukan akses baca-saja sementara bila percakapan lama antara pengaju dan penyimpan relevan sebagai bukti. Untuk bertanya ke pengguna, gunakan tab <strong>Komunikasi</strong>.</p>
                    </div>
                  </div>
                  <div className="adm-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <form onSubmit={handleRequestPrivateChat} className="adm-row" style={{ gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                      <div className="adm-field" style={{ flex: '0 1 220px' }}>
                        <label>Pilih berkas klaim</label>
                        <select className="adm-select" value={inspectClaimId} onChange={e => setInspectClaimId(e.target.value)} required>
                          <option value="">-- Pilih pengaju --</option>
                          {selected.claims.map((c, idx) => (
                            <option key={c.id} value={c.id}>Klaim #{idx + 1} · {c.claimantName || 'Pengaju'} ({c.messageCount || 0} pesan)</option>
                          ))}
                        </select>
                      </div>
                      <div className="adm-field" style={{ flex: '1 1 260px' }}>
                        <label>Alasan pemeriksaan percakapan (wajib, tercatat di audit log)</label>
                        <input className="adm-input" value={inspectReason} onChange={e => setInspectReason(e.target.value)} placeholder="Jelaskan relevansi bukti pada percakapan privat" required />
                      </div>
                      <button className="adm-btn is-secondary is-sm" disabled={busy || !inspectClaimId || !inspectReason.trim()}>
                        Ajukan Akses Pemeriksaan
                      </button>
                    </form>

                    {activeGrants.length > 0 && (
                      <div style={{ display: 'grid', gap: 8 }}>
                        <span className="adm-cell-sub">Riwayat Akses Aktif</span>
                        {activeGrants.map(g => (
                          <div key={g.id} className="adm-row" style={{ justifyContent: 'space-between', padding: '8px 12px', borderRadius: 8, border: '1px solid var(--adm-border)' }}>
                            <div style={{ fontSize: 13 }}>
                              <strong>{g.adminName}</strong> · Alasan: {g.reason} · Berakhir {new Date(g.expiresAt).toLocaleTimeString('id-ID')}
                            </div>
                            <div className="adm-row" style={{ gap: 6 }}>
                              <Link state={{ mediationId: selected.id }} className="adm-btn is-primary is-sm" to={`/klaim/${selected.id}/chat?klaim=${g.claimId}`}>Baca (Read-Only)</Link>
                              <button type="button" className="adm-btn is-secondary is-sm" onClick={() => revokeChatAccess(g.id, { reason: 'Pemeriksaan selesai' })}>Cabut Akses</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            {/* TAB 3: KOMUNIKASI KASUS 2-ARAH PER PIHAK */}
            {activeTab === 'comm' && (
              <div className="adm-conversation">
                <aside aria-label="Pihak terlibat">
                  <h3>Pihak terlibat</h3>
                  <div className="adm-party-list">
                    {parties.map(p => {
                      const msgs = caseMsgsForSelected.filter(m => m.partyId === p.id)
                      const unread = msgs.filter(m => !m.readByAdmin).length
                      const last = msgs.at(-1)
                      const waiting = msgs.some(m => m.requestStatus === 'WAITING')
                      return (
                        <button key={p.id} type="button" aria-pressed={p.id === selectedPartyId}
                          className={'msg-thread' + (p.id === selectedPartyId ? ' is-active' : '')}
                          onClick={() => { if (selectedPartyId !== p.id) setCommKind('admin_message'); setSelectedPartyId(p.id) }}>
                          <span className="adm-party-avatar" aria-hidden="true">{p.name.slice(0, 1).toUpperCase()}</span>
                          <span className="msg-thread-main">
                            <span className="msg-thread-row">
                              <strong className="msg-thread-peer">{p.name}</strong>
                              {!!unread && <span className="msg-thread-badge">{unread}</span>}
                            </span>
                            <span className="msg-thread-item">{p.roleLabel}</span>
                            <span className="msg-thread-preview">{waiting ? 'Menunggu jawaban' : last?.kind === 'internal_note' ? 'Catatan internal' : last?.text || (last?.attachment ? 'Foto' : 'Belum ada pesan')}</span>
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </aside>
                {!party ? <EmptyState message="Belum ada pihak yang dapat dihubungi" /> : (
                  <section className="adm-party-room" aria-label="Percakapan mediasi">
                    <header className="msg-room-head">
                      <div className="msg-room-head-left">
                        <span className="adm-party-avatar" aria-hidden="true">{party.name.slice(0, 1).toUpperCase()}</span>
                        <div className="msg-room-meta">
                          <h2>{party.name}</h2>
                          <div className="msg-room-sub"><Lock size={12} /> Percakapan privat · {party.roleLabel}</div>
                        </div>
                      </div>
                    </header>
                    <div ref={scrollRef} className="msg-scroll" role="log" aria-label="Riwayat pesan mediasi">
                      {!partyMsgs.length && <EmptyState icon={MessageSquare} message="Belum ada pesan" sub="Kirim pesan atau minta keterangan untuk kasus ini." />}
                      {partyMsgs.map(m => {
                        const internal = m.kind === 'internal_note'
                        const mine = m.senderRole === 'admin'
                        const status = m.overdue ? 'Melewati batas waktu' : REQ_STATUS_META[m.requestStatus]?.label
                        return (
                          <div key={m.id} className={'msg-bubble-row' + (internal ? ' is-note' : mine ? ' is-mine' : '')}>
                            <div className="msg-bubble">
                              {internal && <strong><Lock size={12} /> Catatan internal · Hanya admin</strong>}
                              {m.kind === 'admin_request' && <strong>Permintaan keterangan · {status}</strong>}
                              {m.text && <span style={{ whiteSpace: 'pre-wrap' }}>{m.text}</span>}
                              {m.attachment && <img className="msg-bubble-img" src={m.attachment} alt="Lampiran tanggapan" />}
                              {m.kind === 'admin_request' && m.deadlineAt && (
                                <small><Clock size={12} /> Batas respons {new Date(m.deadlineAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</small>
                              )}
                              {m.kind === 'admin_request' && ['ANSWERED', 'WAITING'].includes(m.requestStatus) && (
                                <div className="adm-row">
                                  {m.requestStatus === 'ANSWERED' && (
                                    <button type="button" className="adm-btn is-secondary is-sm" disabled={busy} onClick={() => handleMarkRequest(m.id, 'REVIEWED')}>
                                      <CheckCircle2 size={13} /> Tandai sudah diperiksa
                                    </button>
                                  )}
                                  <button type="button" className="adm-btn is-secondary is-sm" disabled={busy} onClick={() => handleMarkRequest(m.id, 'CANCELLED')}>Batalkan permintaan</button>
                                </div>
                              )}
                            </div>
                            <span className="msg-bubble-time">{m.senderName} · {m.time}{mine && !internal && m.readByUser ? ' · Dibaca' : ''}</span>
                          </div>
                        )
                      })}
                    </div>
                    <form className="msg-composer" onSubmit={handleSendComm} aria-busy={busy}>
                      <div className="adm-row">
                        <select aria-label="Jenis komunikasi" className="adm-select" value={commKind} onChange={e => setCommKind(e.target.value)}>
                          <option value="admin_message">Pesan admin</option>
                          <option value="admin_request">Permintaan keterangan resmi</option>
                          <option value="internal_note">Catatan internal</option>
                        </select>
                        {commKind === 'admin_request' && (
                          <label className="adm-row">Batas respons
                            <input className="adm-input" type="number" required min={1} max={168} value={commDeadline} onChange={e => setCommDeadline(e.target.value)} /> jam
                          </label>
                        )}
                        {commKind === 'internal_note' && <StatusBadge tone="warning">Hanya admin yang bisa membaca catatan ini</StatusBadge>}
                      </div>
                      {reading && <small role="status" className="fb-inline-loading">Menyiapkan gambar…</small>}
                      {error && <div role="alert" className="msg-error-line">{error}</div>}
                      {attachment && (
                        <div className="msg-attach-preview">
                          <img src={attachment.dataUrl} alt="Pratinjau lampiran" />
                          <span>{attachment.name}</span>
                          <button type="button" className="msg-icon-btn" aria-label="Hapus lampiran" disabled={busy}
                            onClick={() => updateDraft({ attachment: null })}><X size={16} /></button>
                        </div>
                      )}
                      <div className="msg-compose-bar">
                        <input key={draftKey} ref={imageInput} type="file" hidden style={{ display: 'none' }}
                          accept="image/jpeg,image/png,image/webp" onChange={selectImage} />
                        <button type="button" className="msg-icon-btn" aria-label="Lampirkan gambar"
                          title="Lampirkan JPG, PNG, atau WebP hingga 5 MB" disabled={busy || reading}
                          onClick={() => imageInput.current?.click()}><Paperclip size={17} /></button>
                        <textarea className="msg-compose-input" rows={2} maxLength={1000} required={!attachment} disabled={busy}
                          aria-label="Isi pesan" value={commText} onChange={e => updateDraft({ text: e.target.value })}
                          placeholder={commKind === 'internal_note' ? 'Tulis catatan internal…' : commKind === 'admin_request' ? 'Keterangan apa yang diperlukan?' : 'Tulis pesan…'}
                          onKeyDown={e => {
                            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                              e.preventDefault()
                              e.currentTarget.form.requestSubmit()
                            }
                          }} />
                        <button className="msg-send-btn" disabled={busy || reading || (!commText.trim() && !attachment)}>
                          {commKind === 'internal_note' ? <><Lock size={15} /> Simpan</> : <><Send size={15} /> Kirim</>}
                        </button>
                      </div>
                    </form>
                  </section>
                )}
              </div>
            )}

            {/* TAB 4: KEPUTUSAN MEDIASI ATOMIK */}
            {activeTab === 'decision' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
                  {[
                    { id: 'approve_one', title: 'Setujui Satu Klaim', desc: 'Tetapkan satu Klaim Terpilih (persetujuan sementara + masa keberatan) dan tolak seluruh klaim pesaing dalam satu keputusan atomik.' },
                    { id: 'reject_all', title: 'Tolak Seluruh Klaim', desc: 'Tolak semua klaim yang masih menunggu dengan alasan masing-masing bila bukti belum memadai.' },
                    { id: 'continue_review', title: 'Lanjutkan Pemeriksaan', desc: 'Pertahankan status mediasi dan penahanan sementara sambil menunggu keterangan tambahan.' },
                  ].map(opt => (
                    <label
                      key={opt.id}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                        margin: 0,
                        padding: '14px 16px',
                        borderRadius: 10,
                        border: `1.5px solid ${outcome === opt.id ? 'var(--adm-brand)' : 'var(--adm-border)'}`,
                        background: outcome === opt.id ? 'rgba(16, 185, 129, 0.08)' : 'var(--adm-surface)',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input
                          type="radio"
                          name="mediationOutcome"
                          style={{ width: 16, height: 16, margin: 0, flex: 'none' }}
                          checked={outcome === opt.id}
                          onChange={() => { setOutcome(opt.id); setConfirmOpen(false) }}
                        />
                        <strong style={{ fontSize: 14, lineHeight: 1.3 }}>{opt.title}</strong>
                      </div>
                      <p style={{ margin: '0 0 0 24px', fontSize: 12.5, lineHeight: 1.45, color: 'var(--adm-muted)', fontWeight: 400 }}>{opt.desc}</p>
                    </label>
                  ))}
                </div>

                {outcome === 'continue_review' ? (
                  <div className="adm-field">
                    <label>Catatan alasan melanjutkan pemeriksaan (wajib)</label>
                    <textarea className="adm-input" rows={3} value={continueNote} onChange={e => setContinueNote(e.target.value)} placeholder="Contoh: Menunggu jawaban permintaan keterangan dari pengaju klaim #1 dan #2." />
                  </div>
                ) : pendingClaims.length === 0 ? (
                  <EmptyState icon={CheckCircle2} message="Seluruh klaim pada kasus ini sudah memiliki keputusan." sub="Periksa tab Bukti & Klaim atau Riwayat untuk melihat keputusan yang telah diberikan." />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {pendingClaims.map((c, idx) => {
                      const isPicked = outcome === 'approve_one' && selectedClaimId === c.id
                      return (
                        <div
                          key={c.id}
                          style={{
                            padding: 14,
                            borderRadius: 10,
                            border: `1.5px solid ${isPicked ? 'var(--adm-brand)' : 'var(--adm-border)'}`,
                            background: isPicked ? 'rgba(16, 185, 129, 0.06)' : 'transparent',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, margin: 0, cursor: outcome === 'approve_one' ? 'pointer' : 'default' }}>
                              {outcome === 'approve_one' && (
                                <input
                                  type="radio"
                                  name="selectedClaim"
                                  style={{ width: 16, height: 16, margin: 0, flex: 'none' }}
                                  checked={isPicked}
                                  onChange={() => setSelectedClaimId(c.id)}
                                  aria-label={`Pilih Klaim #${idx + 1} sebagai Klaim Terpilih`}
                                />
                              )}
                              <strong style={{ fontSize: 14 }}>Klaim #{idx + 1} · {c.claimantName || 'Pengaju'}</strong>
                            </label>
                            <StatusBadge tone={isPicked ? 'success' : 'danger'}>
                              {outcome === 'approve_one' ? (isPicked ? 'Klaim Terpilih (Disetujui Sementara)' : 'Akan Ditolak') : 'Akan Ditolak'}
                            </StatusBadge>
                          </div>
                          <div style={{ margin: '0 0 10px', padding: '8px 12px', borderRadius: 8, background: 'var(--adm-surface-alt, rgba(0,0,0,0.03))', fontSize: 13 }}>
                            <span style={{ color: 'var(--adm-muted)' }}>Bukti: </span>
                            <span>{c.evidence}</span>
                          </div>
                          <div className="adm-field">
                            <label>
                              {isPicked ? 'Alasan persetujuan untuk Klaim Terpilih (wajib)' : `Alasan penolakan untuk ${c.claimantName || 'pengaju'} (wajib)`}
                            </label>
                            <textarea
                              className="adm-input"
                              rows={2}
                              value={reasonsByClaim[c.id] || ''}
                              onChange={e => setReasonsByClaim(prev => ({ ...prev, [c.id]: e.target.value }))}
                              placeholder={isPicked ? 'Jelaskan bukti spesifik yang cocok dengan ciri rahasia barang' : 'Jelaskan mengapa bukti klaim ini belum memenuhi kriteria kepemilikan'}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {missingRequirements.length > 0 && (
                  <div className="adm-banner" style={{ borderColor: 'rgba(245, 158, 11, 0.45)', background: 'rgba(245, 158, 11, 0.08)' }}>
                    <div>
                      <strong><AlertTriangle size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />Persyaratan sebelum memublikasikan keputusan:</strong>
                      <ul style={{ margin: '6px 0 0 18px', padding: 0, fontSize: 13 }}>
                        {missingRequirements.map((req, i) => <li key={i}>{req}</li>)}
                      </ul>
                    </div>
                  </div>
                )}

                {!confirmOpen ? (
                  <div className="adm-row" style={{ justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="adm-btn is-primary"
                      disabled={busy || missingRequirements.length > 0}
                      onClick={() => setConfirmOpen(true)}
                    >
                      Tinjau Ringkasan &amp; Publikasikan Keputusan
                    </button>
                  </div>
                ) : (
                  <div className="adm-panel" style={{ borderColor: 'var(--adm-brand)' }}>
                    <div className="adm-panel-head"><h2>Konfirmasi Publikasi Keputusan Mediasi</h2></div>
                    <div className="adm-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <p style={{ margin: 0, fontSize: 13.5 }}>
                        {outcome === 'approve_one'
                          ? `Klaim Terpilih (${pendingClaims.find(c => c.id === selectedClaimId)?.claimantName || 'Pengaju'}) akan memperoleh persetujuan sementara dengan masa keberatan, dan ${pendingClaims.length - 1} klaim pesaing akan ditolak secara bersamaan dalam satu transaksi atomik.`
                          : outcome === 'reject_all'
                            ? `Seluruh ${pendingClaims.length} klaim yang menunggu akan ditolak secara bersamaan.`
                            : 'Pemeriksaan kasus akan dilanjutkan tanpa mengubah status klaim secara final.'}
                      </p>
                      <div className="adm-row" style={{ gap: 8 }}>
                        <button type="button" className="adm-btn is-primary" disabled={busy} onClick={publishAtomicDecision}>
                          {busy ? 'Memublikasikan…' : 'Ya, Publikasikan Keputusan'}
                        </button>
                        <button type="button" className="adm-btn is-secondary" disabled={busy} onClick={() => setConfirmOpen(false)}>
                          Kembali ubah
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 5: RIWAYAT */}
            {activeTab === 'history' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {(selected.tracking?.timeline || []).length === 0 ? (
                  <EmptyState icon={History} message="Belum ada riwayat aktivitas." />
                ) : (
                  <ul className="log">
                    {selected.tracking.timeline.map(ev => (
                      <li key={ev.id}>
                        <strong>{ev.title}</strong>
                        {ev.time && <div style={{ fontSize: 12, color: 'var(--adm-muted)' }}>{ev.time}</div>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
