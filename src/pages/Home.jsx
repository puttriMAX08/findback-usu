import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUpRight, Landmark, Search, SlidersHorizontal, SearchX, HandHeart, MapPin } from 'lucide-react'
import ItemCard from '../components/ItemCard'
import { Artwork } from '../components/Artwork'
import { CATS } from '../data/categories'
import { AREA, inArea } from '../data/lokasi'

export default function Home({ items, role }) {
  const [q,setQ] = useState(''), [type,setType] = useState(''), [cat,setCat] = useState(''), [date,setDate] = useState(''), [area,setArea] = useState('')
  const go = (t) => role === 'admin' ? '/admin' : !role ? '/masuk' : role === 'staff' ? '/lapor/temuan' : '/lapor/' + t
  const list = items.filter(i => (!type || i.type === type) && (!cat || i.cat === cat) && (!date || i.date === date) && (!area || inArea(i.loc, area)) && (i.name+' '+i.loc).toLowerCase().includes(q.trim().toLowerCase()))
  const tabs = [['','Semua'],['hilang','Hilang'],['temuan','Temuan']]
  return <>
    <section className="hero">
      <div className="hero-copy"><span className="hero-label"><Landmark size={15}/> Layanan Fakultas Fasilkom-TI</span>
        <h1>Barang Hilang <i>&amp; Temuan</i></h1><p>Layanan untuk mahasiswa, dosen, dan tenaga kependidikan Fasilkom-TI USU. Cari laptop, charger, KTM, atau jaket yang tertinggal di pendopo, lab, ruang kelas, dan croner.</p>
        <div className="row"><a className="btn gold" href="#laporan">Jelajahi laporan <ArrowDown size={16}/></a>
        <Link className="btn ghost" to={go('hilang')}>{role === 'admin' ? 'Buka dasbor' : 'Buat laporan'} <ArrowUpRight size={15}/></Link></div>
      </div><div className="campus"><Artwork kind="kampus" label="Ilustrasi gedung kampus di antara pepohonan"/></div>
    </section>
    <section className="cta" aria-label="Buat laporan">
      <Link to={go('hilang')} className="cta-card lost"><span className="cta-icon"><SearchX size={26}/></span><span><b>Saya kehilangan barang</b><small>Laptop, charger, KTM, atau kunci motor? Laporkan agar penemu bisa menghubungi Anda</small></span><ArrowUpRight size={18}/></Link>
      <Link to={go('temuan')} className="cta-card found"><span className="cta-icon"><HandHeart size={26}/></span><span><b>Saya menemukan barang</b><small>Laporkan atau titipkan ke satpam atau petugas Fasilkom-TI</small></span><ArrowUpRight size={18}/></Link>
    </section>
    <section id="laporan"><div className="section-heading"><div><small className="eyebrow accent">Papan informasi Fasilkom-TI</small><h2>Jelajahi laporan</h2></div><span className="result-count">{list.length} laporan</span></div>
    <div className="tools"><div className="tabs" role="group" aria-label="Jenis laporan">{tabs.map(([v,label])=><button key={v} aria-pressed={type===v} onClick={()=>setType(v)}>{label}</button>)}</div>
      <div className="filters"><div className="search"><Search size={17}/><input aria-label="Cari barang atau lokasi" placeholder="Cari mis. charger, Lab, Pendopo..." value={q} onChange={e=>setQ(e.target.value)}/></div>
      <div className="select"><SlidersHorizontal size={15}/><select aria-label="Kategori" value={cat} onChange={e=>setCat(e.target.value)}><option value="">Semua kategori</option>{CATS.map(c=><option key={c}>{c}</option>)}</select></div>
      <input type="date" aria-label="Tanggal laporan" value={date} onChange={e=>setDate(e.target.value)}/></div></div>
    <div className="area-chips" role="group" aria-label="Area sekitar Fasilkom-TI"><span className="area-label"><MapPin size={14}/>Area Fasilkom-TI</span>{[['', 'Semua'], ...AREA.map(a => [a.id, a.label]), ['lainnya', 'Lainnya']].map(([v, l]) => <button key={v} aria-pressed={area === v} onClick={() => setArea(v)}>{l}</button>)}</div>
    {list.length ? <div className="grid">{list.map(i=><ItemCard key={i.id} item={i}/>)}</div> : <div className="box empty"><Search/><h3>Tidak ada laporan yang cocok</h3><button className="btn alt" onClick={()=>{setType('');setCat('');setQ('');setDate('');setArea('')}}>Hapus filter</button></div>}
    <aside className="note tips" aria-label="Tips"><b>Tips untuk barang elektronik.</b> Catat merek, warna, dan nomor seri laptop atau charger sebelum melapor. Ciri ini sebaiknya ditulis di kolom ciri khusus (rahasia), bukan di deskripsi publik.</aside>
    </section>
  </>
}
