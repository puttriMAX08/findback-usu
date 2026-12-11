import { Link,useParams } from 'react-router-dom'
import { MapPin,Calendar,Lock } from 'lucide-react'
import { ItemArt } from '../components/ItemCard'
import ReportActions from '../components/ReportActions'

export default function Detail({items,role,act,staffOptions}) {
  const {id}=useParams(), it=items.find(i=>i.id==id)
  if(!it)return <p>Barang tidak ditemukan.</p>
  return <div className="two"><div className="box"><ItemArt item={it}/><h1>{it.name}</h1>
    <div className="meta"><MapPin size={14}/>{it.loc}</div><div className="meta"><Calendar size={14}/>{it.date}</div>
    <p>{it.cat} · {it.color}<br/>{it.desc}</p><p className="note"><Lock size={14}/> Ciri khusus dan percakapan klaim bersifat pribadi.</p></div>
    <div className="stack"><div className="box"><h2>{it.status}</h2>
      {it.keeper && <p>Penyimpan tercatat · {it.keeper}</p>}{it.target && <p>Tujuan penitipan · {it.target}</p>}
      {it.service && <p>Layanan kampus · {it.service}</p>}
      {it.storage && <p>Lokasi inventaris · {it.storage}</p>}
      {role==='staff' && it.holds && !it.inArchive && <form className="compact-action" onSubmit={e=>{e.preventDefault();act(id,'storage',{location:new FormData(e.currentTarget).get('location')})}}><input name="location" required placeholder="Lokasi penyimpanan" aria-label="Lokasi penyimpanan baru"/><button className="btn alt sm">Simpan lokasi</button></form>}
      {it.deposit && <><p>Tunjukkan kode penitipan ini saat menyerahkan barang.</p><div className="code">{it.deposit}</div></>}
      {it.secret && <details><summary>Ciri khusus untuk verifikasi</summary><p>{it.secret}</p></details>}
      {it.type==='hilang' && it.owner==='saya' && !it.cancelled && it.status!=='Sudah ditemukan' && <div className="row"><button className="btn alt" onClick={()=>act(id,'still-lost')}>{it.inactive?'Aktifkan kembali':'Masih dicari'}</button><button className="btn" onClick={()=>act(id,'found-elsewhere')}>Barang sudah saya temukan</button></div>}
      {it.related.map(f=><p key={f.id}>Temuan terkait · <Link to={'/barang/'+f.id}>{f.name}</Link></p>)}
      {it.linkedLost && <p><Link to={'/barang/'+it.linkedLost}>Lihat laporan kehilangan terkait</Link></p>}
      {it.canDeposit && <form className="row" onSubmit={e=>{e.preventDefault();act(id,'deposit',{to:new FormData(e.currentTarget).get('to')})}}><select aria-label="Tujuan penitipan" name="to">{staffOptions.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select><button className="btn alt">Titipkan ke petugas</button></form>}
      {it.deposit && <button className="btn alt" onClick={()=>act(id,'cancel-deposit')}>Batalkan penitipan</button>}
      <div className="row">{it.canClaim && <Link className="btn" to={'/klaim/'+id}>Ajukan klaim</Link>}
      {!role && it.type==='temuan' && it.status!=='Dikembalikan' && <Link className="btn" to="/masuk">Masuk untuk klaim</Link>}
      {it.type==='hilang' && !it.inArchive && (role==='user' || role==='staff') && <Link className="btn alt" to={'/lapor/temuan?hilang='+id}>Saya menemukan barang ini</Link>}
      {it.receive && <Link className="btn" to="/petugas">Konfirmasi titipan</Link>}</div>
      <ReportActions item={it} act={act}/></div>
      {it.claims.length>0 && <div className="box"><h2>Klaim barang</h2>{it.arbitration && <p className="note">Admin meninjau bukti dan keberatan sebelum serah terima.</p>}
        {it.claims.map((c,k)=><p key={c.id}><Link to={'/klaim/'+id+'/chat?klaim='+c.id}>{c.mine?'Klaim saya':'Berkas klaim '+(k+1)}</Link> · {c.state}</p>)}</div>}
      {(it.canComplain || it.complaints.length>0) && <section className="box"><h2>Pengaduan pengembalian</h2>
        {it.canComplain && <form onSubmit={async e=>{e.preventDefault();await act(id,'complain',{text:new FormData(e.currentTarget).get('text')})}}><label>Alasan dan bukti pendukung<textarea name="text" required maxLength={1000} placeholder="Jelaskan mengapa pengembalian ini perlu diperiksa."/></label><button className="btn alt">Kirim pengaduan ke admin</button></form>}
        {it.complaints.map(c=><article key={c.id}><p>{c.text}</p><p className="note">{c.result || 'Menunggu pemeriksaan admin.'}</p>{role==='admin' && !c.result && <form onSubmit={e=>{e.preventDefault();act(id,'resolve-complaint',{id:c.id,reason:new FormData(e.currentTarget).get('reason')})}}><label>Hasil pemeriksaan dan tindak lanjut<textarea required name="reason" maxLength={1000}/></label><button className="btn">Catat penyelesaian</button></form>}</article>)}</section>}
      <div className="box"><h2>Riwayat barang</h2><ul className="log">{it.log.map((l,k)=><li key={k}>{l}</li>)}</ul></div>
    </div></div>
}
