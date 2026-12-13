import { createApp } from './app.js'
import { readServerConfig } from './config/env.js'

const config = readServerConfig()
const app = createApp()

if (!process.env.VERCEL) {
  process.on('unhandledRejection', err => {
    console.error('[unhandledRejection]', err?.message || err)
  })
  const { host, port } = config
  const server = app.listen(port, host, () => {
    const address = host.includes(':') ? '[' + host + ']' : host
    console.log('FindBack berjalan di http://' + address + ':' + server.address().port)
  })
}

export default app
