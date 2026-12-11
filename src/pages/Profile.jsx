import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, FileText, Plus } from 'lucide-react'
import { Need } from '../components/Layout'
import ItemCard from '../components/ItemCard'
import ReportActions from '../components/ReportActions'

export function Profile({role,items,user,act}) {
  const [tab,setTab] = useState('Laporan')
  const mine = items.filter(i=>i.owner==='saya')
  const claims = items.filter(i=>i.claims.some(c=>c.mine))
  const activity = mine.flatMap(item=>item.log.map((text,index)=>({item,text,index})))
  return <Need role={role} roles={['user','staff']}>
    <header className="workspace-head"><div className="account-title"><span className="initial" aria-hidden="true">{user?.name.slice(0,1)}</span><div><h1>{user?.name}</h1><p>{role==='staff'?'Petugas':'Mahasiswa'} Fasilkom-TI</p></div></div><Link className="btn" to="/lapor/hilang"><Plus size={16}/>Lapor kehilangan</Link></header>
    <div className="section-tabs" role="group" aria-label="Aktivitas saya">{[['Laporan',mine.length],['Klaim',claims.length],['Riwayat',activity.length]].map(([label,count])=><button key={label} aria-pressed={tab===label} onClick={()=>setTab(label)}>{label}<span>{count}</span></button>)}</div>
    {tab==='Laporan' && (mine.length?<div className="grid">{mine.map(item=><article key={item.id}><ItemCard item={item}/><ReportActions item={item} act={act}/></article>)}</div>:<p className="box">Laporan yang kamu kirim akan muncul di sini.</p>)}
    {tab==='Klaim' && <section className="box"><h2>Klaim saya</h2>{claims.length?claims.map(i=><Link className="record-link" key={i.id} to={'/barang/'+i.id}><FileText size={17}/><b>{i.name}</b><span>{i.claims.find(c=>c.mine).state}</span><ArrowUpRight size={16}/></Link>):<p>Belum ada klaim yang diajukan.</p>}</section>}
    {tab==='Riwayat' && <section className="box"><h2>Riwayat laporan</h2>{activity.length?<ul className="log">{activity.map(({item,text,index})=><li key={item.id+'-'+index}><Link to={'/barang/'+item.id}>{item.name}</Link><br/>{text}</li>)}</ul>:<p>Belum ada aktivitas.</p>}</section>}
  </Need>
}

export function Notifications({role,items,notices=[],matches=[]}) {
  const reports=new Map(items.map(i=>[i.id,i]))
  return <Need role={role} roles={['user','staff']}><header className="workspace-head"><h1>Notifikasi</h1></header><div className="two">
    <section className="box"><h2>Kabar laporan</h2>{notices.length?<ul className="log">{notices.map((n,k)=><li key={k}><Link to={'/barang/'+n.item}>{n.text}</Link><small className="meta">{n.time}</small></li>)}</ul>:<p>Belum ada pemberitahuan baru.</p>}</section>
    <section className="box"><h2>Barang yang mungkin cocok</h2>{matches.length?matches.map(({lost,found,score,reasons})=><article key={lost+'-'+found} className="record-link">
      <div><Link to={'/barang/'+found}><b>{reports.get(found)?.name}</b></Link><br/>
        <small>Terkait {reports.get(lost)?.name}. Kecocokan pada {reasons.join(', ')}.</small></div>
      <span className="tag">{score}% cocok</span>
    </article>):<p>Belum ada temuan yang cocok dengan laporanmu.</p>}</section>
  </div></Need>
}
