import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, ChevronRight, AlertTriangle } from 'lucide-react'
import { Need, CatIcon } from '../components/Layout'
import PhotoModeration from '../components/PhotoModeration'

function ItemName({item}) {
  return <Link className="item-name" to={'/barang/'+item.id}><span className="mini-art">{item.photo?<img src={item.photo} alt=""/>:<CatIcon cat={item.cat} size={20}/>}</span><span><b>{item.name}</b><small>{item.loc}</small></span></Link>
}

export function Staff({role,items,act}) {
  const [filter,setFilter]=useState('Semua')
  const inventory=items.filter(i=>(i.holds || i.receive) && i.status!=='Dikembalikan')
  const pending=inventory.filter(i=>i.receive)
  const held=inventory.filter(i=>i.holds)
  const groups={'Semua':inventory,'Menunggu':pending,'Disimpan':held}
  return <Need role={role} roles={['staff']}>
    <header className="workspace-head"><div><h1>Barang titipan</h1><p>{pending.length} menunggu penerimaan · {held.length} dalam penyimpanan</p></div><Link className="btn" to="/lapor/temuan"><Plus size={17}/>Catat barang</Link></header>
    <div className="section-tabs" role="group" aria-label="Status penitipan">{Object.entries(groups).map(([label,list])=><button key={label} aria-pressed={filter===label} onClick={()=>setFilter(label)}>{label}<span>{list.length}</span></button>)}</div>
    <section className="box inventory" aria-label="Daftar titipan">{groups[filter].map(i=><article className="inventory-row" key={i.id}>
      <ItemName item={i}/><span className="stock-status">{i.status}</span>
      {i.receive?<form className="compact-action" onSubmit={e=>{e.preventDefault();act(i.id,'receive',{code:new FormData(e.currentTarget).get('code')})}}>
        <input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} aria-label={'Kode penitipan '+i.name} placeholder="Kode 6 digit" required/><button className="btn sm">Terima titipan</button></form>:<Link className="detail-action" to={'/barang/'+i.id}>Lihat detail <ChevronRight size={16}/></Link>}
    </article>)}{!groups[filter].length && <p className="empty-line">Belum ada barang dalam daftar ini.</p>}</section>
  </Need>
}

const statusLabels = {
  PENDING_APPROVAL: 'Menunggu persetujuan',
  PENDING_OTP: 'Menunggu OTP',
  ACTIVE: 'Aktif',
  REJECTED: 'Ditolak',
  SUSPENDED: 'Ditangguhkan',
}

function RegistrationCard({ reg, reviewRegistration }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  async function decide(decision) {
    if (!reason.trim() || busy) return
    setBusy(true)
    try {
      const ok = await reviewRegistration(reg.id, { decision, reason: reason.trim() })
      if (ok) setReason('')
    } finally { setBusy(false) }
  }

  return <article className="reg-card">
    <div className="reg-head">
      <div>
        <b>{reg.name}</b> <span className="tag">{statusLabels[reg.status] || reg.status}</span>
        {reg.duplicateSignals?.length > 0 && (
          <span className="dup-flag"><AlertTriangle size={14}/> {reg.duplicateSignals.length} sinyal duplikat</span>
        )}
      </div>
      <small className="meta">Peran: {reg.requestedRole === 'staff' ? 'Petugas' : 'Pengguna'}{reg.resubmitCount > 0 ? ` · Pengajuan ulang #${reg.resubmitCount}` : ''}</small>
    </div>
    <p className="meta">
      {reg.identityType ? `${reg.identityType}: ${reg.identityNumber}` : 'Tanpa nomor identitas'}
      {reg.whatsapp ? ` · WA: +${reg.whatsapp}` : ''}
      {reg.email ? ` · ${reg.email}` : ''}
    </p>
    {reg.reviewReason && <p className="note">Catatan terakhir: {reg.reviewReason}</p>}
    {reg.duplicateSignals?.length > 0 && (
      <div className="dup-detail">
        {reg.duplicateSignals.slice(0, 3).map(s => (
          <small key={s.id}>Percobaan duplikat ({s.signalType}) oleh "{s.attemptedName}" — tinjau manual, bukan sanksi otomatis.</small>
        ))}
      </div>
    )}
    {reg.proofAttachment && (
      <details>
        <summary>Lihat bukti status privat (otomatis dihapus setelah keputusan)</summary>
        <img className="evidence-photo" src={reg.proofAttachment} alt={`Bukti status ${reg.name}`}/>
      </details>
    )}
    {reg.status !== 'PENDING_OTP' && (
      <div className="reg-actions">
        <input value={reason} onChange={e => setReason(e.target.value)} maxLength={500} placeholder="Alasan keputusan (wajib)" aria-label={'Alasan keputusan untuk ' + reg.name}/>
        <div className="row">
          {['PENDING_APPROVAL', 'REJECTED', 'SUSPENDED'].includes(reg.status) && (
            <button type="button" className="btn sm" disabled={busy || !reason.trim()} onClick={() => decide('approve')}>Setujui</button>
          )}
          {reg.status === 'PENDING_APPROVAL' && (
            <button type="button" className="btn alt sm" disabled={busy || !reason.trim()} onClick={() => decide('reject')}>Tolak</button>
          )}
          {reg.status === 'ACTIVE' && (
            <button type="button" className="btn alt sm" disabled={busy || !reason.trim()} onClick={() => decide('suspend')}>Tangguhkan</button>
          )}
        </div>
      </div>
    )}
  </article>
}

function DisputeCard({ dispute, resolveIdentityDispute }) {
  const [resolution, setResolution] = useState('')
  const [suspendAccount, setSuspendAccount] = useState(false)
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    if (!resolution.trim() || busy) return
    setBusy(true)
    try {
      const ok = await resolveIdentityDispute(dispute.id, { resolution: resolution.trim(), suspendAccount })
      if (ok) { setResolution(''); setSuspendAccount(false) }
    } finally { setBusy(false) }
  }

  return <article className="reg-card">
    <div className="reg-head">
      <div><b>{dispute.reporterName}</b> <span className="tag">{dispute.status === 'OPEN' ? 'Terbuka' : 'Selesai'}</span></div>
      <small className="meta">{dispute.identityType}: {dispute.identityNumber} · WA kontak: +{dispute.contactWhatsapp}</small>
    </div>
    <p>{dispute.description}</p>
    {dispute.matchedAccountName && <p className="note">Akun terdaftar saat ini dengan identitas sama: <b>{dispute.matchedAccountName}</b></p>}
    {dispute.resolution && <p className="note">Hasil pemeriksaan: {dispute.resolution}</p>}
    {dispute.status === 'OPEN' && (
      <form className="reg-actions" onSubmit={submit}>
        <input value={resolution} onChange={e => setResolution(e.target.value)} maxLength={500} placeholder="Hasil pemeriksaan & tindak lanjut (wajib)" required/>
        {dispute.matchedAccountId && (
          <label className="consent-check"><input type="checkbox" checked={suspendAccount} onChange={e => setSuspendAccount(e.target.checked)}/> Tangguhkan akun terkait &amp; cabut sesinya</label>
        )}
        <button className="btn sm" disabled={busy || !resolution.trim()}>Catat penyelesaian</button>
      </form>
    )}
  </article>
}

export function Admin({role,items,registrations=[],identityDisputes=[],reviewRegistration,resolveIdentityDispute,act,savePhotoModeration}) {
  const [regTab, setRegTab] = useState('PENDING_APPROVAL')
  const [editingPhoto, setEditingPhoto] = useState(null)
  const complaints=items.filter(i=>i.complaints.some(c=>!c.result))
  const disputes=items.filter(i=>i.arbitration && i.claims.some(c=>c.state==='Menunggu'))
  const openIdentityDisputes=identityDisputes.filter(d=>d.status==='OPEN')
  const pendingApproval = registrations.filter(r => r.status === 'PENDING_APPROVAL')
  const regGroups = {
    PENDING_APPROVAL: pendingApproval,
    PENDING_OTP: registrations.filter(r => r.status === 'PENDING_OTP'),
    REJECTED: registrations.filter(r => r.status === 'REJECTED'),
    SUSPENDED: registrations.filter(r => r.status === 'SUSPENDED'),
    ACTIVE: registrations.filter(r => r.status === 'ACTIVE'),
  }
  return <Need role={role} roles={['admin']}>
    <header className="workspace-head"><h1>Administrasi FindBack</h1></header>
    <div className="metrics">{[[items.length,'Laporan'],[pendingApproval.length,'Antrean akun'],[disputes.length,'Menunggu mediasi'],[items.filter(i=>i.status==='Dikembalikan').length,'Barang kembali']].map(([n,label])=><div key={label}><strong>{n}</strong>{label}</div>)}</div>
    <section className="box moderation">
      <h2>Antrean persetujuan akun &amp; petugas</h2>
      <p className="meta">Semua admin aktif melihat antrean ini. Keputusan setujui/tolak wajib menyertakan alasan.</p>
      <div className="section-tabs" role="group" aria-label="Filter status pendaftaran">
        {Object.entries(regGroups).map(([key, list]) => (
          <button key={key} aria-pressed={regTab === key} onClick={() => setRegTab(key)}>
            {statusLabels[key]}<span>{list.length}</span>
          </button>
        ))}
      </div>
      <div className="reg-list">
        {regGroups[regTab].length
          ? regGroups[regTab].map(reg => <RegistrationCard key={reg.id} reg={reg} reviewRegistration={reviewRegistration}/>)
          : <p className="empty-line">Tidak ada akun pada status ini.</p>}
      </div>
    </section>
    <section className="box moderation">
      <h2>Laporan sengketa identitas ({openIdentityDisputes.length} terbuka)</h2>
      <p className="meta">Laporan dari pengguna yang menyatakan identitasnya dipakai akun orang lain.</p>
      <div className="reg-list">
        {identityDisputes.length
          ? identityDisputes.map(d => <DisputeCard key={d.id} dispute={d} resolveIdentityDispute={resolveIdentityDispute}/>)
          : <p className="empty-line">Belum ada laporan sengketa identitas.</p>}
      </div>
    </section>
    <div className="two">
      <section className="box"><h2>Mediasi kepemilikan</h2>{disputes.length?disputes.map(i=><p key={i.id}><Link to={'/barang/'+i.id}>{i.name}</Link> · {i.claims.length} klaim</p>):<p>Belum ada sengketa yang perlu ditinjau.</p>}</section>
      <section className="box"><h2>Pengaduan pengembalian</h2>{complaints.length?complaints.map(i=><p key={i.id}><Link to={'/barang/'+i.id}>{i.name}</Link> · Menunggu pemeriksaan</p>):<p>Belum ada pengaduan terbuka.</p>}</section>
    </div>
    <section className="box moderation"><h2>Moderasi laporan</h2>{items.map(i=><article className="inventory-row" key={i.id}><ItemName item={i}/><span className="stock-status">{i.status}</span>
      <div className="report-moderation-actions">
        {i.photoModeration && <div className="row">
          <button type="button" className="btn alt sm" aria-label={`Moderasi foto ${i.name}`} onClick={() => setEditingPhoto(i)}>
            {i.photoModeration.hasPhoto ? 'Moderasi foto' : 'Riwayat foto'}
          </button>
          {i.photoModeration.moderated && <small className="meta">Foto dimoderasi</small>}
          {i.photoModeration.pending && <small className="meta">Foto menunggu moderasi</small>}
        </div>}
        {i.canArchive && <form className="compact-action" onSubmit={e=>{e.preventDefault();act(i.id,'archive',{reason:new FormData(e.currentTarget).get('reason')})}}><input name="reason" required placeholder="Alasan moderasi" aria-label={'Alasan mengarsipkan '+i.name}/><button className="btn alt sm">Arsipkan</button></form>}
      </div></article>)}</section>
    {editingPhoto && <PhotoModeration key={editingPhoto.id} item={editingPhoto} onSave={savePhotoModeration} onClose={() => setEditingPhoto(null)}/>}
  </Need>
}
