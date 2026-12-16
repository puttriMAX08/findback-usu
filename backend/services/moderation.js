// Helper kategori dan pesan notifikasi untuk moderasi laporan oleh Admin
import { MODERATION_CATEGORIES } from '../config/settings.js'

// Memilih kategori moderasi yang valid untuk aksi hide/unhide
export function moderationCategory(mode, id) {
  const restore = mode === 'unhide'
  return MODERATION_CATEGORIES.find(c => c.id === id && !!c.restore === restore)?.id
    || (restore ? 'layak_tayang' : 'perlu_pemeriksaan')
}

// Menyusun teks pemberitahuan ke pelapor saat laporan disembunyikan/ditampilkan ulang
export function moderationMessage(mode, reason) {
  if (mode === 'hide') return 'Laporan Anda disembunyikan dari publik. Pesan admin: ' + reason
  if (mode === 'unhide') return 'Laporan Anda sudah ditampilkan kembali. Pesan admin: ' + reason
  return 'Laporan Anda dimoderasi oleh admin (' + mode + ').'
}

export const revisionMessage = id => 'Pelapor telah memperbarui laporan #' + id + '. Tinjau perubahan sebelum menampilkannya kembali.'
