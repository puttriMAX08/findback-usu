import { useState } from 'react'
import { Link } from 'react-router-dom'

export default function ReportActions({ item, act }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  async function cancel() {
    setBusy(true)
    try {
      if (await act(item.id, 'cancel-report')) setConfirming(false)
    } finally {
      setBusy(false)
    }
  }

  if (!item.editMode) return null

  return <div className="report-actions">
    {confirming && item.canCancelReport ? <>
      <p className="note">Batalkan laporan {item.name}? Laporan akan disembunyikan dari daftar publik dan tetap tersedia di riwayat.</p>
      <div className="row">
        <button className="btn danger sm" type="button" disabled={busy} onClick={cancel}>Ya, batalkan laporan</button>
        <button className="btn alt sm" type="button" disabled={busy} onClick={() => setConfirming(false)}>Kembali</button>
      </div>
    </> : <div className="row">
      <Link className="btn alt sm" to={`/laporan/${item.id}/edit`} aria-label={`Edit laporan ${item.name}`}>Edit laporan</Link>
      {item.canCancelReport && <button className="btn danger sm" type="button" aria-label={`Batalkan laporan ${item.name}`} onClick={() => setConfirming(true)}>Batalkan laporan</button>}
    </div>}
  </div>
}
