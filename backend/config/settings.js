// Konfigurasi terpusat kebijakan operasional FindBack FASILKOM-TI.
// Mempertahankan nilai demo yang sudah ada sambil memungkinkan Admin
// mengubah kebijakan secara teraudit tanpa memotong hak transaksi aktif.

export const DEFAULT_SETTINGS = {
  appealWindowMinutes: 2,          // Durasi masa keberatan (2 menit untuk mode demo/simulasi)
  claimReminderFirstHours: 24,     // Pengingat pertama klaim tertunda
  claimReminderSecondHours: 48,    // Pengingat kedua klaim tertunda
  claimEscalationHours: 72,        // Batas eskalasi klaim tertunda ke Admin
  lostReminderFirstDays: 7,        // Pengingat pertama laporan hilang
  lostReminderSecondDays: 14,      // Pengingat kedua laporan hilang
  lostArchiveDays: 30,             // Batas arsip otomatis laporan hilang tidak aktif
  foundPhysicalCheckDays: 14,      // Ambang cek fisik barang temuan lama
  pickupCodeTtlHours: 24,          // Masa berlaku kode pengambilan
  depositCodeTtlHours: 24,         // Masa berlaku kode penitipan
  chatAccessTtlMinutes: 120,       // Masa berlaku akses baca sementara chat (CBAC)
  waHourlyLimit: 10,               // Batas kirim WA utilitas per jam per akun
}

export const SETTINGS_META = [
  { key: 'appealWindowMinutes', label: 'Durasi masa keberatan (menit)', min: 1, max: 10080 },
  { key: 'claimReminderFirstHours', label: 'Pengingat pertama klaim (jam)', min: 1, max: 168 },
  { key: 'claimReminderSecondHours', label: 'Pengingat kedua klaim (jam)', min: 2, max: 336 },
  { key: 'claimEscalationHours', label: 'Batas eskalasi klaim ke Admin (jam)', min: 3, max: 720 },
  { key: 'lostReminderFirstDays', label: 'Pengingat pertama laporan hilang (hari)', min: 1, max: 60 },
  { key: 'lostReminderSecondDays', label: 'Pengingat kedua laporan hilang (hari)', min: 2, max: 90 },
  { key: 'lostArchiveDays', label: 'Batas arsip laporan hilang tidak aktif (hari)', min: 3, max: 365 },
  { key: 'foundPhysicalCheckDays', label: 'Ambang cek fisik barang temuan lama (hari)', min: 1, max: 180 },
  { key: 'pickupCodeTtlHours', label: 'Masa berlaku kode pengambilan (jam)', min: 1, max: 168 },
  { key: 'depositCodeTtlHours', label: 'Masa berlaku kode penitipan (jam)', min: 1, max: 168 },
  { key: 'chatAccessTtlMinutes', label: 'Masa berlaku akses baca chat kasus (menit)', min: 5, max: 1440 },
  { key: 'waHourlyLimit', label: 'Batas kirim notifikasi WA utilitas / jam', min: 1, max: 60 },
]

export const MODERATION_CATEGORIES = [
  { id: 'layak_tayang', label: 'Layak ditampilkan kembali', restore: true },
  { id: 'sudah_diperbaiki', label: 'Perbaikan telah diverifikasi', restore: true },
  { id: 'sesuai_ketentuan', label: 'Sesuai ketentuan', restore: true },
  { id: 'palsu', label: 'Laporan palsu' },
  { id: 'spam', label: 'Laporan spam' },
  { id: 'duplikat', label: 'Laporan duplikat terkonfirmasi' },
  { id: 'tidak_relevan', label: 'Tidak relevan' },
  { id: 'info_sensitif', label: 'Mengandung informasi pribadi / sensitif' },
  { id: 'pelanggaran', label: 'Melanggar ketentuan website' },
  { id: 'perlu_pemeriksaan', label: 'Memerlukan pemeriksaan lebih lanjut' },
]

export const COMPLAINT_CATEGORIES = [
  { id: 'klaim_palsu', label: 'Dugaan klaim palsu' },
  { id: 'minta_uang', label: 'Permintaan uang sebagai syarat pengembalian' },
  { id: 'penyalahgunaan_petugas', label: 'Penyalahgunaan kewenangan petugas' },
  { id: 'penemu_pasif', label: 'Penemu tidak memberikan respons' },
  { id: 'barang_tidak_sesuai', label: 'Barang tidak sesuai deskripsi' },
  { id: 'rusak_hilang_titipan', label: 'Barang rusak atau hilang saat dititipkan' },
  { id: 'salah_pengembalian', label: 'Dugaan kesalahan pengembalian barang' },
  { id: 'penyalahgunaan_chat', label: 'Penyalahgunaan / perilaku tidak etis di chat' },
  { id: 'pelanggaran_privasi', label: 'Pelanggaran privasi' },
  { id: 'lainnya', label: 'Permasalahan lainnya' },
]

const FORBIDDEN_AUDIT_KEYS = /password|token|otp|secret|pickup|code|hash|messages|bytes|attachment/i

export function sanitizeAuditMetadata(meta = {}) {
  if (!meta || typeof meta !== 'object') return {}
  const clean = {}
  for (const [key, value] of Object.entries(meta)) {
    if (FORBIDDEN_AUDIT_KEYS.test(key)) continue
    if (value === undefined) continue
    clean[key] = typeof value === 'string' ? value.slice(0, 240) : value
  }
  return clean
}

export function resolveSettings(overrides = {}) {
  return { ...DEFAULT_SETTINGS, ...(overrides || {}) }
}

export function validateSettingUpdates(updates = {}) {
  const clean = {}
  const metaMap = new Map(SETTINGS_META.map(m => [m.key, m]))
  for (const [key, raw] of Object.entries(updates)) {
    const meta = metaMap.get(key)
    if (!meta) continue
    const num = Number(raw)
    if (!Number.isInteger(num) || num < meta.min || num > meta.max) {
      throw Object.assign(new Error(`${meta.label} harus bilangan bulat antara ${meta.min} dan ${meta.max}.`), { status: 400 })
    }
    clean[key] = num
  }
  return clean
}
