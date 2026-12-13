import { MODERATION_CATEGORIES } from '../config/settings.js'

export function moderationCategory(mode, id) {
  const restore = mode === 'unhide'
  return MODERATION_CATEGORIES.find(c => c.id === id && !!c.restore === restore)?.id
    || (restore ? 'layak_tayang' : 'perlu_pemeriksaan')
}

export function moderationMessage(mode, reason) {
  if (mode === 'hide') return 'Laporan Anda disembunyikan dari publik. Pesan admin: ' + reason
  if (mode === 'unhide') return 'Laporan Anda sudah ditampilkan kembali. Pesan admin: ' + reason
  return 'Laporan Anda dimoderasi oleh admin (' + mode + ').'
}

export const revisionMessage = id => 'Pelapor telah memperbarui laporan #' + id + '. Tinjau perubahan sebelum menampilkannya kembali.'
