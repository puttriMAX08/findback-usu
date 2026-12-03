import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, ChevronRight } from 'lucide-react'
import { Need, CatIcon } from '../components/Layout'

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

export function Admin({role,items,accounts=[],activate,act}) {
  const complaints=items.filter(i=>i.complaints.some(c=>!c.result))
  const disputes=items.filter(i=>i.arbitration && i.claims.some(c=>c.state==='Menunggu'))
  return <Need role={role} roles={['admin']}>
    <header className="workspace-head"><h1>Administrasi FindBack</h1></header>
    <div className="metrics">{[[items.length,'Laporan'],[disputes.length,'Menunggu mediasi'],[items.filter(i=>i.status==='Dikembalikan').length,'Barang kembali']].map(([n,label])=><div key={label}><strong>{n}</strong>{label}</div>)}</div>
    <div className="two"><section className="box"><h2>Mediasi kepemilikan</h2>{disputes.length?disputes.map(i=><p key={i.id}><Link to={'/barang/'+i.id}>{i.name}</Link> · {i.claims.length} klaim</p>):<p>Belum ada sengketa yang perlu ditinjau.</p>}</section>
    <section className="box"><h2>Akun petugas</h2>{accounts.map(a=><div className="account-line" key={a.id}>{a.name}{a.active?<span className="tag">Aktif</span>:<button className="btn sm" onClick={()=>activate(a.id)}>Setujui akun</button>}</div>)}</section></div>
    <section className="box moderation"><h2>Pengaduan pengembalian</h2>{complaints.length?complaints.map(i=><p key={i.id}><Link to={'/barang/'+i.id}>{i.name}</Link> · Menunggu pemeriksaan</p>):<p>Belum ada pengaduan terbuka.</p>}</section>
    <section className="box moderation"><h2>Moderasi laporan</h2>{items.map(i=><article className="inventory-row" key={i.id}><ItemName item={i}/><span className="stock-status">{i.status}</span>
      {i.canArchive && <form className="compact-action" onSubmit={e=>{e.preventDefault();act(i.id,'archive',{reason:new FormData(e.currentTarget).get('reason')})}}><input name="reason" required placeholder="Alasan moderasi" aria-label={'Alasan mengarsipkan '+i.name}/><button className="btn alt sm">Arsipkan</button></form>}</article>)}</section>
  </Need>
}
