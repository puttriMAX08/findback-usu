const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10]

export const chatImageMaxBytes = 5 * 1024 * 1024
export const chatImageSizeError = 'Ukuran gambar melebihi batas maksimal 5 MB.'
export const chatImageFormatError = 'Format gambar tidak didukung.'
export const chatImageUploadError = 'Gambar gagal diunggah. Silakan coba lagi.'

export function chatImageType(bytes) {
  const tag = (start, end) => String.fromCharCode(...bytes.subarray(start, end))
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg'
  if (bytes.length >= 24 && pngSignature.every((byte, index) => bytes[index] === byte) && tag(12, 16) === 'IHDR') return 'image/png'
  if (bytes.length >= 20 && tag(0, 4) === 'RIFF' && tag(8, 12) === 'WEBP' &&
      ['VP8 ', 'VP8L', 'VP8X'].includes(tag(12, 16))) return 'image/webp'
}
