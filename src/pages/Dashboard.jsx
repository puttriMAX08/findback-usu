import { Link } from 'react-router-dom'
import { Need } from '../components/Layout'

export function Staff({role,items,act}) {
  const list=items.filter(i=>(i.holds || i.receive) && i.status!=='Dikembalikan')
  return <Need role={role} roles={['staff']}><div className="desk-head"><small className="eyebrow">Layanan penitipan</small><h1>Barang titipan</h1><Link className="btn" to="/lapor/temuan">Catat barang langsung</Link></div>
    <div className="metrics"><div><strong>{list.filter(i=>i.holds).length}</strong>Dalam penyimpanan</div><div><strong>{list.filter(i=>i.receive).length}</strong>Menunggu diserahkan</div></div>
    <div className="box scroll"><table><thead><tr><th>Barang</th><th>Status</th><th>Tindakan</th></tr></thead><tbody>{list.map(i=><tr key={i.id}><td><Link to={'/barang/'+i.id}>{i.name}</Link></td><td>{i.status}</td><td>{i.receive?<form className="row" onSubmit={async e=>{e.preventDefault();await act(i.id,'receive',{code:new FormData(e.currentTarget).get('code')})}}><input name="code" aria-label="Kode penitipan dari penemu" placeholder="Kode dari penemu" required/><button className="btn sm">Terima titipan</button></form>:<Link to={'/barang/'+i.id}>Lihat detail dan klaim</Link>}</td></tr>)}</tbody></table>{!list.length && <p>Belum ada barang titipan.</p>}</div></Need>
}
export function Admin({role,items,accounts=[],activate,act}) {
  const disputes=items.filter(i=>i.arbitration && i.claims.some(c=>c.state==='Menunggu'))
  return <Need role={role} roles={['admin']}><div className="desk-head"><small className="eyebrow">Administrasi layanan</small><h1>Dasbor admin</h1></div>
    <div className="metrics"><div><strong>{items.length}</strong>Total laporan</div><div><strong>{items.filter(i=>i.status==='Dikembalikan').length}</strong>Dikembalikan</div><div><strong>{disputes.length}</strong>Menunggu mediasi</div></div>
    <div className="two"><section className="box"><h2>Mediasi kepemilikan</h2>{disputes.map(i=><p key={i.id}><Link to={'/barang/'+i.id}>{i.name}</Link> · {i.claims.length} berkas klaim</p>)}{!disputes.length && <p>Belum ada sengketa aktif.</p>}</section>
    <section className="box"><h2>Akun petugas</h2>{accounts.map(a=><p className="row" key={a.id}>{a.name} {a.active?<span className="tag">Aktif</span>:<button className="btn sm" onClick={()=>activate(a.id)}>Setujui akun</button>}</p>)}</section></div>
    <section className="box scroll"><h2>Moderasi laporan</h2><table><thead><tr><th>Barang</th><th>Status</th><th>Tindakan</th></tr></thead><tbody>{items.map(i=><tr key={i.id}><td><Link to={'/barang/'+i.id}>{i.name}</Link></td><td>{i.status}</td><td>{i.canArchive && <form className="row" onSubmit={e=>{e.preventDefault();act(i.id,'archive',{reason:new FormData(e.currentTarget).get('reason')})}}><input required name="reason" placeholder="Alasan moderasi" aria-label="Alasan moderasi"/><button className="btn alt sm">Arsipkan</button></form>}</td></tr>)}</tbody></table></section></Need>
}
