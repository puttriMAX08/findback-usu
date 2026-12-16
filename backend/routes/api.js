// Definisi seluruh endpoint HTTP API publik dan privat FindBack
import { Router } from 'express'
import { createPrivateControllers, createPublicControllers } from '../controllers/api.js'
import { requireSession } from '../middleware/session.js'

// Rute publik: state awal, pencarian, foto laporan, login/registrasi, dan pemulihan akun
export function createPublicRoutes(store) {
  const routes = Router()
  const controller = createPublicControllers(store)
  const sessionController = createPrivateControllers(store)
  routes.get('/state', controller.state)
  routes.get('/items', controller.search)
  routes.get('/items/:id/photo', controller.reportPhoto)
  routes.post('/sessions/otp/verify', controller.verifyOtp)
  routes.post('/sessions/otp/resend', controller.resendOtp)
  routes.post('/sessions/password/forgot', controller.forgotPassword)
  routes.post('/sessions/password/reset', controller.resetPassword)
  routes.post('/sessions/identity-dispute', controller.reportIdentityDispute)
  routes.get('/dev/wa-outbox', controller.devWaOutboxList)
  routes.post('/dev/wa-outbox/process', controller.devWaOutboxProcess)
  routes.post('/dev/wa-outbox/:id/deliver', controller.devWaOutboxDeliver)
  routes.post('/dev/wa-outbox/:id/retry', controller.devWaOutboxRetry)
  routes.post('/sessions/:mode', controller.session)
  routes.delete('/session', requireSession, sessionController.logout)
  routes.post('/profile/resubmit', requireSession, sessionController.resubmitRegistration)
  routes.post('/notifications/read', requireSession, sessionController.markNotificationsRead)
  return routes
}

// Rute privat (wajib login & akun aktif): profil, laporan, klaim, chat, petugas, dan admin
export function createPrivateRoutes(store) {
  const routes = Router()
  const controller = createPrivateControllers(store)
  routes.delete('/sessions', controller.logoutAll)
  routes.post('/profile/complete', controller.completeProfile)
  routes.post('/profile/update', controller.updateSafeProfile)
  routes.post('/profile/change-password', controller.changePassword)
  routes.post('/profile/change-requests', controller.submitDataChangeRequest)
  routes.post('/admin/change-requests/:id/review', controller.reviewDataChangeRequest)
  routes.post('/admin/recovery-requests/:id/review', controller.reviewRecoveryRequest)
  routes.post('/profile/whatsapp/request', controller.requestWhatsappChange)
  routes.post('/profile/whatsapp/verify', controller.verifyWhatsappChange)
  routes.post('/profile/notification-preferences', controller.updateNotificationPreferences)
  routes.post('/items', controller.create)
  routes.get('/items/:id/claims/:claim/messages/:message/image', controller.messageImage)
  routes.post('/items/:id/:action', controller.act)
  routes.post('/admin/registrations/:id/review', controller.reviewRegistration)
  routes.post('/admin/accounts/:id/action', controller.adminAccountAction)
  routes.post('/admin/staff/:id/assign-service', controller.assignStaffService)
  routes.post('/admin/services', controller.createFacultyService)
  routes.post('/admin/services/:id/update', controller.updateFacultyService)
  routes.post('/admin/services/:id/toggle', controller.toggleFacultyService)
  routes.delete('/admin/services/:id', controller.deleteFacultyService)
  routes.post('/admin/cases/chat-access', controller.grantChatAccess)
  routes.post('/admin/cases/chat-access/:id/revoke', controller.revokeChatAccess)
  routes.post('/admin/settings', controller.updateSystemSettings)
  routes.get('/admin/reports/:id/photo', controller.photoReview)
  routes.post('/admin/reports/:id/photo/preview', controller.previewPhotoModeration)
  routes.post('/admin/identity-disputes/:id/resolve', controller.resolveIdentityDispute)
  routes.post('/chats/:peerId/messages', controller.sendDirectMessage)
  routes.post('/chats/:peerId/read', controller.readDirectChat)
  routes.post('/matches/dismiss', controller.dismissMatch)
  routes.post('/matches/restore', controller.restoreMatch)
  routes.post('/cases/:reportId/messages', controller.sendCaseMessage)
  routes.post('/cases/:reportId/requests/:messageId/status', controller.updateCaseRequestStatus)
  routes.post('/cases/:reportId/read', controller.readCaseMessages)
  return routes
}
