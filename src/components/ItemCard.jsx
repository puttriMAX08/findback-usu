import { Link } from 'react-router-dom'
import { MapPin, CalendarDays } from 'lucide-react'
import { CatIcon } from './Layout'
import { Artwork } from './Artwork'
import { parseReportDate, reportToday } from '../data/reportDate'

export function ItemArt({item}) {
  const kind = item.cat === 'Dompet' && item.color?.toLowerCase() === 'cokelat' ? 'Dompet cokelat' : item.cat
  return <div className={'thumb tone-' + (item.id % 6)}>
    {item.photo ? <img className="report-photo" alt={item.name} src={item.photo}/> : ['Dompet','Kunci','Kartu','Elektronik','Payung','Botol Minum'].includes(item.cat)
      ? <Artwork kind={kind} label={'Ilustrasi kategori ' + item.cat}/> : <CatIcon cat={item.cat} size={48}/>}
    <span className={'tag ' + item.type}>{item.type === 'hilang' ? 'Hilang' : 'Temuan'}</span>
  </div>
}

const DAY = 86400000
function dateLabel(value) {
  const date = parseReportDate(value)
  if (!date) return 'Tanggal tidak valid'
  const daysAgo = (parseReportDate(reportToday()) - date) / DAY
  if (daysAgo === 0) return 'Hari ini'
  if (daysAgo === 1) return 'Kemarin'
  if (daysAgo > 1 && daysAgo < 7) return daysAgo + ' hari lalu'
  return date.toLocaleDateString('id-ID', {timeZone:'UTC', day:'numeric', month:'short', year:'numeric'})
}
const statusClass = (s) => /dikembalikan/i.test(s) ? 'done' : /dicari/i.test(s) ? 'seek' : 'hold'

export default function ItemCard({ item }) {
  return <Link to={'/barang/' + item.id} className="card">
    <ItemArt item={item}/>
    <div className="info"><small className="eyebrow">{item.cat}</small><h3>{item.name}</h3>
      <div className="meta"><MapPin size={14}/>{item.loc}</div>
      {item.desc && <p className="snippet">{item.desc}</p>}
      <div className="card-foot"><span className="meta"><CalendarDays size={14}/>{dateLabel(item.date)}</span><span className={'item-status ' + statusClass(item.status)}>{item.status}</span></div>

    </div></Link>
}
