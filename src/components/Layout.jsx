import { Link, NavLink, useNavigate } from 'react-router-dom'
import { Search, Bell, User, LogOut, Wallet, Key, CreditCard, Smartphone, Umbrella, Package, GlassWater } from 'lucide-react'

const icons = { Dompet: Wallet, Kunci: Key, Kartu: CreditCard, Elektronik: Smartphone, Payung: Umbrella, 'Botol Minum': GlassWater, Lainnya: Package }
export const CatIcon = ({ cat, size = 32 }) => { const I = icons[cat] || Package; return <I size={size} /> }

export function Navbar({ role, setRole }) {
  const nav = useNavigate()
  return (
    <header className="nav"><div className="bar">
      <Link to="/" className="logo"><Search size={20} />FindBack</Link>
      <nav>
        <NavLink to="/" end>Beranda</NavLink>
        {role === 'user' && <>
          <NavLink to="/lapor/hilang">Lapor Hilang</NavLink>
          <NavLink to="/lapor/temuan">Lapor Temuan</NavLink>
          <NavLink to="/notifikasi"><Bell size={16} />Notifikasi</NavLink>
          <NavLink to="/profil"><User size={16} />Profil</NavLink>
        </>}
        {role === 'staff' && <NavLink to="/petugas">Dashboard Petugas</NavLink>}
        {role === 'admin' && <NavLink to="/admin">Dashboard Admin</NavLink>}
      </nav>
      {role
        ? <button className="btn sm alt" onClick={() => { setRole(null); nav('/') }}><LogOut size={16} />Keluar</button>
        : <Link className="btn sm" to="/masuk">Masuk</Link>}
    </div></header>
  )
}

// Pembatas halaman berdasarkan peran
export function Need({ role, roles, children }) {
  if (roles.includes(role)) return children
  return <div className="box narrow"><p>Kamu perlu masuk dulu untuk membuka halaman ini.</p><Link className="btn" to="/masuk">Masuk</Link></div>
}