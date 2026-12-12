import { check } from '../utils/validation.js'
import { chatImageType, chatImageMaxBytes, chatImageSizeError, chatImageFormatError, chatImageUploadError } from './chatImageFormat.js'

export function chatImage(value) {
  check(typeof value?.data === 'string', chatImageUploadError, 400)
  const { data, type } = value
  check(data.length <= Math.ceil(chatImageMaxBytes / 3) * 4, chatImageSizeError, 413)
  check(data.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(data), chatImageUploadError, 400)
  check(Buffer.byteLength(data, 'base64') <= chatImageMaxBytes, chatImageSizeError, 413)
  const bytes = Buffer.from(data, 'base64')
  check(Boolean(type) && chatImageType(bytes) === type, chatImageFormatError, 400)
  return { bytes, type }
}
