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
  const status = error.status >= 400 && error.status < 500 ? error.status : 500
  res.status(status).json({ error: status === 500 ? 'Terjadi kesalahan pada server.' : error.message })
}
