import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, ChevronRight } from 'lucide-react'
import { Need, CatIcon } from '../components/Layout'
import AdminShell from '../components/admin/AdminShell'
import AdminOverview from './admin/AdminOverview'
import {
  AdminReportsSection,
  AdminMediationSection,
  AdminComplaintsSection,
  AdminUsersSection,
  AdminServicesSection,
  AdminAuditSection,
  AdminSettingsSection,
} from './admin/AdminSections'

function ItemName({ item }) {
  return <Link className="item-name" to={'/barang/' + item.id}><span className="mini-art">{item.photo ? <img src={item.photo} alt=""/> : <CatIcon cat={item.cat} size={20}/>}</span><span><b>{item.name}</b><small>{item.loc} · {item.dateLabel || item.date}</small></span></Link>
}

export function Staff({ role, items, act }) {
  const [filter, setFilter] = useState('Semua')
  const inventory = items.filter(i => (i.holds || i.receive) && i.status !== 'Dikembalikan')
  const pending = inventory.filter(i => i.receive)
  const held = inventory.filter(i => i.holds)
  const groups = { 'Semua': inventory, 'Menunggu': pending, 'Disimpan': held }
  return <Need role={role} roles={['staff']}>
    <header className="workspace-head"><div><h1>Barang titipan</h1><p>{pending.length} menunggu penerimaan · {held.length} dalam penyimpanan</p></div><Link className="btn" to="/lapor/temuan"><Plus size={17}/>Catat barang</Link></header>
    <div className="section-tabs" role="group" aria-label="Status penitipan">{Object.entries(groups).map(([label, list]) => <button key={label} aria-pressed={filter === label} onClick={() => setFilter(label)}>{label}<span>{list.length}</span></button>)}</div>
    <section className="box inventory" aria-label="Daftar titipan">{groups[filter].map(i => <article className="inventory-row" key={i.id}>
      <ItemName item={i}/><span className="stock-status">{i.status}</span>
      {i.receive ? <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <form className="compact-action" onSubmit={e => { e.preventDefault(); act(i.id, 'receive', { code: new FormData(e.currentTarget).get('code') }) }}>
          <input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} aria-label={'Kode penitipan ' + i.name} placeholder="Kode 6 digit" required/><button className="btn sm">Terima titipan</button>
        </form>
        <button
          type="button"
          className="btn alt sm"
          onClick={async () => {
            const reason = window.prompt(`Alasan penolakan penitipan "${i.name}":`)
            if (reason && reason.trim()) await act(i.id, 'reject-deposit', { reason: reason.trim() })
          }}
        >Tolak</button>
      </div> : <Link className="detail-action" to={'/barang/' + i.id}>Lihat detail <ChevronRight size={16}/></Link>}
    </article>)}{!groups[filter].length && <p className="empty-line">Belum ada barang dalam daftar ini.</p>}</section>
  </Need>
}

export function Admin({
  role, user, items = [], catalog, registrations = [], identityDisputes = [], adminData,
  unreadNotices = 0, error, setError, logout,
  reviewRegistration, adminAccountAction, assignStaffService,
  createFacultyService, updateFacultyService, toggleFacultyService, deleteFacultyService,
  revokeChatAccess, updateSystemSettings, resolveIdentityDispute, savePhotoModeration, act,
}) {
  const [section, setSection] = useState('overview')
  const [usersTabHint, setUsersTabHint] = useState('pending')
  const [feedback, setFeedback] = useState('')

  const mediationCount = items.filter(
    i => !i.inArchive && (i.arbitration || i.claims.some(c => c.appeal) || i.handoverHeld),
  ).length
  const openComplaintsCount = items.reduce(
    (sum, i) => sum + (i.complaints || []).filter(c => !c.result && c.status !== 'RESOLVED').length,
    0,
  )
  const openDisputesCount = identityDisputes.filter(d => d.status === 'OPEN').length
  const pendingAccountsCount = registrations.filter(r => r.status === 'PENDING_APPROVAL').length

  function navigateSection(nextSection, hint) {
    if (nextSection === 'users' && hint) setUsersTabHint(hint)
    setSection(nextSection)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <Need role={role} roles={['admin']}>
      <AdminShell
        activeSection={section}
        onSelectSection={next => navigateSection(next)}
        badges={{
          mediation: mediationCount,
          complaints: openComplaintsCount + openDisputesCount,
          pendingAccounts: pendingAccountsCount,
        }}
        user={user}
        unreadNotices={unreadNotices}
        logout={logout}
        error={error}
        onClearError={() => setError && setError('')}
        feedback={feedback}
        onClearFeedback={() => setFeedback('')}
      >
        {section === 'overview' && (
          <AdminOverview
            items={items}
            registrations={registrations}
            identityDisputes={identityDisputes}
            adminData={adminData}
            onNavigate={navigateSection}
          />
        )}

        {section === 'reports' && (
          <AdminReportsSection
            items={items}
            catalog={catalog}
            act={act}
            savePhotoModeration={savePhotoModeration}
            onFeedback={setFeedback}
          />
        )}

        {section === 'mediation' && (
          <AdminMediationSection
            items={items}
            chatGrants={adminData?.chatAccessGrants || []}
            act={act}
            revokeChatAccess={revokeChatAccess}
            onFeedback={setFeedback}
          />
        )}

        {section === 'complaints' && (
          <AdminComplaintsSection
            items={items}
            identityDisputes={identityDisputes}
            act={act}
            resolveIdentityDispute={resolveIdentityDispute}
            onFeedback={setFeedback}
          />
        )}

        {section === 'users' && (
          <AdminUsersSection
            registrations={registrations}
            facultyServices={adminData?.facultyServices || []}
            initialTab={usersTabHint}
            reviewRegistration={reviewRegistration}
            adminAccountAction={adminAccountAction}
            assignStaffService={assignStaffService}
            onFeedback={setFeedback}
          />
        )}

        {section === 'services' && (
          <AdminServicesSection
            facultyServices={adminData?.facultyServices || []}
            registrations={registrations}
            createFacultyService={createFacultyService}
            updateFacultyService={updateFacultyService}
            toggleFacultyService={toggleFacultyService}
            deleteFacultyService={deleteFacultyService}
            onFeedback={setFeedback}
          />
        )}

        {section === 'audit' && (
          <AdminAuditSection auditLogs={adminData?.auditLogs || []} />
        )}

        {section === 'settings' && (
          <AdminSettingsSection
            catalog={catalog}
            settings={adminData?.settings || {}}
            updateSystemSettings={updateSystemSettings}
            onFeedback={setFeedback}
          />
        )}
      </AdminShell>
    </Need>
  )
}
