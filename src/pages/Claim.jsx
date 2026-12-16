// Halaman pengajuan klaim kepemilikan dan berkas diskusi/verifikasi klaim
import PhotoInput from '../components/PhotoInput'
import { ItemArt } from '../components/ItemCard'
import ClaimConversation from '../components/ClaimConversation'
import { ProgressStepper, TrackingBadge, TransactionHoldBanner } from '../components/TrackingWidgets'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'

// Formulir pengajuan klaim barang temuan beserta tautan laporan kehilangan (opsional)
export function Claim({ items, act }) {
  const [attachment, setAttachment] = useState()
  const { id } = useParams(), [query] = useSearchParams(), nav = useNavigate(), item = items.find(i => i.id == id)
  const myLostReports = items.filter(x => x.type === 'hilang' && x.owner === 'saya' && !x.returned && !x.cancelled && !x.inArchive)
  const requestedLost = query.get('hilang') || (item?.linkedLost ? String(item.linkedLost) : '')
  const initialLost = myLostReports.some(x => String(x.id) === requestedLost) ? requestedLost : ''
  const [linkedLostId, setLinkedLostId] = useState(initialLost)
  if (!item?.canClaim) return <p>Klaim baru tidak tersedia. <Link to={'/barang/' + id}>Lihat detail barang</Link></p>
  return <form className="box narrow" onSubmit={async e => {
    e.preventDefault(); const evidence = new FormData(e.currentTarget).get('evidence')
    const payload = { evidence, attachment }
    if (linkedLostId) payload.linkedLostId = Number(linkedLostId)
    if (await act(id, 'claim', payload)) nav('/barang/' + id)
  }}><h1>Ajukan klaim</h1>
    <ItemArt item={item}/>
    <p><b>{item.name}</b> · {item.loc}</p>
    {myLostReports.length > 0 && (
      <label>Kaitkan dengan laporan kehilangan saya (opsional)
        <select value={linkedLostId} onChange={e => setLinkedLostId(e.target.value)}>
          <option value="">Lanjutkan tanpa mengaitkan laporan kehilangan</option>
          {myLostReports.map(l => (
            <option key={l.id} value={String(l.id)}>#{l.id} — {l.name} ({l.loc})</option>
          ))}
        </select>
        <small className="meta">Jika klaim disetujui dan serah terima selesai, laporan kehilangan yang dikaitkan akan otomatis ditandai sudah ditemukan.</small>
      </label>
    )}
    <label>Bukti kepemilikan<textarea name="evidence" rows="5" maxLength={1000} required placeholder="Jelaskan isi, tanda khusus, atau detail yang hanya diketahui pemilik."/></label>
    <PhotoInput label="Foto bukti (privat, opsional)" preview={attachment} onChange={setAttachment}/><p className="note">Jika beberapa orang mengajukan klaim, admin akan membandingkan bukti masing-masing.</p><button className="btn">Kirim klaim</button></form>
}

export function Chat({ role, items, caseThreads = [], act, sendClaimMessage, grantChatAccess }) {
  const { id } = useParams(), [query] = useSearchParams(), item = items.find(i => i.id == id)
  const { state } = useLocation()
  const claim = item?.claims.find(c => c.id === query.get('klaim'))
  const [reason, setReason] = useState('')
  const [mediationText, setMediationText] = useState('')
  const [accessReason, setAccessReason] = useState('')
  const [accessCaseType, setAccessCaseType] = useState('arbitration')
  const [selectedLostId, setSelectedLostId] = useState(claim?.linkedLostId ? String(claim.linkedLostId) : '')
  const [savingLink, setSavingLink] = useState(false)
  const markedRef = useRef('')

  useEffect(() => {
    setSelectedLostId(claim?.linkedLostId ? String(claim.linkedLostId) : '')
  }, [claim?.id, claim?.linkedLostId])

  useEffect(() => {
    if (!claim || !claim.unread || claim.chatReadOnly) return
    const key = `${claim.id}:${claim.messages.length}`
    if (markedRef.current === key) return
    markedRef.current = key
    act(id, 'read-chat', { claim: claim.id })
  }, [id, claim, act])

  if (!claim) return <p>Klaim tidak tersedia untuk akun ini. <Link to={'/barang/' + id}>Kembali ke barang</Link></p>
  const closed = item.status === 'Dikembalikan'
  const isAdmin = role === 'admin'
  const myCaseThread = !isAdmin ? caseThreads.find(ct => ct.reportId === item.id) : null
  const linkedLostItem = claim.linkedLostId ? items.find(x => x.id === claim.linkedLostId) : null
  const myLostReports = items.filter(x => x.type === 'hilang' && x.owner === 'saya' && !x.returned && !x.cancelled && !x.inArchive)
  const canEditLink = !closed && claim.mine && claim.state === 'Menunggu' && !claim.pickup && (myLostReports.length > 0 || Boolean(claim.linkedLostId))

  async function saveLinkedLost(e) {
    e.preventDefault()
    setSavingLink(true)
    try {
      await act(id, 'link-lost', { claim: claim.id, linkedLostId: selectedLostId ? Number(selectedLostId) : null })
    } finally {
      setSavingLink(false)
    }
  }

  async function decide(action) {
    if (await act(id, action, { claim: claim.id, reason, version: claim.version })) setReason('')
  }
  async function sendMediation(e) {
    e.preventDefault()
    if (!mediationText.trim()) return
    if (await act(id, 'mediation-note', { claim: claim.id, text: mediationText.trim() })) setMediationText('')
  }
  async function requestAccess(e) {
    e.preventDefault()
    if (!accessReason.trim()) return
    if (await grantChatAccess({ reportId: item.id, claimId: claim.id, caseType: accessCaseType, reason: accessReason.trim() })) {
      setAccessReason('')
    }
  }

  return <div className="box narrow case-file">
    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
      <div>
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          <h1 style={{ margin: 0 }}>Detail &amp; Verifikasi Klaim</h1>
          <TrackingBadge tone={claim.claimStatus?.tone || 'info'}>{claim.claimStatus?.label || claim.state}</TrackingBadge>
        </div>
        <p className="meta" style={{ margin: '4px 0 0' }}>
          Barang: <Link state={state} to={'/barang/' + id}><b>{item.name}</b></Link>
          {item.keeper ? ` · Penanggung jawab: ${item.keeper}` : ''}
        </p>
      </div>
      {!isAdmin && (
        <Link className="btn alt sm" to={`/chat?klaim=${claim.id}&barang=${item.id}`}>Buka di halaman Chat</Link>
      )}
    </div>

    <div style={{ marginBottom: 14 }}>
      <TransactionHoldBanner item={item} />
    </div>

    {myCaseThread && myCaseThread.messages?.length > 0 && (
      <div className="note action-note" style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <strong>
            {myCaseThread.openRequests > 0
              ? `Admin FindBack meminta keterangan tambahan (${myCaseThread.openRequests} menunggu tanggapan)`
              : 'Komunikasi Kasus Resmi dengan Admin FindBack'}
          </strong>
          <p style={{ margin: '4px 0 0', fontSize: 13 }}>
            {myCaseThread.messages.at(-1)?.text || 'Buka komunikasi kasus untuk melihat pesan dan mengirim jawaban beserta lampiran.'}
          </p>
        </div>
        <Link className="btn sm" to={`/chat?kasus=${item.id}`}>
          {myCaseThread.openRequests > 0 ? 'Berikan Keterangan' : 'Buka Komunikasi Kasus'}
        </Link>
      </div>
    )}

    {claim.claimSteps && (
      <div style={{ marginBottom: 16 }}>
        <ProgressStepper title="Tahapan Klaim" steps={claim.claimSteps} />
      </div>
    )}
    <div className="photo-compare">
      <div className="photo-card"><small className="eyebrow">Foto barang</small>{item.photo ? <img className="evidence-photo" src={item.photo} alt={'Foto barang ' + item.name}/> : <ItemArt item={item}/>}</div>
      <div className="photo-card"><small className="eyebrow">Foto bukti pengaju</small>{claim.attachment ? <img className="evidence-photo" src={claim.attachment} alt="Foto bukti kepemilikan"/> : <p className="meta">Pengaju tidak melampirkan foto bukti.</p>}</div>
    </div>
    <h2>Bukti pengaju</h2><p>{claim.evidence}</p>{item.secret && <p className="note">Catatan rahasia penemu · {item.secret}</p>}

    {(linkedLostItem || canEditLink) && (
      <section className="box" style={{ marginBlock: 12 }}>
        <h2>Laporan Kehilangan Terkait</h2>
        {linkedLostItem ? (
          <p style={{ margin: '0 0 8px' }}>
            Terkait dengan <Link state={state} to={'/barang/' + linkedLostItem.id}><b>#{linkedLostItem.id} {linkedLostItem.name}</b></Link> ({linkedLostItem.status}).
          </p>
        ) : (
          <p className="meta" style={{ margin: '0 0 8px' }}>Klaim ini belum dikaitkan dengan laporan kehilangan. Kamu dapat mengaitkannya sebelum keputusan final agar laporan kehilangan ikut selesai setelah serah terima.</p>
        )}
        {canEditLink && (
          <form className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }} onSubmit={saveLinkedLost}>
            <select aria-label="Pilih laporan kehilangan" value={selectedLostId} onChange={e => setSelectedLostId(e.target.value)} disabled={savingLink}>
              <option value="">Tidak dikaitkan</option>
              {myLostReports.map(l => (
                <option key={l.id} value={String(l.id)}>#{l.id} — {l.name} ({l.loc})</option>
              ))}
            </select>
            <button className="btn alt sm" disabled={savingLink}>Simpan keterkaitan</button>
          </form>
        )}
      </section>
    )}

    {claim.reason && <p><b>Alasan keputusan terakhir</b><br/>{claim.reason}</p>}
    {claim.appeal && <p><b>Keberatan pengaju</b><br/>{claim.appeal}</p>}

    {claim.mediationNotes?.length > 0 && (
      <section className="box" style={{ marginBlock: 12 }}>
        <h2>Ruang Mediasi Resmi (Admin)</h2>
        <ul className="log">{claim.mediationNotes.map((n, idx) => (
          <li key={n.id || idx}><b>{n.adminName || 'Admin'}</b> · <small>{n.time}</small><br/>{n.text}</li>
        ))}</ul>
      </section>
    )}

    {isAdmin ? (
      <section className="box" style={{ marginBlock: 12 }}>
        <h2>Percakapan klaim (Perlindungan Privasi / CBAC)</h2>
        {claim.chatAccessGranted ? (
          <>
            <p className="note">Akses baca sementara aktif hingga {new Date(claim.chatAccessExpiresAt).toLocaleTimeString('id-ID')}. Admin hanya dapat membaca (read-only) dan tidak dapat mengubah atau mengirim pesan atas nama pengguna.</p>
            <ClaimConversation key={claim.id} item={item} claim={claim} closed={true} send={sendClaimMessage}/>
          </>
        ) : (
          <>
            <p className="meta">Metadata: {claim.messageCount || 0} pesan · Pesan terakhir: {claim.lastMessageAt || 'Belum ada pesan'}.</p>
            <p className="note">Isi percakapan disembunyikan secara default. Untuk membaca percakapan asli, ajukan akses berbasis kasus dengan alasan sah (pengguna akan diberi notifikasi dan tercatat di audit log).</p>
            <form onSubmit={requestAccess}>
              <div className="field-pair">
                <label>Dasar kasus
                  <select value={accessCaseType} onChange={e => setAccessCaseType(e.target.value)}>
                    <option value="arbitration">Persaingan klaim (Mediasi)</option>
                    <option value="appeal">Pemeriksaan keberatan</option>
                    <option value="complaint">Penanganan pengaduan</option>
                    <option value="sla_escalation">Eskalasi klaim tertunda (SLA)</option>
                  </select>
                </label>
                <label>Alasan akses baca (wajib)
                  <input value={accessReason} onChange={e => setAccessReason(e.target.value)} maxLength={500} placeholder="Jelaskan relevansi pemeriksaan chat" required/>
                </label>
              </div>
              <button className="btn alt sm" style={{ marginTop: 8 }} disabled={!accessReason.trim()}>Buka akses baca sementara</button>
            </form>
          </>
        )}
        {!closed && (
          <form onSubmit={sendMediation} style={{ marginTop: 14 }}>
            <label>Kirim catatan / permintaan keterangan resmi sebagai Admin
              <textarea value={mediationText} onChange={e => setMediationText(e.target.value)} rows={2} maxLength={1000} placeholder="Tulis pertanyaan resmi untuk pengaju atau penyimpan…"/>
            </label>
            <button className="btn alt sm" disabled={!mediationText.trim()}>Kirim pesan mediasi Admin</button>
          </form>
        )}
      </section>
    ) : (
      <ClaimConversation key={claim.id} item={item} claim={claim} closed={closed} send={sendClaimMessage}/>
    )}

    {!closed && item.capabilities?.canReviewClaim && claim.state === 'Menunggu' && <section><h2>Keputusan verifikasi</h2>
      <label>Alasan berdasarkan bukti<textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={1000}/></label>
      <div className="row"><button className="btn" disabled={!reason.trim()} onClick={() => decide('approve')}>Setujui klaim</button><button className="btn alt" disabled={!reason.trim()} onClick={() => decide('reject')}>Tolak klaim</button></div></section>}
    {!closed && isAdmin && claim.state === 'Disetujui' && <section><h2>Pembatalan persetujuan (sebelum serah terima)</h2>
      <label>Alasan pembatalan<textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={500}/></label>
      <button className="btn alt sm" disabled={!reason.trim()} onClick={() => decide('revoke-approval')}>Cabut persetujuan</button></section>}
    {!closed && claim.mine && claim.state === 'Ditolak' && !claim.appeal && !item.handoverStarted && <section>{item.appealUntil > Date.now() && <p className="note">Serah terima ditahan hingga {new Date(item.appealUntil).toLocaleTimeString('id-ID')}. Kamu dapat meminta admin meninjau keputusan.</p>}<label>Alasan keberatan untuk admin<textarea value={reason} onChange={e => setReason(e.target.value)}/></label><button className="btn alt" disabled={!reason.trim()} onClick={() => decide('appeal')}>Ajukan keberatan</button></section>}
    {!closed && claim.mine && claim.state === 'Menunggu' && !claim.pickup && (
      <section style={{ marginTop: 12 }}>
        <button
          type="button"
          className="btn alt sm"
          onClick={async () => {
            if (window.confirm('Batalkan pengajuan klaim ini? Riwayat klaim tetap tersimpan.')) {
              await act(id, 'cancel-claim', { claim: claim.id })
            }
          }}
        >
          Batalkan pengajuan klaim
        </button>
      </section>
    )}
    {!closed && !isAdmin && claim.state === 'Disetujui' && (item.capabilities ? item.capabilities.canPerformHandover : (!(claim.waitUntil > Date.now()) && !item.handoverHeld && (claim.mine || item.holds))) && <p><Link className="btn" to={'/serah-terima/' + id}>Lanjut ke serah terima</Link></p>}
  </div>
}
