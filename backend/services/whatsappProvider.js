import { randomUUID } from 'node:crypto'

export function isDevOutboxEnabled() {
  if (process.env.ENABLE_WA_OUTBOX_DEV === 'false') return false
  if (process.env.ENABLE_WA_OUTBOX_DEV === 'true') return true
  return process.env.NODE_ENV !== 'production' && !process.env.VERCEL
}

export function createMockWhatsAppProvider({ failNext = false } = {}) {
  let shouldFailNext = failNext
  return {
    name: 'mock',
    setFailNext(flag) { shouldFailNext = Boolean(flag) },
    async sendTemplate({ to, templateName, category, renderedBody }) {
      if (shouldFailNext) {
        shouldFailNext = false
        throw new Error('Simulasi kegagalan pengiriman WhatsApp (mock).')
      }
      const messageId = 'mock-' + randomUUID()
      if (process.env.NODE_ENV !== 'test' && isDevOutboxEnabled()) {
        console.log(`[WA mock] to=${to} tpl=${templateName} (${category}) :: ${renderedBody}`)
      }
      return { ok: true, provider: 'mock', messageId, status: 'sent' }
    },
  }
}

export function createCloudApiWhatsAppProvider() {
  const version = process.env.WA_CLOUD_API_VERSION || 'v21.0'
  const phoneNumberId = process.env.WA_CLOUD_PHONE_NUMBER_ID || ''
  const accessToken = process.env.WA_CLOUD_ACCESS_TOKEN || ''

  return {
    name: 'cloud_api',
    async sendTemplate({ to, templateName, params = [] }) {
      if (!phoneNumberId || !accessToken) {
        throw new Error('Konfigurasi WA Cloud API belum lengkap (WA_CLOUD_PHONE_NUMBER_ID / WA_CLOUD_ACCESS_TOKEN).')
      }
      const endpoint = `https://graph.facebook.com/${version}/${phoneNumberId}/messages`
      const payload = {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: templateName,
          language: { code: process.env.WA_CLOUD_TEMPLATE_LANG || 'id' },
          components: params.length
            ? [{ type: 'body', parameters: params.map(text => ({ type: 'text', text: String(text) })) }]
            : [],
        },
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data?.error?.message || `Meta Cloud API HTTP ${res.status}`)
      }
      return {
        ok: true,
        provider: 'cloud_api',
        messageId: data?.messages?.[0]?.id || 'wa-' + randomUUID(),
        status: 'sent',
      }
    },
  }
}

export function createWhatsAppProvider(providerName = process.env.WA_PROVIDER || 'mock') {
  const mode = String(providerName || 'mock').toLowerCase()
  if (mode === 'cloud_api') return createCloudApiWhatsAppProvider()
  return createMockWhatsAppProvider()
}
