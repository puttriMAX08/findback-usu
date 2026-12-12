const calendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
})

export const futureReportDateError = 'Tanggal kehilangan atau penemuan barang tidak boleh melebihi tanggal hari ini.'

export function reportToday(now = new Date()) {
  const parts = Object.fromEntries(calendar.formatToParts(now).map(({type, value}) => [type, value]))
  return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`
}

export function parseReportDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return null
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null
}

const DAY = 86400000
export function dateLabel(value, today) {
  const date = parseReportDate(value)
  if (!date) return 'Tanggal tidak valid'
  const daysAgo = (parseReportDate(today) - date) / DAY
  if (daysAgo === 0) return 'Hari ini'
  if (daysAgo === 1) return 'Kemarin'
  if (daysAgo > 1 && daysAgo < 7) return daysAgo + ' hari lalu'
  return date.toLocaleDateString('id-ID', {timeZone:'UTC', day:'numeric', month:'short', year:'numeric'})
}
