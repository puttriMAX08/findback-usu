import { Link } from 'react-router-dom'
import { Need } from '../components/Layout'
import ItemCard from '../components/ItemCard'
import { notifs } from '../data/mock'

export function Profile({ role, items }) {
  const mine = items.filter((i) => i.owner === 'saya')
  return (
    <Need role={role} roles={['user']}>
      <div className="two">
        <div className="box"><h1>Profil</h1><p>Mahasiswa USU<br /><span className="meta">NIM 251401xxx</span></p></div>
        <div className="box"><h2>Riwayat aktivitas</h2>
          <ul className="log">{mine.flatMap((i) => i.log.map((l) => <li key={i.id + l}>{l} ({i.name})</li>))}</ul></div>
      </div>
      <h2 style={{ marginTop: 24 }}>Laporan saya</h2>
      {mine.length ? <div className="grid">{mine.map((i) => <ItemCard key={i.id} item={i} />)}</div> : <p>Belum ada laporan.</p>}
    </Need>
  )
}

export function Notifications({ role, items }) {
  const lost = items.filter((i) => i.owner === 'saya' && i.status === 'Dicari')
  const matches = lost.flatMap((l) => items.filter((f) => f.type === 'temuan' && f.cat === l.cat && f.status !== 'Dikembalikan').map((f) => ({ l, f })))
  return (
    <Need role={role} roles={['user']}>
      <div className="two">
        <div className="box"><h2>Kemungkinan cocok</h2>
          {matches.map(({ l, f }) => <p key={l.id + '-' + f.id}><Link to={`/barang/${f.id}`}><b>{f.name}</b></Link> di {f.loc} mirip laporanmu "{l.name}".</p>)}
          {!matches.length && <p>Belum ada kecocokan.</p>}
          <p className="note">Rekomendasi ini belum membuktikan kepemilikan. Ajukan klaim untuk verifikasi.</p></div>
        <div className="box"><h2>Notifikasi</h2><ul className="log">{notifs.map((n) => <li key={n}>{n}</li>)}</ul></div>
      </div>
    </Need>
  )
}