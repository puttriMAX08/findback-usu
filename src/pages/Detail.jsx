import { Link,useParams } from 'react-router-dom'
import { MapPin,Calendar,Lock } from 'lucide-react'
import { ItemArt } from '../components/ItemCard'

export default function Detail({items,role,act,staffOptions}) {
  const {id}=useParams(), it=items.find(i=>i.id==id)
  if(!it)return <p>Barang tidak ditemukan.</p>
  return <div className="two"><div className="box"><ItemArt item={it}/><h1>{it.name}</h1>
    <div className="meta"><MapPin size={14}/>{it.loc}</div><div className="meta"><Calendar size={14}/>{it.date}</div>
    <p>{it.cat} · {it.color}<br/>{it.desc}</p><p className="note"><Lock size={14}/> Ciri khusus dan percakapan klaim bersifat pribadi.</p></div>
    <div className="stack"><div className="box"><h2>{it.status}</h2>
      {it.keeper && <p>Penyimpan tercatat · {it.keeper}</p>}{it.target && <p>Tujuan penitipan · {it.target}</p>}
      {it.deposit && <><p>Tunjukkan kode penitipan ini saat menyerahkan barang.</p><div className="code">{it.deposit}</div></>}
      {it.secret && <details><summary>Ciri khusus untuk verifikasi</summary><p>{it.secret}</p></details>}
      {it.linkedLost && <p><Link to={'/barang/'+it.linkedLost}>Lihat laporan kehilangan terkait</Link></p>}
      {it.canDeposit && <form className="row" onSubmit={e=>{e.preventDefault();act(id,'deposit',{to:new FormData(e.currentTarget).get('to')})}}><select aria-label="Tujuan penitipan" name="to">{staffOptions.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select><button className="btn alt">Titipkan ke petugas</button></form>}
      {it.deposit && <button className="btn alt" onClick={()=>act(id,'cancel-deposit')}>Batalkan penitipan</button>}
      <div className="row">{it.canClaim && <Link className="btn" to={'/klaim/'+id}>Ajukan klaim</Link>}
      {!role && it.type==='temuan' && it.status!=='Dikembalikan' && <Link className="btn" to="/masuk">Masuk untuk klaim</Link>}
      {it.type==='hilang' && role==='user' && <Link className="btn alt" to={'/lapor/temuan?hilang='+id}>Saya menemukan barang ini</Link>}
      {it.receive && <Link className="btn" to="/petugas">Konfirmasi titipan</Link>}</div></div>
      {it.claims.length>0 && <div className="box"><h2>Klaim barang</h2>{it.arbitration && <p className="note">Admin meninjau bukti dan keberatan sebelum serah terima.</p>}
        {it.claims.map((c,k)=><p key={c.id}><Link to={'/klaim/'+id+'/chat?klaim='+c.id}>{c.mine?'Klaim saya':'Berkas klaim '+(k+1)}</Link> · {c.state}</p>)}</div>}
      <div className="box"><h2>Riwayat barang</h2><ul className="log">{it.log.map((l,k)=><li key={k}>{l}</li>)}</ul></div>
    </div></div>
}
