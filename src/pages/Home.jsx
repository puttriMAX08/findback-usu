import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowRight, Search, SlidersHorizontal, SearchX, HandHeart, MapPin } from 'lucide-react'
import ItemCard from '../components/ItemCard'
import DateInput from '../components/DateInput'
import Pagination, { usePagination } from '../components/Pagination'
import { Artwork } from '../assets/Artwork'
import { useCatalog } from '../hooks/useCatalog'

export default function Home({ items, role, catalog }) {
  const [q,setQ] = useState(''), [type,setType] = useState(''), [cat,setCat] = useState(''), [date,setDate] = useState(''), [area,setArea] = useState('')
  const [archive,setArchive]=useState(false)
  const go = (t) => role === 'admin' ? '/admin' : !role ? '/masuk?next=' + encodeURIComponent('/lapor/' + t) : '/lapor/' + t
  const { list, pending, error } = useCatalog(items, { q, type, cat, date, area, archive })
  const filterKey = `${q}|${type}|${cat}|${date}|${area}|${archive}`
  const paging = usePagination(list, 9, filterKey)
  const areas = [['', 'Semua'], ...catalog.areas.map(a => [a.id, a.label]), ['lainnya', 'Lainnya']]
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
    <section id="laporan"><div className="section-heading"><div><h2>Daftar barang</h2></div></div>
    <div className="section-tabs" role="group" aria-label="Status laporan">{[[false,'Laporan aktif'],[true,'Arsip']].map(([value,label])=><button key={label} aria-pressed={archive===value} onClick={()=>setArchive(value)}>{label}</button>)}<span className="result-count" aria-live="polite"><span className="result-dot" aria-hidden="true"/><strong>{list.length}</strong><span>laporan</span></span></div>
    <div className="tools"><div className="tabs" role="group" aria-label="Jenis laporan">{tabs.map(([v,label])=><button key={v} aria-pressed={type===v} onClick={()=>setType(v)}>{label}</button>)}</div>
      <div className="filters"><div className="search"><Search size={17}/><input aria-label="Cari barang atau lokasi" placeholder="Cari mis. charger, Lab, Pendopo..." value={q} onChange={e=>setQ(e.target.value)}/></div>
      <div className="select"><SlidersHorizontal size={15}/><select aria-label="Kategori" value={cat} onChange={e=>setCat(e.target.value)}><option value="">Semua kategori</option>{catalog.categories.map(c=><option key={c}>{c}</option>)}</select></div>
      <DateInput className="filter-date" ariaLabel="Tanggal laporan (dd/mm/yyyy)" value={date} onChange={setDate} clearable /></div></div>
    <div className="area-chips" role="group" aria-label="Area sekitar Fasilkom-TI"><span className="area-label"><MapPin size={14}/>Area Fasilkom-TI</span>{areas.map(([v, l]) => <button key={v} aria-pressed={area === v} onClick={() => setArea(v)}>{l}</button>)}</div>
    <div className="area-select"><MapPin size={15} aria-hidden="true"/><select aria-label="Area sekitar Fasilkom-TI" value={area} onChange={e=>setArea(e.target.value)}>
      {areas.map(([value,label])=><option key={value} value={value}>{value ? label : 'Semua area Fasilkom-TI'}</option>)}
    </select></div>
    {error ? <p className="box" role="alert">{error}</p> : pending && !list.length ?
      <p className="box fb-inline-loading" role="status">Memuat daftar barang.</p> : list.length ? <>
        <div className="grid" aria-busy={pending}>{paging.pagedItems.map(i=><ItemCard key={i.id} item={i}/>)}</div>
        <Pagination
          page={paging.page}
          totalPages={paging.totalPages}
          totalItems={paging.totalItems}
          pageSize={paging.pageSize}
          onPage={paging.setPage}
          label="laporan"
          scrollTargetId="laporan"
        />
      </> : <div className="box empty"><Search/><h3>Tidak ada laporan yang cocok</h3><button className="btn alt" onClick={()=>{setType('');setCat('');setQ('');setDate('');setArea('')}}>Hapus filter</button></div>}
    </section>
  </>
}
