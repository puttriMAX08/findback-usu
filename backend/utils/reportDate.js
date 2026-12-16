// Utilitas tanggal laporan berzona waktu Jakarta (YYYY-MM-DD internal -> dd/mm/yyyy tampilan)
const calendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
})

export const futureReportDateError = 'Tanggal kehilangan atau penemuan barang tidak boleh melebihi tanggal hari ini.'

// Mengembalikan tanggal hari ini di Jakarta dalam format YYYY-MM-DD
export function reportToday(now = new Date()) {
  const parts = Object.fromEntries(calendar.formatToParts(now).map(({type, value}) => [type, value]))
  return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`
}

// Memvalidasi dan mengonversi string YYYY-MM-DD menjadi objek Date UTC
export function parseReportDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return null
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null
}

// Memformat tanggal YYYY-MM-DD menjadi label tampilan dd/mm/yyyy
export function dateLabel(value) {
  const date = parseReportDate(value)
  if (!date) return 'Tanggal tidak valid'
  const [yyyy, mm, dd] = value.split('-')
  return `${dd}/${mm}/${yyyy}`
}
