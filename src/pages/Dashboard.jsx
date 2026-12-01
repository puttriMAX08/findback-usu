import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Need } from '../components/Layout'

export function Staff({ role, items, upd }) {
  const list = items.filter((i) => i.holder === 'petugas' && i.status !== 'Dikembalikan')
  const receive = (i) => upd(i.id, { status: 'Dititipkan ke petugas', log: [...i.log, 'Diterima petugas, kode ' + i.code + ' cocok'] })
  return (
    <Need role={role} roles={['staff']}>
      <div className="row" style={{ justifyContent: 'space-between' }}><h1>Barang titipan</h1><Link className="btn" to="/lapor/temuan">Catat barang langsung</Link></div>
      <div className="box scroll"><table>
        <thead><tr><th>Barang</th><th>Kode</th><th>Disimpan oleh</th><th>Status</th><th></th></tr></thead>
        <tbody>{list.map((i) => (
          <tr key={i.id}><td><Link to={`/barang/${i.id}`}>{i.name}</Link></td><td>{i.code}</td><td>{i.keeper}</td><td>{i.status}</td>
            <td>{i.status === 'Menunggu diserahkan' && <button className="btn sm" onClick={() => receive(i)}>Terima</button>}
              {['Klaim diproses', 'Klaim disetujui'].includes(i.status) && <Link className="btn alt sm" to={`/klaim/${i.id}/chat`}>Klaim</Link>}</td></tr>))}</tbody>
      </table></div>
    </Need>
  )
}

export function Admin({ role, items, del }) {
  const [staff, setStaff] = useState([{ n: 'Satpam', ok: true }, { n: 'Petugas Kebersihan', ok: false }])
  const [dispute, setDispute] = useState(true)
  const count = (f) => items.filter(f).length
  return (
    <Need role={role} roles={['admin']}>
      <h1>Dashboard Admin</h1>
      <div className="two">
        <div className="box"><h2>Statistik</h2><p>Total laporan: {items.length}<br />Dikembalikan: {count((i) => i.status === 'Dikembalikan')}<br />Dititipkan: {count((i) => i.holder === 'petugas')}</p></div>
        <div className="box"><h2>Akun petugas</h2>{staff.map((s, k) => <div className="row" key={s.n} style={{ marginBottom: 6 }}>{s.n}
          {s.ok ? <span className="tag">Disetujui</span> : <button className="btn sm" onClick={() => setStaff(staff.map((x, j) => j === k ? { ...x, ok: true } : x))}>Setujui</button>}</div>)}</div>
      </div>
      <div className="box scroll" style={{ marginTop: 20 }}><h2>Moderasi laporan</h2><table><tbody>{items.map((i) => (
        <tr key={i.id}><td>{i.name}</td><td>{i.type}</td><td>{i.status}</td><td><button className="btn alt sm" onClick={() => del(i.id)}>Hapus</button></td></tr>))}</tbody></table></div>
      <div className="box" style={{ marginTop: 20 }}><h2>Sengketa</h2>
        {dispute ? <div className="row">Dua klaim untuk "Dompet kulit hitam" <button className="btn sm" onClick={() => setDispute(false)}>Tandai selesai</button></div> : <p>Tidak ada sengketa.</p>}</div>
    </Need>
  )
}