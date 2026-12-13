import { useState } from 'react'
import {
  AlertTriangle, Building2, Check, CheckCircle2, Circle, Clock,
  FileText, History, Minus, Scale, ShieldAlert, ShieldCheck, X,
} from 'lucide-react'

export function TrackingBadge({ tone = 'neutral', children }) {
  return <span className={`trk-badge is-${tone}`}>{children}</span>
}

export function ProgressStepper({ title = 'Progress Pengembalian', steps = [], caption }) {
  if (!steps.length) return null
  return (
    <section className="trk-card" aria-label={title}>
      <div className="trk-card-head">
        <h2>{title}</h2>
        {caption && <span className="trk-caption">{caption}</span>}
      </div>
      <ol className="trk-stepper">
        {steps.map(step => {
          const Icon = step.state === 'done'
            ? Check
            : step.state === 'held'
              ? AlertTriangle
              : step.state === 'failed'
                ? X
                : step.state === 'skipped'
                  ? Minus
                  : Circle
          return (
            <li key={step.id} className={`trk-step is-${step.state}`}>
              <span className="trk-step-dot" aria-hidden="true">
                <Icon size={step.state === 'current' ? 10 : 13} />
              </span>
              <span className="trk-step-label">{step.label}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

export function TransactionHoldBanner({ item }) {
  if (!item) return null
  if (item.handoverHeld) {
    return (
      <div className="trk-hold-banner is-danger" role="alert">
        <AlertTriangle size={16} aria-hidden="true" />
        <div>
          <strong>Serah terima ditahan sementara oleh Admin</strong>
          {item.handoverHoldReason && <p>{item.handoverHoldReason}</p>}
        </div>
      </div>
    )
  }
  if (item.tracking?.reportStatus?.code === 'appeal_window') {
    return (
      <div className="trk-hold-banner is-warning" role="status">
        <Clock size={16} aria-hidden="true" />
        <div>
          <strong>Masa keberatan sedang berlangsung</strong>
          <p>Pengembalian barang menunggu batas waktu pengajuan keberatan berakhir.</p>
        </div>
      </div>
    )
  }
  if (item.arbitration && !item.returned) {
    return (
      <div className="trk-hold-banner is-warning" role="status">
        <Scale size={16} aria-hidden="true" />
        <div>
          <strong>Dalam pemeriksaan mediasi Admin</strong>
          <p>Terdapat persaingan klaim atau keberatan. Serah terima menunggu keputusan final Admin.</p>
        </div>
      </div>
    )
  }
  return null
}

export function CustodySummary({ custody, storage }) {
  if (!custody) return null
  return (
    <div className="trk-custody">
      <div className="trk-custody-top">
        <span className="trk-eyebrow"><Building2 size={13} /> Penyimpanan &amp; Tanggung Jawab</span>
        <TrackingBadge tone={custody.tone}>{custody.label}</TrackingBadge>
      </div>
      <div className="trk-custody-body">
        <div>
          <small>Penanggung jawab</small>
          <strong>{custody.responsibleName}</strong>
        </div>
        {(storage || custody.storageLocation) && (
          <div>
            <small>Lokasi penyimpanan</small>
            <strong>{storage || custody.storageLocation}</strong>
          </div>
        )}
        {custody.targetName && (
          <div>
            <small>Tujuan penitipan</small>
            <strong>{custody.targetName}</strong>
          </div>
        )}
      </div>
    </div>
  )
}

export function NextActionPanel({ nextAction, children }) {
  if (!nextAction) return null
  return (
    <div className="trk-next-action">
      <div className="trk-next-top">
        <span className="trk-eyebrow">Status Saat Ini</span>
        <TrackingBadge tone={nextAction.tone}>{nextAction.title}</TrackingBadge>
      </div>
      <p className="trk-next-desc">{nextAction.description}</p>
      {children && <div className="trk-next-controls">{children}</div>}
    </div>
  )
}

function timelineIcon(category) {
  switch (category) {
    case 'created': return FileText
    case 'custody': return Building2
    case 'claim': return ShieldCheck
    case 'dispute': return Scale
    case 'handover': return CheckCircle2
    case 'moderation': return ShieldAlert
    case 'complaint': return AlertTriangle
    default: return History
  }
}

export function ActivityTimeline({ entries = [], initialLimit = 5 }) {
  const [expanded, setExpanded] = useState(false)
  const visible = expanded ? entries : entries.slice(0, initialLimit)
  const hasMore = entries.length > initialLimit

  return (
    <section className="trk-card" aria-label="Riwayat barang">
      <div className="trk-card-head">
        <h2>Riwayat Barang</h2>
        <span className="trk-caption">{entries.length} aktivitas tercatat</span>
      </div>
      {visible.length > 0 ? (
        <>
          <ol className="trk-timeline">
            {visible.map((entry, idx) => {
              const Icon = timelineIcon(entry.category)
              const isLatest = idx === 0
              return (
                <li key={entry.id || idx} className={`trk-tl-item${isLatest ? ' is-latest' : ''}`}>
                  <span className="trk-tl-icon" aria-hidden="true">
                    <Icon size={13} />
                  </span>
                  <div className="trk-tl-content">
                    <strong className="trk-tl-title">{entry.title}</strong>
                    {entry.time && <span className="trk-tl-time">{entry.time}</span>}
                  </div>
                </li>
              )
            })}
          </ol>
          {hasMore && (
            <div className="trk-tl-footer">
              <button
                type="button"
                className="msg-action-btn"
                onClick={() => setExpanded(v => !v)}
              >
                {expanded ? 'Tampilkan lebih ringkas' : `Lihat seluruh riwayat (${entries.length})`}
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="trk-empty-note">Belum ada aktivitas yang tercatat pada laporan ini.</p>
      )}
    </section>
  )
}
