// Membaca variabel lingkungan (backend/.env) serta memvalidasi HOST dan PORT server
import { loadEnvFile } from 'node:process'
import { fileURLToPath } from 'node:url'

// Memuat backend/.env secara aman dan mengembalikan konfigurasi host & port
export function readServerConfig() {
  try {
    loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }

  const host = process.env.HOST || '127.0.0.1'
  const port = Number(process.env.PORT ?? 3000)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT harus berupa bilangan bulat antara 0 dan 65535.')
  }
  return { host, port }
}
