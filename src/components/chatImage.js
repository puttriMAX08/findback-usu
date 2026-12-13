import { prepareJpeg } from './PhotoInput'
import {
  chatImageType, chatImageMaxBytes, chatImageSizeError,
  chatImageFormatError, chatImageUploadError,
} from '../../backend/schema/chatImageFormat.js'

const acceptedImages = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

export async function readImageFile(file, kind) {
  if (file.size > chatImageMaxBytes) throw new Error(chatImageSizeError)
  const type = file.type || acceptedImages[file.name.split('.').pop().toLowerCase()]
  const header = await file.slice(0, 24).arrayBuffer().catch(() => { throw new Error(chatImageUploadError) })
  if (!type || chatImageType(new Uint8Array(header)) !== type) throw new Error(chatImageFormatError)
  if (kind !== 'claim') return { name: file.name, dataUrl: await prepareJpeg(file) }
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  }).catch(() => { throw new Error(chatImageUploadError) })
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  return { name: file.name, type, data: base64, dataUrl }
}
