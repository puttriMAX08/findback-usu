import { Link } from 'react-router-dom'
import { Need } from '../components/Layout'
import ItemCard from '../components/ItemCard'


export function Profile({ role, items, user }) {
  const mine = items.filter((i) => i.owner === 'saya')
  return (
    <Need role={role} roles={['user']}>
      <div className="two">
        <div className="box identity"><small className="eyebrow">Akun mahasiswa</small><h1>Profil</h1><p>{user?.name}<br /><span className="meta">Mahasiswa Fasilkom-TI</span></p></div>
        <div className="box"><h2>Riwayat aktivitas</h2>
          <ul className="log">{mine.flatMap((i) => i.log.map((l) => <li key={i.id + l}>{l} ({i.name})</li>))}</ul></div>
      </div>
      <h2 style={{ marginTop: 24 }}>Klaim saya</h2>{items.some(i=>i.claims.some(c=>c.mine)) ? items.filter(i=>i.claims.some(c=>c.mine)).map(i=><p key={i.id}><Link to={'/barang/'+i.id}>{i.name}</Link> · {i.claims.find(c=>c.mine).state}</p>) : <p>Belum ada klaim.</p>}<h2>Laporan saya</h2>
      {mine.length ? <div className="grid">{mine.map((i) => <ItemCard key={i.id} item={i} />)}</div> : <p>Belum ada laporan.</p>}
    </Need>
  )
}

export function Notifications({ role, items, notices=[] }) {
  const lost = items.filter((i) => i.owner === 'saya' && i.status === 'Dicari')
  const matches = lost.flatMap((l) => items.filter((f) => f.type === 'temuan' && f.cat === l.cat && f.status !== 'Dikembalikan').map((f) => ({ l, f })))
  return (
    <Need role={role} roles={['user']}>
      <div className="two">
        <div className="box"><small className="eyebrow">Laporan terkait</small><h2>Kemungkinan cocok</h2>
          {matches.map(({ l, f }) => <p key={l.id + '-' + f.id}><Link to={`/barang/${f.id}`}><b>{f.name}</b></Link> di {f.loc} mirip laporanmu "{l.name}".</p>)}
          {!matches.length && <p>Belum ada kecocokan.</p>}
          <p className="note">Rekomendasi ini belum membuktikan kepemilikan. Ajukan klaim untuk verifikasi.</p></div>
        <div className="box"><h2>Notifikasi</h2><ul className="log">{notices.map((n,k) => <li key={k}><Link to={'/barang/'+n.item}>{n.text}</Link><small className="meta">{n.time}</small></li>)}{!notices.length && <li>Belum ada pemberitahuan.</li>}</ul></div>
      </div>
    </Need>
  )
}
