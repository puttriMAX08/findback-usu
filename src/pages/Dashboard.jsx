import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Need } from '../components/Layout'
import AdminShell from '../components/admin/AdminShell'
import StaffWorkspace from './StaffWorkspace'
import AdminOverview from './admin/AdminOverview'
import AdminMediationWorkspace from './admin/AdminMediationWorkspace'
import {
  AdminReportsSection,
  AdminComplaintsSection,
  AdminUsersSection,
  AdminServicesSection,
  AdminAuditSection,
  AdminSettingsSection,
  AdminNotificationsSection,
} from './admin/AdminSections'

export function Staff(props) {
  return <StaffWorkspace {...props} />
}

export function Admin({
  role, user, items = [], catalog, registrations = [], identityDisputes = [], adminData,
  notices = [], unreadNotices = 0, markNotificationsRead, initialSection = 'overview',
  error, setError, logout,
  reviewRegistration, adminAccountAction, assignStaffService,
  reviewDataChangeRequest, reviewRecoveryRequest,
  createFacultyService, updateFacultyService, toggleFacultyService, deleteFacultyService,
  grantChatAccess, revokeChatAccess, sendCaseMessage, updateCaseRequestStatus, readCaseMessages,
  updateSystemSettings, resolveIdentityDispute, savePhotoModeration, act,
}) {
  const [params, setParams] = useSearchParams()
  const evidenceId = Number(params.get('mediasi'))
  const bagianParam = params.get('bagian') || ''
  const reportParam = Number(params.get('laporan')) || null
  const usersTabParam = params.get('tab') || ''
  const VALID_SECTIONS = ['overview', 'notifications', 'reports', 'mediation', 'complaints', 'users', 'services', 'audit', 'settings']
  const [section, setSection] = useState(
    evidenceId ? 'mediation' : VALID_SECTIONS.includes(bagianParam) ? bagianParam : initialSection,
  )
  const [usersTabHint, setUsersTabHint] = useState(usersTabParam || 'pending')
  const [reportHint, setReportHint] = useState(reportParam)
  const [feedback, setFeedback] = useState('')

  useEffect(() => {
    if (evidenceId) {
      setSection('mediation')
      return
    }
    if (VALID_SECTIONS.includes(bagianParam)) {
      setSection(bagianParam)
      if (bagianParam === 'reports' && reportParam) setReportHint(reportParam)
      if (bagianParam === 'users' && usersTabParam) setUsersTabHint(usersTabParam)
    }
  }, [evidenceId, bagianParam, reportParam, usersTabParam])

  const mediationCount = items.filter(
    i => !i.inArchive && (i.arbitration || i.claims.some(c => c.appeal) || i.handoverHeld),
  ).length
  const openComplaintsCount = items.reduce(
    (sum, i) => sum + (i.complaints || []).filter(c => !c.result && c.status !== 'RESOLVED').length,
    0,
  )
  const openDisputesCount = identityDisputes.filter(d => d.status === 'OPEN').length
  const pendingAccountsCount = registrations.filter(r => r.status === 'PENDING_APPROVAL' || r.status === 'PENDING_OTP').length

  function navigateSection(nextSection, hint) {
    if (bagianParam || reportParam || usersTabParam || (evidenceId && nextSection !== 'mediation')) {
      setParams({}, { replace: true })
    }
    if (nextSection === 'users' && hint) setUsersTabHint(hint)
    setReportHint(nextSection === 'reports' ? hint : null)
    setSection(nextSection)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <Need role={role} roles={['admin']}>
      <AdminShell
        activeSection={section}
        onSelectSection={next => navigateSection(next)}
        badges={{
          notifications: unreadNotices,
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

        {section === 'notifications' && (
          <AdminNotificationsSection
            notices={notices}
            unreadNotices={unreadNotices}
            markNotificationsRead={markNotificationsRead}
            onNavigate={navigateSection}
            onFeedback={setFeedback}
          />
        )}

        {section === 'reports' && (
          <AdminReportsSection
            initialReportId={reportHint}
            notices={notices}
            markNotificationsRead={markNotificationsRead}
            items={items}
            catalog={catalog}
            act={act}
            savePhotoModeration={savePhotoModeration}
            onFeedback={setFeedback}
          />
        )}

        {section === 'mediation' && (
          <AdminMediationWorkspace
            evidenceId={evidenceId}
            rememberEvidence={id => setParams(id ? { mediasi: id } : {}, { replace: true })}
            items={items}
            chatGrants={adminData?.chatAccessGrants || []}
            caseMessages={adminData?.caseMessages || []}
            act={act}
            grantChatAccess={grantChatAccess}
            revokeChatAccess={revokeChatAccess}
            sendCaseMessage={sendCaseMessage}
            updateCaseRequestStatus={updateCaseRequestStatus}
            readCaseMessages={readCaseMessages}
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
            dataChangeRequests={adminData?.dataChangeRequests || []}
            recoveryRequests={adminData?.recoveryRequests || []}
            initialTab={usersTabHint}
            reviewRegistration={reviewRegistration}
            adminAccountAction={adminAccountAction}
            assignStaffService={assignStaffService}
            reviewDataChangeRequest={reviewDataChangeRequest}
            reviewRecoveryRequest={reviewRecoveryRequest}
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
