import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, Paperclip, X } from 'lucide-react'
import { request } from '../config/api'
import { chatImageType, chatImageMaxBytes, chatImageSizeError, chatImageFormatError, chatImageUploadError } from '../../backend/schema/chatImageFormat.js'

const acceptedImages = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
const connectionError = 'Pesan gagal dikirim. Periksa koneksi internet Anda dan coba lagi.'

async function readAttachment(file) {
  if (file.size > chatImageMaxBytes) throw new Error(chatImageSizeError)
  const type = file.type || acceptedImages[file.name.split('.').pop().toLowerCase()]
  const header = await file.slice(0, 24).arrayBuffer().catch(() => { throw new Error(chatImageUploadError) })
  if (!type || chatImageType(new Uint8Array(header)) !== type) throw new Error(chatImageFormatError)

  const source = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  }).catch(() => { throw new Error(chatImageUploadError) })
  const data = source.slice(source.indexOf(',') + 1)
  const preview = `data:${type};base64,${data}`
  const image = new Image()
  image.src = preview
  await image.decode().catch(() => { throw new Error(chatImageUploadError) })
  return { name: file.name, type, data, preview }
}

function MessageImage({ path, onOpen, onLoad }) {
  const [source, setSource] = useState('')
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let url
    request(path, { signal: controller.signal, responseType: 'blob' }).then(blob => {
      if (controller.signal.aborted) return
      url = URL.createObjectURL(blob)
      setSource(url)
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [path, attempt])

  if (failed) return <div>
    <small>Gambar gagal dimuat.</small>
    <button type="button" className="btn alt sm" onClick={() => { setFailed(false); setAttempt(attempt + 1) }}>Muat ulang</button>
  </div>
  if (!source) return <small className="meta">Memuat gambar…</small>
  return <button type="button" className="chat-image" aria-label="Perbesar gambar lampiran" onClick={() => onOpen(source)}>
    <img src={source} alt="Gambar lampiran chat" onLoad={onLoad}/>
  </button>
}

export default function ClaimConversation({ item, claim, closed, send }) {
  const [text, setText] = useState('')
  const [attachment, setAttachment] = useState(null)
  const [reading, setReading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [sendFailed, setSendFailed] = useState(false)
  const [expanded, setExpanded] = useState('')
  const picker = useRef(null)
  const chat = useRef(null)
  const viewer = useRef(null)
  const requestId = useRef(null)

  const scrollToLatest = () => {
    if (chat.current) chat.current.scrollTop = chat.current.scrollHeight
  }
  useEffect(scrollToLatest, [claim.messages.length])

  function resetAttempt() {
    requestId.current = null
    setSendFailed(false)
    setError('')
  }

  async function selectImage(event) {
    const file = event.currentTarget.files[0]
    event.currentTarget.value = ''
    if (!file) return
    setReading(true)
    setError('')
    try {
      setAttachment(await readAttachment(file))
      resetAttempt()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setReading(false)
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (sending || reading || (!text.trim() && !attachment)) return
    requestId.current ||= crypto.randomUUID()
    setSending(true)
    setError('')
    const image = attachment ? { type: attachment.type, data: attachment.data } : undefined
    try {
      await send(item.id, { claim: claim.id, text, image, requestId: requestId.current })
      setText('')
      setAttachment(null)
      resetAttempt()
    } catch (failure) {
      if (failure.status === 413 && attachment) setError(chatImageSizeError)
      else if (failure.status >= 400 && failure.status < 500) setError(failure.message)
      else if (failure.status && attachment) setError(chatImageUploadError)
      else setError(connectionError)
      setSendFailed(true)
    } finally {
      setSending(false)
    }
  }

  return <>
    <h2>Chat klaim</h2>
    <div ref={chat} className="chat" role="log" aria-label="Pesan klaim">
      {!claim.messages.length && <p className="meta">Belum ada pesan.</p>}
      {claim.messages.map((message, index) => {
        const mine = (claim.mine && message.by === 'Pengaju') || (item.holds && message.by === 'Penyimpan') ||
          (item.reviewer && item.arbitration && message.by === 'Admin')
        return <div className={mine ? 'msg me' : 'msg'} key={message.id || index}>
          <strong>{message.by}</strong>
          {message.hasImage && <MessageImage path={`/items/${item.id}/claims/${claim.id}/messages/${message.id}/image`}
            onOpen={source => { setExpanded(source); viewer.current.showModal() }} onLoad={scrollToLatest}/>}
          {message.text && <div>{message.text}</div>}
          <small className="meta">{message.time}</small>
        </div>
      })}
    </div>
    <dialog ref={viewer} className="chat-image-viewer" aria-label="Gambar lampiran" onClose={() => setExpanded('')}>
      <form method="dialog"><button type="submit" className="btn alt sm" aria-label="Tutup gambar"><X size={18}/></button></form>
      {expanded && <img src={expanded} alt="Gambar lampiran ukuran besar"/>}
    </dialog>
    {!closed && <form className="chat-form" onSubmit={submit} aria-busy={sending}>
      {attachment && <div className="chat-preview">
        <img src={attachment.preview} alt="Pratinjau lampiran"/>
        <small>{attachment.name}</small>
        <button type="button" className="btn alt sm" disabled={reading || sending} aria-label="Batalkan lampiran"
          onClick={() => { setAttachment(null); resetAttempt() }}><X size={16}/></button>
      </div>}
      <div className="compose">
        <button type="button" className="btn alt chat-attach" disabled={reading || sending} aria-label="Lampirkan gambar"
          aria-describedby="chat-upload-limit" onClick={() => picker.current.click()}><Paperclip size={18}/></button>
        <input ref={picker} type="file" accept=".jpg,.jpeg,.png,.webp" hidden onChange={selectImage}/>
        <input aria-label="Pesan" placeholder="Tulis pesan atau minta bukti tambahan" maxLength={1000} value={text}
          disabled={sending} onChange={event => { setText(event.target.value); resetAttempt() }}/>
        <button className="btn" disabled={sending || reading || (!text.trim() && !attachment)}>
          {sending && <LoaderCircle size={16} className="chat-spinner" aria-hidden="true"/>}
          {sending ? 'Mengirim…' : sendFailed ? 'Kirim ulang' : 'Kirim pesan'}
        </button>
      </div>
      <small id="chat-upload-limit" className="meta">JPG, JPEG, PNG, atau WebP · Maksimal 5 MB per gambar</small>
      {(reading || sending) && <small className="sr" role="status">{reading ? 'Menyiapkan gambar…' : 'Mengirim pesan…'}</small>}
      {error && <div className="chat-error" role="alert">{error}</div>}
    </form>}
  </>
}
