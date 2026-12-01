import { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Need } from '../components/Layout'

export default function Handover({ role, items, upd }) {
  const { id } = useParams(), nav = useNavigate()
  const it = items.find((i) => i.id == id)
  const [code] = useState(() => String(Math.floor(100000 + Math.random() * 900000)))
  const [checked, setChecked] = useState(false), [input, setInput] = useState(''), [a, setA] = useState(false), [b, setB] = useState(false)
  const finish = () => { upd(id, { status: 'Dikembalikan', log: [...it.log, 'Barang dikembalikan ke pemilik'] }); nav(`/barang/${id}`) }
  if (!it) return <p>Barang tidak ditemukan.</p>
  return (
    <Need role={role} roles={['user', 'staff']}>
      <div className="two">
        <div className="box"><h2>1. Pemilik</h2>
          <p>Periksa barang secara langsung. Setelah sesuai, minta kode pengambilan.</p>
          {!checked ? <button className="btn" onClick={() => setChecked(true)}>Barang sudah saya periksa</button> : <div className="code">{code}</div>}
          <label className="inline"><input type="checkbox" checked={a} onChange={(e) => setA(e.target.checked)} />Saya sudah menerima barang</label></div>
        <div className="box"><h2>2. Penemu / Petugas</h2>
          <label>Masukkan kode dari pemilik</label><input value={input} onChange={(e) => setInput(e.target.value)} maxLength={6} />
          <p className="meta">{input.length === 6 && (input === code ? 'Kode sesuai' : 'Kode tidak sesuai')}</p>
          <label className="inline"><input type="checkbox" checked={b} onChange={(e) => setB(e.target.checked)} />Saya sudah menyerahkan barang</label></div>
      </div>
      <p className="note" style={{ margin: '16px 0' }}>Kode hanya membantu pencatatan, tidak menggantikan pemeriksaan fisik barang.</p>
      <button className="btn" disabled={!(checked && input === code && a && b)} onClick={finish}>Selesaikan pengembalian</button>
    </Need>
  )
}