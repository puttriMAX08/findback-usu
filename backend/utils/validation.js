// Helper validasi input & otorisasi yang melempar error HTTP terstandar
export function check(condition, message, status = 409) {
  if (!condition) throw Object.assign(new Error(message), { status })
}
// Memastikan pengguna berwenang; menolak dengan status 403 jika tidak
export const allow = condition => check(condition, 'Akun ini tidak berwenang untuk tindakan tersebut.', 403)
// Memvalidasi teks wajib non-kosong beserta panjang maksimumnya
export function field(value, label, max = 1000) {
  check(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max, 'Periksa isian ' + label + '.', 400)
  return value.trim()
}
