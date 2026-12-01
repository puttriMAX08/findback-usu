import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createApi } from './server/api.js'

const mount = server => { server.middlewares.use('/api', createApi()) }
export default defineConfig({ plugins: [react(), {name:'findback-api',configureServer:mount,configurePreviewServer:mount}] })
