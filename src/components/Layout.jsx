import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Menu, ArrowUpRight, BookOpen, X, Landmark, PackageSearch, LogIn, Bell, MessageSquare, User, LogOut, Wallet, Key, CreditCard, Smartphone, Umbrella, Package, GlassWater, Laptop, Shirt, Moon, Sun, Home as HomeIcon, PlusCircle, Briefcase } from 'lucide-react'

const icons = { Dompet: Wallet, Kunci: Key, Kartu: CreditCard, Elektronik: Smartphone, Payung: Umbrella, 'Botol Minum': GlassWater, 'Laptop & Aksesori': Laptop, 'Jaket & Almamater': Shirt, Buku: BookOpen, Lainnya: Package }
export const CatIcon = ({ cat, size = 32 }) => { const Icon = icons[cat] || Package; return <Icon size={size} /> }
export const roles = { user: 'Mahasiswa', staff: 'Petugas', admin: 'Admin' }

export function Navbar({ role, user, logout, unreadNotices = 0, chatUnread = 0 }) {
  const nav = useNavigate()
  const [open,setOpen] = useState(false)
  const [dark,setDark] = useState(()=>localStorage.getItem('findback-theme')==='dark')
  const guide = useRef(null)
  const alertCount = unreadNotices
  useEffect(()=>{
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('findback-theme', dark ? 'dark' : 'light')
  },[dark])
  return <>
    <div className="utility"><div className="wrap"><span><Landmark size={14}/>Fasilkom-TI Universitas Sumatera Utara</span><Link to="/panduan" className="utility-link">Panduan &amp; FAQ <ArrowUpRight size={13}/></Link></div></div>
    <header className="nav"><div className={`bar wrap${role === 'staff' ? ' is-staff' : !role ? ' is-guest' : ''}`}>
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
        {(role === 'user' || role === 'staff') && <NavLink to="/profil" className="nav-profile-mobile"><User size={16} />Profil</NavLink>}
        {role === 'staff' && <NavLink to="/petugas"><Briefcase size={15} />Layanan</NavLink>}
        {role === 'admin' && <NavLink to="/admin">Dasbor Admin</NavLink>}
      </nav>
      <div className="nav-actions">
        <button className="theme-toggle" aria-label={dark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'} aria-pressed={dark} onClick={()=>setDark(v=>!v)}>{dark?<Sun size={18}/>:<Moon size={18}/>}</button>
        {(role === 'user' || role === 'staff') && (
          <NavLink to="/profil" className="session-pill" title={`Profil ${user?.name || ''}`}>
            <User size={15} />
            <span>{user?.name}</span>
          </NavLink>
        )}
        {role === 'admin' && <span className="session-name">{user?.name}</span>}
        {role ? <button className="btn sm alt" onClick={async () => { if(await logout()) {setOpen(false);nav('/')} }}><LogOut size={16}/>Keluar</button> : <>
          <Link className="btn sm alt nav-register-btn" to="/daftar">Daftar</Link>
          <Link className="btn sm" to="/masuk"><LogIn size={16}/>Masuk</Link>
        </>}
      </div>
    </div></header>
    <dialog ref={guide} className="guide"><div className="row"><BookOpen/><h2>Panduan layanan</h2><button aria-label="Tutup panduan" onClick={() => guide.current.close()}><X/></button></div><ol><li><b>Cari barang.</b> Telusuri laporan berdasarkan nama, area Fasilkom-TI (pendopo, lab, ruang kelas, koridor), kategori, atau tanggal.</li><li><b>Buat atau balas laporan.</b> Laporkan barang hilang/temuan, atau klik <em>Saya menemukan barang ini</em> langsung dari halaman laporan kehilangan.</li><li><b>Klaim &amp; serah terima.</b> Ajukan klaim dengan ciri khusus, lalu ikuti verifikasi dan pertukaran kode 6 digit saat bertemu langsung.</li></ol></dialog>
  </>
}

export function MobileBottomNav({ role, unreadNotices = 0, chatUnread = 0 }) {
  const [reportSheet, setReportSheet] = useState(false)
  if (role === 'admin') return null
  return (
    <>
      {reportSheet && (
        <div className="mob-sheet-backdrop" onClick={() => setReportSheet(false)}>
          <div className="mob-sheet" onClick={e => e.stopPropagation()} role="dialog" aria-label="Pilih jenis laporan">
            <strong>Buat Laporan Baru</strong>
            <div className="mob-sheet-actions">
              <Link className="msg-action-btn is-primary" to="/lapor/hilang" onClick={() => setReportSheet(false)}>Lapor Barang Hilang</Link>
              <Link className="msg-action-btn" to="/lapor/temuan" onClick={() => setReportSheet(false)}>Lapor Barang Temuan</Link>
            </div>
          </div>
        </div>
      )}
      <nav className="mob-nav" aria-label="Navigasi cepat mobile">
        <NavLink to="/" end className={({ isActive }) => `mob-nav-item${isActive ? ' is-active' : ''}`}>
          <HomeIcon size={19} /><span>Beranda</span>
        </NavLink>
        {role === 'user' || role === 'staff' ? (
          <button type="button" className="mob-nav-item" onClick={() => setReportSheet(v => !v)}>
            <PlusCircle size={19} /><span>Lapor</span>
          </button>
        ) : (
          <NavLink to="/masuk" className={({ isActive }) => `mob-nav-item${isActive ? ' is-active' : ''}`}>
            <LogIn size={19} /><span>Masuk</span>
          </NavLink>
        )}
        {(role === 'user' || role === 'staff') && (
          <>
            <NavLink to="/chat" className={({ isActive }) => `mob-nav-item${isActive ? ' is-active' : ''}`}>
              <span className="mob-icon-wrap"><MessageSquare size={19} />{chatUnread > 0 && <em className="mob-badge">{chatUnread}</em>}</span>
              <span>Chat</span>
            </NavLink>
            <NavLink to="/notifikasi" className={({ isActive }) => `mob-nav-item${isActive ? ' is-active' : ''}`}>
              <span className="mob-icon-wrap"><Bell size={19} />{unreadNotices > 0 && <em className="mob-badge">{unreadNotices}</em>}</span>
              <span>Notif</span>
            </NavLink>
            {role === 'staff' ? (
              <NavLink to="/petugas" className={({ isActive }) => `mob-nav-item${isActive ? ' is-active' : ''}`}>
                <Briefcase size={19} /><span>Layanan</span>
              </NavLink>
            ) : (
              <NavLink to="/profil" className={({ isActive }) => `mob-nav-item${isActive ? ' is-active' : ''}`}>
                <User size={19} /><span>Profil</span>
              </NavLink>
            )}
          </>
        )}
      </nav>
    </>
  )
}

export function Need({ role, roles, children }) {
  const { pathname, search } = useLocation()
  if (roles.includes(role)) return children
  const next = encodeURIComponent(pathname + search)
  return <div className="box narrow"><h1>Akses layanan</h1><p>Masuk dengan peran yang sesuai untuk membuka halaman ini.</p><Link className="btn" to={'/masuk?next=' + next}>Masuk</Link></div>
}
