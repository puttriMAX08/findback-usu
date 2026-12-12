import { useEffect, useRef, useState } from 'react'
import { request } from '../config/api'

const maxAreas = 20
const clamp = number => Math.min(1, Math.max(0, number))
const regionStyle = ({ x, y, width, height }) => ({ left: `${x * 100}%`, top: `${y * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` })

function pointFromEvent(event) {
  const bounds = event.currentTarget.getBoundingClientRect()
  return { x: clamp((event.clientX - bounds.left) / bounds.width), y: clamp((event.clientY - bounds.top) / bounds.height) }
}

function selection(start, end) {
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(start.x - end.x), height: Math.abs(start.y - end.y) }
}

export default function PhotoModeration({ item, onSave, onClose }) {
  const dialog = useRef(null)
  const drag = useRef(null)
  const [review, setReview] = useState(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [areas, setAreas] = useState([])
  const [draft, setDraft] = useState(null)
  const [preview, setPreview] = useState('')
  const [reason, setReason] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const path = `/admin/reports/${item.id}/photo`

  useEffect(() => {
    dialog.current.showModal()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    request(path, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return
      setReview(result)
      setAreas(result.areas)
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message)
    })
    return () => controller.abort()
  }, [path, loadAttempt])

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  function updateAreas(next) {
    setAreas(next)
    setPreview('')
    setError('')
  }

  function addArea(area) {
    if (areas.length >= maxAreas) return
    const { x, y, width, height } = area
    if (width < 0.005 || height < 0.005 || x + width > 1.000000001 || y + height > 1.000000001) {
      setError('Pilih area yang lebih besar dan pastikan seluruhnya berada di dalam foto.')
      return
    }
    updateAreas([...areas, area])
  }

  function startArea(event) {
    if (status || areas.length >= maxAreas || !event.isPrimary || event.button !== 0) return
    const start = pointFromEvent(event)
    drag.current = { start, id: event.pointerId }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDraft(selection(start, start))
  }

  function drawArea(event) {
    if (drag.current?.id === event.pointerId) setDraft(selection(drag.current.start, pointFromEvent(event)))
  }

  function clearDrag() {
    drag.current = null
    setDraft(null)
  }

  function finishArea(event) {
    if (drag.current?.id !== event.pointerId) return
    const area = selection(drag.current.start, pointFromEvent(event))
    clearDrag()
    addArea(area)
  }

  function addAreaByValues(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    addArea(Object.fromEntries(['x', 'y', 'width', 'height'].map(key => [key, Number(fields.get(key)) / 100])))
  }

  async function showPreview() {
    setStatus('Membuat pratinjau…')
    setError('')
    try {
      const blob = await request(`${path}/preview`, { method: 'POST', body: { revision: review.revision, areas }, responseType: 'blob' })
      setPreview(URL.createObjectURL(blob))
    } catch (failure) {
      setError(failure.message)
    } finally {
      setStatus('')
    }
  }

  async function save(event) {
    event.preventDefault()
    if (!preview || !reason.trim() || status) return
    setStatus('Menyimpan moderasi…')
    setError('')
    try {
      await onSave(item.id, { revision: review.revision, areas, reason })
      dialog.current.close()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setStatus('')
    }
  }

  return <dialog ref={dialog} className="box photo-moderation" aria-labelledby="photo-moderation-title"
    onClose={onClose} onCancel={event => { if (status) event.preventDefault() }}>
    <div className="row photo-moderation-heading">
      <h2 id="photo-moderation-title">Moderasi foto {item.name}</h2>
      <button type="button" className="btn alt sm" disabled={Boolean(status)} onClick={() => dialog.current.close()}>Batal</button>
    </div>
    {error && <p className="chat-error" role="alert">{error}</p>}
    {!review && (error
      ? <button type="button" className="btn alt sm" onClick={() => { setError(''); setLoadAttempt(loadAttempt + 1) }}>Muat ulang foto</button>
      : <p role="status">Memuat foto laporan…</p>)}
    {review?.original && <>
      <p className="meta">Tarik kotak mengelilingi setiap informasi sensitif, lalu periksa hasil blur sebelum menyimpan.</p>
      <div className="photo-moderation-images">
        <div>
          <h3>Foto asli (privat)</h3>
          <div className="photo-region-picker" onPointerDown={startArea} onPointerMove={drawArea} onPointerUp={finishArea}
            onPointerCancel={clearDrag} onLostPointerCapture={clearDrag}>
            <img src={review.original} alt={`Foto asli ${item.name}`} draggable={false}/>
            {areas.map((area, index) => <span key={index} className="photo-region" style={regionStyle(area)} aria-hidden="true">{index + 1}</span>)}
            {draft && <span className="photo-region draft" style={regionStyle(draft)} aria-hidden="true"/>}
          </div>
        </div>
        <div>
          <h3>Pratinjau untuk publik</h3>
          {preview ? <img className="moderated-preview" src={preview} alt="Pratinjau foto dengan area yang diburamkan"/> :
            <p className="note">Pilih area, lalu klik Pratinjau blur.</p>}
        </div>
      </div>
      <details className="photo-area-controls">
        <summary>Masukkan posisi area dengan angka</summary>
        <form onSubmit={addAreaByValues}>
          <div className="photo-area-fields">
            {[['x', 'Dari kiri'], ['y', 'Dari atas'], ['width', 'Lebar'], ['height', 'Tinggi']].map(([key, label]) =>
              <label key={key}>{label} (%)<input type="number" name={key} min={key === 'x' || key === 'y' ? 0 : 0.5}
                max="100" step="0.1" required disabled={Boolean(status)}/></label>)}
          </div>
          <button className="btn alt sm" disabled={Boolean(status) || areas.length >= maxAreas}>Tambahkan area</button>
        </form>
      </details>
      {areas.length > 0 && <div className="row photo-area-controls" aria-label="Area blur yang dipilih">
        {areas.map((_, index) => <button type="button" key={index} className="btn alt sm" disabled={Boolean(status)}
          onClick={() => updateAreas(areas.filter((_, position) => position !== index))}>Hapus area {index + 1}</button>)}
      </div>}
      <div className="row photo-area-controls">
        <button type="button" className="btn alt sm" disabled={!areas.length || Boolean(status)} onClick={() => updateAreas([])}>Atur ulang blur</button>
        <button type="button" className="btn alt sm" disabled={!areas.length || Boolean(status)} onClick={showPreview}>Pratinjau blur</button>
      </div>
      <form onSubmit={save}>
        <label>Alasan moderasi<textarea required maxLength={500} disabled={Boolean(status)} value={reason} onChange={event => setReason(event.target.value)}/></label>
        <button className="btn" disabled={!preview || !reason.trim() || Boolean(status)}>Simpan moderasi</button>
      </form>
    </>}
    {status && <p role="status" className="meta">{status}</p>}
    {review && <section className="photo-moderation-history">
      <h3>Riwayat moderasi foto</h3>
      {review.history.length ? <ul className="log">{review.history.map(entry => <li key={entry.id}>
        <strong>{entry.moderator}</strong> · {entry.time}<br/><span>{entry.reason}</span>
      </li>)}</ul> : <p className="meta">Belum ada moderasi foto.</p>}
    </section>}
  </dialog>
}
