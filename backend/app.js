// Konfigurasi aplikasi Express untuk API (/api) dan penyajian frontend statis (dist/)
import express from 'express'
import { fileURLToPath } from 'node:url'
import { loadActor, requireActor } from './middleware/session.js'
import { handleError, notFound } from './middleware/errors.js'
import { createPublicRoutes, createPrivateRoutes } from './routes/api.js'
import { createPgStore } from './services/pgStore.js'
import { chatImageSizeError } from './schema/chatImageFormat.js'

// Merakit router API Express lengkap dengan middleware sesi, batas body JSON, dan error handler
export function createApi(store = createPgStore()) {
  const api = express()
  api.disable('x-powered-by')
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  api.use(loadActor(store))
  api.post('/items/:id/message', requireActor, express.json({ limit: '7mb' }), (error, req, res, next) => {
    if (error.type === 'entity.too.large') return res.status(413).json({ error: chatImageSizeError })
    next(error)
  })
  api.post('/cases/:reportId/messages', requireActor, express.json({ limit: '4mb' }), (error, req, res, next) => {
    if (error.type === 'entity.too.large') return res.status(413).json({ error: chatImageSizeError })
    next(error)
  })
  api.use(express.json({ limit: '220kb' }))
  api.use(createPublicRoutes(store))
  api.use(requireActor, createPrivateRoutes(store))
  api.use(notFound)
  api.use(handleError)
  return api
}

// Merakit server penuh: melayani /api sekaligus file statis frontend hasil build Vite
export function createApp(store) {
  const app = express()
  const dist = fileURLToPath(new URL('../dist/', import.meta.url))
  app.disable('x-powered-by')
  app.use('/api', createApi(store))
  app.use(express.static(dist))
  app.get('/{*path}', (req, res) => res.sendFile('index.html', { root: dist }))
  return app
}
