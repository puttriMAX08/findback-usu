import { useState } from 'react'

export async function prepareJpeg(file) {
  if (file.size > 8 * 1024 * 1024) throw new Error('Pilih foto maksimal 8 MB.')
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 600 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const photo = canvas.toDataURL('image/jpeg', 0.62)
    if (photo.length > 180000) throw new Error('Gunakan foto yang lebih kecil.')
    return photo
  } finally {
    bitmap.close()
  }
}

export default function PhotoInput({label,preview,onChange}) {
  const [reading,setReading]=useState(false)
  const [error,setError]=useState('')
  const [localPreview,setLocalPreview]=useState('')
  const shown = localPreview || preview || ''
  return <label>{label}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={async e=>{
    const input=e.currentTarget,file=input.files[0]
    input.setCustomValidity('');setError('');setLocalPreview('');onChange(undefined)
    setReading(Boolean(file))
    if(!file)return
    input.setCustomValidity('Foto sedang diproses.')
    try {
      const photo = await prepareJpeg(file)
      if(input.files[0]===file){setLocalPreview(photo);onChange(photo);input.setCustomValidity('')}
    } catch(e){if(input.files[0]===file){const message=e.message || 'Foto tidak dapat dibaca.';setError(message);input.setCustomValidity(message)}}
    finally {if(input.files[0]===file)setReading(false)}
  }}/>{reading && <small className="fb-inline-loading" role="status">Menyiapkan foto…</small>}{error && <small role="alert">{error}</small>}{shown && <img className="upload-preview" src={shown} alt="Pratinjau foto"/>}</label>
}
