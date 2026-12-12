// Area di sekitar Fasilkom-TI. Ubah daftar ini jika ada titik lain yang sering dipakai.
export const AREA = [
  { id: 'pendopo', label: 'Pendopo', keys: ['pendopo'] },
  { id: 'parkiran', label: 'Parkiran', keys: ['parkir'] },
  { id: 'kelas', label: 'Ruang kelas', keys: ['kelas'] },
  { id: 'lab', label: 'Laboratorium', keys: ['lab'] },
  { id: 'baca', label: 'Perpustakaan & ruang baca', keys: ['perpus', 'baca'] },
  { id: 'umum', label: 'Lobi, tangga & musala', keys: ['lobi', 'tangga', 'musala'] },
  { id: 'toilet', label: 'Toilet pria & wanita', keys: ['toilet', 'wc', 'kamar mandi'] },
  { id: 'croner', label: 'Corner & kantin', keys: ['corner', 'croner', 'kantin'] },
]
export const LOKASI_PRESET = ['Pendopo Fasilkom-TI', 'Parkiran Fasilkom-TI', 'Ruang Kelas Fasilkom-TI', 'Laboratorium Fasilkom-TI', 'Ruang Baca / Perpustakaan Fasilkom-TI', 'Lobi & Tangga Fasilkom-TI', 'Musala Fasilkom-TI', 'Toilet pria Fasilkom-TI', 'Toilet wanita Fasilkom-TI', 'WiFi Corner', 'Kantin Fasilkom-TI']
export const inArea = (loc, id) => {
  const l = loc.toLowerCase()
  if (id === 'lainnya') return !AREA.some(a => a.keys.some(k => l.includes(k)))
  return AREA.find(a => a.id === id)?.keys.some(k => l.includes(k))
}
