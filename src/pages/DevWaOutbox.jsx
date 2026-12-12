import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, CheckCheck, RotateCcw } from 'lucide-react'
import { request } from '../config/api'

export default function DevWaOutbox({ catalog }) {
  const enabled = Boolean(catalog?.features?.devWaOutbox)
  const [data, setData] = useState({ provider: 'mock', entries: [] })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!enabled) return
    try {
      const res = await request('/dev/wa-outbox')
      setData(res)
      setErr('')
    } catch (e) {
      setErr(e.message)
    }
  }, [enabled])

  useEffect(() => {
    load()
    if (!enabled) return
    const t = setInterval(load, 4000)
    return () => clearInterval(t)
  }, [enabled, load])

  async function runAction(path) {
    setBusy(true)
    try {
      await request(path, { method: 'POST' })
      await load()
    } catch (e) {
      setErr(e.message)
    } finally { setBusy(false) }
  }

  if (!enabled) {
    return <section className="box narrow">
      <h1>Simulasi WhatsApp Outbox</h1>
      <p className="note">Halaman <code>/dev/wa-outbox</code> hanya aktif pada mode pengembangan/demo dan otomatis dinonaktifkan di produksi.</p>
    </section>
  }

  return <section className="stack">
    <header className="workspace-head">
      <div>
        <h1>Simulasi WhatsApp Outbox (Dev/Demo)</h1>
        <p className="meta">Provider aktif: <b>{data.provider}</b> · Total antrean tercatat: <b>{data.entries.length}</b></p>
      </div>
      <div className="row">
        <button className="btn alt sm" disabled={busy} onClick={load}><RefreshCw size={15}/> Muat ulang</button>
        <button className="btn sm" disabled={busy} onClick={() => runAction('/dev/wa-outbox/process')}><RotateCcw size={15}/> Proses retry antrean</button>
      </div>
    </header>

    {err && <div className="notice-error" role="alert">{err}</div>}

    <section className="box">
      <div className="reg-list">
        {data.entries.length ? data.entries.map(item => (
          <article className="reg-card" key={item.id}>
            <div className="reg-head">
              <div>
                <b>+{item.recipientWhatsapp}</b>{' '}
                <span className="tag">{item.status}</span>{' '}
                <span className="tag">{item.templateCategory}</span>
              </div>
              <small className="meta">Template: <code>{item.templateName}</code> · Percobaan: {item.attempts}/{item.maxAttempts}</small>
            </div>
            <p>{item.renderedBody}</p>
            <small className="meta">
              Event: <code>{item.eventType}</code> · Rute: <code>{item.internalPath}</code> · Key: <code>{item.idempotencyKey}</code>
            </small>
            {item.lastError && <p className="note">Error terakhir: {item.lastError}</p>}
            <div className="row">
              {item.status === 'sent' && (
                <button className="btn alt sm" disabled={busy} onClick={() => runAction(`/dev/wa-outbox/${item.id}/deliver`)}>
                  <CheckCheck size={14}/> Tandai delivered
                </button>
              )}
              {(item.status === 'queued' || item.status === 'failed') && (
                <button className="btn sm" disabled={busy} onClick={() => runAction(`/dev/wa-outbox/${item.id}/retry`)}>
                  <RotateCcw size={14}/> Kirim ulang
                </button>
              )}
            </div>
          </article>
        )) : <p className="empty-line">Belum ada pesan di WhatsApp outbox.</p>}
      </div>
    </section>
  </section>
}
