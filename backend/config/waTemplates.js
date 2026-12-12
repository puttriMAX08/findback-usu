// Registry template WhatsApp FindBack Fasilkom-TI (M2).
// Semua pesan wajib melalui template aman: tanpa ciri rahasia, bukti, foto,
// kontak orang lain, atau kode pengambilan. Tautan hanya ke rute internal.

export const WA_TEMPLATES = {
  otp: {
    name: 'findback_auth_otp',
    category: 'authentication',
    label: 'Kode OTP Verifikasi',
    mandatory: true,
    defaultPath: '/masuk',
    render: ([code, purposeLabel = 'verifikasi akun']) =>
      `Kode OTP FindBack untuk ${purposeLabel}: ${code}. Berlaku 5 menit. Jangan bagikan kode ini kepada siapa pun.`,
  },
  account_approved: {
    name: 'findback_account_approved',
    category: 'utility',
    label: 'Pendaftaran Disetujui',
    mandatory: true,
    defaultPath: '/masuk',
    render: ([name]) =>
      `Halo ${name}, pendaftaran akun FindBack Anda telah disetujui admin. Silakan masuk melalui aplikasi FindBack.`,
  },
  account_rejected: {
    name: 'findback_account_rejected',
    category: 'utility',
    label: 'Pendaftaran Ditolak',
    mandatory: true,
    defaultPath: '/daftar',
    render: ([name]) =>
      `Halo ${name}, pendaftaran akun FindBack Anda belum dapat disetujui. Masuk ke halaman pendaftaran untuk melihat catatan dan mengajukan ulang.`,
  },
  admin_registration_queue: {
    name: 'findback_admin_reg_queue',
    category: 'utility',
    label: 'Antrean Pendaftaran (Admin)',
    mandatory: true,
    defaultPath: '/admin',
    render: ([applicantName]) =>
      `Antrean admin FindBack: ada pendaftaran akun baru atas nama ${applicantName} menunggu peninjauan. Buka /admin setelah login.`,
  },
  match_found: {
    name: 'findback_match_found',
    category: 'utility',
    label: 'Kemungkinan Kecocokan Barang',
    mandatory: false,
    defaultPath: '/notifikasi',
    render: ([itemName, path = '/notifikasi']) =>
      `FindBack: ada laporan temuan yang mungkin cocok dengan "${itemName}". Login untuk memeriksa di ${path}.`,
  },
  ktm_hint: {
    name: 'findback_ktm_hint',
    category: 'utility',
    label: 'Petunjuk Temuan KTM / Kartu',
    mandatory: false,
    defaultPath: '/notifikasi',
    render: ([itemName, path = '/notifikasi']) =>
      `FindBack: laporan terkait kartu/KTM "${itemName}" tercatat. Demi privasi, jangan unggah nomor identitas terbuka. Periksa di ${path} setelah login.`,
  },
  claim_new: {
    name: 'findback_claim_new',
    category: 'utility',
    label: 'Klaim Baru Masuk',
    mandatory: false,
    defaultPath: '/notifikasi',
    render: ([itemName, path = '/notifikasi']) =>
      `FindBack: ada pengajuan klaim baru untuk barang "${itemName}". Login untuk meninjau berkas di ${path}.`,
  },
  claim_decision: {
    name: 'findback_claim_decision',
    category: 'utility',
    label: 'Keputusan Klaim',
    mandatory: false,
    defaultPath: '/notifikasi',
    render: ([itemName, decision, path = '/notifikasi']) =>
      `FindBack: klaim Anda untuk "${itemName}" berstatus ${decision}. Login untuk melihat rincian di ${path}.`,
  },
  claim_dispute: {
    name: 'findback_claim_dispute',
    category: 'utility',
    label: 'Persaingan / Keberatan Klaim',
    mandatory: false,
    defaultPath: '/notifikasi',
    render: ([itemName, path = '/notifikasi']) =>
      `FindBack: terdapat persaingan klaim atau keberatan pada barang "${itemName}" yang memerlukan mediasi. Login untuk memeriksa di ${path}.`,
  },
  sla_reminder: {
    name: 'findback_sla_reminder',
    category: 'utility',
    label: 'Pengingat Batas Waktu (SLA)',
    mandatory: false,
    defaultPath: '/notifikasi',
    render: ([itemName, detail, path = '/notifikasi']) =>
      `Pengingat FindBack untuk "${itemName}": ${detail}. Login untuk menindaklanjuti di ${path}.`,
  },
  pickup_ready: {
    name: 'findback_pickup_ready',
    category: 'utility',
    label: 'Kesiapan Pengambilan Barang',
    mandatory: false,
    defaultPath: '/notifikasi',
    render: ([itemName, path = '/notifikasi']) =>
      `FindBack: barang "${itemName}" siap masuk tahap serah terima. Login ke akun Anda di ${path} untuk konfirmasi langsung.`,
  },
  handover_done: {
    name: 'findback_handover_done',
    category: 'utility',
    label: 'Konfirmasi & Penyelesaian Serah Terima',
    mandatory: false,
    defaultPath: '/notifikasi',
    render: ([itemName, path = '/notifikasi']) =>
      `FindBack: proses serah terima barang "${itemName}" telah selesai tercatat. Lihat riwayat di ${path} setelah login.`,
  },
  deposit_reminder: {
    name: 'findback_deposit_reminder',
    category: 'utility',
    label: 'Pengingat Penitipan ke Petugas',
    mandatory: false,
    defaultPath: '/petugas',
    render: ([itemName, path = '/petugas']) =>
      `FindBack: ada pembaruan penitipan barang "${itemName}" ke petugas kampus. Login untuk memeriksa di ${path}.`,
  },
  account_security: {
    name: 'findback_account_security',
    category: 'utility',
    label: 'Peringatan & Keamanan Akun',
    mandatory: true,
    defaultPath: '/profil',
    render: ([summary, path = '/profil']) =>
      `Keamanan Akun FindBack: ${summary}. Buka ${path} setelah login atau hubungi admin kampus.`,
  },
  chat_message: {
    name: 'findback_chat_message',
    category: 'utility',
    label: 'Pesan Chat Baru',
    mandatory: false,
    defaultPath: '/chat',
    render: ([contextLabel, path = '/chat']) =>
      `FindBack: Anda menerima pesan baru terkait ${contextLabel}. Login untuk membaca percakapan di ${path}.`,
  },
}

export const PREFERENCE_EVENTS = Object.entries(WA_TEMPLATES).map(([eventType, def]) => ({
  eventType,
  label: def.label,
  category: def.category,
  mandatory: def.mandatory,
}))

export function sanitizeInternalPath(path, fallback = '/notifikasi') {
  if (typeof path !== 'string') return fallback
  const trimmed = path.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback
  return trimmed
}

export function renderSafeTemplate(eventType, params = [], internalPath) {
  const tpl = WA_TEMPLATES[eventType]
  if (!tpl) {
    throw new Error(`Template WhatsApp tidak dikenal: ${eventType}`)
  }
  const safePath = sanitizeInternalPath(internalPath, tpl.defaultPath)
  const cleanParams = params.map(p => String(p ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 140))
  return {
    templateName: tpl.name,
    templateCategory: tpl.category,
    internalPath: safePath,
    templateParams: cleanParams,
    renderedBody: tpl.render([...cleanParams, safePath]),
    mandatory: tpl.mandatory,
  }
}

export function isKtmReport(report) {
  if (!report) return false
  const cat = String(report.cat || report.category || '').toLowerCase()
  const name = String(report.name || '').toLowerCase()
  return cat === 'kartu' || /\bktm\b|kartu tanda mahasiswa/.test(name)
}
