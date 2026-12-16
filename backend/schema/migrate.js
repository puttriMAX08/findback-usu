// Script migrasi skema SQL PostgreSQL dan seed data awal (npm run db:migrate / db:seed)
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { readServerConfig } from '../config/env.js'

readServerConfig()

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL belum diatur di backend/.env.')
}

const args = new Set(process.argv.slice(2))
const withSeed = args.has('--seed')
const files = [
  '001_initial.sql',
  ...(withSeed ? ['002_seed.sql'] : []),
  '003_direct_chats.sql',
  '004_claim_message_images.sql',
  '005_m1a_registration_otp.sql',
  '006_m1b_auth_recovery.sql',
  '006_report_photo_moderation.sql',
  '007_m2_whatsapp_notifications.sql',
  '008_admin_governance.sql',
  '008_direct_chats_per_item.sql',
  '009_case_communications.sql',
  '010_custody_transactions.sql',
  '011_persist_workflow_requests.sql',
]

const isLocal = /localhost|127\.0\.0\.1/i.test(process.env.DATABASE_URL)
const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: isLocal ? false : { rejectUnauthorized: false },
})
await client.connect()

try {
  for (const name of files) {
    if (name === '001_initial.sql') {
      const { rows } = await client.query("SELECT to_regclass('reports') IS NOT NULL AS initialized")
      if (rows[0].initialized) continue
    }
    const filePath = fileURLToPath(new URL(name, import.meta.url))
    const sql = await readFile(filePath, 'utf8')
    await client.query(sql)
    console.log('Berhasil menjalankan:', name)
  }
} finally {
  await client.end()
}
