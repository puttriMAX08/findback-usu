import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createApi } from './backend/app.js'

const mountApi = server => {
  server.middlewares.use('/api', createApi())
}

export default defineConfig({
  server: {
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/backend/report-photos/**'] },
  },
  plugins: [
    react(),
    {
      name: 'findback-api',
      configureServer: mountApi,
      configurePreviewServer: mountApi,
    },
  ],
})
