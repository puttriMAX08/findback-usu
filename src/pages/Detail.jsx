import { Link, useParams } from 'react-router-dom'
import { MapPin, Calendar, Lock } from 'lucide-react'
import { CatIcon } from '../components/Layout'

export default function Detail({ items, role }) {
  const it = items.find((i) => i.id == useParams().id)
  if (!it) return <p>Barang tidak ditemukan.</p>
  const open = it.status !== 'Dikembalikan'
  const inClaim = ['Klaim diproses', 'Klaim disetujui'].includes(it.status)
  return (
    <div className="two">
      <div className="box">
        <div className={`thumb ${it.type}`} style={{ borderRadius: 8, border: '2px solid var(--ink)', marginBottom: 12 }}><CatIcon cat={it.cat} size={48} /></div>
        <span className={`tag ${it.type}`}>{it.type === 'hilang' ? 'Hilang' : 'Temuan'}</span>
        <h1 style={{ marginTop: 8 }}>{it.name}</h1>
        <div className="meta"><MapPin size={14} />{it.loc}</div>
        <div className="meta"><Calendar size={14} />{it.date}</div>
        <p>{it.cat} · {it.color}<br />{it.desc}</p>
        <p className="note"><Lock size={14} /> Ciri khusus dan bukti kepemilikan tidak ditampilkan ke publik.</p>
      </div>
      <div className="stack">
        <div className="box">
          <h2>Status: {it.status}</h2>
          {it.holder && <p className="meta">Dipegang oleh: {it.keeper || it.holder}</p>}
          <div className="row">
            {open && it.type === 'temuan' && !inClaim && (role === 'user'
              ? <Link className="btn" to={`/klaim/${it.id}`}>Ajukan klaim</Link>
              : !role && <Link className="btn" to="/masuk">Masuk untuk mengajukan klaim</Link>)}
            {open && it.type === 'hilang' && role === 'user' && <Link className="btn" to="/lapor/temuan">Saya menemukan barang ini</Link>}
            {role && inClaim && <Link className="btn alt" to={`/klaim/${it.id}/chat`}>Chat klaim</Link>}
            {role && it.status === 'Klaim disetujui' && <Link className="btn" to={`/serah-terima/${it.id}`}>Konfirmasi pengembalian</Link>}
          </div>
        </div>
        <div className="box"><h2>Riwayat</h2><ul className="log">{it.log.map((l, i) => <li key={i}>{l}</li>)}</ul></div>
      </div>
    </div>
  )
}