// Komponen kartu laporan barang (Hilang/Temuan) pada Beranda dan Profil
import { Link } from 'react-router-dom'
import { MapPin, CalendarDays, SearchX, PackageCheck } from 'lucide-react'
import { CatIcon } from './Layout'
import { Artwork } from '../assets/Artwork'

// Menampilkan foto/ilustrasi barang beserta badge "Barang Hilang" atau "Barang Temuan"
export function ItemArt({item}) {
  const kind = item.cat === 'Dompet' && item.color?.toLowerCase() === 'cokelat' ? 'Dompet cokelat' : item.cat
  const isLost = item.type === 'hilang'
  return <div className={'thumb tone-' + (item.id % 6)}>
    {item.photo ? <img className="report-photo" alt={item.name} src={item.photo}/> : ['Dompet','Kunci','Kartu','Elektronik','Payung','Botol Minum','Buku'].includes(item.cat)
      ? <Artwork kind={kind} label={'Ilustrasi kategori ' + item.cat}/> : <CatIcon cat={item.cat} size={48}/>}
    <span className={'tag ' + item.type}>
      {isLost ? <SearchX size={13} aria-hidden="true" /> : <PackageCheck size={13} aria-hidden="true" />}
      {isLost ? 'Barang Hilang' : 'Barang Temuan'}
    </span>
  </div>
}

const statusClass = (s) => /dikembalikan/i.test(s) ? 'done' : /dicari/i.test(s) ? 'seek' : 'hold'

// Kartu ringkas laporan yang mengarah ke halaman detail barang
export default function ItemCard({ item }) {
  return <Link to={'/barang/' + item.id} className={'card is-' + item.type}>
    <ItemArt item={item}/>
    <div className="info"><small className="eyebrow">{item.cat}</small><h3>{item.name}</h3>
      <div className="meta"><MapPin size={14}/>{item.loc}</div>
      {item.desc && <p className="snippet">{item.desc}</p>}
      <div className="card-foot"><span className="meta"><CalendarDays size={14}/>{item.dateLabel || item.date}</span><span className={'item-status ' + statusClass(item.status)}>{item.status}</span></div>

    </div></Link>
}
