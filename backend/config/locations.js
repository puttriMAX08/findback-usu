// Area di sekitar Fasilkom-TI. Ubah daftar ini jika ada titik lain yang sering dipakai.
export const AREA = [
  { id: 'pendopo', label: 'Pendopo', keys: ['pendopo'] },
  { id: 'parkiran', label: 'Parkiran', keys: ['parkir'] },
  { id: 'kelas', label: 'Ruang kelas', keys: ['kelas'] },
  { id: 'lab', label: 'Laboratorium', keys: ['lab'] },
  { id: 'umum', label: 'Lobi, tangga & musala', keys: ['lobi', 'tangga', 'musala'] },
  { id: 'toilet', label: 'Toilet pria & wanita', keys: ['toilet', 'wc', 'kamar mandi'] },
  { id: 'corner', label: 'Corner', keys: ['corner', 'croner'] },
]
// Daftar preset lokasi kejadian untuk dropdown formulir laporan
export const LOKASI_PRESET = ['Pendopo Fasilkom-TI', 'Parkiran Fasilkom-TI', 'Ruang Kelas Fasilkom-TI', 'Laboratorium Fasilkom-TI', 'Lobi & Tangga Fasilkom-TI', 'Musala Fasilkom-TI', 'Toilet pria Fasilkom-TI', 'Toilet wanita Fasilkom-TI', 'WiFi Corner']
// Mengecek apakah teks lokasi termasuk ke dalam area tertentu
export const inArea = (loc, id) => {
  const l = loc.toLowerCase()
  if (id === 'lainnya') return !AREA.some(a => a.keys.some(k => l.includes(k)))
  return AREA.find(a => a.id === id)?.keys.some(k => l.includes(k))
}
