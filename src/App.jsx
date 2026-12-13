import { useBackend } from './hooks/useBackend'
import { Routes, Route, useLocation } from 'react-router-dom'
import { Navbar, MobileBottomNav } from './components/Layout'

import { Breadcrumb, Footer } from './components/PageFrame'
import Home from './pages/Home'
import Detail from './pages/Detail'
import { Login, Register } from './pages/Auth'
import { Profile, Notifications } from './pages/Profile'
import Report from './pages/Report'
import { Claim, Chat } from './pages/Claim'
import ChatCenter from './pages/ChatCenter'
import Handover from './pages/Handover'
import { Staff, Admin } from './pages/Dashboard'
import DevWaOutbox from './pages/DevWaOutbox'

export default function App() {
  const location=useLocation()
  const p = useBackend()
  const role = p.role
  const isDedicatedAdmin = p.ready && role === 'admin' && (location.pathname.startsWith('/admin') || location.pathname === '/notifikasi')

  if (isDedicatedAdmin) {
    return (
      <Routes>
        <Route path="/notifikasi" element={<Admin initialSection="notifications" {...p} />} />
        <Route path="/admin/*" element={<Admin {...p} />} />
        <Route path="/admin" element={<Admin {...p} />} />
      </Routes>
    )
  }

  return (
    <>
      <Navbar {...p} />
      <main className="wrap">
        <Breadcrumb role={role}/>
        {p.error && <div className="notice-error" role="alert">{p.error}<button onClick={()=>p.setError('')}>Tutup</button></div>}
        {p.ready ? <Routes>
          <Route path="/" element={<Home {...p} />} />
          <Route path="/barang/:id" element={<Detail {...p} />} />
          <Route path="/masuk" element={<Login {...p} />} />
          <Route path="/daftar" element={<Register {...p} />} />
          <Route path="/profil" element={<Profile {...p} />} />
          <Route path="/chat" element={<ChatCenter {...p} />} />
          <Route path="/notifikasi" element={<Notifications {...p} />} />
          <Route path="/lapor/:type" element={<Report key={location.key} {...p} />} />
          <Route path="/laporan/:id/edit" element={<Report key={location.key} {...p} />} />
          <Route path="/klaim/:id" element={<Claim {...p} />} />
          <Route path="/klaim/:id/chat" element={<Chat key={location.key} {...p} />} />
          <Route path="/serah-terima/:id" element={<Handover {...p} />} />
          <Route path="/petugas" element={<Staff {...p} />} />
          <Route path="/admin" element={<Admin {...p} />} />
          <Route path="/dev/wa-outbox" element={<DevWaOutbox {...p} />} />
        </Routes> : <p>Menghubungkan ke layanan FindBack…</p>}
      </main>
      <Footer/>
      <MobileBottomNav {...p} />
    </>
  )
}
