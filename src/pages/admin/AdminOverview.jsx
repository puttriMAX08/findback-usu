// Halaman Ringkasan Dashboard Admin: 4 KPI utama, tindakan prioritas, distribusi status, & aktivitas terbaru
import {
  FileText, CheckCircle2, PackageCheck, AlertCircle,
  ArrowRight, Activity,
} from 'lucide-react'
import { PageHeader, KpiCard, StatusBadge, EmptyState } from '../../components/admin/AdminPrimitives'

const ACTION_LABELS = {
  APPROVE_ACCOUNT: 'Persetujuan akun',
  REJECT_ACCOUNT: 'Penolakan akun',
  WARN_ACCOUNT: 'Peringatan akun',
  RESTRICT_ACCOUNT: 'Pembatasan akun',
  UNRESTRICT_ACCOUNT: 'Pencabutan batasan akun',
  SUSPEND_ACCOUNT: 'Penangguhan akun',
  REACTIVATE_ACCOUNT: 'Pengaktifan kembali akun',
  ASSIGN_STAFF_SERVICE: 'Penugasan unit layanan',
  CREATE_FACULTY_SERVICE: 'Penambahan layanan fakultas',
  UPDATE_FACULTY_SERVICE: 'Pembaruan layanan fakultas',
  TOGGLE_FACULTY_SERVICE: 'Perubahan status layanan',
  DELETE_FACULTY_SERVICE: 'Penghapusan layanan fakultas',
  MODERATE_REPORT: 'Moderasi laporan barang',
  HOLD_HANDOVER: 'Penahanan serah terima',
  RELEASE_HANDOVER: 'Pencabutan tahanan serah terima',
  ARCHIVE_REPORT: 'Pengarsipan laporan',
  APPROVE_CLAIM: 'Persetujuan klaim',
  REJECT_CLAIM: 'Penolakan klaim',
  REJECT_ALL_CLAIMS: 'Penolakan seluruh klaim',
  REVOKE_CLAIM_APPROVAL: 'Pembatalan persetujuan klaim',
  GRANT_CHAT_ACCESS: 'Pemberian akses baca chat (CBAC)',
  REVOKE_CHAT_ACCESS: 'Pencabutan akses baca chat',
  RESOLVE_COMPLAINT: 'Penyelesaian pengaduan',
  COMPLAINT_NOTE: 'Catatan pemeriksaan pengaduan',
  RESOLVE_IDENTITY_DISPUTE: 'Penyelesaian sengketa identitas',
  UPDATE_SYSTEM_SETTINGS: 'Pembaruan pengaturan sistem',
}

function formatAction(action) {
  return ACTION_LABELS[action] || String(action || '').replace(/_/g, ' ').toLowerCase()
}

function formatTime(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return String(iso)
  }
}

export default function AdminOverview({
  items = [],
  registrations = [],
  identityDisputes = [],
  adminData,
  onNavigate,
}) {
  const metrics = adminData?.metrics || {}
  const auditLogs = adminData?.auditLogs || []
  const facultyServices = adminData?.facultyServices || []
  const physicalCheckIds = adminData?.physicalCheckIds || []

  const openComplaintsCount = items.reduce(
    (sum, item) => sum + (item.complaints || []).filter(c => !c.result && c.status !== 'RESOLVED').length,
    0,
  )
  const openDisputesCount = identityDisputes.filter(d => d.status === 'OPEN').length
  const pendingStaffCount = registrations.filter(
    r => (r.role === 'staff' || r.requestedRole === 'staff') && r.status === 'PENDING_APPROVAL',
  ).length
  const physicalCheckCount = physicalCheckIds.length
  const activeServicesCount = facultyServices.filter(s => s.active).length

  const competingCount = metrics.competingClaims ?? 0
  const appealsCount = metrics.openAppeals ?? 0
  const overdueCount = metrics.overdueClaims ?? 0

  const attentionTasks = [
    {
      id: 'competing',
      title: 'Persaingan klaim',
      desc: 'Lebih dari satu pengaju mengklaim barang temuan yang sama.',
      count: competingCount,
      priority: 'Tinggi',
      tone: 'danger',
      section: 'mediation',
    },
    {
      id: 'appeals',
      title: 'Keberatan kepemilikan',
      desc: 'Pengaju mengajukan banding terhadap keputusan klaim.',
      count: appealsCount,
      priority: 'Tinggi',
      tone: 'danger',
      section: 'mediation',
    },
    {
      id: 'complaints',
      title: 'Pengaduan & sengketa identitas',
      desc: `${openComplaintsCount} pengaduan barang · ${openDisputesCount} sengketa identitas terbuka.`,
      count: openComplaintsCount + openDisputesCount,
      priority: 'Tinggi',
      tone: 'danger',
      section: 'complaints',
    },
    {
      id: 'overdue',
      title: 'Klaim melewati batas waktu respons',
      desc: 'Klaim belum ditanggapi penemu atau petugas melampaui SLA.',
      count: overdueCount,
      priority: 'Sedang',
      tone: 'warning',
      section: 'mediation',
    },
    {
      id: 'staff',
      title: 'Akun petugas menunggu persetujuan',
      desc: 'Permintaan aktivasi petugas layanan fakultas belum ditinjau.',
      count: pendingStaffCount,
      priority: 'Sedang',
      tone: 'warning',
      section: 'users',
      filterHint: 'pending',
    },
    {
      id: 'physical',
      title: 'Barang temuan perlu cek fisik',
      desc: 'Barang temuan lama atau ditandai perlu pemeriksaan keberadaan fisik.',
      count: physicalCheckCount,
      priority: 'Normal',
      tone: 'info',
      section: 'reports',
    },
  ].filter(t => t.count > 0)

  const attentionTotal = attentionTasks.reduce((sum, t) => sum + t.count, 0)

  // Mutually exclusive report status partition (zero double counting)
  const dist = {
    lostActive: 0,
    foundAvailable: 0,
    deposited: 0,
    claiming: 0,
    awaitingPickup: 0,
    returned: 0,
    archived: 0,
  }

  for (const item of items) {
    if (item.returned) {
      dist.returned += 1
    } else if (item.inArchive) {
      dist.archived += 1
    } else if (item.type === 'hilang') {
      dist.lostActive += 1
    } else {
      const claims = item.claims || []
      if (claims.some(c => c.state === 'Disetujui')) {
        dist.awaitingPickup += 1
      } else if (claims.some(c => c.state === 'Menunggu')) {
        dist.claiming += 1
      } else if (item.holds || item.receive) {
        dist.deposited += 1
      } else {
        dist.foundAvailable += 1
      }
    }
  }

  const distSegments = [
    { key: 'lostActive', label: 'Laporan kehilangan aktif', count: dist.lostActive, color: '#2563eb' },
    { key: 'foundAvailable', label: 'Barang temuan tersedia', count: dist.foundAvailable, color: '#16a34a' },
    { key: 'deposited', label: 'Barang dititipkan petugas', count: dist.deposited, color: '#0d9488' },
    { key: 'claiming', label: 'Dalam proses klaim / mediasi', count: dist.claiming, color: '#d97706' },
    { key: 'awaitingPickup', label: 'Menunggu pengambilan', count: dist.awaitingPickup, color: '#7c3aed' },
    { key: 'returned', label: 'Telah dikembalikan', count: dist.returned, color: '#15803d' },
    { key: 'archived', label: 'Diarsipkan', count: dist.archived, color: '#6b7280' },
  ]
  const totalDist = items.length || 0

  const recentLogs = auditLogs.slice(0, 6)

  return (
    <>
      <PageHeader
        title="Ringkasan"
        subtitle="Pantau laporan barang, aktivitas layanan, dan kasus yang membutuhkan perhatian."
      />

      <section className="adm-kpi-grid" aria-label="Indikator utama sistem">
        <KpiCard
          icon={FileText}
          tone="info"
          label="Total laporan aktif"
          value={metrics.activeReports ?? 0}
          sub={`${metrics.lostReports ?? 0} hilang · ${metrics.foundReports ?? 0} temuan`}
          onClick={() => onNavigate('reports')}
        />
        <KpiCard
          icon={CheckCircle2}
          tone="brand"
          label="Barang dikembalikan"
          value={metrics.returnedItems ?? 0}
          sub="Serah terima terkonfirmasi"
          onClick={() => onNavigate('reports')}
        />
        <KpiCard
          icon={PackageCheck}
          tone="brand"
          label="Dalam penyimpanan"
          value={metrics.depositedItems ?? 0}
          sub={`${activeServicesCount} layanan fakultas aktif`}
          onClick={() => onNavigate('services')}
        />
        <KpiCard
          icon={AlertCircle}
          tone={attentionTotal > 0 ? 'danger' : 'brand'}
          label="Membutuhkan tindakan"
          value={attentionTotal}
          sub={attentionTotal > 0 ? `${attentionTasks.length} kategori prioritas` : 'Semua antrean terkendali'}
          onClick={() => onNavigate(attentionTasks[0]?.section || 'mediation')}
        />
      </section>

      <div className="adm-grid-2">
        <section className="adm-panel" aria-label="Membutuhkan perhatian">
          <div className="adm-panel-head">
            <div>
              <h2>Membutuhkan Perhatian</h2>
              <p>Kasus dan permintaan aktif yang memerlukan peninjauan Admin.</p>
            </div>
            {attentionTotal > 0 && <StatusBadge tone="danger">{attentionTotal} kasus</StatusBadge>}
          </div>
          {attentionTasks.length > 0 ? (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Permasalahan</th>
                    <th>Jumlah</th>
                    <th>Prioritas</th>
                    <th style={{ textAlign: 'right' }}>Tindakan</th>
                  </tr>
                </thead>
                <tbody>
                  {attentionTasks.map(task => (
                    <tr key={task.id}>
                      <td>
                        <strong style={{ fontWeight: 600 }}>{task.title}</strong>
                        <span className="adm-cell-sub">{task.desc}</span>
                      </td>
                      <td>
                        <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{task.count}</strong>
                      </td>
                      <td>
                        <StatusBadge tone={task.tone}>{task.priority}</StatusBadge>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="adm-btn is-secondary is-sm"
                          onClick={() => onNavigate(task.section, task.filterHint)}
                        >
                          Tinjau <ArrowRight size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              message="Tidak ada kasus yang membutuhkan tindakan saat ini."
              sub="Seluruh persaingan klaim, keberatan, pengaduan, dan persetujuan akun telah tertangani."
            />
          )}
        </section>

        <section className="adm-panel" aria-label="Distribusi status laporan">
          <div className="adm-panel-head">
            <div>
              <h2>Distribusi Laporan Barang</h2>
              <p>Pengelompokan status tunggal dari {totalDist} total laporan tercatat.</p>
            </div>
          </div>
          <div className="adm-panel-body">
            {totalDist > 0 ? (
              <>
                <div className="adm-dist-bar" role="img" aria-label="Grafik proporsi status laporan barang">
                  {distSegments.filter(s => s.count > 0).map(seg => (
                    <div
                      key={seg.key}
                      style={{
                        width: `${(seg.count / totalDist) * 100}%`,
                        background: seg.color,
                      }}
                      title={`${seg.label}: ${seg.count}`}
                    />
                  ))}
                </div>
                <div className="adm-dist-list">
                  {distSegments.map(seg => (
                    <div key={seg.key} className="adm-dist-row">
                      <span className="adm-dist-left">
                        <span className="adm-dist-dot" style={{ background: seg.color }} />
                        {seg.label}
                      </span>
                      <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{seg.count}</strong>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <EmptyState icon={FileText} message="Belum ada laporan barang tercatat." />
            )}
          </div>
        </section>
      </div>

      <div className="adm-grid-2">
        <section className="adm-panel" aria-label="Aktivitas terbaru">
          <div className="adm-panel-head">
            <div>
              <h2>Aktivitas Terbaru</h2>
              <p>Catatan audit tindakan administratif dan transaksi penting terakhir.</p>
            </div>
            <button type="button" className="adm-btn is-secondary is-sm" onClick={() => onNavigate('audit')}>
              Lihat semua aktivitas <ArrowRight size={13} />
            </button>
          </div>
          <div className="adm-panel-body">
            {recentLogs.length > 0 ? (
              <ul className="adm-activity-list">
                {recentLogs.map(log => (
                  <li key={log.id} className="adm-activity-item">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                        {formatAction(log.action)}
                      </div>
                      <span className="adm-cell-sub">
                        {log.actorName} ({log.actorRole}) · {log.targetType}#{log.targetId || '—'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
                      <StatusBadge tone={log.outcome === 'denied' ? 'danger' : 'neutral'}>
                        {log.outcome === 'denied' ? 'Ditolak' : 'Tercatat'}
                      </StatusBadge>
                      <span className="adm-cell-sub">{formatTime(log.createdAt)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={Activity} message="Belum ada aktivitas tercatat." />
            )}
          </div>
        </section>

        <section className="adm-panel" aria-label="Ringkasan operasional">
          <div className="adm-panel-head">
            <div>
              <h2>Ringkasan Operasional</h2>
              <p>Gambaran umum kapasitas pengguna, petugas, dan laporan.</p>
            </div>
          </div>
          <div className="adm-panel-body">
            <div className="adm-op-grid">
              <div className="adm-op-item">
                <span>Total pengguna</span>
                <strong>{metrics.usersTotal ?? 0}</strong>
              </div>
              <div className="adm-op-item">
                <span>Petugas aktif</span>
                <strong>{metrics.staffActive ?? 0}</strong>
              </div>
              <div className="adm-op-item">
                <span>Petugas menunggu</span>
                <strong>{metrics.staffPending ?? 0}</strong>
              </div>
              <div className="adm-op-item">
                <span>Layanan aktif</span>
                <strong>{activeServicesCount}</strong>
              </div>
              <div className="adm-op-item">
                <span>Laporan kehilangan</span>
                <strong>{metrics.lostReports ?? 0}</strong>
              </div>
              <div className="adm-op-item">
                <span>Laporan temuan</span>
                <strong>{metrics.foundReports ?? 0}</strong>
              </div>
            </div>
          </div>
        </section>
      </div>
    </>
  )
}
