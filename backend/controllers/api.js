// Controller HTTP Express: meneruskan permintaan rute ke lapisan store/service
import { isDevOutboxEnabled } from '../services/whatsappProvider.js'

// Mengambil IP klien dari header proxy atau socket untuk pencatatan keamanan
function clientIp(req) {
  const forwarded = req.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return req.ip || req.socket?.remoteAddress || '127.0.0.1'
}

// Mengirim respons gambar JPEG dengan header keamanan nosniff
function sendJpeg(res, bytes) {
  res.type('image/jpeg').set('X-Content-Type-Options', 'nosniff').send(bytes)
}

// Kumpulan handler untuk endpoint publik (tanpa wajib akun aktif)
export function createPublicControllers(store) {
  return {
    async state(req, res) {
      res.json(await store.snapshot(req.rawActor))
    },
    async search(req, res) {
      res.json({ ids: await store.search(req.actor, req.query) })
    },
    async reportPhoto(req, res) {
      sendJpeg(res, await store.reportPhoto(req.params.id))
    },
    async session(req, res) {
      const { mode } = req.params
      if (mode !== 'login' && mode !== 'register') {
        return res.status(404).json({ error: 'Endpoint tidak ditemukan.' })
      }
      res.json(await store.auth(mode, req.body || {}, { ip: clientIp(req) }))
    },
    async verifyOtp(req, res) {
      res.json(await store.verifyOtp(req.body || {}))
    },
    async resendOtp(req, res) {
      res.json(await store.resendOtp(req.body || {}, { ip: clientIp(req) }))
    },
    async forgotPassword(req, res) {
      res.json(await store.forgotPassword(req.body || {}, { ip: clientIp(req) }))
    },
    async resetPassword(req, res) {
      res.json(await store.resetPassword(req.body || {}))
    },
    async reportIdentityDispute(req, res) {
      res.status(201).json(await store.reportIdentityDispute(req.body || {}, { ip: clientIp(req) }))
    },
    async devWaOutboxList(req, res) {
      if (!isDevOutboxEnabled()) return res.status(404).json({ error: 'Halaman simulasi WA hanya aktif di mode dev/demo.' })
      res.json(await store.devOutboxList())
    },
    async devWaOutboxProcess(req, res) {
      if (!isDevOutboxEnabled()) return res.status(404).json({ error: 'Halaman simulasi WA hanya aktif di mode dev/demo.' })
      res.json(await store.devOutboxProcess())
    },
    async devWaOutboxDeliver(req, res) {
      if (!isDevOutboxEnabled()) return res.status(404).json({ error: 'Halaman simulasi WA hanya aktif di mode dev/demo.' })
      res.json(await store.devOutboxDeliver(req.params.id))
    },
    async devWaOutboxRetry(req, res) {
      if (!isDevOutboxEnabled()) return res.status(404).json({ error: 'Halaman simulasi WA hanya aktif di mode dev/demo.' })
      res.json(await store.devOutboxRetry(req.params.id))
    },
  }
}

// Kumpulan handler untuk endpoint privat (profil, transaksi barang, chat, petugas, admin)
export function createPrivateControllers(store) {
  return {
    async logout(req, res) {
      await store.logout(req.token)
      res.sendStatus(204)
    },
    async logoutAll(req, res) {
      await store.logoutAll(req.actor)
      res.sendStatus(204)
    },
    async completeProfile(req, res) {
      res.json(await store.completeProfile(req.actor, req.body || {}))
    },
    async resubmitRegistration(req, res) {
      res.json(await store.resubmitRegistration(req.rawActor, req.body || {}))
    },
    async updateSafeProfile(req, res) {
      res.json(await store.updateSafeProfile(req.actor, req.body || {}))
    },
    async changePassword(req, res) {
      res.json(await store.changePassword(req.actor, req.body || {}, req.token))
    },
    async submitDataChangeRequest(req, res) {
      res.status(201).json(await store.submitDataChangeRequest(req.actor, req.body || {}))
    },
    async reviewDataChangeRequest(req, res) {
      res.json(await store.reviewDataChangeRequest(req.actor, req.params.id, req.body || {}))
    },
    async reviewRecoveryRequest(req, res) {
      res.json(await store.reviewRecoveryRequest(req.actor, req.params.id, req.body || {}))
    },
    async requestWhatsappChange(req, res) {
      res.json(await store.requestWhatsappChange(req.actor, req.body || {}, { ip: clientIp(req) }))
    },
    async verifyWhatsappChange(req, res) {
      res.json(await store.verifyWhatsappChange(req.actor, req.body || {}))
    },
    async updateNotificationPreferences(req, res) {
      res.json(await store.updateNotificationPreferences(req.actor, req.body || {}))
    },
    async markNotificationsRead(req, res) {
      await store.markNotificationsRead(req.rawActor, req.body || {})
      res.sendStatus(204)
    },
    async create(req, res) {
      res.status(201).json(await store.create(req.actor, req.body || {}))
    },
    async act(req, res) {
      await store.act(req.actor, req.params.id, req.params.action, req.body || {})
      res.sendStatus(204)
    },
    async messageImage(req, res) {
      const { id, claim, message } = req.params
      const { bytes, type } = await store.messageImage(req.actor, id, claim, message)
      res.type(type).set('X-Content-Type-Options', 'nosniff').send(bytes)
    },
    async photoReview(req, res) {
      res.json(await store.photoReview(req.actor, req.params.id))
    },
    async previewPhotoModeration(req, res) {
      sendJpeg(res, await store.previewPhotoModeration(req.actor, req.params.id, req.body || {}))
    },
    async reviewRegistration(req, res) {
      res.json(await store.reviewRegistration(req.actor, req.params.id, req.body || {}))
    },
    async adminAccountAction(req, res) {
      res.json(await store.adminAccountAction(req.actor, req.params.id, req.body || {}))
    },
    async assignStaffService(req, res) {
      res.json(await store.assignStaffService(req.actor, req.params.id, req.body || {}))
    },
    async createFacultyService(req, res) {
      res.status(201).json(await store.createFacultyService(req.actor, req.body || {}))
    },
    async updateFacultyService(req, res) {
      res.json(await store.updateFacultyService(req.actor, req.params.id, req.body || {}))
    },
    async toggleFacultyService(req, res) {
      res.json(await store.toggleFacultyService(req.actor, req.params.id, req.body || {}))
    },
    async deleteFacultyService(req, res) {
      res.json(await store.deleteFacultyService(req.actor, req.params.id, req.body || {}))
    },
    async grantChatAccess(req, res) {
      res.status(201).json(await store.grantChatAccess(req.actor, req.body || {}))
    },
    async revokeChatAccess(req, res) {
      res.json(await store.revokeChatAccess(req.actor, req.params.id, req.body || {}))
    },
    async updateSystemSettings(req, res) {
      res.json(await store.updateSystemSettings(req.actor, req.body || {}))
    },
    async resolveIdentityDispute(req, res) {
      res.json(await store.resolveIdentityDispute(req.actor, req.params.id, req.body || {}))
    },
    async sendDirectMessage(req, res) {
      res.status(201).json(await store.sendDirectMessage(req.actor, req.params.peerId, req.body || {}))
    },
    async readDirectChat(req, res) {
      await store.readDirectChat(req.actor, req.params.peerId, req.body || {})
      res.sendStatus(204)
    },
    async dismissMatch(req, res) {
      res.json(await store.dismissMatch(req.actor, req.body || {}))
    },
    async restoreMatch(req, res) {
      res.json(await store.restoreMatch(req.actor, req.body || {}))
    },
    async sendCaseMessage(req, res) {
      res.status(201).json(await store.sendCaseMessage(req.actor, req.params.reportId, req.body || {}))
    },
    async updateCaseRequestStatus(req, res) {
      res.json(await store.updateCaseRequestStatus(req.actor, req.params.reportId, req.params.messageId, req.body || {}))
    },
    async readCaseMessages(req, res) {
      res.json(await store.readCaseMessages(req.actor, req.params.reportId, req.body || {}))
    },
  }
}
