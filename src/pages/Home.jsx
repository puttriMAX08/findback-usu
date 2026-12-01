import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUpRight, Landmark, Search, SlidersHorizontal } from 'lucide-react'
import ItemCard from '../components/ItemCard'
import { Artwork } from '../components/Artwork'
import { CATS } from '../data/categories'

export default function Home({ items, role }) {
  const [q,setQ] = useState(''), [type,setType] = useState(''), [cat,setCat] = useState(''), [date,setDate] = useState('')
  const list = items.filter(i => (!type || i.type === type) && (!cat || i.cat === cat) && (!date || i.date === date) && (i.name+' '+i.loc).toLowerCase().includes(q.trim().toLowerCase()))
  const tabs = [['','Semua'],['hilang','Hilang'],['temuan','Temuan']]
  return <>
    <section className="hero">
      <div className="hero-copy"><span className="hero-label"><Landmark size={15}/> Layanan Kampus USU</span>
        <h1>Barang Hilang <i>&amp; Temuan</i></h1><p>Temukan barang yang hilang atau laporkan barang temuan di lingkungan Universitas Sumatera Utara.</p>
        <div className="row"><a className="btn gold" href="#laporan">Jelajahi laporan <ArrowDown size={16}/></a>
        <Link className="hero-link" to={role === 'admin' ? '/admin' : role === 'staff' ? '/lapor/temuan' : role ? '/lapor/hilang' : '/masuk'}>{role === 'admin' ? 'Buka dasbor' : 'Buat laporan'} <ArrowUpRight size={15}/></Link></div>
      </div><div className="campus"><Artwork kind="kampus" label="Ilustrasi gedung kampus di antara pepohonan"/></div>
    </section>
    <section id="laporan"><div className="section-heading"><div><small className="eyebrow accent">Papan informasi</small><h2>Jelajahi laporan</h2></div><span className="result-count">{list.length} laporan</span></div>
    <div className="tools"><div className="tabs" role="group" aria-label="Jenis laporan">{tabs.map(([v,label])=><button key={v} aria-pressed={type===v} onClick={()=>setType(v)}>{label}</button>)}</div>
      <div className="filters"><div className="search"><Search size={17}/><input aria-label="Cari barang atau lokasi" placeholder="Cari barang atau lokasi..." value={q} onChange={e=>setQ(e.target.value)}/></div>
      <div className="select"><SlidersHorizontal size={15}/><select aria-label="Kategori" value={cat} onChange={e=>setCat(e.target.value)}><option value="">Semua kategori</option>{CATS.map(c=><option key={c}>{c}</option>)}</select></div>
      <input type="date" aria-label="Tanggal laporan" value={date} onChange={e=>setDate(e.target.value)}/></div></div>
    {list.length ? <div className="grid">{list.map(i=><ItemCard key={i.id} item={i}/>)}</div> : <div className="box empty"><Search/><h3>Tidak ada laporan yang cocok</h3><button className="btn alt" onClick={()=>{setType('');setCat('');setQ('');setDate('')}}>Hapus filter</button></div>}
    </section>
  </>
}
