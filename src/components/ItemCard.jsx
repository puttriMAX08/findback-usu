import { Link } from 'react-router-dom'
import { MapPin, Calendar } from 'lucide-react'
import { CatIcon } from './Layout'

export default function ItemCard({ item }) {
  return (
    <Link to={`/barang/${item.id}`} className="card">
      <div className={`thumb ${item.type}`}><CatIcon cat={item.cat} /></div>
      <div className="info">
        <span className={`tag ${item.type}`}>{item.type === 'hilang' ? 'Hilang' : 'Temuan'}</span>
        <h3>{item.name}</h3>
        <div className="meta"><MapPin size={14} />{item.loc}</div>
        <div className="meta"><Calendar size={14} />{item.date} · {item.status}</div>
      </div>
    </Link>
  )
}