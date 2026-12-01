import { useState } from 'react'
import ItemCard from '../components/ItemCard'
import { CATS } from '../data/mock'

export default function Home({ items }) {
  const [q, setQ] = useState(''), [type, setType] = useState(''), [cat, setCat] = useState(''), [date, setDate] = useState('')
  const list = items.filter((i) =>
    (!type || i.type === type) && (!cat || i.cat === cat) && (!date || i.date === date) &&
    (i.name + i.loc).toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      <h1>Barang Hilang & Temuan</h1>
      <div className="filters">
        <input placeholder="Cari nama barang atau lokasi" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Semua laporan</option><option value="hilang">Hilang</option><option value="temuan">Temuan</option>
        </select>
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Semua kategori</option>{CATS.map((c) => <option key={c}>{c}</option>)}
        </select>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      {list.length ? <div className="grid">{list.map((i) => <ItemCard key={i.id} item={i} />)}</div> : <p>Tidak ada laporan yang cocok.</p>}
    </>
  )
}