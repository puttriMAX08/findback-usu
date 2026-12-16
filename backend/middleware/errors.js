// Handler 404 untuk endpoint API yang tidak terdaftar
export function notFound(req, res) {
  res.status(404).json({ error: 'Endpoint tidak ditemukan.' })
}

// Error handler terpusat Express: mengubah error bisnis/DB menjadi respons JSON aman
export function handleError(error, req, res, next) {
  if (res.headersSent) return next(error)
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Data permintaan harus berupa JSON yang valid.' })
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Data permintaan terlalu besar.' })
  }
  if (error.code === '53000' || /exceeded the quota/i.test(String(error.message || ''))) {
    return res.status(503).json({ error: 'Kuota database Neon PostgreSQL habis. Periksa dashboard Neon atau ganti DATABASE_URL di backend/.env.' })
  }
  const status = error.status >= 400 && error.status < 500 ? error.status : 500
  res.status(status).json({ error: status === 500 ? 'Terjadi kesalahan pada server.' : error.message })
}
