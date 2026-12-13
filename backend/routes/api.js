import { Router } from 'express'
import { createPrivateControllers, createPublicControllers } from '../controllers/api.js'

export function createPublicRoutes(store) {
  const routes = Router()
  const controller = createPublicControllers(store)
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
  return routes
}

export function createPrivateRoutes(store) {
  const routes = Router()
  const controller = createPrivateControllers(store)
  routes.delete('/session', controller.logout)
  routes.delete('/sessions', controller.logoutAll)
  routes.post('/profile/complete', controller.completeProfile)
  routes.post('/profile/whatsapp/request', controller.requestWhatsappChange)
  routes.post('/profile/whatsapp/verify', controller.verifyWhatsappChange)
  routes.post('/profile/notification-preferences', controller.updateNotificationPreferences)
  routes.post('/notifications/read', controller.markNotificationsRead)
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
  return routes
}
