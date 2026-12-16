// Hook utama sinkronisasi frontend-backend: polling /api/state (20 dtk) & seluruh aksi mutasi
import { useCallback, useEffect, useRef, useState } from 'react'
import { request, setSession } from '../config/api'
import { useActionFeedback } from './useActionFeedback'

const connectionError = 'Server belum terhubung. Mencoba kembali.'

export function useBackend() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const revision = useRef(0)
  const { processing, startAction } = useActionFeedback()

// Mengambil snapshot state terbaru dari server dan mengabaikan respons yang sudah usang
  const refresh = useCallback(async () => {
    const current = ++revision.current
    try {
      const result = await request('/state')
      if (current !== revision.current) return
      setData(result)
      setError(previous => previous === connectionError ? '' : previous)
    } catch {
      if (current === revision.current) setError(previous => previous || connectionError)
    }
  }, [])

  useEffect(() => {
    refresh()
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) refresh()
    }, 20_000)
    const onVisible = () => {
      if (typeof document !== 'undefined' && !document.hidden) refresh()
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
      revision.current++
    }
  }, [refresh])

// Menjalankan operasi tulis (POST/DELETE) lalu otomatis menyegarkan state terbaru
  async function mutate(operation, silent = false) {
    const finish = silent ? null : startAction()
    setError('')
    try {
      const result = await operation()
      await refresh()
      return result ?? true
    } catch (error) {
      setError(error.message)
      await refresh()
      return false
    } finally {
      finish?.()
    }
  }

  const login = (mode, body) => mutate(async () => {
    const result = await request('/sessions/' + mode, { method: 'POST', body })
    if (result?.token) {
      setSession(result.token)
      return result.user
    }
    return result
  })
  const verifyOtp = body => mutate(() => request('/sessions/otp/verify', { method: 'POST', body }))
  const resendOtp = body => mutate(() => request('/sessions/otp/resend', { method: 'POST', body }))
  const forgotPassword = body => mutate(() => request('/sessions/password/forgot', { method: 'POST', body }))
  const resetPassword = body => mutate(() => request('/sessions/password/reset', { method: 'POST', body }))
  const reportIdentityDispute = body => mutate(() => request('/sessions/identity-dispute', { method: 'POST', body }))
  const completeProfile = body => mutate(() => request('/profile/complete', { method: 'POST', body }))
  const resubmitRegistration = body => mutate(() => request('/profile/resubmit', { method: 'POST', body }))
  const updateSafeProfile = body => mutate(() => request('/profile/update', { method: 'POST', body }))
  const changePassword = body => mutate(() => request('/profile/change-password', { method: 'POST', body }))
  const submitDataChangeRequest = body => mutate(() => request('/profile/change-requests', { method: 'POST', body }))
  const reviewDataChangeRequest = (id, body) => mutate(() => request('/admin/change-requests/' + id + '/review', { method: 'POST', body }))
  const reviewRecoveryRequest = (id, body) => mutate(() => request('/admin/recovery-requests/' + id + '/review', { method: 'POST', body }))
  const requestWhatsappChange = body => mutate(() => request('/profile/whatsapp/request', { method: 'POST', body }))
  const verifyWhatsappChange = body => mutate(async () => {
    const res = await request('/profile/whatsapp/verify', { method: 'POST', body })
    setSession(null)
    return res
  })
  const updateNotificationPreferences = preferences => mutate(() => request('/profile/notification-preferences', { method: 'POST', body: { preferences } }))
  const markNotificationsRead = notificationId => mutate(() => request('/notifications/read', {
    method: 'POST',
    body: (typeof notificationId === 'number' || typeof notificationId === 'string') ? { notificationId } : {},
  }))
  const logout = () => mutate(async () => {
    await request('/session', { method: 'DELETE' })
    setSession(null)
  })
  const logoutAll = () => mutate(async () => {
    await request('/sessions', { method: 'DELETE' })
    setSession(null)
  })

  return {
    ...data,
    items: data?.items || [],
    matches: data?.matches || [],
    dismissedMatches: data?.dismissedMatches || [],
    registrations: data?.registrations || [],
    identityDisputes: data?.identityDisputes || [],
    directChats: data?.directChats || [],
    caseThreads: data?.caseThreads || [],
    chatUnread: data?.chatUnread || 0,
    unreadNotices: data?.unreadNotices || 0,
    notificationPrefs: data?.notificationPrefs || [],
    myDataChangeRequests: data?.myDataChangeRequests || [],
    adminData: data?.adminData || null,
    role: data?.user?.role,
    ready: Boolean(data),
    processing,
    error, setError, login, verifyOtp, resendOtp,
    forgotPassword, resetPassword, reportIdentityDispute,
    completeProfile, resubmitRegistration, updateSafeProfile, changePassword,
    submitDataChangeRequest, reviewDataChangeRequest, reviewRecoveryRequest,
    requestWhatsappChange, verifyWhatsappChange,
    updateNotificationPreferences, markNotificationsRead,
    logout, logoutAll,
    create: body => mutate(() => request('/items', { method: 'POST', body })),
    async sendClaimMessage(id, body) {
      await request('/items/' + id + '/message', { method: 'POST', body, signal: AbortSignal.timeout(60_000) })
      void refresh()
    },
    async savePhotoModeration(id, body) {
      await request('/items/' + id + '/moderate-photo', { method: 'POST', body })
      await refresh()
    },
    act: (id, action, body = {}) => mutate(() => request('/items/' + id + '/' + action, { method: 'POST', body }), action === 'read-chat'),
    reviewRegistration: (id, body) => mutate(() => request('/admin/registrations/' + id + '/review', { method: 'POST', body })),
    adminAccountAction: (id, body) => mutate(() => request('/admin/accounts/' + id + '/action', { method: 'POST', body })),
    assignStaffService: (id, body) => mutate(() => request('/admin/staff/' + id + '/assign-service', { method: 'POST', body })),
    createFacultyService: body => mutate(() => request('/admin/services', { method: 'POST', body })),
    updateFacultyService: (id, body) => mutate(() => request('/admin/services/' + id + '/update', { method: 'POST', body })),
    toggleFacultyService: (id, body) => mutate(() => request('/admin/services/' + id + '/toggle', { method: 'POST', body })),
    deleteFacultyService: (id, body = {}) => mutate(() => request('/admin/services/' + id, { method: 'DELETE', body })),
    grantChatAccess: body => mutate(() => request('/admin/cases/chat-access', { method: 'POST', body })),
    revokeChatAccess: (id, body = {}) => mutate(() => request('/admin/cases/chat-access/' + id + '/revoke', { method: 'POST', body })),
    updateSystemSettings: body => mutate(() => request('/admin/settings', { method: 'POST', body })),
    resolveIdentityDispute: (id, body) => mutate(() => request('/admin/identity-disputes/' + id + '/resolve', { method: 'POST', body })),
    sendDirectMessage: (peerId, body) => mutate(() => request('/chats/' + peerId + '/messages', { method: 'POST', body })),
    readDirectChat: (peerId, itemId) => request('/chats/' + peerId + '/read', { method: 'POST', body: { itemId } }).then(() => refresh()).catch(() => {}),
    dismissMatch: (lostId, foundId) => mutate(() => request('/matches/dismiss', { method: 'POST', body: { lostId, foundId } })),
    restoreMatch: (lostId, foundId) => mutate(() => request('/matches/restore', { method: 'POST', body: { lostId, foundId } })),
    sendCaseMessage: (reportId, body) => mutate(() => request('/cases/' + reportId + '/messages', { method: 'POST', body })),
    updateCaseRequestStatus: (reportId, messageId, body) => mutate(() => request('/cases/' + reportId + '/requests/' + messageId + '/status', { method: 'POST', body })),
    readCaseMessages: (reportId, body = {}) => request('/cases/' + reportId + '/read', { method: 'POST', body }).then(() => refresh()).catch(() => {}),
  }
}
