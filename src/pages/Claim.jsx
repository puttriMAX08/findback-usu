import { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Need } from '../components/Layout'

export function Claim({ role, items, upd }) {
  const { id } = useParams(), nav = useNavigate()
  const it = items.find((i) => i.id == id)
  const submit = (e) => {
    e.preventDefault()
    upd(id, { status: 'Klaim diproses', log: [...it.log, 'Klaim diajukan, menunggu verifikasi'] })
    nav(`/klaim/${id}/chat`)
  }
  if (!it) return <p>Barang tidak ditemukan.</p>
  return (
    <Need role={role} roles={['user']}>
      <form className="box narrow" onSubmit={submit}>
        <h1>Ajukan klaim</h1><p className="meta">{it.name} · {it.loc}</p>
        <label>Sebutkan ciri khusus barang</label><textarea required rows="3" />
        <label>Isi atau tanda lain yang hanya diketahui pemilik</label><textarea required rows="3" />
        <label>Bukti pendukung (opsional)</label><input type="file" />
        <p className="note">Jika ada beberapa klaim, penilaian berdasarkan bukti, bukan urutan pengajuan.</p>
        <button className="btn" style={{ marginTop: 16 }}>Kirim klaim</button>
      </form>
    </Need>
  )
}

export function Chat({ role, items, upd }) {
  const { id } = useParams(), nav = useNavigate()
  const it = items.find((i) => i.id == id)
  const [msgs, setMsgs] = useState([{ me: false, t: 'Halo, tolong jelaskan ciri khusus barangnya ya.' }])
  const [t, setT] = useState('')
  const send = (text, me = true) => text.trim() && setMsgs((m) => [...m, { me, t: text }])
  const decide = (ok) => {
    upd(id, { status: ok ? 'Klaim disetujui' : 'Dititipkan ke petugas', log: [...it.log, ok ? 'Klaim disetujui' : 'Klaim ditolak: ' + t] })
    send(ok ? 'Klaim disetujui. Silakan ambil barang di lokasi yang disepakati.' : 'Klaim ditolak: ' + t)
    setT('')
  }
  if (!it) return <p>Barang tidak ditemukan.</p>
  return (
    <Need role={role} roles={['user', 'staff']}>
      <div className="box narrow">
        <h1>Chat klaim</h1><p className="meta">{it.name} · {it.status}</p>
        <div className="chat">{msgs.map((m, i) => <div key={i} className={'msg' + (m.me ? ' me' : '')}>{m.t}</div>)}</div>
        <form className="row" onSubmit={(e) => { e.preventDefault(); send(t); setT('') }}>
          <input style={{ flex: 1 }} placeholder="Tulis pesan" value={t} onChange={(e) => setT(e.target.value)} /><button className="btn">Kirim</button>
        </form>
        {role === 'staff' && it.status === 'Klaim diproses' && <div className="row" style={{ marginTop: 12 }}>
          <button className="btn alt sm" onClick={() => send('Mohon kirim bukti tambahan.')}>Minta bukti</button>
          <button className="btn sm" onClick={() => decide(true)}>Setujui</button>
          <button className="btn alt sm" disabled={!t.trim()} onClick={() => decide(false)}>Tolak (isi alasan)</button></div>}
        {it.status === 'Klaim disetujui' && <button className="btn" style={{ marginTop: 12 }} onClick={() => nav(`/serah-terima/${id}`)}>Lanjut ke serah terima</button>}
        <p className="note" style={{ marginTop: 12 }}>Chat ini tidak membutuhkan nomor WhatsApp pribadi.</p>
      </div>
    </Need>
  )
}