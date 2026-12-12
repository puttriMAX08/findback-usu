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
  routes.post('/sessions/:mode', controller.session)
  return routes
}

export function createPrivateRoutes(store) {
  const routes = Router()
  const controller = createPrivateControllers(store)
  routes.delete('/session', controller.logout)
  routes.post('/items', controller.create)
  routes.get('/items/:id/claims/:claim/messages/:message/image', controller.messageImage)
  routes.post('/items/:id/:action', controller.act)
  routes.post('/admin/registrations/:id/review', controller.reviewRegistration)
  routes.get('/admin/reports/:id/photo', controller.photoReview)
  routes.post('/admin/reports/:id/photo/preview', controller.previewPhotoModeration)
  routes.post('/chats/:peerId/messages', controller.sendDirectMessage)
  routes.post('/chats/:peerId/read', controller.readDirectChat)
  return routes
}
