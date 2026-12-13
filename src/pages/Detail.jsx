import { useState } from 'react'
import { Link,useParams } from 'react-router-dom'
import { MapPin,Calendar,Lock } from 'lucide-react'
import { ItemArt } from '../components/ItemCard'
import ReportActions from '../components/ReportActions'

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
      {other && <input name="customLocation" aria-label="Nama lokasi penyimpanan" placeholder="Masukkan nama lokasi" required maxLength={160} pattern=".*\S.*" disabled={saving}/>}
    </div>
    <button className="btn alt sm" disabled={saving}>Simpan lokasi</button>
  </form>
}

export default function Detail({items,role,act,staffOptions,catalog}) {
  const {id}=useParams(), it=items.find(i=>i.id==id)
  const [confirmFound,setConfirmFound]=useState(false)
  const [busyFound,setBusyFound]=useState(false)
  if(!it)return <p>Barang tidak ditemukan.</p>
  const approvedClaim=it.status!=='Dikembalikan' && it.claims.find(c=>c.state==='Disetujui' && (c.mine || it.holds))
  async function markFoundElsewhere(){
    setBusyFound(true)
    try{if(await act(id,'found-elsewhere'))setConfirmFound(false)}
    finally{setBusyFound(false)}
  }
  return <div className="two"><div className="box"><ItemArt item={it}/><h1>{it.name}</h1>
    <div className="meta"><MapPin size={14}/>{it.loc}</div><div className="meta"><Calendar size={14}/>{it.date}</div>
    <p>{it.cat} · {it.color}<br/>{it.desc}</p><p className="note"><Lock size={14}/> Ciri khusus dan percakapan klaim bersifat pribadi.</p></div>
    <div className="stack"><div className="box"><h2>{it.status}</h2>
      {it.keeper && <p>Penyimpan tercatat · {it.keeper}</p>}{it.target && <p>Tujuan penitipan · {it.target}</p>}
      {it.service && <p>Layanan kampus · {it.service}</p>}
      {it.storage && <p>Lokasi inventaris · {it.storage}</p>}
      {role==='staff' && it.holds && !it.inArchive && <StorageLocationForm key={it.id} id={it.id} locations={catalog.storageLocations} act={act}/>}
      {it.deposit && <><p>Tunjukkan kode penitipan ini saat menyerahkan barang.</p><div className="code">{it.deposit}</div></>}
      {it.secret && <details><summary>Ciri khusus untuk verifikasi</summary><p>{it.secret}</p></details>}
      {it.type==='hilang' && it.owner==='saya' && !it.cancelled && it.status!=='Sudah ditemukan' && (
        confirmFound ? <div className="confirm-box">
          <p className="note">Tandai <b>{it.name}</b> sudah ditemukan? Laporan akan ditutup dan dipindahkan ke arsip.</p>
          <div className="row"><button className="btn" type="button" disabled={busyFound} onClick={markFoundElsewhere}>Ya, sudah ditemukan</button><button className="btn alt" type="button" disabled={busyFound} onClick={()=>setConfirmFound(false)}>Batal</button></div>
        </div> : <div className="confirm-box">
          <div className="row"><button className="btn alt" type="button" onClick={()=>act(id,'still-lost')}>{it.inactive?'Aktifkan kembali':'Masih dicari'}</button><button className="btn" type="button" onClick={()=>setConfirmFound(true)}>Barang sudah saya temukan</button></div>
          {it.inactive && <small className="meta">Laporan ini tidak aktif. Klik Aktifkan kembali agar tampil di daftar utama.</small>}
        </div>
      )}
      {it.related.length>0 && <div className="note action-note"><b>Ada {it.related.length} laporan temuan terhubung dengan barang ini</b><div className="related-links">{it.related.map(f=>{
        const foundItem=items.find(x=>x.id===f.id)
        return <Link key={f.id} className="related-item-link" to={'/barang/'+f.id}>{foundItem?.photo && <img className="claim-thumb-sm" src={foundItem.photo} alt={f.name}/>}<span>Periksa temuan: {f.name}</span></Link>
      })}</div></div>}
      {it.linkedLost && <p><Link to={'/barang/'+it.linkedLost}>Lihat laporan kehilangan terkait</Link></p>}
      {it.canDeposit && <form className="row" onSubmit={e=>{e.preventDefault();act(id,'deposit',{to:new FormData(e.currentTarget).get('to')})}}><select aria-label="Tujuan penitipan" name="to">{staffOptions.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select><button className="btn alt">Titipkan ke petugas</button></form>}
      {it.deposit && <button className="btn alt" onClick={()=>act(id,'cancel-deposit')}>Batalkan penitipan</button>}
      <div className="row report-actions">
        {approvedClaim && <Link className="btn" to={'/serah-terima/'+id}>Lanjut ke serah terima</Link>}
        {it.canClaim && <Link className="btn" to={'/klaim/'+id}>Ajukan klaim</Link>}
        {!role && it.type==='temuan' && it.status!=='Dikembalikan' && <Link className="btn" to={'/masuk?next='+encodeURIComponent('/klaim/'+id)}>Masuk untuk klaim</Link>}
        {it.type==='hilang' && !it.inArchive && it.owner!=='saya' && (role==='user' || role==='staff') && <Link className="btn alt" to={'/lapor/temuan?hilang='+id}>Saya menemukan barang ini</Link>}
        {!role && it.type==='hilang' && !it.inArchive && <Link className="btn alt" to={'/masuk?next='+encodeURIComponent('/lapor/temuan?hilang='+id)}>Masuk jika menemukan barang ini</Link>}
        {it.contactPeer && !it.inArchive && <Link className="btn alt" to={'/chat?akun='+encodeURIComponent(it.contactPeer.id)+'&barang='+id}>{it.type==='hilang'?'Hubungi Pelapor':(it.holder==='petugas'?'Hubungi Petugas':'Hubungi Penemu')} ({it.contactPeer.name})</Link>}
        {it.receive && <Link className="btn" to="/petugas">Konfirmasi titipan</Link>}
      </div>
      <ReportActions item={it} act={act}/></div>
      {it.claims.length>0 && <div className="box"><h2>Klaim barang</h2>{it.arbitration && <p className="note">Admin meninjau bukti dan keberatan sebelum serah terima.</p>}
        <div className="claim-list">{it.claims.map((c,k)=><article key={c.id} className="claim-summary">
          <div className="claim-summary-body">
            <div className="claim-summary-head">
              <Link className="btn sm" to={'/klaim/'+id+'/chat?klaim='+c.id}>{c.mine?'Klaim saya':'Berkas klaim '+(k+1)}</Link>
              <span className="tag">{c.state}</span>
              {c.unread>0 && <span className="nav-badge chat-badge">{c.unread} baru</span>}
            </div>
            {c.evidence && <p className="snippet">{c.evidence}</p>}
          </div>
          {c.attachment && <img className="claim-thumb" src={c.attachment} alt="Foto bukti klaim"/>}
        </article>)}</div></div>}
      {(it.canComplain || it.complaints.length>0) && <section className="box"><h2>Pengaduan pengembalian</h2>
        {it.canComplain && <form onSubmit={async e=>{e.preventDefault();await act(id,'complain',{text:new FormData(e.currentTarget).get('text')})}}><label>Alasan dan bukti pendukung<textarea name="text" required maxLength={1000} placeholder="Jelaskan mengapa pengembalian ini perlu diperiksa."/></label><button className="btn alt">Kirim pengaduan ke admin</button></form>}
        {it.complaints.map(c=><article key={c.id}><p>{c.text}</p><p className="note">{c.result || 'Menunggu pemeriksaan admin.'}</p>{role==='admin' && !c.result && <form onSubmit={e=>{e.preventDefault();act(id,'resolve-complaint',{id:c.id,reason:new FormData(e.currentTarget).get('reason')})}}><label>Hasil pemeriksaan dan tindak lanjut<textarea required name="reason" maxLength={1000}/></label><button className="btn">Catat penyelesaian</button></form>}</article>)}</section>}
      <div className="box"><h2>Riwayat barang</h2><ul className="log">{it.log.map((l,k)=><li key={k}>{l}</li>)}</ul></div>
    </div></div>
}
