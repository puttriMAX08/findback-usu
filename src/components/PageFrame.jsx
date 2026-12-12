import { Link, useLocation } from 'react-router-dom'
import { ChevronRight, Landmark } from 'lucide-react'
import { roles } from './Layout'

const pages = {barang:'Detail barang',masuk:'Masuk',daftar:'Pendaftaran',profil:'Profil',chat:'Chat sesama akun',notifikasi:'Notifikasi',lapor:'Buat laporan',laporan:'Edit laporan',klaim:'Klaim barang','serah-terima':'Serah terima',petugas:'Dasbor petugas',admin:'Dasbor admin'}
export function Breadcrumb({role}) {
  const {pathname} = useLocation()
  if(pathname==='/') return null
  return <div className="crumb"><Link to="/">Beranda</Link><ChevronRight size={14}/><span>{pathname.endsWith('/chat') ? 'Chat klaim' : pages[pathname.split('/')[1]]}</span>{role && <strong>{roles[role]}</strong>}</div>
}
export function Footer() {
  return <footer><div className="wrap"><span><Landmark size={16}/>Fasilkom-TI Universitas Sumatera Utara</span><span>Fakultas Ilmu Komputer dan Teknologi Informasi · FindBack</span></div></footer>
}
