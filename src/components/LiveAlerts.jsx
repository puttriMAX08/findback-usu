// Sistem alert web langsung: popup toast, Web Notification API, chime Web Audio, & counter tab
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, BellRing, X, ArrowUpRight, Volume2 } from 'lucide-react'

const BASE_TITLE = 'FindBack Fasilkom-TI'
const TEST_EVENT = 'findback:test-alert'

function getNoticeKey(n) {
  if (n?.noticeId != null) return `id:${n.noticeId}`
  return `txt:${n?.item || 0}:${n?.time || ''}:${n?.text || ''}`
}

// Memutar nada chime lembut dua nada lewat Web Audio API tanpa file eksternal
export function playAlertChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    const playTone = (freq, start, duration, gainPeak) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, start)
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(start)
      osc.stop(start + duration + 0.02)
    }
    playTone(880, now, 0.16, 0.08)
    playTone(1174.66, now + 0.12, 0.22, 0.07)
    setTimeout(() => { ctx.close().catch(() => {}) }, 500)
  } catch {
    // Abaikan jika browser memblokir audio sebelum interaksi pengguna
  }
}

// Menampilkan notifikasi asli browser/OS jika izin sudah diberikan
function showBrowserNotification(title, body, onClick) {
  if (typeof window === 'undefined' || !('Notification' in window)) return
  if (window.Notification.permission !== 'granted') return
  try {
    const n = new window.Notification(title, {
      body,
      tag: `findback-${Date.now()}`,
      silent: false,
    })
    n.onclick = () => {
      window.focus()
      n.close()
      onClick?.()
    }
  } catch {
    // Beberapa browser mobile memerlukan Service Worker untuk Notification constructor
  }
}

export function triggerTestWebAlert() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TEST_EVENT))
  }
}

// Tombol aktivasi dan indikator status izin notifikasi browser
export function BrowserAlertToggle({ compact = false }) {
  const supported = typeof window !== 'undefined' && 'Notification' in window
  const [permission, setPermission] = useState(() => (supported ? window.Notification.permission : 'unsupported'))

  async function enableAlerts() {
    if (!supported) return
    try {
      const result = await window.Notification.requestPermission()
      setPermission(result)
      if (result === 'granted') {
        triggerTestWebAlert()
      }
    } catch {
      setPermission(window.Notification.permission)
    }
  }

  if (!supported) return null

  if (permission === 'granted') {
    return (
      <div className="wb-alert-ctrl">
        <span className="wb-alert-pill is-on">
          <BellRing size={13} /> Alert browser aktif
        </span>
        <button
          type="button"
          className={compact ? 'adm-btn is-secondary is-sm' : 'msg-action-btn'}
          onClick={triggerTestWebAlert}
          title="Coba tampilkan notifikasi popup browser dan suara alert"
        >
          <Volume2 size={13} /> Tes Alert
        </button>
      </div>
    )
  }

  if (permission === 'denied') {
    return (
      <span className="wb-alert-pill is-muted" title="Izinkan notifikasi di ikon gembok/pengaturan browser Anda">
        <Bell size={13} /> Notifikasi browser diblokir (popup dalam web tetap aktif)
      </span>
    )
  }

  return (
    <button
      type="button"
      className={compact ? 'adm-btn is-primary is-sm' : 'msg-action-btn is-primary'}
      onClick={enableAlerts}
    >
      <BellRing size={14} /> Aktifkan Alert Browser
    </button>
  )
}

<<<<<<< Updated upstream
=======
// Menentukan rute tujuan yang tepat saat popup alert atau notifikasi browser diklik
function resolveNoticePath(n, role) {
  const rawPath = typeof n?.internalPath === 'string' ? n.internalPath : ''
  const txt = String(n?.text || '').toLowerCase()
  const ev = String(n?.eventType || '')

  if (role === 'admin') {
    if (rawPath.startsWith('/admin/pengguna')) {
      const tab = rawPath.includes('pemulihan=') ? 'recovery' : rawPath.includes('perubahan=') ? 'changes' : 'pending'
      return `/admin?bagian=users&tab=${tab}`
    }
    if (rawPath.startsWith('/admin/pengaduan') || txt.includes('pengaduan') || txt.includes('sengketa identitas')) {
      return '/admin?bagian=complaints'
    }
    if (ev.includes('registration') || txt.includes('pendaftaran') || txt.includes('pemulihan') || txt.includes('perubahan data')) {
      return '/admin?bagian=users&tab=pending'
    }
    if (ev.includes('dispute') || txt.includes('mediasi') || txt.includes('bersaing') || txt.includes('keberatan') || txt.includes('komunikasi kasus')) {
      return n?.item ? `/admin?mediasi=${n.item}` : '/admin?bagian=mediation'
    }
    if (n?.item) {
      return `/admin?bagian=reports&laporan=${n.item}`
    }
    return '/admin?bagian=notifications'
  }

  if (rawPath && rawPath.startsWith('/') && !rawPath.startsWith('/admin')) {
    return rawPath
  }
  if (n?.item) return `/barang/${n.item}`
  return '/notifikasi'
}

>>>>>>> Stashed changes
export default function LiveAlerts({
  user,
  role,
  notices = [],
  unreadNotices = 0,
  chatUnread = 0,
  markNotificationsRead,
}) {
  const navigate = useNavigate()
  const [toasts, setToasts] = useState([])
  const seenRef = useRef({ userId: null, ids: new Set() })

  // 1. Update judul tab browser dengan jumlah notifikasi & chat belum dibaca
  useEffect(() => {
    const total = (Number(unreadNotices) || 0) + (Number(chatUnread) || 0)
    document.title = total > 0 ? `(${total}) ${BASE_TITLE}` : BASE_TITLE
    return () => { document.title = BASE_TITLE }
  }, [unreadNotices, chatUnread])

  // 2. Helper menambahkan toast in-app
  function pushToast(toast) {
    setToasts(prev => [toast, ...prev.filter(t => t.key !== toast.key)].slice(0, 3))
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.key !== toast.key))
    }, 7500)
  }

  // 3. Dengarkan tombol "Tes Alert"
  useEffect(() => {
    const onTest = () => {
      const sample = {
        key: `test-${Date.now()}`,
        title: 'Alert Web Aktif',
        text: 'Notifikasi web FindBack Fasilkom-TI berhasil diaktifkan. Pemberitahuan baru akan muncul otomatis di sini.',
        path: role === 'admin' ? '/admin?bagian=notifications' : '/notifikasi',
        noticeId: null,
      }
      playAlertChime()
      pushToast(sample)
      showBrowserNotification(sample.title, sample.text, () => navigate(sample.path))
    }
    window.addEventListener(TEST_EVENT, onTest)
    return () => window.removeEventListener(TEST_EVENT, onTest)
  }, [navigate, role])

  // 4. Deteksi notifikasi baru yang belum dibaca saat state diperbarui
  useEffect(() => {
    const userId = user?.id || null
    if (!userId) {
      seenRef.current = { userId: null, ids: new Set() }
      setToasts([])
      return
    }

    // Muat awal atau ganti akun: catat semua notifikasi yang sudah ada agar tidak membanjiri layar
    if (seenRef.current.userId !== userId) {
      const initial = new Set()
      for (const n of notices) initial.add(getNoticeKey(n))
      seenRef.current = { userId, ids: initial }
      return
    }

    const freshUnread = []
    for (const n of notices) {
      const k = getNoticeKey(n)
      if (!seenRef.current.ids.has(k)) {
        seenRef.current.ids.add(k)
        if (!n.read) freshUnread.push({ ...n, _key: k })
      }
    }

    if (freshUnread.length === 0) return

    playAlertChime()

    for (const n of freshUnread.slice(0, 3)) {
      const targetPath = role === 'admin'
        ? '/admin?bagian=notifications'
        : (n.internalPath || (n.item ? `/barang/${n.item}` : '/notifikasi'))
      const toast = {
        key: n._key,
        title: 'Pemberitahuan Baru',
        text: n.text || 'Ada pembaruan baru di FindBack Fasilkom-TI.',
        path: targetPath,
        noticeId: n.noticeId ?? null,
      }
      pushToast(toast)
      showBrowserNotification('FindBack Fasilkom-TI', toast.text, () => {
        if (toast.noticeId != null && markNotificationsRead) {
          markNotificationsRead(toast.noticeId)
        }
        navigate(toast.path)
      })
    }
  }, [user?.id, notices, role, navigate, markNotificationsRead])

  if (toasts.length === 0) return null

  return (
    <aside className="wb-toast-stack" aria-live="polite" aria-label="Notifikasi langsung">
      {toasts.map(t => (
        <div key={t.key} className="wb-toast" role="alert">
          <div className="wb-toast-icon" aria-hidden="true">
            <BellRing size={17} />
          </div>
          <div className="wb-toast-body">
            <strong>{t.title}</strong>
            <p>{t.text}</p>
            <div className="wb-toast-actions">
              <button
                type="button"
                className="wb-toast-open"
                onClick={() => {
                  setToasts(prev => prev.filter(x => x.key !== t.key))
                  if (t.noticeId != null && markNotificationsRead) {
                    markNotificationsRead(t.noticeId)
                  }
                  navigate(t.path)
                }}
              >
                Buka <ArrowUpRight size={13} />
              </button>
            </div>
          </div>
          <button
            type="button"
            className="wb-toast-close"
            aria-label="Tutup alert"
            onClick={() => setToasts(prev => prev.filter(x => x.key !== t.key))}
          >
            <X size={15} />
          </button>
        </div>
      ))}
    </aside>
  )
}
