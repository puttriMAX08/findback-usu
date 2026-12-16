// Entry point Serverless Express untuk deployment API di Vercel (/api)
import express from 'express'
import { createApi } from '../backend/app.js'

const app = express()
app.disable('x-powered-by')
<<<<<<< Updated upstream
app.use('/api', createApi())
=======

// Endpoint diagnosa koneksi PostgreSQL tanpa membocorkan password: GET /api/health
app.get(['/api/health', '/health'], async (req, res) => {
  res.set('Cache-Control', 'no-store')
  const raw = process.env.DATABASE_URL || ''
  let target = null
  try {
    const u = new URL(raw)
    target = { host: u.hostname, port: u.port || '5432', user: u.username, database: u.pathname.slice(1) }
  } catch { /* URL kosong / tidak valid */ }
  if (!target) return res.status(500).json({ ok: false, problem: 'DATABASE_URL kosong atau formatnya tidak valid di Vercel.', target })
  const u = new URL(raw)
  u.searchParams.delete('sslmode')
  u.searchParams.delete('uselibpqcompat')
  const client = new pg.Client({ connectionString: u.toString(), ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 8000 })
  try {
    await client.connect()
    const { rows } = await client.query('select count(*)::int as reports from reports')
    res.json({ ok: true, target, reports: rows[0].reports })
  } catch (error) {
    res.status(503).json({ ok: false, target, code: error.code || null, message: String(error.message || error) })
  } finally {
    await client.end().catch(() => {})
  }
})

app.use('/api', api)
app.use('/', api)
>>>>>>> Stashed changes

export default app
