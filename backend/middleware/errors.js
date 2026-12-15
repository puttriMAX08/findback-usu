export function notFound(req, res) {
  res.status(404).json({ error: 'Endpoint tidak ditemukan.' })
}

export function handleError(error, req, res, next) {
  if (res.headersSent) return next(error)
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Data permintaan harus berupa JSON yang valid.' })
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Data permintaan terlalu besar.' })
  }
  if (error.code === '53000' || /exceeded the quota/i.test(String(error.message || ''))) {
    console.error('[API 503 quota]', req.method, req.originalUrl, error?.code || '', error?.message || error)
    return res.status(503).json({ error: 'Kuota database habis. Pastikan DATABASE_URL di Vercel mengarah ke database yang masih aktif (cek /api/health).', detail: String(error.message || '') })
  }
  const status = error.status >= 400 && error.status < 500 ? error.status : 500
  if (status === 500) {
    console.error('[API 500]', req.method, req.originalUrl, error?.code || '', error?.message || error)
  }
  res.status(status).json({ error: status === 500 ? 'Terjadi kesalahan pada server.' : error.message })
}
