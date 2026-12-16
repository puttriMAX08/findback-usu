// Halaman Detail Laporan: informasi barang, tracker progres, rekomendasi kecocokan, aksi klaim/penitipan, & riwayat
import { useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { MapPin, Calendar, Lock, Sparkles, X, RotateCcw } from 'lucide-react'
import { ItemArt } from '../components/ItemCard'
import ReportActions from '../components/ReportActions'
import {
  ActivityTimeline,
  CustodySummary,
  NextActionPanel,
  ProgressStepper,
  TrackingBadge,
  TransactionHoldBanner,
} from '../components/TrackingWidgets'

// Form internal petugas untuk memperbarui lokasi penyimpanan barang di inventaris
function StorageLocationForm({ id, locations, act }) {
  const [selection, setSelection] = useState('')
  const [saving, setSaving] = useState(false)
  const other = selection === 'lain'

  async function save(event) {
    event.preventDefault()
    if (saving) return
    const fields = new FormData(event.currentTarget)
    const location = other ? fields.get('customLocation').trim() : selection
    if (!location) return

    setSaving(true)
    try {
      if (await act(id, 'storage', { location })) setSelection('')
    } finally {
      setSaving(false)
    }
  }

  return <form className="compact-action" onSubmit={save}>
    <div className="storage-location">
      <select aria-label="Lokasi penyimpanan baru" required value={selection} disabled={saving} onChange={event => setSelection(event.target.value)}>
        <option value="" disabled>Pilih lokasi penyimpanan</option>
        {locations.map(location => <option key={location}>{location}</option>)}
        <option value="lain">Lokasi lain</option>
      </select>
      {other && <input name="customLocation" aria-label="Nama lokasi penyimpanan" placeholder="Masukkan nama lokasi" required maxLength={160} pattern=".*\S.*" disabled={saving} />}
    </div>
    <button className="btn alt sm" disabled={saving}>Simpan lokasi</button>
  </form>
}

export default function Detail({ items, matches = [], dismissedMatches = [], dismissMatch, restoreMatch, role, act, staffOptions, catalog }) {
  const { id } = useParams(), [searchParams] = useSearchParams(), it = items.find(i => i.id == id)
  const { state } = useLocation()
  const dariHilang = searchParams.get('dariHilang')
  const [confirmFound, setConfirmFound] = useState(false)
  const [busyFound, setBusyFound] = useState(false)
  const [busyMatch, setBusyMatch] = useState('')
  if (!it) return <p>Barang tidak ditemukan.</p>

  const trk = it.tracking
  const reportStatus = trk?.reportStatus || { label: it.status, tone: 'info' }
  const resolution = it.resolution || trk?.resolution
  const caps = it.capabilities || {}
  const isSelfFound = it.type === 'hilang' && resolution?.method === 'self_found'
  const myMatches = it.type === 'hilang' && it.owner === 'saya' && !it.returned && !it.cancelled
    ? matches.filter(m => m.lost === it.id)
    : []
  const myDismissed = it.type === 'hilang' && it.owner === 'saya' && !it.returned && !it.cancelled
    ? dismissedMatches.filter(m => m.lost === it.id)
    : []

  async function markFoundElsewhere() {
    setBusyFound(true)
    try { if (await act(id, 'found-elsewhere')) setConfirmFound(false) }
    finally { setBusyFound(false) }
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      <header className="trk-detail-head">
        <div>
          <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <h1>{it.name}</h1>
            <TrackingBadge tone={reportStatus.tone}>{reportStatus.label}</TrackingBadge>
            {trk?.visibility?.code === 'hidden' && <TrackingBadge tone="warning">Disembunyikan</TrackingBadge>}
          </div>
          <div className="row" style={{ gap: 12, marginTop: 4 }}>
            <span className="meta"><MapPin size={14} /> {it.loc}</span>
            <span className="meta"><Calendar size={14} /> {it.dateLabel || it.date}</span>
          </div>
        </div>
      </header>

      <TransactionHoldBanner item={it} />

      {trk?.progress && (
        <ProgressStepper
          title={it.type === 'hilang' ? 'Progress Pencarian' : 'Progress Pengembalian'}
          steps={trk.progress.steps}
          caption={trk.progress.caption}
        />
      )}

      <div className="two">
        <div className="stack" style={{ gap: 14 }}>
          <div className="box">
            <ItemArt item={it} />
            <p style={{ marginTop: 12 }}>
              <strong>{it.cat}</strong> · {it.color}<br />
              {it.desc}
            </p>
            {it.type === 'temuan' && (
              <p className="note"><Lock size={14} /> Ciri khusus dan percakapan klaim bersifat pribadi.</p>
            )}
          </div>

          <ActivityTimeline entries={trk?.timeline || []} />
        </div>

        <div className="stack" style={{ gap: 14 }}>
          {isSelfFound ? (
            <div className="box" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0 }}>Ringkasan Penyelesaian</h2>
                <TrackingBadge tone="success">Berhasil ditemukan</TrackingBadge>
              </div>
              <div style={{ display: 'grid', gap: 8, padding: '12px 14px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--surface-alt)' }}>
                <div>
                  <small className="meta">Metode penyelesaian</small>
                  <div><strong>{resolution.label || 'Ditemukan secara mandiri'}</strong></div>
                </div>
                {resolution.resolvedAt && (
                  <div>
                    <small className="meta">Waktu penyelesaian</small>
                    <div><strong>{resolution.resolvedAt}</strong></div>
                  </div>
                )}
              </div>
              <p className="note" style={{ margin: 0 }}>
                Laporan kehilangan ini sudah tidak aktif dan tersimpan di arsip. Tidak ada proses klaim, verifikasi, atau serah terima melalui FindBack.
              </p>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                {it.owner === 'saya' && <Link className="btn" to="/profil">Kembali ke Laporan Saya</Link>}
                <Link className="btn alt" to="/">Lihat Daftar Laporan</Link>
              </div>
            </div>
          ) : (
            <div className="box" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <NextActionPanel nextAction={trk?.nextAction}>
                {caps.canPerformHandover && <Link className="btn" to={'/serah-terima/' + id}>Lanjut ke serah terima</Link>}
                {caps.canSubmitClaim && <Link className="btn" to={dariHilang ? '/klaim/' + id + '?hilang=' + encodeURIComponent(dariHilang) : '/klaim/' + id}>Ajukan klaim</Link>}
                {!role && it.type === 'temuan' && !it.returned && !it.cancelled && !it.claimsRestricted && !it.handoverHeld && <Link className="btn" to={'/masuk?next=' + encodeURIComponent('/klaim/' + id)}>Masuk untuk klaim</Link>}
                {caps.canReportFoundForLost && <Link className="btn alt" to={'/lapor/temuan?hilang=' + id}>Saya menemukan barang ini</Link>}
                {!role && it.type === 'hilang' && !it.inArchive && <Link className="btn alt" to={'/masuk?next=' + encodeURIComponent('/lapor/temuan?hilang=' + id)}>Masuk jika menemukan barang ini</Link>}
                {caps.canContactReporter && <Link className="btn alt" to={'/chat?akun=' + encodeURIComponent(it.contactPeer.id) + '&barang=' + id}>{{ pelapor: 'Hubungi Pelapor', petugas: 'Hubungi Petugas', penemu: 'Hubungi Penemu' }[it.contactPeer.relationship]} ({it.contactPeer.name})</Link>}
                {caps.canReceiveDeposit && <Link className="btn" to="/petugas">Konfirmasi titipan</Link>}
              </NextActionPanel>

              {trk?.custody && <CustodySummary custody={trk.custody} storage={it.storage} />}

              {role === 'staff' && it.holds && !it.inArchive && <StorageLocationForm key={it.id} id={it.id} locations={catalog.storageLocations} act={act} />}

              {it.deposit && <div><p style={{ margin: '0 0 6px' }}>Tunjukkan kode penitipan ini saat menyerahkan barang.</p><div className="code">{it.deposit}</div></div>}
              {it.depositExpired && <p className="note">Kode penitipan kedaluwarsa. Batalkan permintaan untuk membuat kode baru.</p>}
              {!it.depositExpired && it.depositLocked && <p className="note">Kode penitipan terkunci. Batalkan permintaan untuk membuat kode baru.</p>}
              {it.secret && <details><summary>Ciri khusus untuk verifikasi</summary><p>{it.secret}</p></details>}

              {caps.canMarkStillLost && (
                confirmFound ? <div className="confirm-box">
                  <p className="note">Tandai <b>{it.name}</b> sudah ditemukan secara mandiri? Laporan akan ditutup dan dipindahkan ke arsip.</p>
                  <div className="row"><button className="btn" type="button" disabled={busyFound} onClick={markFoundElsewhere}>Ya, sudah ditemukan</button><button className="btn alt" type="button" disabled={busyFound} onClick={() => setConfirmFound(false)}>Batal</button></div>
                </div> : <div className="confirm-box">
                  <div className="row">
                    <button className="btn alt" type="button" onClick={() => act(id, 'still-lost')}>{it.inactive ? 'Aktifkan kembali' : 'Masih dicari'}</button>
                    {caps.canCloseAsSelfFound && <button className="btn" type="button" onClick={() => setConfirmFound(true)}>Barang sudah saya temukan</button>}
                  </div>
                  {it.inactive && <small className="meta">Laporan ini tidak aktif. Klik Aktifkan kembali agar tampil di daftar utama.</small>}
                </div>
              )}

            {it.type === 'temuan' && !it.returned && it.potentialLostCount > 0 && (
              <div className="note action-note">
                <b><Sparkles size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />Potensi kecocokan terdeteksi</b>
                <p style={{ margin: '4px 0 0' }}>
                  Terdapat <b>{it.potentialLostCount}</b> laporan kehilangan dengan kemiripan informasi terhadap barang ini. Rekomendasi telah dikirimkan secara privat kepada pelapor terkait.
                </p>
              </div>
            )}

            {(myMatches.length > 0 || myDismissed.length > 0) && (
              <div className="note action-note" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div>
                  <b><Sparkles size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />Barang yang Mungkin Cocok ({myMatches.length})</b>
                  <p className="meta" style={{ margin: '4px 0 0' }}>
                    Berdasarkan kemiripan informasi laporan, bukan bukti kepemilikan. Ajukan klaim untuk verifikasi resmi.
                  </p>
                </div>
                {myMatches.length === 0 ? (
                  <p className="meta" style={{ margin: 0 }}>Semua rekomendasi saat ini telah diabaikan.</p>
                ) : (
                  <div className="stack" style={{ gap: 8 }}>
                    {myMatches.map(m => {
                      const foundItem = items.find(x => x.id === m.found)
                      if (!foundItem) return null
                      const k = `${m.lost}:${m.found}`
                      return (
                        <div key={k} style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, borderRadius: 8, border: '1px solid var(--line)', background: 'var(--bg)' }}>
                          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                              {foundItem.photo && <img className="claim-thumb-sm" src={foundItem.photo} alt={foundItem.name} />}
                              <div>
                                <b>{foundItem.name}</b>
                                <div className="meta">{foundItem.loc} · {foundItem.dateLabel || foundItem.date}</div>
                              </div>
                            </div>
                            <TrackingBadge tone={m.score >= 80 ? 'success' : 'info'}>
                              {m.tier || (m.score >= 80 ? 'Kemiripan tinggi' : 'Berpotensi cocok')} ({m.score}%)
                            </TrackingBadge>
                          </div>
                          {m.reasons?.length > 0 && (
                            <div className="meta">Alasan kemiripan: {m.reasons.join(' · ')}</div>
                          )}
                          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                            <Link className="btn alt sm" to={`/barang/${m.found}?dariHilang=${it.id}`}>Lihat Barang</Link>
                            {foundItem.canClaim && (
                              <Link className="btn sm" to={`/klaim/${m.found}?hilang=${it.id}`}>Ajukan Klaim</Link>
                            )}
                            {dismissMatch && (
                              <button
                                type="button"
                                className="btn alt sm"
                                disabled={busyMatch === k}
                                onClick={async () => {
                                  setBusyMatch(k)
                                  try { await dismissMatch(it.id, m.found) } finally { setBusyMatch('') }
                                }}
                              >
                                <X size={13} /> Tidak Cocok
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
                {myDismissed.length > 0 && restoreMatch && (
                  <details>
                    <summary className="meta" style={{ cursor: 'pointer' }}>Rekomendasi yang diabaikan ({myDismissed.length})</summary>
                    <div className="stack" style={{ gap: 6, marginTop: 6 }}>
                      {myDismissed.map(m => {
                        const foundItem = items.find(x => x.id === m.found)
                        if (!foundItem) return null
                        const k = `r:${m.lost}:${m.found}`
                        return (
                          <div key={k} className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                            <span className="meta">{foundItem.name} ({m.score}%)</span>
                            <button
                              type="button"
                              className="btn alt sm"
                              disabled={busyMatch === k}
                              onClick={async () => {
                                setBusyMatch(k)
                                try { await restoreMatch(it.id, m.found) } finally { setBusyMatch('') }
                              }}
                            >
                              <RotateCcw size={12} /> Pulihkan
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </details>
                )}
              </div>
            )}

            {it.related.length > 0 && <div className="note action-note"><b>Ada {it.related.length} laporan temuan terhubung dengan barang ini</b><div className="related-links">{it.related.map(f => {
              const foundItem = items.find(x => x.id === f.id)
              return <Link key={f.id} className="related-item-link" to={'/barang/' + f.id}>{foundItem?.photo && <img className="claim-thumb-sm" src={foundItem.photo} alt={f.name} />}<span>Periksa temuan: {f.name}</span></Link>
            })}</div></div>}
            {it.linkedLost && <p style={{ margin: 0 }}><Link state={state} to={'/barang/' + it.linkedLost}>Lihat laporan kehilangan terkait</Link></p>}
            {caps.canRequestDeposit && <form className="row" onSubmit={e => { e.preventDefault(); act(id, 'deposit', { to: new FormData(e.currentTarget).get('to') }) }}><select aria-label="Tujuan penitipan" name="to">{staffOptions.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select><button className="btn alt">Titipkan ke petugas</button></form>}
            {caps.canCancelDeposit && <button className="btn alt" onClick={() => act(id, 'cancel-deposit')}>Batalkan penitipan</button>}
            {it.hiddenFromPublic && it.hiddenReason && <p className="note"><strong>Pesan admin</strong> {it.hiddenReason}</p>}
            <ReportActions item={it} act={act} />
          </div>
          )}

          {it.claims.length > 0 && <div className="box"><h2>Klaim barang</h2>{it.arbitration && <p className="note">Admin meninjau bukti dan keberatan sebelum serah terima.</p>}
            <div className="claim-list">{it.claims.map((c, k) => <article key={c.id} className="claim-summary">
              <div className="claim-summary-body">
                <div className="claim-summary-head">
                  <Link state={state} className="btn sm" to={'/klaim/' + id + '/chat?klaim=' + c.id}>{c.mine ? 'Klaim saya' : (c.claimantName ? `Klaim · ${c.claimantName}` : 'Berkas klaim ' + (k + 1))}</Link>
                  <TrackingBadge tone={c.claimStatus?.tone || 'info'}>{c.claimStatus?.label || c.state}</TrackingBadge>
                  {c.unread > 0 && <span className="nav-badge chat-badge">{c.unread} baru</span>}
                </div>
                {c.evidence && <p className="snippet">{c.evidence}</p>}
              </div>
              {c.attachment && <img className="claim-thumb" src={c.attachment} alt="Foto bukti klaim" />}
            </article>)}</div></div>}

          {(caps.canSubmitReturnComplaint || it.complaints.length > 0) && <section className="box"><h2>Pengaduan pengembalian</h2>
            {caps.canSubmitReturnComplaint && <form onSubmit={async e => { e.preventDefault(); await act(id, 'complain', { text: new FormData(e.currentTarget).get('text') }) }}><label>Alasan dan bukti pendukung<textarea name="text" required maxLength={1000} placeholder="Jelaskan mengapa pengembalian ini perlu diperiksa." /></label><button className="btn alt">Kirim pengaduan ke admin</button></form>}
            {it.complaints.map(c => <article key={c.id}><p>{c.text}</p><p className="note">{c.result || 'Menunggu pemeriksaan admin.'}</p>{role === 'admin' && !c.result && <form onSubmit={e => { e.preventDefault(); act(id, 'resolve-complaint', { id: c.id, reason: new FormData(e.currentTarget).get('reason') }) }}><label>Hasil pemeriksaan dan tindak lanjut<textarea required name="reason" maxLength={1000} /></label><button className="btn">Catat penyelesaian</button></form>}</article>)}</section>}
        </div>
      </div>
    </div>
  )
}
