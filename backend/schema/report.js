import { CATS } from '../config/categories.js'
import { futureReportDateError, parseReportDate, reportToday } from '../utils/reportDate.js'
import { check, field } from '../utils/validation.js'

export function image(value) {
  if(!value)return undefined
  check(typeof value==='string' && value.length<=180000 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(value),'Lampiran JPEG tidak valid atau terlalu besar.',400)
  return value
}

export const reportFields = {
  name:['nama barang', value=>field(value,'nama barang',120)],
  cat:['kategori', value=>{check(CATS.includes(value),'Kategori belum sesuai.',400);return value}],
  color:['warna', value=>field(value,'warna',80)],
  loc:['lokasi', value=>field(value,'lokasi',160)],
  date:['tanggal', value=>{
    check(parseReportDate(value),'Masukkan tanggal kehilangan atau penemuan barang yang valid.',400)
    check(value<=reportToday(),futureReportDateError,400)
    return value
  }],
  desc:['deskripsi publik', value=>value?field(value,'deskripsi'):''],
  secret:['ciri khusus rahasia', (value,type)=>type==='temuan' || value?field(value,'ciri khusus rahasia'):''],
  photo:['foto', image],
}

