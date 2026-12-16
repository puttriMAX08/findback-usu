// Aturan siklus hidup laporan, pencocokan rule-based, kewenangan penyimpan, dan akses chat
import { AREA, inArea } from '../config/locations.js'
import { parseReportDate } from '../utils/reportDate.js'

const DAY = 86400000
export const services = {
  satpam: {name:'Pos Satpam Fasilkom-TI', location:'Pos keamanan fakultas'},
  kebersihan: {name:'Layanan Kebersihan Fasilkom-TI', location:'Ruang petugas kebersihan'},
}
export const personal = u => ['user','staff'].includes(u?.role)

// Kewenangan penyimpan barang:
// - Pemegang langsung (i.custodian === u.id), ATAU
// - Petugas aktif lain pada unit layanan fakultas yang SAMA (shift berbeda),
//   selama petugas tersebut BUKAN pengaju klaim pada barang yang sama (anti konflik kepentingan).
export function isItemCustodian(u, item) {
  if (!u || !item || item.cancelled) return false
  if (item.custodian === u.id) return true
  if (
    u.role === 'staff' &&
    u.serviceUnitId &&
    item.serviceUnitId &&
    u.serviceUnitId === item.serviceUnitId &&
    !item.claims.some(c => c.actor === u.id)
  ) {
    return true
  }
  return false
}

// Menentukan penerima chat langsung yang sah berdasarkan kondisi & penyimpan barang saat ini
export function reportContactId(actor, item) {
  if (!personal(actor) || actor.restricted || item.archived || inArchive(item)) return null
  const recipient = item.type === 'temuan' && !isItemCustodian(actor, item) ? item.custodian : item.author
  return recipient && recipient !== actor.id ? recipient : null
}

export const codeExpired = (expiresAt, now = Date.now()) => Boolean(expiresAt && expiresAt <= now)

// CBAC (Case-Based Access Control):
// - Pihak terlibat langsung (pengaju klaim atau penyimpan barang) selalu berhak membaca chat klaim.
// - Admin TIDAK otomatis bisa membaca chat! Admin wajib memiliki chatAccessGrant aktif,
//   belum kedaluwarsa, belum dicabut, dan terkait kasus yang masih terbuka pada laporan/klaim tersebut.
export function hasActiveChatGrant(u, item, claim, grants = [], now = Date.now()) {
  if (!u || u.role !== 'admin' || !item || !claim) return false
  const caseOpen = Boolean(
    item.arbitration ||
    claim.appeal ||
    (item.complaints || []).some(c => c.status !== 'RESOLVED' && !c.result) ||
    (claim.reminder || 0) >= 72,
  )
  if (!caseOpen || item.archived || item.cancelled) return false
  return grants.some(g =>
    g.adminId === u.id &&
    g.claimId === claim.id &&
    g.reportId === item.id &&
    !g.revokedAt &&
    g.expiresAt > now,
  )
}

export const canReadClaimChat = (u, item, claim, grants = [], now = Date.now()) => Boolean(
  u && (u.id === claim.actor || isItemCustodian(u, item) || hasActiveChatGrant(u, item, claim, grants, now)),
)

export const canWriteClaimChat = (u, item, claim) => Boolean(
  u && (u.id === claim.actor || isItemCustodian(u, item)),
)
export const inArchive = i => Boolean(i.returned || i.inactive || i.cancelled)
export function hasTransaction(items, lost) {
  return items.some(i => !i.archived && !inArchive(i) && (
    (i.linkedLost === lost.id && (i.target || i.claims.some(c => c.state !== 'Ditolak' && c.state !== 'Dibatalkan'))) ||
    i.claims.some(c => c.linkedLostId === lost.id && c.state !== 'Ditolak' && c.state !== 'Dibatalkan')
  ))
}

export const MATCH_WEIGHTS = {
  name: 20,
  desc: 10,
  cat: 25,
  color: 20,
  locationExact: 15,
  locationArea: 10,
  dateMax: 10,
}

export const MATCH_THRESHOLDS = {
  high: 80,
  potential: 60,
  low: 40,
}

export function matchTier(score) {
  if (score >= MATCH_THRESHOLDS.high) return 'Kemiripan tinggi'
  if (score >= MATCH_THRESHOLDS.potential) return 'Berpotensi cocok'
  if (score >= MATCH_THRESHOLDS.low) return 'Kemiripan rendah'
  return 'Tidak diprioritaskan'
}

const commonWords = new Set(['barang','hilang','temuan','ditemukan','kehilangan','yang','dan','dengan','untuk','dari','pada','di','ke','ada','ini','itu','warna'])
const synonymMap = [
  [/\bkartu\s+tanda\s+mahasiswa\b/g, 'ktm'],
  [/\bhandphone\b|\bponsel\b|\bsmartphone\b/g, 'hp'],
  [/\bnotebook\b/g, 'laptop'],
  [/\bpower\s+bank\b/g, 'powerbank'],
  [/\bsurat\s+tanda\s+nomor\s+kendaraan\b/g, 'stnk'],
]
const normalize = (value = '') => {
  let text = value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  for (const [pattern, replacement] of synonymMap) text = text.replace(pattern, replacement)
  return text.replace(/\s+/g, ' ').trim()
}

function textPoints(first, second, weight) {
  const words = value => new Set(normalize(value).split(' ').filter(word => word.length >= 2 && !commonWords.has(word)))
  const left = words(first), right = words(second)
  if (!left.size || !right.size) return 0
  const shared = [...left].filter(word => right.has(word)).length
  return Math.round(weight * 2 * shared / (left.size + right.size))
}

export function matching(lost, found) {
  if (lost.type !== 'hilang' || found.type !== 'temuan' || lost.author === found.author ||
    inArchive(lost) || inArchive(found) || lost.archived || found.archived ||
    found.physicalCheckRequired || found.claimsRestricted) return null

  const lostLocation = normalize(lost.loc), foundLocation = normalize(found.loc)
  const sameLocation = lostLocation && lostLocation === foundLocation
  const sameArea = AREA.find(area => inArea(lostLocation, area.id) && inArea(foundLocation, area.id))
  const lostDate = parseReportDate(lost.date), foundDate = parseReportDate(found.date)
  const days = lostDate && foundDate ? Math.abs(foundDate - lostDate) / DAY : Infinity
  const lostColor = normalize(lost.color)
  const factors = [
    ['nama barang', textPoints(lost.name, found.name, MATCH_WEIGHTS.name)],
    ['deskripsi', textPoints(lost.desc, found.desc, MATCH_WEIGHTS.desc)],
    ['kategori', lost.cat === found.cat ? MATCH_WEIGHTS.cat : 0],
    ['warna', lostColor && lostColor === normalize(found.color) ? MATCH_WEIGHTS.color : 0],
    [sameLocation ? 'lokasi sama' : `area sama (${sameArea?.label})`, sameLocation ? MATCH_WEIGHTS.locationExact : sameArea ? MATCH_WEIGHTS.locationArea : 0],
    [days === 0 ? 'tanggal sama' : `selisih tanggal ${days} hari`, days <= 3 ? MATCH_WEIGHTS.dateMax - 2 * days : 0],
  ]
  return {
    score: factors.reduce((total, [, points]) => total + points, 0),
    reasons: factors.filter(([, points]) => points > 0).map(([reason]) => reason),
  }
}

export function updateDeadlines(items, notify, record, settings = {}) {
  const now = Date.now()
  const lostR1 = settings.lostReminderFirstDays ?? 7
  const lostR2 = settings.lostReminderSecondDays ?? 14
  const lostArchive = settings.lostArchiveDays ?? 30
  const claimR1 = settings.claimReminderFirstHours ?? 24
  const claimR2 = settings.claimReminderSecondHours ?? 48
  const claimEsc = settings.claimEscalationHours ?? 72
  for(const i of items){
    if(i.archived || inArchive(i))continue
    if(i.type==='hilang'){
      if(hasTransaction(items,i))continue
      const age=(now-i.lastActivity)/DAY
      if(age>=lostArchive){
        i.inactive=true
        record(i,'Laporan kehilangan diarsipkan setelah 30 hari tanpa pembaruan')
        notify(i.author,i,'Laporan kehilangan masuk arsip. Aktifkan kembali jika barang masih dicari.')
      }else{
        const day=age>=lostR2?14:age>=lostR1?7:0
        if(day>(i.reminded || 0)){i.reminded=day;notify(i.author,i,'Sudah '+day+' hari. Konfirmasi apakah barang masih dicari.')}
      }
    }else{
      for(const c of i.claims){
        if(c.state!=='Menunggu')continue
        const hours=(now-c.waitSince)/(DAY/24)
        const threshold=hours>=claimEsc?72:hours>=claimR2?48:hours>=claimR1?24:0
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
