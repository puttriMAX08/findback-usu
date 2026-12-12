import { createApp } from './app.js'
import { readServerConfig } from './config/env.js'

const app = createApp()

if (!process.env.VERCEL) {
  const { host, port } = readServerConfig()
  const server = app.listen(port, host, () => {
    const address = host.includes(':') ? '[' + host + ']' : host
    console.log('FindBack berjalan di http://' + address + ':' + server.address().port)
  })
}

export default app
