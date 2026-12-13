import { ArrowRight, CheckCircle2 } from 'lucide-react'

export function PageHeader({ title, subtitle, action }) {
  return (
    <header className="adm-page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action && <div>{action}</div>}
    </header>
  )
}

export function StatusBadge({ tone = 'neutral', children }) {
  return <span className={`adm-badge is-${tone}`}>{children}</span>
}

export function KpiCard({ icon: Icon, tone = 'brand', label, value, sub, onClick }) {
  return (
    <button type="button" className="adm-kpi-card" onClick={onClick}>
      <div className="adm-kpi-top">
        <span className="adm-kpi-label">{label}</span>
        {Icon && (
          <span className={`adm-kpi-icon is-${tone}`} aria-hidden="true">
            <Icon size={16} />
          </span>
        )}
      </div>
      <div className="adm-kpi-value">{value}</div>
      {sub && (
        <div className="adm-kpi-sub">
          <span>{sub}</span>
          {onClick && <ArrowRight size={13} aria-hidden="true" />}
        </div>
      )}
    </button>
  )
}

export function EmptyState({ icon: Icon = CheckCircle2, message, sub }) {
  return (
    <div className="adm-empty">
      <Icon size={24} aria-hidden="true" />
      <p><strong>{message}</strong></p>
      {sub && <p>{sub}</p>}
    </div>
  )
}

export function PaginationBar({ page, totalPages, totalItems, onPage }) {
  if (totalPages <= 1) return null
  return (
    <div className="adm-pagination">
      <span>Halaman {page} dari {totalPages} ({totalItems} entri)</span>
      <div className="adm-row">
        <button type="button" className="adm-btn is-secondary is-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Sebelumnya</button>
        <button type="button" className="adm-btn is-secondary is-sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Berikutnya</button>
      </div>
    </div>
  )
}
