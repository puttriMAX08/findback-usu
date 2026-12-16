// Pengolahan & moderasi blur mosaik foto laporan (JPEG) oleh Admin
import { readFile } from 'node:fs/promises'
import jpeg from 'jpeg-js'
import { allow, check } from '../utils/validation.js'
import { isAccountActive } from '../utils/registration.js'

const demoPhotos = new Map([
  ['/foto/dompet-cokelat.jpg', new URL('../report-photos/dompet-cokelat.jpg', import.meta.url)],
  ['/foto/dompet-hitam.jpg', new URL('../report-photos/dompet-hitam.jpg', import.meta.url)],
  ['/foto/earphone.jpg', new URL('../report-photos/earphone.jpg', import.meta.url)],
  ['/foto/ktm.jpg', new URL('../report-photos/ktm.jpg', import.meta.url)],
  ['/foto/kunci-motor.jpg', new URL('../report-photos/kunci-motor.jpg', import.meta.url)],
  ['/foto/payung-biru.jpg', new URL('../report-photos/payung-biru.jpg', import.meta.url)],
])
const jpegPrefix = 'data:image/jpeg;base64,'
export const photoDataUrl = bytes => jpegPrefix + bytes.toString('base64')
export const photoModeratedNotice = 'Admin menyamarkan informasi sensitif pada foto laporanmu. Versi yang telah diburamkan kini tampil di laporan.'

// Memastikan hanya Admin aktif yang boleh memoderasi foto
export function requirePhotoAdmin(actor) {
  allow(actor?.role === 'admin' && isAccountActive(actor))
}

// Mencegah konflik edit foto jika versi foto sudah berubah
export function checkPhotoRevision(revision, current) {
  check(revision === current, 'Foto laporan sudah berubah. Buka kembali editor foto.')
}

// Membaca byte JPEG dari data URL tersimpan atau file foto demo
export async function photoBytes(reference) {
  if (reference?.startsWith(jpegPrefix)) return Buffer.from(reference.slice(jpegPrefix.length), 'base64')
  const file = demoPhotos.get(reference)
  check(file, 'Foto laporan tidak tersedia.', 404)
  return readFile(file)
}

// Memvalidasi koordinat 1–20 area kotak blur yang dipilih Admin
export function validPhotoAreas(areas) {
  check(Array.isArray(areas) && areas.length > 0 && areas.length <= 20, 'Pilih antara 1 dan 20 area blur.', 400)
  return areas.map(area => {
    const { x, y, width, height } = area || {}
    check([x, y, width, height].every(Number.isFinite) && x >= 0 && y >= 0 && width >= 0.005 && height >= 0.005 &&
      x + width <= 1.000000001 && y + height <= 1.000000001, 'Area blur harus berada di dalam foto.', 400)
    return { x, y, width: Math.min(width, 1 - x), height: Math.min(height, 1 - y) }
  })
}

function averageTile(image, left, top, right, bottom) {
  const colors = [0, 0, 0]
  const count = (right - left) * (bottom - top)
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const offset = (y * image.width + x) * 4
      for (let channel = 0; channel < 3; channel++) colors[channel] += image.data[offset + channel]
    }
  }
  const average = colors.map(color => Math.round(color / count))
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      image.data.set(average, (y * image.width + x) * 4)
    }
  }
}

function mosaicRegion(image, area) {
  const left = Math.floor(area.x * image.width)
  const top = Math.floor(area.y * image.height)
  const width = Math.min(image.width, Math.ceil((area.x + area.width) * image.width)) - left
  const height = Math.min(image.height, Math.ceil((area.y + area.height) * image.height)) - top
  const longestSide = Math.max(width, height)
  const tileSize = Math.min(Math.ceil(longestSide / 2), Math.max(12, Math.ceil(longestSide / 6)))
  const columns = Math.ceil(width / tileSize)
  const rows = Math.ceil(height / tileSize)

  // Distribute the tiles evenly so thin strips at the edges do not preserve extra detail.
  for (let row = 0; row < rows; row++) {
    const tileTop = top + Math.floor(row * height / rows)
    const tileBottom = top + Math.floor((row + 1) * height / rows)
    for (let column = 0; column < columns; column++) {
      const tileLeft = left + Math.floor(column * width / columns)
      const tileRight = left + Math.floor((column + 1) * width / columns)
      averageTile(image, tileLeft, tileTop, tileRight, tileBottom)
    }
  }
}

export async function moderatePhoto(reference, areas) {
  const original = await photoBytes(reference)
  let image
  try {
    image = jpeg.decode(original, { maxResolutionInMP: 12, maxMemoryUsageInMB: 160 })
  } catch {
    check(false, 'Foto asli tidak dapat diproses.', 422)
  }
  for (const area of areas) mosaicRegion(image, area)
  return jpeg.encode(image, 86).data
}
