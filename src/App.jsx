// Router utama aplikasi: memisahkan layout Dedicated Admin dari layout Pengguna/Petugas
import { useEffect } from 'react'
import { useBackend } from './hooks/useBackend'
import { Link, Routes, Route, useLocation } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Navbar, MobileBottomNav } from './components/Layout'
import LiveAlerts from './components/LiveAlerts'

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
import Guide from './pages/Guide'

// Indikator mengambang saat proses mutasi API berlangsung
function ActionProgress() {
  return <div className="fb-progress" role="status">
    <span className="fb-spinner" aria-hidden="true" /> Sedang memproses…
  </div>
}

// Komponen root yang mengatur seluruh rute halaman dan menyuntikkan state backend
export default function App() {
  const location=useLocation()
  const p = useBackend()
  const role = p.role
  const fileId = location.pathname.match(/^\/(?:klaim|barang)\/(\d+)(?:\/chat)?$/)?.[1]
  const mediationId = role === 'admin' && fileId && (location.state?.mediationId ||
    p.items.find(i => String(i.id) === fileId && (i.arbitration || i.handoverHeld || i.claims.some(c => c.appeal)))?.id)
  useEffect(() => {
    if (mediationId) window.scrollTo(0, 0)
  }, [mediationId, location.key])
  const isDedicatedAdmin = p.ready && role === 'admin' && (location.pathname.startsWith('/admin') || location.pathname === '/notifikasi')

  if (isDedicatedAdmin) {
    return (
      <>
      {p.processing && <ActionProgress />}
      <LiveAlerts {...p} />
      <Routes>
        <Route path="/notifikasi" element={<Admin initialSection="notifications" {...p} />} />
        <Route path="/admin/*" element={<Admin {...p} />} />
        <Route path="/admin" element={<Admin {...p} />} />
      </Routes>
      </>
    )
  }

  return (
    <>
      {p.processing && <ActionProgress />}
      <LiveAlerts {...p} />
      <Navbar {...p} />
      <main className="wrap">
        <Breadcrumb role={role}/>
        {mediationId && <Link className="btn alt sm" style={{ marginBottom: 14 }} replace to={'/admin?mediasi=' + encodeURIComponent(mediationId)}>
          <ArrowLeft size={16} /> Kembali ke Mediasi &amp; Keberatan · Bukti &amp; Klaim
        </Link>}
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
          <Route path="/panduan" element={<Guide {...p} />} />
          <Route path="/dev/wa-outbox" element={<DevWaOutbox {...p} />} />
        </Routes> : <p className="fb-initial" role="status">
          <span className="fb-spinner" aria-hidden="true" />
          {p.error ? 'Mencoba menghubungkan kembali…' : 'Memuat FindBack…'}
        </p>}
      </main>
      <Footer/>
      <MobileBottomNav {...p} />
    </>
  )
}
