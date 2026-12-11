import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowRight, Search, SlidersHorizontal, SearchX, HandHeart, MapPin } from 'lucide-react'
import ItemCard from '../components/ItemCard'
import { Artwork } from '../components/Artwork'
import { CATS } from '../data/categories'
import { AREA, inArea } from '../data/lokasi'

export default function Home({ items, role }) {
  const [q,setQ] = useState(''), [type,setType] = useState(''), [cat,setCat] = useState(''), [date,setDate] = useState(''), [area,setArea] = useState('')
  const [archive,setArchive]=useState(false)
  const go = (t) => role === 'admin' ? '/admin' : !role ? '/masuk?next=' + encodeURIComponent('/lapor/' + t) : '/lapor/' + t
  const list = items.filter(i => !i.cancelled && i.inArchive===archive && (!type || i.type === type) && (!cat || i.cat === cat) && (!date || i.date === date) && (!area || inArea(i.loc, area)) && (i.name+' '+i.loc).toLowerCase().includes(q.trim().toLowerCase()))
  const areas = [['', 'Semua'], ...AREA.map(a => [a.id, a.label]), ['lainnya', 'Lainnya']]
  const tabs = [['','Semua'],['hilang','Hilang'],['temuan','Temuan']]
  return <>
    <section className="hero">
      <div className="hero-copy"><h1>Barang hilang<br/><i>&amp; temuan</i></h1>
        <p>Telusuri laporan barang di lingkungan Fasilkom-TI USU.</p>
        <a className="hero-link" href="#laporan">Lihat daftar barang <ArrowDown size={16}/></a>
      </div><div className="campus"><Artwork kind="kampus" label="Ilustrasi gedung kampus di antara pepohonan"/></div>
    </section>
    {(role !== 'admin') && <section className="cta" aria-label="Buat laporan">
      <Link to={go('hilang')} className="cta-card lost"><span className="cta-icon"><SearchX size={23} aria-hidden="true"/></span><span className="cta-copy"><b>Saya kehilangan barang</b><small>Cantumkan lokasi terakhir dan ciri barang.</small></span><ArrowRight className="cta-arrow" size={20} aria-hidden="true"/></Link>
      <Link to={go('temuan')} className="cta-card found"><span className="cta-icon"><HandHeart size={23} aria-hidden="true"/></span><span className="cta-copy"><b>Saya menemukan barang</b><small>Catat temuan atau titipkan kepada petugas.</small></span><ArrowRight className="cta-arrow" size={20} aria-hidden="true"/></Link>
    </section>}
    <section id="laporan"><div className="section-heading"><div><h2>Daftar barang</h2></div><span className="result-count" aria-live="polite"><strong>{list.length}</strong><span>laporan</span></span></div>
    <div className="section-tabs" role="group" aria-label="Status laporan">{[[false,'Laporan aktif'],[true,'Arsip']].map(([value,label])=><button key={label} aria-pressed={archive===value} onClick={()=>setArchive(value)}>{label}</button>)}</div>
    <div className="tools"><div className="tabs" role="group" aria-label="Jenis laporan">{tabs.map(([v,label])=><button key={v} aria-pressed={type===v} onClick={()=>setType(v)}>{label}</button>)}</div>
      <div className="filters"><div className="search"><Search size={17}/><input aria-label="Cari barang atau lokasi" placeholder="Cari mis. charger, Lab, Pendopo..." value={q} onChange={e=>setQ(e.target.value)}/></div>
      <div className="select"><SlidersHorizontal size={15}/><select aria-label="Kategori" value={cat} onChange={e=>setCat(e.target.value)}><option value="">Semua kategori</option>{CATS.map(c=><option key={c}>{c}</option>)}</select></div>
      <input type="date" aria-label="Tanggal laporan" value={date} onChange={e=>setDate(e.target.value)}/></div></div>
    <div className="area-chips" role="group" aria-label="Area sekitar Fasilkom-TI"><span className="area-label"><MapPin size={14}/>Area Fasilkom-TI</span>{areas.map(([v, l]) => <button key={v} aria-pressed={area === v} onClick={() => setArea(v)}>{l}</button>)}</div>
    <div className="area-select"><MapPin size={15} aria-hidden="true"/><select aria-label="Area sekitar Fasilkom-TI" value={area} onChange={e=>setArea(e.target.value)}>
      {areas.map(([value,label])=><option key={value} value={value}>{value ? label : 'Semua area Fasilkom-TI'}</option>)}
    </select></div>
    {list.length ? <div className="grid">{list.map(i=><ItemCard key={i.id} item={i}/>)}</div> : <div className="box empty"><Search/><h3>Tidak ada laporan yang cocok</h3><button className="btn alt" onClick={()=>{setType('');setCat('');setQ('');setDate('');setArea('')}}>Hapus filter</button></div>}
    </section>
  </>
}
