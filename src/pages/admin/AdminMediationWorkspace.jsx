import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Scale, ExternalLink, Lock, MessageSquare, CheckCircle2, Clock,
  AlertTriangle, Send, FileText, ShieldAlert, History,
} from 'lucide-react'
import { PageHeader, StatusBadge, EmptyState } from '../../components/admin/AdminPrimitives'

const REQ_STATUS_META = {
  WAITING: { label: 'Menunggu jawaban', tone: 'warning' },
  ANSWERED: { label: 'Sudah dijawab', tone: 'info' },
  REVIEWED: { label: 'Selesai diperiksa', tone: 'success' },
  CANCELLED: { label: 'Dibatalkan', tone: 'neutral' },
}

export default function AdminMediationWorkspace({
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
  const [selectedId, setSelectedId] = useState(cases[0]?.id || null)
  const [activeTab, setActiveTab] = useState('overview') // overview | evidence | comm | decision | history
  const [holdReason, setHoldReason] = useState('')
  const [busy, setBusy] = useState(false)

  // Private chat inspection form state
  const [inspectClaimId, setInspectClaimId] = useState('')
  const [inspectReason, setInspectReason] = useState('')

  // Case communication state (per party)
  const [selectedPartyId, setSelectedPartyId] = useState('')
  const [commKind, setCommKind] = useState('admin_request') // admin_request | admin_message | internal_note
  const [commText, setCommText] = useState('')
  const [commDeadline, setCommDeadline] = useState(24)

  // Atomic mediation decision state
  const [outcome, setOutcome] = useState('approve_one') // approve_one | reject_all | continue_review
  const [selectedClaimId, setSelectedClaimId] = useState('')
  const [reasonsByClaim, setReasonsByClaim] = useState({})
  const [continueNote, setContinueNote] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    if (selectedId && !cases.some(c => c.id === selectedId)) {
      setSelectedId(cases[0]?.id || null)
    } else if (!selectedId && cases.length > 0) {
      setSelectedId(cases[0].id)
    }
  }, [cases, selectedId])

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
    if (parties.length > 0 && !parties.some(p => p.id === selectedPartyId)) {
      setSelectedPartyId(parties[0].id)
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
    if (!selected || !selectedPartyId || !commText.trim() || busy || !sendCaseMessage) return
    const party = parties.find(p => p.id === selectedPartyId)
    setBusy(true)
    try {
      const ok = await sendCaseMessage(selected.id, {
        partyId: selectedPartyId,
        claimId: party?.claimId || null,
        kind: commKind,
        text: commText.trim(),
        deadlineHours: commKind === 'admin_request' ? Number(commDeadline) || 24 : undefined,
      })
      if (ok) {
        setCommText('')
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
                {cases.map(item => {
                  const hasAppeal = item.claims.some(c => c.appeal)
                  const isOpen = selected?.id === item.id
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
                          className={`adm-btn is-sm ${isOpen ? 'is-primary' : 'is-secondary'}`}
                          onClick={() => { setSelectedId(item.id); setActiveTab('overview') }}
                        >
                          {isOpen ? 'Sedang dibuka' : 'Periksa kasus'}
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
      </section>

      {selected && (
        <section className="adm-panel">
          {/* CASE HEADER */}
          <div className="adm-panel-head" style={{ flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div className="adm-row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0 }}>#MED-{selected.id} · {selected.name}</h2>
                <StatusBadge tone="info">{selected.status}</StatusBadge>
                {selected.handoverHeld && <StatusBadge tone="danger">Serah terima ditahan</StatusBadge>}
              </div>
              <p style={{ marginTop: 4 }}>
                Penanggung jawab: <strong>{selected.keeper || '—'}</strong> · Lokasi: {selected.storage || selected.loc} · {selected.claims.length} pengaju ({pendingClaims.length} menunggu keputusan)
              </p>
            </div>
            <Link className="adm-btn is-secondary is-sm" to={`/barang/${selected.id}`}>
              Detail barang <ExternalLink size={13} />
            </Link>
          </div>

          {/* 5 STRUCTURED TABS */}
          <div className="adm-tabs" role="tablist" style={{ padding: '0 20px', borderBottom: '1px solid var(--adm-border)' }}>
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
                  <Icon size={14} style={{ marginRight: 6, verticalAlign: '-2px' }} />
                  {t.label}
                </button>
              )
            })}
          </div>

          <div className="adm-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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
                              onClick={() => { setSelectedPartyId(c.claimantId); setActiveTab('comm') }}
                            >
                              <MessageSquare size={13} /> Minta keterangan
                            </button>
                          )}
                          <Link className="adm-btn is-secondary is-sm" to={`/klaim/${selected.id}/chat?klaim=${c.id}`}>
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
                              <Link className="adm-btn is-primary is-sm" to={`/klaim/${selected.id}/chat?klaim=${g.claimId}`}>Baca (Read-Only)</Link>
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
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 0.35fr) 1fr', gap: 16, alignItems: 'start' }}>
                <div className="adm-panel">
                  <div className="adm-panel-head"><h2>Pihak Terlibat</h2></div>
                  <div className="adm-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10 }}>
                    {parties.map(p => {
                      const msgs = caseMsgsForSelected.filter(m => m.partyId === p.id)
                      const unread = msgs.filter(m => !m.readByAdmin).length
                      const waiting = msgs.filter(m => m.kind === 'admin_request' && m.requestStatus === 'WAITING').length
                      const active = p.id === selectedPartyId
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setSelectedPartyId(p.id)}
                          style={{
                            textAlign: 'left',
                            padding: '10px 12px',
                            borderRadius: 8,
                            border: `1px solid ${active ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
                            background: active ? 'rgba(16, 185, 129, 0.1)' : 'transparent',
                            cursor: 'pointer',
                            color: 'inherit',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                            <strong style={{ fontSize: 13.5 }}>{p.name}</strong>
                            {unread > 0 && <StatusBadge tone="success">{unread} baru</StatusBadge>}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--adm-muted)', marginTop: 2 }}>
                            {p.roleLabel} {waiting > 0 ? `· ${waiting} menunggu jawab` : ''}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="adm-panel">
                  <div className="adm-panel-head">
                    <div>
                      <h2>Percakapan Privat · {parties.find(p => p.id === selectedPartyId)?.name || 'Pilih pihak'}</h2>
                      <p>Komunikasi ini bersifat privat antara Admin dan pihak terpilih saja. Pengaju pesaing tidak dapat melihat isi atau lampiran percakapan ini.</p>
                    </div>
                  </div>
                  <div className="adm-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ maxHeight: 360, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, paddingRight: 4 }}>
                      {partyMsgs.length === 0 ? (
                        <EmptyState icon={MessageSquare} message="Belum ada komunikasi kasus dengan pihak ini." sub="Kirim permintaan keterangan resmi atau pesan kepada pihak ini di bawah." />
                      ) : partyMsgs.map(m => {
                        const isInternal = m.kind === 'internal_note'
                        const isAdminMsg = m.senderRole === 'admin'
                        const reqMeta = m.requestStatus ? (m.overdue ? { label: 'Melewati batas waktu', tone: 'danger' } : REQ_STATUS_META[m.requestStatus]) : null
                        return (
                          <div
                            key={m.id}
                            style={{
                              padding: '10px 12px',
                              borderRadius: 10,
                              border: `1px solid ${isInternal ? 'rgba(245, 158, 11, 0.45)' : 'var(--adm-border)'}`,
                              background: isInternal ? 'rgba(245, 158, 11, 0.08)' : isAdminMsg ? 'rgba(16, 185, 129, 0.07)' : 'var(--adm-surface)',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                              <div className="adm-row" style={{ gap: 6 }}>
                                <strong style={{ fontSize: 13 }}>{m.senderName}</strong>
                                {isInternal && <StatusBadge tone="warning">Catatan Internal Admin</StatusBadge>}
                                {m.kind === 'admin_request' && <StatusBadge tone="info">Permintaan Keterangan</StatusBadge>}
                                {reqMeta && <StatusBadge tone={reqMeta.tone}>{reqMeta.label}</StatusBadge>}
                              </div>
                              <small style={{ color: 'var(--adm-muted)' }}>{m.time}</small>
                            </div>
                            {m.text && <p style={{ margin: '4px 0', fontSize: 13.5, whiteSpace: 'pre-wrap' }}>{m.text}</p>}
                            {m.attachment && (
                              <img src={m.attachment} alt="Lampiran tanggapan" style={{ marginTop: 6, maxHeight: 180, borderRadius: 8, border: '1px solid var(--adm-border)', objectFit: 'contain' }} />
                            )}
                            {m.kind === 'admin_request' && m.deadlineAt && (
                              <div style={{ fontSize: 12, color: 'var(--adm-muted)', marginTop: 4 }}>
                                <Clock size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                                Batas respons: {new Date(m.deadlineAt).toLocaleString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                              </div>
                            )}
                            {m.kind === 'admin_request' && (m.requestStatus === 'ANSWERED' || m.requestStatus === 'WAITING') && (
                              <div className="adm-row" style={{ gap: 6, marginTop: 8 }}>
                                {m.requestStatus === 'ANSWERED' && (
                                  <button type="button" className="adm-btn is-primary is-sm" disabled={busy} onClick={() => handleMarkRequest(m.id, 'REVIEWED')}>
                                    <CheckCircle2 size={13} /> Tandai Sudah Diperiksa
                                  </button>
                                )}
                                <button type="button" className="adm-btn is-secondary is-sm" disabled={busy} onClick={() => handleMarkRequest(m.id, 'CANCELLED')}>
                                  Batalkan Permintaan
                                </button>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>

                    <form onSubmit={handleSendComm} style={{ borderTop: '1px solid var(--adm-border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div className="adm-row" style={{ gap: 10, flexWrap: 'wrap' }}>
                        <div className="adm-field" style={{ flex: '1 1 200px' }}>
                          <label>Jenis komunikasi</label>
                          <select className="adm-select" value={commKind} onChange={e => setCommKind(e.target.value)}>
                            <option value="admin_request">Permintaan Keterangan Resmi (memerlukan jawaban)</option>
                            <option value="admin_message">Pesan Resmi Admin</option>
                            <option value="internal_note">Catatan Internal Admin (tidak dikirim ke pengguna)</option>
                          </select>
                        </div>
                        {commKind === 'admin_request' && (
                          <div className="adm-field" style={{ flex: '0 1 160px' }}>
                            <label>Batas respons (jam)</label>
                            <input className="adm-input" type="number" min={1} max={168} value={commDeadline} onChange={e => setCommDeadline(e.target.value)} />
                          </div>
                        )}
                      </div>
                      <div className="adm-field">
                        <label>{commKind === 'internal_note' ? 'Catatan pemeriksaan internal' : 'Pertanyaan / pesan untuk pihak terpilih'}</label>
                        <textarea
                          className="adm-input"
                          rows={3}
                          value={commText}
                          onChange={e => setCommText(e.target.value)}
                          placeholder={commKind === 'admin_request' ? 'Contoh: Mohon jelaskan isi spesifik di dalam barang atau lampirkan bukti pendukung kepemilikan.' : 'Tulis pesan…'}
                          required
                        />
                      </div>
                      <div className="adm-row" style={{ justifyContent: 'flex-end' }}>
                        <button className="adm-btn is-primary is-sm" disabled={busy || !commText.trim() || !selectedPartyId}>
                          <Send size={13} /> {commKind === 'internal_note' ? 'Simpan Catatan Internal' : commKind === 'admin_request' ? 'Kirim Permintaan Keterangan' : 'Kirim Pesan Resmi'}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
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
                        border: `1.5px solid ${outcome === opt.id ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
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
                            border: `1.5px solid ${isPicked ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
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
                  <div className="adm-panel" style={{ borderColor: 'var(--adm-accent)' }}>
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
        </section>
      )}
    </>
  )
}
