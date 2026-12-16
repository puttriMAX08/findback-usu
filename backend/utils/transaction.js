// Utilitas stempel waktu WIB dan generator kode transaksi 6 digit
import { randomInt } from 'node:crypto'

// Menghasilkan waktu lokal Jakarta (WIB) untuk riwayat & notifikasi
export const timestamp = () => new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB'
// Menghasilkan kode verifikasi acak 6 digit untuk penitipan & pengambilan barang
export const digits = () => String(randomInt(100000, 1000000))
