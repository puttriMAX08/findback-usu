import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Menu, ArrowUpRight, BookOpen, X, Landmark, PackageSearch, LogIn, Bell, MessageSquare, User, LogOut, Wallet, Key, CreditCard, Smartphone, Umbrella, Package, GlassWater, Laptop, Shirt, Moon, Sun } from 'lucide-react'

const icons = { Dompet: Wallet, Kunci: Key, Kartu: CreditCard, Elektronik: Smartphone, Payung: Umbrella, 'Botol Minum': GlassWater, 'Laptop & Aksesori': Laptop, 'Jaket & Almamater': Shirt, Buku: BookOpen, Lainnya: Package }
export const CatIcon = ({ cat, size = 32 }) => { const Icon = icons[cat] || Package; return <Icon size={size} /> }
export const roles = { user: 'Mahasiswa', staff: 'Petugas', admin: 'Admin' }

export function Navbar({ role, user, logout, unreadNotices = 0, matches = [], chatUnread = 0 }) {
  const nav = useNavigate()
  const [open,setOpen] = useState(false)
  const [dark,setDark] = useState(()=>localStorage.getItem('findback-theme')==='dark')
  const guide = useRef(null)
  const alertCount = unreadNotices + matches.length
  useEffect(()=>{
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('findback-theme', dark ? 'dark' : 'light')
  },[dark])
  return <>
    <div className="utility"><div className="wrap"><span><Landmark size={14}/>Fasilkom-TI Universitas Sumatera Utara</span><button onClick={() => guide.current.showModal()}>Panduan layanan <ArrowUpRight size={13}/></button></div></div>
    <header className="nav"><div className="bar wrap">
      <Link to="/" className="logo"><span className="brandmark"><PackageSearch size={28}/></span><span>FindBack <em>Fasilkom-TI</em><small>Universitas Sumatera Utara</small></span></Link>
      <button className="menu-toggle" aria-label={open ? 'Tutup menu' : 'Buka menu'} aria-controls="site-nav" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?<X/>:<Menu/>}</button>
      <nav id="site-nav" className={open?'is-open':''} onClick={()=>setOpen(false)} aria-label="Navigasi utama">
        <NavLink to="/" end>Beranda</NavLink>
        {(role === 'user' || role === 'staff') && <>
          <NavLink to="/lapor/hilang">Lapor Hilang</NavLink>
          <NavLink to="/lapor/temuan">Lapor Temuan</NavLink>
        </>}
        {role && <>
          {role !== 'admin' && <NavLink to="/chat"><MessageSquare size={16} />Chat{chatUnread > 0 && <span className="nav-badge chat-badge" aria-label={chatUnread + ' pesan baru'}>{chatUnread}</span>}</NavLink>}
          <NavLink to="/notifikasi"><Bell size={16} />Notifikasi{alertCount > 0 && <span className="nav-badge" aria-label={alertCount + ' pemberitahuan'}>{alertCount}</span>}</NavLink>
        </>}
        {(role === 'user' || role === 'staff') && <NavLink to="/profil"><User size={16} />Profil</NavLink>}
        {role === 'staff' && <NavLink to="/petugas">Dasbor Petugas</NavLink>}
        {role === 'admin' && <NavLink to="/admin">Dasbor Admin</NavLink>}
      </nav>
      <button className="theme-toggle" aria-label={dark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'} aria-pressed={dark} onClick={()=>setDark(v=>!v)}>{dark?<Sun size={18}/>:<Moon size={18}/>}</button>
      {role && <span className="session-name">{user.name}</span>}{role ? <button className="btn sm alt" onClick={async () => { if(await logout()) {setOpen(false);nav('/')} }}><LogOut size={16}/>Keluar</button> : <Link className="btn sm" to="/masuk"><LogIn size={16}/>Masuk</Link>}
    </div></header>
    <dialog ref={guide} className="guide"><div className="row"><BookOpen/><h2>Panduan layanan</h2><button aria-label="Tutup panduan" onClick={() => guide.current.close()}><X/></button></div><ol><li><b>Cari barang.</b> Telusuri laporan berdasarkan nama, area Fasilkom-TI (pendopo, lab, ruang kelas, koridor), kategori, atau tanggal.</li><li><b>Buat atau balas laporan.</b> Laporkan barang hilang/temuan, atau klik <em>Saya menemukan barang ini</em> langsung dari halaman laporan kehilangan.</li><li><b>Klaim &amp; serah terima.</b> Ajukan klaim dengan ciri khusus, lalu ikuti verifikasi dan pertukaran kode 6 digit saat bertemu langsung.</li></ol></dialog>
  </>
}

export function Need({ role, roles, children }) {
  const { pathname, search } = useLocation()
  if (roles.includes(role)) return children
  const next = encodeURIComponent(pathname + search)
  return <div className="box narrow"><h1>Akses layanan</h1><p>Masuk dengan peran yang sesuai untuk membuka halaman ini.</p><Link className="btn" to={'/masuk?next=' + next}>Masuk</Link></div>
}
