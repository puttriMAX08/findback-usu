import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle, ArrowRight, Building2, CheckCircle2, ClipboardCheck,
  KeyRound, PackageCheck, Plus, Scale, Search, ShieldCheck, Wrench,
} from 'lucide-react'
import { CatIcon, Need } from '../components/Layout'
import { TrackingBadge } from '../components/TrackingWidgets'
import Pagination, { usePagination } from '../components/Pagination'

function Thumb({ item }) {
  return (
    <span className="msg-thumb" aria-hidden="true">
      {item?.photo ? <img src={item.photo} alt="" /> : <CatIcon cat={item?.cat} size={20} />}
    </span>
  )
}

export default function StaffWorkspace({ role, user, items = [], catalog, act }) {
  const [tab, setTab] = useState('overview') // overview | deposits | inventory | claims | pickup
  const [query, setQuery] = useState('')
  const [invFilter, setInvFilter] = useState('held') // held | physical | returned
  const [checkTargetId, setCheckTargetId] = useState(null)
  const [checkOutcome, setCheckOutcome] = useState('available')
  const [checkNote, setCheckNote] = useState('')
  const [storageTargetId, setStorageTargetId] = useState(null)
  const [storageLoc, setStorageLoc] = useState('')
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)

  const pendingDeposits = items.filter(i => i.receive && !i.returned && !i.cancelled)
  const heldActive = items.filter(i => i.holds && !i.returned && !i.cancelled)
  const returnedByUnit = items.filter(i => i.holds && i.returned)
  const physicalNeeded = heldActive.filter(i => i.physicalCheckRequired)
  const heldTransactions = heldActive.filter(i => i.handoverHeld)

  const claimCases = heldActive.flatMap(item =>
    (item.claims || [])
      .filter(c => c.state === 'Menunggu' && !c.mine)
      .map((claim, idx) => ({ item, claim, idx })),
  )
  const staffActionClaims = claimCases.filter(({ item }) => !item.arbitration)
  const mediationClaims = claimCases.filter(({ item }) => item.arbitration)

  const pickupItems = heldActive.filter(i => (i.claims || []).some(c => c.state === 'Disetujui'))

  // Attention list (only non-zero)
  const attention = [
    { id: 'dep', title: 'Permintaan penitipan menunggu penerimaan', count: pendingDeposits.length, tone: 'warning', target: 'deposits' },
    { id: 'clm', title: 'Klaim baru perlu verifikasi petugas', count: staffActionClaims.length, tone: 'info', target: 'claims' },
    { id: 'pck', title: 'Barang siap diambil / menunggu serah terima', count: pickupItems.length, tone: 'success', target: 'pickup' },
    { id: 'phy', title: 'Barang perlu pemeriksaan fisik', count: physicalNeeded.length, tone: 'warning', target: 'inventory', hint: 'physical' },
    { id: 'hld', title: 'Transaksi ditahan / dalam mediasi Admin', count: heldTransactions.length + mediationClaims.length, tone: 'danger', target: 'claims' },
  ].filter(a => a.count > 0)

  // Recent service activity from held items
  const recentActivity = heldActive
    .flatMap(item => (item.tracking?.timeline || []).slice(0, 2).map(ev => ({ ...ev, itemName: item.name, itemId: item.id })))
    .slice(0, 6)

  const invList = (invFilter === 'returned' ? returnedByUnit : invFilter === 'physical' ? physicalNeeded : heldActive)
    .filter(i => {
      if (!query.trim()) return true
      const q = query.trim().toLowerCase()
      return `${i.name} ${i.id} ${i.cat} ${i.loc} ${i.storage || ''}`.toLowerCase().includes(q)
    })

  const filteredDeposits = pendingDeposits.filter(i => {
    if (!query.trim()) return true
    const q = query.trim().toLowerCase()
    return `${i.name} ${i.id} ${i.loc} ${i.cat}`.toLowerCase().includes(q)
  })

  const depositsPaging = usePagination(filteredDeposits, 6, `${tab}|${query}`)
  const invPaging = usePagination(invList, 8, `${tab}|${invFilter}|${query}`)
  const claimsPaging = usePagination(claimCases, 8, tab)
  const pickupPaging = usePagination(pickupItems, 8, tab)

  async function handleReceive(event, item) {
    event.preventDefault()
    if (busy) return
    const fd = new FormData(event.currentTarget)
    const code = String(fd.get('code') || '').trim()
    const storage = String(fd.get('storage') || '').trim()
    const conditionNote = String(fd.get('conditionNote') || '').trim()
    setFeedback('')
    setBusy(true)
    try {
      const ok = await act(item.id, 'receive', { code, storage: storage || undefined, conditionNote: conditionNote || undefined })
      if (ok) setFeedback(`Titipan "${item.name}" berhasil diterima ke inventaris layanan.`)
    } finally { setBusy(false) }
  }

  async function handleRejectDeposit(item) {
    const reason = window.prompt(`Alasan penolakan penitipan "${item.name}" (wajib):`)
    if (!reason || !reason.trim() || busy) return
    setFeedback('')
    setBusy(true)
    try {
      const ok = await act(item.id, 'reject-deposit', { reason: reason.trim() })
      if (ok) setFeedback(`Penitipan "${item.name}" ditolak. Tanggung jawab tetap pada penemu.`)
    } finally { setBusy(false) }
  }

  async function handlePhysicalCheck(event, item) {
    event.preventDefault()
    if (busy) return
    setFeedback('')
    setBusy(true)
    try {
      const ok = await act(item.id, 'staff-physical-check', { outcome: checkOutcome, note: checkNote.trim() || undefined })
      if (ok) {
        setCheckTargetId(null)
        setCheckNote('')
        setFeedback('Pemeriksaan fisik berhasil dicatat')
      }
    } finally { setBusy(false) }
  }

  async function handleStorageUpdate(event, item) {
    event.preventDefault()
    if (!storageLoc.trim() || busy) return
    setFeedback('')
    setBusy(true)
    try {
      const ok = await act(item.id, 'storage', { location: storageLoc.trim() })
      if (ok) {
        setStorageTargetId(null)
        setStorageLoc('')
        setFeedback(`Lokasi penyimpanan "${item.name}" diperbarui.`)
      }
    } finally { setBusy(false) }
  }

  const tabs = [
    ['overview', 'Ringkasan', 0],
    ['deposits', 'Penitipan', pendingDeposits.length],
    ['inventory', 'Inventaris', heldActive.length],
    ['claims', 'Klaim Masuk', staffActionClaims.length],
    ['pickup', 'Pengambilan', pickupItems.length],
  ]

  return (
    <Need role={role} roles={['staff']}>
      <div className="stf-shell">
        <header className="stf-head">
          <div>
            <h1>Layanan Petugas</h1>
            <p>{user?.name} · Operasional penitipan, inventaris, verifikasi klaim, dan serah terima fakultas.</p>
          </div>
          <Link className="btn" to="/lapor/temuan"><Plus size={16} /> Catat Barang Temuan</Link>
        </header>

        {feedback && (
          <div className="adm-banner is-success" role="status">
            <span>{feedback}</span>
            <button type="button" className="msg-action-btn" onClick={() => setFeedback('')}>Tutup</button>
          </div>
        )}

        <nav className="stf-tabs" aria-label="Menu layanan petugas">
          {tabs.map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              className={`stf-tab${tab === id ? ' is-active' : ''}`}
              onClick={() => { setTab(id); setQuery('') }}
            >
              {label}
              {count > 0 && <span className="stf-tab-count">{count}</span>}
            </button>
          ))}
        </nav>

        {/* 1. RINGKASAN */}
        {tab === 'overview' && (
          <div className="stack" style={{ gap: 16 }}>
            <section className="stf-kpi-grid" aria-label="Statistik operasional petugas">
              <button type="button" className="stf-kpi" onClick={() => setTab('inventory')}>
                <span>Dalam penyimpanan</span>
                <strong>{heldActive.length}</strong>
                <small>Inventaris aktif unit</small>
              </button>
              <button type="button" className="stf-kpi" onClick={() => setTab('deposits')}>
                <span>Menunggu penitipan</span>
                <strong>{pendingDeposits.length}</strong>
                <small>Perlu konfirmasi kode</small>
              </button>
              <button type="button" className="stf-kpi" onClick={() => setTab('claims')}>
                <span>Klaim perlu diperiksa</span>
                <strong>{staffActionClaims.length}</strong>
                <small>Menunggu verifikasi</small>
              </button>
              <button type="button" className="stf-kpi" onClick={() => setTab('pickup')}>
                <span>Siap diambil</span>
                <strong>{pickupItems.length}</strong>
                <small>Menunggu serah terima</small>
              </button>
            </section>

            <section className="ntf-card">
              <div className="ntf-section-label"><span>Tindakan Cepat</span></div>
              <div className="stf-quick-actions">
                <button type="button" className="msg-action-btn is-primary" onClick={() => setTab('deposits')}>
                  <PackageCheck size={15} /> Terima Penitipan
                </button>
                <Link className="msg-action-btn" to="/lapor/temuan">
                  <Plus size={15} /> Catat Barang Temuan
                </Link>
                <button type="button" className="msg-action-btn" onClick={() => setTab('pickup')}>
                  <KeyRound size={15} /> Verifikasi Kode Pengambilan
                </button>
              </div>
            </section>

            <section className="ntf-card">
              <div className="ntf-section-label is-action">
                <span>Membutuhkan Perhatian</span>
                <span>{attention.reduce((s, a) => s + a.count, 0)} pekerjaan</span>
              </div>
              {attention.length > 0 ? attention.map(a => (
                <div key={a.id} className="ntf-row">
                  <div className="ntf-row-body">
                    <div className="ntf-row-top">
                      <span className="ntf-row-title">{a.title}</span>
                      <TrackingBadge tone={a.tone}>{a.count}</TrackingBadge>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="msg-action-btn ntf-cta"
                    onClick={() => {
                      if (a.hint) setInvFilter(a.hint)
                      setTab(a.target)
                    }}
                  >
                    Tinjau <ArrowRight size={13} />
                  </button>
                </div>
              )) : (
                <div className="msg-empty">
                  <CheckCircle2 size={24} />
                  <h3>Tidak ada pekerjaan mendesak</h3>
                  <p>Seluruh penitipan, klaim masuk, dan serah terima unit layanan dalam kondisi terkendali.</p>
                </div>
              )}
            </section>

            {recentActivity.length > 0 && (
              <section className="ntf-card">
                <div className="ntf-section-label"><span>Aktivitas Terbaru Layanan</span></div>
                {recentActivity.map((ev, idx) => (
                  <div key={`${ev.itemId}-${idx}`} className="ntf-row">
                    <div className="ntf-row-body">
                      <span className="ntf-row-title">{ev.itemName}</span>
                      <p className="ntf-row-desc">{ev.title}</p>
                      <span className="ntf-row-time">{ev.time}</span>
                    </div>
                    <Link className="msg-action-btn ntf-cta" to={`/barang/${ev.itemId}`}>Detail</Link>
                  </div>
                ))}
              </section>
            )}
          </div>
        )}

        {/* 2. PENITIPAN */}
        {tab === 'deposits' && (
          <section className="ntf-card">
            <div className="stf-filter-bar">
              <div className="msg-search-wrap" style={{ flex: 1 }}>
                <Search size={14} aria-hidden="true" />
                <input
                  className="msg-search-input"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Cari nama barang atau lokasi temuan…"
                />
              </div>
            </div>
            {filteredDeposits.length > 0 ? (
              <>
                {depositsPaging.pagedItems.map(item => (
                  <article key={item.id} className="stf-item-card">
                    <div className="stf-item-top">
                      <Thumb item={item} />
                      <div className="ntf-row-body">
                        <div className="ntf-row-top">
                          <Link to={`/barang/${item.id}`} className="ntf-row-title" style={{ textDecoration: 'none' }}>{item.name}</Link>
                          <TrackingBadge tone="warning">Menunggu penerimaan</TrackingBadge>
                        </div>
                        <p className="ntf-row-desc">#{item.id} · {item.cat} · {item.loc} · {item.dateLabel || item.date}</p>
                      </div>
                    </div>
                    <form className="stf-receive-form" onSubmit={e => handleReceive(e, item)}>
                      {item.depositExpired && <p className="note">Kode penitipan kedaluwarsa. Penemu perlu membuat permintaan baru.</p>}
                      {!item.depositExpired && item.depositLocked && <p className="note">Kode penitipan terkunci. Penemu perlu membuat permintaan baru.</p>}
                      <input
                        name="code"
                        className="msg-compose-input"
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        placeholder="Kode penitipan 6 digit"
                        aria-label={`Kode penitipan ${item.name}`}
                        required
                      />
                      <select name="storage" className="msg-compose-input" aria-label="Lokasi penyimpanan internal">
                        <option value="">Lokasi simpan default unit</option>
                        {(catalog?.storageLocations || []).map(loc => <option key={loc} value={loc}>{loc}</option>)}
                      </select>
                      <input
                        name="conditionNote"
                        className="msg-compose-input"
                        maxLength={200}
                        placeholder="Kondisi fisik awal (opsional)"
                      />
                      <div className="row" style={{ gap: 6 }}>
                        <button className="msg-action-btn is-primary" disabled={busy || item.depositExpired || item.depositLocked}>Terima Titipan</button>
                        <button type="button" className="msg-action-btn" disabled={busy} onClick={() => handleRejectDeposit(item)}>Tolak</button>
                      </div>
                    </form>
                  </article>
                ))}
                <div style={{ padding: '0 14px 12px' }}>
                  <Pagination page={depositsPaging.page} totalPages={depositsPaging.totalPages} totalItems={depositsPaging.totalItems} pageSize={depositsPaging.pageSize} onPage={depositsPaging.setPage} label="permintaan penitipan" />
                </div>
              </>
            ) : (
              <div className="msg-empty">
                <PackageCheck size={26} />
                <h3>Tidak ada permintaan penitipan menunggu</h3>
                <p>Permintaan penitipan dari penemu akan tampil di sini untuk dikonfirmasi dengan kode 6 digit.</p>
              </div>
            )}
          </section>
        )}

        {/* 3. INVENTARIS */}
        {tab === 'inventory' && (
          <section className="ntf-card">
            <div className="stf-filter-bar">
              <div className="msg-search-wrap" style={{ flex: 1 }}>
                <Search size={14} aria-hidden="true" />
                <input
                  className="msg-search-input"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Cari nama barang, ID, kategori, atau lokasi rak…"
                />
              </div>
              <div className="msg-filters">
                {[
                  ['held', `Disimpan (${heldActive.length})`],
                  ['physical', `Cek Fisik (${physicalNeeded.length})`],
                  ['returned', `Diserahkan (${returnedByUnit.length})`],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`msg-filter-btn${invFilter === id ? ' is-active' : ''}`}
                    onClick={() => setInvFilter(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {invList.length > 0 ? (
              <>
                {invPaging.pagedItems.map(item => {
                  const rs = item.tracking?.reportStatus || { label: item.status, tone: 'info' }
                  return (
                    <article key={item.id} className="stf-item-card">
                      <div className="stf-item-top">
                        <Thumb item={item} />
                        <div className="ntf-row-body">
                          <div className="ntf-row-top">
                            <Link to={`/barang/${item.id}`} className="ntf-row-title" style={{ textDecoration: 'none' }}>{item.name}</Link>
                            <TrackingBadge tone={rs.tone}>{rs.label}</TrackingBadge>
                            {item.physicalCheckRequired && <TrackingBadge tone="warning">Perlu cek fisik</TrackingBadge>}
                            {item.handoverHeld && <TrackingBadge tone="danger">Ditahan</TrackingBadge>}
                          </div>
                          <p className="ntf-row-desc">
                            #{item.id} · {item.cat} · Simpan: <strong>{item.storage || 'Pos layanan fakultas'}</strong>
                          </p>
                          {item.physicalCheckNote && <span className="ntf-row-time">Catatan fisik: {item.physicalCheckNote}</span>}
                        </div>
                        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                          <Link className="msg-action-btn" to={`/barang/${item.id}`}>Detail</Link>
                          {!item.returned && (
                            <>
                              <button
                                type="button"
                                className="msg-action-btn"
                                onClick={() => { setStorageTargetId(storageTargetId === item.id ? null : item.id); setStorageLoc(item.storage || '') }}
                              >
                                <Building2 size={13} /> Lokasi
                              </button>
                              <button
                                type="button"
                                className="msg-action-btn"
                                onClick={() => { setCheckTargetId(checkTargetId === item.id ? null : item.id); setCheckOutcome('available'); setCheckNote('') }}
                              >
                                <ClipboardCheck size={13} /> Cek Fisik / Insiden
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {storageTargetId === item.id && (
                        <form className="stf-inline-box" onSubmit={e => handleStorageUpdate(e, item)}>
                          <input
                            className="msg-compose-input"
                            value={storageLoc}
                            onChange={e => setStorageLoc(e.target.value)}
                            placeholder="Lokasi penyimpanan internal baru (mis. Lemari A2 Pos Satpam)"
                            maxLength={160}
                            required
                          />
                          <button className="msg-action-btn is-primary" disabled={busy}>Simpan Lokasi</button>
                        </form>
                      )}

                      {checkTargetId === item.id && (
                        <form className="stf-inline-box" onSubmit={e => handlePhysicalCheck(e, item)}>
                          <select
                            className="msg-compose-input"
                            value={checkOutcome}
                            onChange={e => setCheckOutcome(e.target.value)}
                            aria-label="Hasil pemeriksaan fisik"
                          >
                            <option value="available">Barang masih tersedia &amp; kondisi baik</option>
                            <option value="condition_changed">Kondisi fisik berubah (masih tersedia)</option>
                            <option value="damaged">Insiden: Barang rusak (tahan &amp; lapor Admin)</option>
                            <option value="missing">Insiden: Barang tidak ditemukan (tahan &amp; lapor Admin)</option>
                          </select>
                          <input
                            className="msg-compose-input"
                            value={checkNote}
                            onChange={e => setCheckNote(e.target.value)}
                            placeholder={checkOutcome === 'damaged' || checkOutcome === 'missing' ? 'Kronologi insiden (wajib)' : 'Catatan pemeriksaan (opsional)'}
                            maxLength={500}
                            required={checkOutcome === 'damaged' || checkOutcome === 'missing'}
                          />
                          <button className="msg-action-btn is-primary" disabled={busy}>Catat Pemeriksaan</button>
                        </form>
                      )}
                    </article>
                  )
                })}
                <div style={{ padding: '0 14px 12px' }}>
                  <Pagination page={invPaging.page} totalPages={invPaging.totalPages} totalItems={invPaging.totalItems} pageSize={invPaging.pageSize} onPage={invPaging.setPage} label="barang" />
                </div>
              </>
            ) : (
              <div className="msg-empty">
                <Wrench size={24} />
                <h3>Tidak ada barang pada daftar ini</h3>
                <p>Barang yang diterima melalui penitipan atau dicatat langsung oleh petugas akan tampil di inventaris.</p>
              </div>
            )}
          </section>
        )}

        {/* 4. KLAIM MASUK */}
        {tab === 'claims' && (
          <section className="ntf-card">
            <div className="ntf-section-label">
              <span>Klaim Masuk pada Inventaris Unit</span>
              <span>{claimCases.length} klaim aktif</span>
            </div>
            {claimCases.length > 0 ? (
              <>
                {claimsPaging.pagedItems.map(({ item, claim, idx }) => (
                  <article key={claim.id} className="ntf-row">
                    <Thumb item={item} />
                    <div className="ntf-row-body">
                      <div className="ntf-row-top">
                        <span className="ntf-row-title">{item.name} · Berkas #{idx + 1}</span>
                        <TrackingBadge tone={claim.claimStatus?.tone || 'info'}>
                          {claim.claimStatus?.label || claim.state}
                        </TrackingBadge>
                        {item.arbitration && <TrackingBadge tone="warning"><Scale size={11} /> Mediasi Admin</TrackingBadge>}
                      </div>
                      <p className="ntf-row-desc">
                        {item.arbitration
                          ? 'Persaingan klaim sedang dimediasi Admin. Petugas dapat membantu informasi fisik tanpa memutus sepihak.'
                          : 'Klaim tunggal menunggu pemeriksaan bukti kepemilikan oleh petugas.'}
                      </p>
                    </div>
                    <Link className="msg-action-btn is-primary ntf-cta" to={`/klaim/${item.id}/chat?klaim=${claim.id}`}>
                      <ShieldCheck size={14} /> Periksa Berkas
                    </Link>
                  </article>
                ))}
                <div style={{ padding: '0 14px 12px' }}>
                  <Pagination page={claimsPaging.page} totalPages={claimsPaging.totalPages} totalItems={claimsPaging.totalItems} pageSize={claimsPaging.pageSize} onPage={claimsPaging.setPage} label="klaim" />
                </div>
              </>
            ) : (
              <div className="msg-empty">
                <ShieldCheck size={24} />
                <h3>Belum ada klaim masuk</h3>
                <p>Pengajuan klaim kepemilikan terhadap barang inventaris akan tampil di sini.</p>
              </div>
            )}
          </section>
        )}

        {/* 5. PENGAMBILAN */}
        {tab === 'pickup' && (
          <section className="ntf-card">
            <div className="ntf-section-label">
              <span>Barang Siap Diambil &amp; Serah Terima</span>
              <span>{pickupItems.length} barang</span>
            </div>
            {pickupItems.length > 0 ? (
              <>
                {pickupPaging.pagedItems.map(item => (
                  <article key={item.id} className="ntf-row">
                    <Thumb item={item} />
                    <div className="ntf-row-body">
                      <div className="ntf-row-top">
                        <span className="ntf-row-title">{item.name}</span>
                        <TrackingBadge tone={item.handoverHeld ? 'danger' : 'success'}>
                          {item.handoverHeld ? 'Serah terima ditahan' : (item.tracking?.reportStatus?.label || 'Siap diambil')}
                        </TrackingBadge>
                      </div>
                      <p className="ntf-row-desc">
                        Lokasi simpan: <strong>{item.storage || 'Pos layanan fakultas'}</strong>
                        {item.handoverHeld && ` · ${item.handoverHoldReason}`}
                      </p>
                    </div>
                    {item.handoverHeld ? (
                      <span className="msg-kind-tag"><AlertTriangle size={12} /> Ditahan Admin</span>
                    ) : (
                      <Link className="msg-action-btn is-primary ntf-cta" to={`/serah-terima/${item.id}`}>
                        <KeyRound size={14} /> Verifikasi &amp; Serahkan
                      </Link>
                    )}
                  </article>
                ))}
                <div style={{ padding: '0 14px 12px' }}>
                  <Pagination page={pickupPaging.page} totalPages={pickupPaging.totalPages} totalItems={pickupPaging.totalItems} pageSize={pickupPaging.pageSize} onPage={pickupPaging.setPage} label="barang" />
                </div>
              </>
            ) : (
              <div className="msg-empty">
                <KeyRound size={24} />
                <h3>Belum ada barang siap diambil</h3>
                <p>Barang dengan klaim yang telah disetujui final akan muncul di sini untuk verifikasi kode 6 digit.</p>
              </div>
            )}
          </section>
        )}
      </div>
    </Need>
  )
}
