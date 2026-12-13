import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  PackageSearch, LayoutDashboard, FileText, Scale, ShieldAlert,
  Users, Building2, History, Settings, Bell, Moon, Sun,
  Menu, X, LogOut, ExternalLink, ChevronRight,
} from 'lucide-react'

const NAV_GROUPS = [
  {
    label: 'Utama',
    items: [
      { id: 'overview', label: 'Ringkasan', icon: LayoutDashboard },
      { id: 'notifications', label: 'Notifikasi', icon: Bell, badgeKey: 'notifications' },
    ],
  },
  {
    label: 'Operasional',
    items: [
      { id: 'reports', label: 'Laporan Barang', icon: FileText },
      { id: 'mediation', label: 'Mediasi & Keberatan', icon: Scale, badgeKey: 'mediation' },
      { id: 'complaints', label: 'Pengaduan', icon: ShieldAlert, badgeKey: 'complaints' },
    ],
  },
  {
    label: 'Administrasi',
    items: [
      { id: 'users', label: 'Pengguna & Petugas', icon: Users, badgeKey: 'pendingAccounts' },
      { id: 'services', label: 'Layanan Fakultas', icon: Building2 },
    ],
  },
  {
    label: 'Sistem',
    items: [
      { id: 'audit', label: 'Riwayat Aktivitas', icon: History },
      { id: 'settings', label: 'Pengaturan', icon: Settings },
    ],
  },
]

const SECTION_TITLES = Object.fromEntries(
  NAV_GROUPS.flatMap(g => g.items.map(item => [item.id, item.label])),
)

export default function AdminShell({
  activeSection,
  onSelectSection,
  badges = {},
  user,
  unreadNotices = 0,
  logout,
  error,
  onClearError,
  feedback,
  onClearFeedback,
  children,
}) {
  const navigate = useNavigate()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [dark, setDark] = useState(() => localStorage.getItem('findback-theme') === 'dark')

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('findback-theme', dark ? 'dark' : 'light')
  }, [dark])

  function choose(id) {
    onSelectSection(id)
    setSidebarOpen(false)
  }

  async function handleLogout() {
    if (await logout()) navigate('/')
  }

  return (
    <div className="adm-root">
      <div className={`adm-backdrop${sidebarOpen ? ' is-open' : ''}`} onClick={() => setSidebarOpen(false)} />

      <aside className={`adm-sidebar${sidebarOpen ? ' is-open' : ''}`} aria-label="Navigasi administrasi">
        <div className="adm-brand">
          <Link to="/admin" className="adm-brand-link" onClick={() => choose('overview')}>
            <span className="adm-brand-mark"><PackageSearch size={18} /></span>
            <span className="adm-brand-text">
              <strong>FindBack</strong>
              <small>FASILKOM-TI · Admin</small>
            </span>
          </Link>
          <button
            type="button"
            className="adm-menu-btn"
            aria-label="Tutup menu"
            onClick={() => setSidebarOpen(false)}
          >
            <X size={16} />
          </button>
        </div>

        <nav className="adm-nav">
          {NAV_GROUPS.map(group => (
            <div key={group.label}>
              <div className="adm-nav-group-label">{group.label}</div>
              <div className="adm-nav-list">
                {group.items.map(item => {
                  const Icon = item.icon
                  const count = item.badgeKey ? (badges[item.badgeKey] || 0) : 0
                  const active = activeSection === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`adm-nav-item${active ? ' is-active' : ''}`}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => choose(item.id)}
                    >
                      <Icon size={16} />
                      <span className="adm-nav-label">{item.label}</span>
                      {count > 0 && <span className="adm-nav-count">{count}</span>}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="adm-sidebar-footer">
          <div className="adm-admin-id">
            <span className="adm-avatar" aria-hidden="true">{(user?.name || 'A').slice(0, 1).toUpperCase()}</span>
            <div className="adm-admin-meta">
              <strong>{user?.name || 'Admin'}</strong>
              <small>Administrator</small>
            </div>
          </div>
          <div className="adm-footer-actions">
            <Link to="/" className="adm-sidebar-btn"><ExternalLink size={13} /> Website</Link>
            <button type="button" className="adm-sidebar-btn" onClick={handleLogout}><LogOut size={13} /> Keluar</button>
          </div>
        </div>
      </aside>

      <div className="adm-main-col">
        <header className="adm-topbar">
          <div className="adm-topbar-left">
            <button
              type="button"
              className="adm-menu-btn"
              aria-label="Buka menu navigasi"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={18} />
            </button>
            <div className="adm-breadcrumb">
              <span>Administrasi</span>
              <ChevronRight size={14} aria-hidden="true" />
              <strong>{SECTION_TITLES[activeSection] || 'Ringkasan'}</strong>
            </div>
          </div>

          <div className="adm-topbar-right">
            <button
              type="button"
              className={`adm-icon-btn${activeSection === 'notifications' ? ' is-active' : ''}`}
              aria-label="Notifikasi administratif"
              onClick={() => choose('notifications')}
            >
              <Bell size={16} />
              {unreadNotices > 0 && <span className="adm-dot-badge">{unreadNotices}</span>}
            </button>
            <button
              type="button"
              className="adm-icon-btn"
              aria-label={dark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              onClick={() => setDark(v => !v)}
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <div className="adm-user-pill">
              <span className="adm-avatar" style={{ width: 24, height: 24, fontSize: 11 }} aria-hidden="true">
                {(user?.name || 'A').slice(0, 1).toUpperCase()}
              </span>
              <span>{user?.name || 'Admin'}</span>
            </div>
          </div>
        </header>

        <main className="adm-content">
          {error && (
            <div className="adm-banner is-error" role="alert">
              <span>{error}</span>
              <button type="button" className="adm-btn is-secondary is-sm" onClick={onClearError}>Tutup</button>
            </div>
          )}
          {feedback && (
            <div className="adm-banner is-success" role="status">
              <span>{feedback}</span>
              <button type="button" className="adm-btn is-secondary is-sm" onClick={onClearFeedback}>Tutup</button>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  )
}
