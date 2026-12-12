import { AREA, inArea } from '../config/locations.js'
import { parseReportDate } from '../utils/reportDate.js'

const DAY = 86400000
export const services = {
  satpam: {name:'Pos Satpam Fasilkom-TI', location:'Pos keamanan fakultas'},
  kebersihan: {name:'Layanan Kebersihan Fasilkom-TI', location:'Ruang petugas kebersihan'},
}
export const personal = u => ['user','staff'].includes(u?.role)
export const canReadClaimChat = (u, item, claim) => Boolean(u &&
  (u.id === claim.actor || u.id === item.custodian || (u.role === 'admin' && item.arbitration)))
export const inArchive = i => Boolean(i.returned || i.inactive || i.cancelled)
export function hasTransaction(items, lost) {
  return items.some(i=>i.linkedLost===lost.id && !i.archived && !inArchive(i) &&
    (i.target || i.claims.some(c=>c.state!=='Ditolak')))
}

const commonWords = new Set(['barang','hilang','temuan','ditemukan','kehilangan','yang','dan','dengan','untuk','dari','pada','di','ke','ada','ini','itu'])
const normalize = (value = '') => value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()

function textPoints(first, second, weight) {
  const words = value => new Set(normalize(value).split(' ').filter(word=>word.length>=2 && !commonWords.has(word)))
  const left=words(first), right=words(second)
  if(!left.size || !right.size)return 0
  const shared=[...left].filter(word=>right.has(word)).length
  return Math.round(weight * 2 * shared / (left.size + right.size))
}

export function matching(lost, found) {
  if(lost.type!=='hilang' || found.type!=='temuan' || lost.author===found.author ||
    inArchive(lost) || inArchive(found) || lost.archived || found.archived)return null

  const lostLocation=normalize(lost.loc), foundLocation=normalize(found.loc)
  const sameLocation=lostLocation && lostLocation===foundLocation
  const sameArea=AREA.find(area=>inArea(lostLocation,area.id) && inArea(foundLocation,area.id))
  const lostDate=parseReportDate(lost.date), foundDate=parseReportDate(found.date)
  const days=lostDate && foundDate ? Math.abs(foundDate-lostDate)/DAY : Infinity
  const lostColor=normalize(lost.color)
  const factors=[
    ['nama barang',textPoints(lost.name,found.name,20)],
    ['deskripsi',textPoints(lost.desc,found.desc,10)],
    ['kategori',lost.cat===found.cat ? 25 : 0],
    ['warna',lostColor && lostColor===normalize(found.color) ? 20 : 0],
    [sameLocation ? 'lokasi sama' : `area sama (${sameArea?.label})`,sameLocation ? 15 : sameArea ? 10 : 0],
    [days===0 ? 'tanggal sama' : `selisih tanggal ${days} hari`,days<=3 ? 10-2*days : 0],
  ]
  return {
    score:factors.reduce((total,[,points])=>total+points,0),
    reasons:factors.filter(([,points])=>points>0).map(([reason])=>reason),
  }
}

export function updateDeadlines(items,notify,record) {
  const now=Date.now()
  for(const i of items){
    if(i.archived || inArchive(i))continue
    if(i.type==='hilang'){
      if(hasTransaction(items,i))continue
      const age=(now-i.lastActivity)/DAY
      if(age>=30){
        i.inactive=true
        record(i,'Laporan kehilangan diarsipkan setelah 30 hari tanpa pembaruan')
        notify(i.author,i,'Laporan kehilangan masuk arsip. Aktifkan kembali jika barang masih dicari.')
      }else{
        const day=age>=14?14:age>=7?7:0
        if(day>(i.reminded || 0)){i.reminded=day;notify(i.author,i,'Sudah '+day+' hari. Konfirmasi apakah barang masih dicari.')}
      }
    }else{
      for(const c of i.claims){
        if(c.state!=='Menunggu')continue
        const hours=(now-c.waitSince)/(DAY/24)
        const threshold=hours>=72?72:hours>=48?48:hours>=24?24:0
        if(threshold<=(c.reminder || 0))continue
        c.reminder=threshold
        if(threshold===72){
          i.arbitration=true
          record(i,'Klaim tertunda diteruskan ke admin')
          notify('admin',i,'Klaim belum diputus setelah 72 jam.')
          notify(c.actor,i,'Klaimmu diteruskan ke admin.')
        }else notify(i.arbitration?'admin':i.custodian,i,'Klaim menunggu pemeriksaan selama '+threshold+' jam.')
      }
    }
  }
}
