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

export function requirePhotoAdmin(actor) {
  allow(actor?.role === 'admin' && isAccountActive(actor))
}

export function checkPhotoRevision(revision, current) {
  check(revision === current, 'Foto laporan sudah berubah. Buka kembali editor foto.')
}

export async function photoBytes(reference) {
  if (reference?.startsWith(jpegPrefix)) return Buffer.from(reference.slice(jpegPrefix.length), 'base64')
  const file = demoPhotos.get(reference)
  check(file, 'Foto laporan tidak tersedia.', 404)
  return readFile(file)
}

export function validPhotoAreas(areas) {
  check(Array.isArray(areas) && areas.length > 0 && areas.length <= 20, 'Pilih antara 1 dan 20 area blur.', 400)
  return areas.map(area => {
    const { x, y, width, height } = area || {}
    check([x, y, width, height].every(Number.isFinite) && x >= 0 && y >= 0 && width >= 0.005 && height >= 0.005 &&
      x + width <= 1.000000001 && y + height <= 1.000000001, 'Area blur harus berada di dalam foto.', 400)
    return { x, y, width: Math.min(width, 1 - x), height: Math.min(height, 1 - y) }
  })
}

function obscureRegion(image, area) {
  const left = Math.floor(area.x * image.width)
  const top = Math.floor(area.y * image.height)
  const right = Math.min(image.width, Math.ceil((area.x + area.width) * image.width))
  const bottom = Math.min(image.height, Math.ceil((area.y + area.height) * image.height))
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

export async function moderatePhoto(reference, areas) {
  const original = await photoBytes(reference)
  let image
  try {
    image = jpeg.decode(original, { maxResolutionInMP: 12, maxMemoryUsageInMB: 160 })
  } catch {
    check(false, 'Foto asli tidak dapat diproses.', 422)
  }
  // A full-region box blur discards all spatial detail within each selected area.
  for (const area of areas) obscureRegion(image, area)
  return jpeg.encode(image, 86).data
}
