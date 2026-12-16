// Middleware autentikasi Bearer token dan otorisasi status akun
import { isAccountActive, statusBlockedMessage, accountStatus } from '../utils/registration.js'

// Memuat data pengguna dari header Authorization Bearer ke req.rawActor & req.actor (khusus aktif)
export function loadActor(store) {
  return async (req, res, next) => {
    req.token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
    const actor = req.token ? await store.user(req.token) : undefined
    req.rawActor = actor
    req.actor = actor && isAccountActive(actor) ? actor : undefined
    next()
  }
}

// Menolak akses jika belum login (401) atau akun belum aktif/terverifikasi (403)
export function requireActor(req, res, next) {
  if (req.actor) return next()
  if (req.rawActor) {
    return res.status(403).json({ error: statusBlockedMessage(accountStatus(req.rawActor)) })
  }
  res.status(401).json({ error: 'Masuk kembali untuk melanjutkan.' })
}

// Mengizinkan akun yang sudah login meski statusnya masih menunggu verifikasi Admin
export function requireSession(req, res, next) {
  if (req.rawActor) return next()
  res.status(401).json({ error: 'Masuk kembali untuk melanjutkan.' })
}
