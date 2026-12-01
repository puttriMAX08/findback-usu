import { useState } from 'react'
import { Routes, Route } from 'react-router-dom'
import { Navbar } from './components/Layout'
import { seed } from './data/mock'
import Home from './pages/Home'
import Detail from './pages/Detail'
import { Login, Register } from './pages/Auth'
import { Profile, Notifications } from './pages/Profile'
import Report from './pages/Report'
import { Claim, Chat } from './pages/Claim'
import Handover from './pages/Handover'
import { Staff, Admin } from './pages/Dashboard'

export default function App() {
  const [role, setRole] = useState(null) // null | 'user' | 'staff' | 'admin'
  const [items, setItems] = useState(seed)
  const addItem = (i) => setItems([i, ...items])
  const upd = (id, p) => setItems(items.map((x) => (x.id == id ? { ...x, ...p } : x)))
  const del = (id) => setItems(items.filter((x) => x.id != id))
  const p = { role, setRole, items, addItem, upd, del }
  return (
    <>
      <Navbar {...p} />
      <main className="wrap">
        <Routes>
          <Route path="/" element={<Home {...p} />} />
          <Route path="/barang/:id" element={<Detail {...p} />} />
          <Route path="/masuk" element={<Login {...p} />} />
          <Route path="/daftar" element={<Register {...p} />} />
          <Route path="/profil" element={<Profile {...p} />} />
          <Route path="/notifikasi" element={<Notifications {...p} />} />
          <Route path="/lapor/:type" element={<Report {...p} />} />
          <Route path="/klaim/:id" element={<Claim {...p} />} />
          <Route path="/klaim/:id/chat" element={<Chat {...p} />} />
          <Route path="/serah-terima/:id" element={<Handover {...p} />} />
          <Route path="/petugas" element={<Staff {...p} />} />
          <Route path="/admin" element={<Admin {...p} />} />
        </Routes>
      </main>
    </>
  )
}