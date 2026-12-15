import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowUpRight, Briefcase, KeyRound, LogOut, Plus, ShieldCheck } from 'lucide-react'
import { CatIcon, Need } from '../components/Layout'
import ItemCard from '../components/ItemCard'
import ReportActions from '../components/ReportActions'
import PhotoInput from '../components/PhotoInput'
import { ProgressStepper, TrackingBadge } from '../components/TrackingWidgets'
import { BrowserAlertToggle } from '../components/LiveAlerts'
import Pagination, { usePagination } from '../components/Pagination'

function Thumb({ item }) {
  if (!item) return null
  return <span className="mini-art">
    {item.photo ? <img src={item.photo} alt={item.name}/> : <CatIcon cat={item.cat} size={20}/>}
  </span>
}

const USER_TYPE_LABELS = {
  mahasiswa: 'Mahasiswa',
  dosen: 'Dosen',
  tendik: 'Tenaga Kependidikan',
  petugas: 'Petugas Layanan Fakultas',
}

export function Profile({
  role, items = [], user, catalog, notificationPrefs = [], myDataChangeRequests = [],
  act, completeProfile, resubmitRegistration, updateSafeProfile, changePassword,
  submitDataChangeRequest, updateNotificationPreferences, logoutAll,
}) {
  const navigate = useNavigate()
  const [tab, setTab] = useState('Ringkasan')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [avatarDraft, setAvatarDraft] = useState(user?.avatar || undefined)

  const mine = items.filter(i => i.owner === 'saya')
  const claimItems = items.filter(i => i.claims.some(c => c.mine))
  const myComplaints = items.flatMap(i => (i.complaints || []).map(c => ({ item: i, complaint: c })))

  const minePaging = usePagination(mine, 6, tab)
  const claimsPaging = usePagination(claimItems, 8, tab)
  const complaintsPaging = usePagination(myComplaints, 8, tab)

  const identityTypes = catalog?.identityTypes || [
    { id: 'NIM', label: 'NIM (Mahasiswa)' },
    { id: 'NIP', label: 'NIP (Dosen / Tendik)' },
    { id: 'NIDN', label: 'NIDN (Dosen)' },
    { id: 'ID_PETUGAS', label: 'ID Petugas Kampus' },
  ]
  const studyPrograms = catalog?.studyPrograms || [
    'S1 Ilmu Komputer', 'S1 Teknologi Informasi', 'S2 Teknik Informatika', 'S2 Sains Data dan Kecerdasan Buatan', 'S3 Ilmu Komputer',
  ]

  async function handleResubmit(event) {
    event.preventDefault()
    if (busy) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    try {
      const res = await resubmitRegistration(fields)
      if (res?.message) setFeedback(res.message)
    } finally { setBusy(false) }
  }

  async function handleSafeProfile(event) {
    event.preventDefault()
    if (busy) return
    const fd = new FormData(event.currentTarget)
    setBusy(true)
    try {
      const res = await updateSafeProfile({ displayName: fd.get('displayName'), avatar: avatarDraft })
      if (res?.message) setFeedback(res.message)
    } finally { setBusy(false) }
  }

  async function handleChangePassword(event) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const fd = new FormData(form)
    setBusy(true)
    try {
      const res = await changePassword({
        currentPassword: fd.get('currentPassword'),
        newPassword: fd.get('newPassword'),
        confirmPassword: fd.get('confirmPassword'),
        logoutOtherSessions: fd.get('logoutOtherSessions') === 'on',
      })
      if (res?.message) {
        setFeedback(res.message)
        form.reset()
      }
    } finally { setBusy(false) }
  }

  async function handleChangeRequest(event) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const fd = new FormData(form)
    setBusy(true)
    try {
      const res = await submitDataChangeRequest({
        fieldName: fd.get('fieldName'),
        newValue: fd.get('newValue'),
        reason: fd.get('reason'),
      })
      if (res?.message) {
        setFeedback(res.message)
        form.reset()
      }
    } finally { setBusy(false) }
  }

  async function handleComplete(event) {
    event.preventDefault()
    if (busy) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    try {
      if (await completeProfile(fields)) setFeedback('Profil identitas berhasil dilengkapi.')
    } finally { setBusy(false) }
  }

  async function handleLogoutAll() {
    if (busy) return
    setBusy(true)
    try {
      if (await logoutAll()) navigate('/masuk')
    } finally { setBusy(false) }
  }

  // 1. HALAMAN STATUS PENDAFTARAN (Akun belum aktif / butuh perbaikan / ditolak)
  if (user && user.status && user.status !== 'ACTIVE') {
    const isRevision = user.status === 'NEEDS_REVISION'
    const isRejected = user.status === 'REJECTED'
    const steps = [
      { id: 'reg', label: 'Pendaftaran berhasil', state: 'done' },
      { id: 'verify', label: isRevision ? 'Perlu perbaikan' : isRejected ? 'Ditolak' : 'Pemeriksaan identitas', state: isRejected ? 'failed' : isRevision ? 'held' : 'current' },
      { id: 'active', label: 'Aktivasi akun', state: 'upcoming' },
    ]
    return (
      <Need role={role} roles={['user', 'staff', 'admin']}>
        <div className="stack" style={{ maxWidth: 760, margin: '0 auto', gap: 16 }}>
          <header className="workspace-head">
            <div>
              <h1>Status Pendaftaran Akun</h1>
              <p className="meta">
                {user.name} · {USER_TYPE_LABELS[user.userType] || 'Pengguna'} · {user.identityType}: {user.identityNumber}
              </p>
            </div>
            <TrackingBadge tone={isRejected ? 'danger' : isRevision ? 'warning' : 'info'}>
              {isRevision ? 'Membutuhkan perbaikan' : isRejected ? 'Ditolak' : 'Menunggu verifikasi Admin'}
            </TrackingBadge>
          </header>

          {feedback && <div className="adm-banner is-success" role="status"><span>{feedback}</span></div>}

          <ProgressStepper
            title="Tahap Verifikasi Akun"
            steps={steps}
            caption="Selama akun belum aktif, Anda hanya dapat melihat daftar publik, status pendaftaran, dan notifikasi akun."
          />

          {user.reviewReason && (
            <section className="trk-hold-banner is-warning">
              <div>
                <strong>Catatan pemeriksaan Admin:</strong>
                <p>{user.reviewReason}</p>
              </div>
            </section>
          )}

          {(isRevision || isRejected) && (
            <section className="box">
              <h2>Perbaiki Data &amp; Ajukan Ulang</h2>
              <form onSubmit={handleResubmit} className="stack" style={{ gap: 10 }}>
                <div className="field-pair">
                  <label>Nama lengkap resmi<input name="name" defaultValue={user.name} maxLength={80} required /></label>
                  <label>Email<input name="email" type="email" defaultValue={user.email} required /></label>
                </div>
                <div className="field-pair">
                  <label>Nomor identitas<input name="identityNumber" defaultValue={user.identityNumber || ''} maxLength={32} required /></label>
                  <label>Nomor telepon / WhatsApp<input name="whatsapp" inputMode="tel" placeholder="Isi jika perlu diperbaiki (08xx / +628xx)" /></label>
                </div>
                {user.userType === 'mahasiswa' && (
                  <label>Program studi
                    <select name="studyProgram" defaultValue={user.studyProgram || studyPrograms[0]}>
                      {studyPrograms.map(p => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </label>
                )}
                <button className="btn" disabled={busy}>{busy ? 'Mengirim…' : 'Kirim Perbaikan ke Admin'}</button>
              </form>
            </section>
          )}

          <div className="row">
            <Link className="btn alt" to="/">Lihat Daftar Barang Publik</Link>
            <Link className="btn alt" to="/notifikasi">Lihat Notifikasi Pendaftaran</Link>
          </div>
        </div>
      </Need>
    )
  }

  // 2. HALAMAN PROFIL ADMIN (Ringkas, tanpa Laporan Saya / Klaim Saya)
  if (role === 'admin') {
    return (
      <Need role={role} roles={['admin']}>
        <div className="stack" style={{ maxWidth: 760, margin: '0 auto', gap: 16 }}>
          <header className="workspace-head">
            <div className="account-title">
              <span className="initial" aria-hidden="true">{(user?.name || 'A').slice(0, 1)}</span>
              <div>
                <h1>{user?.name}</h1>
                <p>Administrator · {user?.email}</p>
              </div>
            </div>
            <Link className="btn" to="/admin">Kembali ke Dasbor Admin</Link>
          </header>
          {feedback && <div className="adm-banner is-success" role="status"><span>{feedback}</span></div>}
          <section className="box">
            <h2><KeyRound size={17} /> Ubah Kata Sandi Admin</h2>
            <form onSubmit={handleChangePassword} className="stack" style={{ gap: 10 }}>
              <label>Kata sandi saat ini<input name="currentPassword" type="password" required /></label>
              <div className="field-pair">
                <label>Kata sandi baru (min. 8 karakter)<input name="newPassword" type="password" minLength={8} required /></label>
                <label>Konfirmasi kata sandi baru<input name="confirmPassword" type="password" minLength={8} required /></label>
              </div>
              <label className="consent-check"><input type="checkbox" name="logoutOtherSessions" defaultChecked /> Cabut sesi perangkat lain</label>
              <button className="btn sm" disabled={busy}>Simpan kata sandi</button>
            </form>
          </section>
          <section className="box">
            <h2><LogOut size={17} /> Sesi Perangkat</h2>
            <button type="button" className="btn alt" disabled={busy} onClick={handleLogoutAll}>Keluar dari semua perangkat</button>
          </section>
        </div>
      </Need>
    )
  }

  // 3. HALAMAN PROFIL USER & PETUGAS (5 Tab Terstruktur)
  const activeReportsCount = mine.filter(i => !i.inArchive && !i.returned).length
  const activeClaimsCount = claimItems.filter(i => !i.returned && i.claims.some(c => c.mine && c.state !== 'Ditolak' && c.state !== 'Dibatalkan')).length
  const completedCount = mine.filter(i => i.returned).length + claimItems.filter(i => i.returned).length

  return (
    <Need role={role} roles={['user', 'staff']}>
      <header className="workspace-head">
        <div className="account-title">
          {user?.avatar
            ? <img src={user.avatar} alt={user.name} className="initial" style={{ objectFit: 'cover' }} />
            : <span className="initial" aria-hidden="true">{(user?.displayName || user?.name || 'U').slice(0, 1)}</span>}
          <div>
            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
              <h1 style={{ margin: 0 }}>{user?.displayName || user?.name}</h1>
              <TrackingBadge tone="success">Terverifikasi</TrackingBadge>
            </div>
            <p>
              {USER_TYPE_LABELS[user?.userType] || (role === 'staff' ? 'Petugas' : 'Pengguna')}
              {user?.studyProgram ? ` · ${user.studyProgram}` : ''}
              {user?.maskedWhatsapp ? ` · ${user.maskedWhatsapp}` : ''}
            </p>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {role === 'staff' && (
            <Link className="btn alt" to="/petugas"><Briefcase size={15} /> Layanan Petugas</Link>
          )}
          <Link className="btn" to="/lapor/hilang"><Plus size={16} /> Lapor Kehilangan</Link>
        </div>
      </header>

      {feedback && (
        <div className="adm-banner is-success" role="status" style={{ marginBottom: 14 }}>
          <span>{feedback}</span>
          <button type="button" className="msg-action-btn" onClick={() => setFeedback('')}>Tutup</button>
        </div>
      )}

      {user?.needsProfileCompletion && (
        <section className="box" style={{ marginBottom: 16 }}>
          <h2>Lengkapi identitas &amp; nomor telepon</h2>
          <p className="note">Akun lama Anda belum memiliki nomor identitas atau nomor telepon lengkap.</p>
          <form onSubmit={handleComplete}>
            <div className="field-pair">
              {!user.identityNumber && (
                <>
                  <label>Jenis identitas
                    <select name="identityType" defaultValue="NIM" required>
                      {identityTypes.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                    </select>
                  </label>
                  <label>Nomor identitas<input name="identityNumber" maxLength={32} required /></label>
                </>
              )}
              {!user.maskedWhatsapp && (
                <label>Nomor telepon / WhatsApp<input name="whatsapp" inputMode="tel" placeholder="08xx / +628xx" required /></label>
              )}
            </div>
            <button className="btn sm" style={{ marginTop: 10 }} disabled={busy}>Simpan profil</button>
          </form>
        </section>
      )}

      <div className="section-tabs" role="tablist" aria-label="Menu profil pengguna">
        {[
          ['Ringkasan', null],
          ['Laporan Saya', mine.length],
          ['Klaim Saya', claimItems.length],
          ['Pengaduan Saya', myComplaints.length],
          ['Pengaturan Akun', null],
        ].map(([label, count]) => (
          <button key={label} role="tab" aria-selected={tab === label} aria-pressed={tab === label} onClick={() => setTab(label)}>
            {label}{count !== null && <span>{count}</span>}
          </button>
        ))}
      </div>

      {tab === 'Ringkasan' && (
        <div className="stack" style={{ gap: 14 }}>
          <section className="stf-kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
            <button type="button" className="stf-kpi" onClick={() => setTab('Laporan Saya')}>
              <span>Laporan aktif</span>
              <strong>{activeReportsCount}</strong>
              <small>Kehilangan &amp; temuan pribadi</small>
            </button>
            <button type="button" className="stf-kpi" onClick={() => setTab('Klaim Saya')}>
              <span>Klaim aktif</span>
              <strong>{activeClaimsCount}</strong>
              <small>Sedang diproses</small>
            </button>
            <button type="button" className="stf-kpi" onClick={() => setTab('Laporan Saya')}>
              <span>Transaksi selesai</span>
              <strong>{completedCount}</strong>
              <small>Barang kembali / ditemukan</small>
            </button>
          </section>

          {role === 'staff' && (
            <section className="box">
              <h2><Briefcase size={16} /> Penugasan Petugas Layanan Fakultas</h2>
              <p className="meta">
                Unit layanan: <strong>{user?.serviceUnitId || 'Terhubung ke layanan fakultas'}</strong>. Aktivitas pribadi Anda di halaman ini dipisahkan dari inventaris resmi layanan.
              </p>
              <Link className="btn alt sm" to="/petugas">Buka Workspace Layanan Petugas</Link>
            </section>
          )}
        </div>
      )}

      {tab === 'Laporan Saya' && (
        mine.length ? (
          <>
            <div className="grid">{minePaging.pagedItems.map(item => <article key={item.id}><ItemCard item={item} /><ReportActions item={item} act={act} /></article>)}</div>
            <Pagination page={minePaging.page} totalPages={minePaging.totalPages} totalItems={minePaging.totalItems} pageSize={minePaging.pageSize} onPage={minePaging.setPage} label="laporan" />
          </>
        ) : <p className="box">Laporan pribadi yang Anda kirim akan tampil di sini.</p>
      )}

      {tab === 'Klaim Saya' && (
        <section className="box">
          <h2>Klaim Saya</h2>
          {claimItems.length ? (
            <>
              {claimsPaging.pagedItems.map(i => {
                const mineClaim = i.claims.find(c => c.mine)
                return (
                  <Link className="record-link" key={i.id} to={`/klaim/${i.id}/chat?klaim=${mineClaim?.id}`}>
                    <Thumb item={i} />
                    <b>{i.name}</b>
                    <TrackingBadge tone={mineClaim?.claimStatus?.tone || 'info'}>
                      {mineClaim?.claimStatus?.label || mineClaim?.state}
                    </TrackingBadge>
                    <ArrowUpRight size={16} />
                  </Link>
                )
              })}
              <Pagination page={claimsPaging.page} totalPages={claimsPaging.totalPages} totalItems={claimsPaging.totalItems} pageSize={claimsPaging.pageSize} onPage={claimsPaging.setPage} label="klaim" />
            </>
          ) : <p>Belum ada klaim kepemilikan yang Anda ajukan.</p>}
        </section>
      )}

      {tab === 'Pengaduan Saya' && (
        <section className="box">
          <h2>Pengaduan Saya</h2>
          {myComplaints.length ? (
            <>
              {complaintsPaging.pagedItems.map(({ item, complaint }) => (
                <article key={complaint.id} className="record-link" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                  <div className="row" style={{ width: '100%', justifyContent: 'space-between' }}>
                    <Link to={`/barang/${item.id}`}><strong>{item.name}</strong></Link>
                    <TrackingBadge tone={complaint.result ? 'success' : 'warning'}>
                      {complaint.result ? 'Selesai' : 'Dalam pemeriksaan'}
                    </TrackingBadge>
                  </div>
                  <p style={{ margin: 0, fontSize: 13.5 }}>{complaint.text}</p>
                  {complaint.result && <small className="meta">Hasil Admin: {complaint.result}</small>}
                </article>
              ))}
              <Pagination page={complaintsPaging.page} totalPages={complaintsPaging.totalPages} totalItems={complaintsPaging.totalItems} pageSize={complaintsPaging.pageSize} onPage={complaintsPaging.setPage} label="pengaduan" />
            </>
          ) : <p>Belum ada pengaduan yang Anda ajukan.</p>}
        </section>
      )}

      {tab === 'Pengaturan Akun' && (
        <div className="two">
          <section className="box">
            <h2>Profil Tampilan</h2>
            <p className="meta">Nama tampilan dan foto profil dapat diubah langsung. Data identitas resmi hanya diubah melalui pemeriksaan Admin.</p>
            <form onSubmit={handleSafeProfile} className="stack" style={{ gap: 10 }}>
              <label>Nama tampilan<input name="displayName" defaultValue={user?.displayName || user?.name} maxLength={60} required /></label>
              <PhotoInput label="Foto profil (opsional)" preview={avatarDraft} onChange={setAvatarDraft} />
              <button className="btn sm" disabled={busy}>Simpan tampilan</button>
            </form>
          </section>

          <section className="box">
            <h2><KeyRound size={17} /> Ubah Kata Sandi</h2>
            <form onSubmit={handleChangePassword} className="stack" style={{ gap: 10 }}>
              <label>Kata sandi saat ini<input name="currentPassword" type="password" required /></label>
              <label>Kata sandi baru (min. 8 karakter)<input name="newPassword" type="password" minLength={8} required /></label>
              <label>Konfirmasi kata sandi baru<input name="confirmPassword" type="password" minLength={8} required /></label>
              <label className="consent-check"><input type="checkbox" name="logoutOtherSessions" /> Keluar dari sesi perangkat lain</label>
              <button className="btn sm" disabled={busy}>Perbarui kata sandi</button>
            </form>
          </section>

          <section className="box">
            <h2><ShieldCheck size={17} /> Ajukan Perubahan Data Identitas &amp; Kontak</h2>
            <p className="meta">
              Nama resmi: <b>{user?.name}</b> · {user?.identityType}: <b>{user?.identityNumber || '—'}</b> · Email: <b>{user?.email}</b> · Telp: <b>{user?.maskedWhatsapp || '—'}</b>
            </p>
            <p className="note">Data lama tetap berlaku selama Admin memeriksa permintaan perubahan Anda.</p>
            <form onSubmit={handleChangeRequest} className="stack" style={{ gap: 8 }}>
              <label>Data yang ingin diubah
                <select name="fieldName" required>
                  <option value="name">Nama lengkap resmi</option>
                  <option value="identityNumber">Nomor identitas institusional</option>
                  <option value="studyProgram">Program studi</option>
                  <option value="whatsapp">Nomor telepon / WhatsApp</option>
                  <option value="email">Email login</option>
                </select>
              </label>
              <label>Nilai data baru<input name="newValue" maxLength={120} required /></label>
              <label>Alasan perubahan (wajib)<input name="reason" maxLength={500} placeholder="Jelaskan alasan koreksi data…" required /></label>
              <button className="btn alt sm" disabled={busy}>Ajukan Perubahan Data</button>
            </form>
            {myDataChangeRequests.length > 0 && (
              <ul className="log" style={{ marginTop: 12 }}>
                {myDataChangeRequests.map(r => (
                  <li key={r.id}>
                    <strong>{r.fieldName}</strong> → {r.newValue} ({r.status})
                    {r.reviewReason ? ` · ${r.reviewReason}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="box">
            <h2><LogOut size={17} /> Sesi &amp; Preferensi Notifikasi Website</h2>
            <p className="meta">Seluruh pemberitahuan FindBack dikirim melalui notifikasi internal website (tanpa WhatsApp otomatis).</p>
            {notificationPrefs.length > 0 && (
              <div className="reg-list" style={{ marginBottom: 14 }}>
                {notificationPrefs.map(pref => (
                  <div className="reg-head" key={pref.eventType} style={{ padding: '5px 0', borderBottom: '1px solid var(--line, #2a3a35)' }}>
                    <span><b>{pref.label}</b> {pref.mandatory && <span className="tag">Wajib</span>}</span>
                    <label className="consent-check">
                      <input
                        type="checkbox"
                        checked={pref.inAppEnabled}
                        disabled={pref.mandatory || busy}
                        onChange={e => updateNotificationPreferences([{ eventType: pref.eventType, inAppEnabled: e.target.checked }])}
                      /> Website
                    </label>
                  </div>
                ))}
              </div>
            )}
            <button type="button" className="btn alt" disabled={busy} onClick={handleLogoutAll}>Keluar dari semua perangkat</button>
          </section>
        </div>
      )}
    </Need>
  )
}

function classifyNotice(notice) {
  const ev = notice.eventType || 'general'
  if (ev === 'chat_message') return 'message'
  if (ev === 'match_found') return 'match'
  if (['account_approved', 'account_rejected', 'account_security', 'registration_queue', 'auth_otp'].includes(ev) || !notice.item) {
    return 'system'
  }
  return 'transaction'
}

export function Notifications({ role, items = [], notices = [], unreadNotices = 0, matches = [], markNotificationsRead }) {
  const [filter, setFilter] = useState('all') // all | unread | transaction | message | match | system
  const reports = new Map(items.map(i => [i.id, i]))

  // Live tasks that truly require user action (separate from read/unread notice status)
  const actionTasks = []
  for (const item of items) {
    if (item.receive) {
      actionTasks.push({
        key: `receive-${item.id}`,
        item,
        title: item.name,
        desc: 'Barang temuan menunggu konfirmasi penerimaan titipan oleh petugas.',
        cta: 'Terima titipan',
        to: '/petugas',
      })
    }
    for (const c of item.claims || []) {
      if (!item.returned && item.reviewer && c.state === 'Menunggu') {
        actionTasks.push({
          key: `review-${item.id}-${c.id}`,
          item,
          title: item.name,
          desc: item.arbitration
            ? 'Persaingan klaim atau keberatan membutuhkan pemeriksaan bukti.'
            : 'Klaim kepemilikan baru menunggu pemeriksaan dan keputusan Anda.',
          cta: 'Tinjau klaim',
          to: `/klaim/${item.id}/chat?klaim=${c.id}`,
        })
      } else if (!item.returned && !item.handoverHeld && c.state === 'Disetujui' && (c.mine || item.holds)) {
        actionTasks.push({
          key: `handover-${item.id}-${c.id}`,
          item,
          title: item.name,
          desc: 'Klaim telah disetujui dan siap melanjutkan proses serah terima barang.',
          cta: 'Lanjut serah terima',
          to: `/serah-terima/${item.id}`,
        })
      }
    }
  }

  // Filter notices
  const filteredNotices = notices.filter(n => {
    if (filter === 'unread' && n.read) return false
    if (filter === 'transaction' && classifyNotice(n) !== 'transaction') return false
    if (filter === 'message' && classifyNotice(n) !== 'message') return false
    if (filter === 'match' && classifyNotice(n) !== 'match') return false
    if (filter === 'system' && classifyNotice(n) !== 'system') return false
    return true
  })

  // Group notices by report item (or 'system' for account/system notices)
  const groupMap = new Map()
  for (const n of filteredNotices) {
    const key = n.item ? `item:${n.item}` : 'system'
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        key,
        item: n.item ? reports.get(n.item) || null : null,
        entries: [],
        unreadCount: 0,
      })
    }
    const g = groupMap.get(key)
    g.entries.push(n)
    if (!n.read) g.unreadCount += 1
  }
  const groups = [...groupMap.values()]

  // Only show matches where found item is still available/not archived
  const availableMatches = matches.filter(({ found }) => {
    const foundItem = reports.get(found)
    return foundItem && !foundItem.inArchive && !foundItem.returned && !foundItem.cancelled
  })

  const showActions = (filter === 'all' || filter === 'transaction') && actionTasks.length > 0
  const showMatches = (filter === 'all' || filter === 'match') && availableMatches.length > 0

  const groupsPaging = usePagination(groups, 8, filter)
  const matchesPaging = usePagination(availableMatches, 6, filter)

  return (
    <Need role={role} roles={['user', 'staff', 'admin']}>
      <div className="ntf-shell">
        <header className="ntf-head">
          <div>
            <h1>Notifikasi</h1>
            <p>
              {unreadNotices > 0
                ? `${unreadNotices} pemberitahuan belum dibaca`
                : 'Semua pemberitahuan telah dibaca'}
            </p>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <BrowserAlertToggle />
            {unreadNotices > 0 && (
              <button type="button" className="msg-action-btn" onClick={markNotificationsRead}>
                Tandai semua dibaca
              </button>
            )}
          </div>
        </header>

        <div className="ntf-filter-bar" role="group" aria-label="Filter notifikasi">
          {[
            ['all', 'Semua'],
            ['unread', `Belum dibaca${unreadNotices > 0 ? ` (${unreadNotices})` : ''}`],
            ['transaction', 'Transaksi'],
            ['message', 'Pesan'],
            ['match', 'Kecocokan'],
            ['system', 'Akun & Sistem'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`msg-filter-btn${filter === id ? ' is-active' : ''}`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {showActions && (
          <section className="ntf-card" aria-label="Membutuhkan tindakan">
            <div className="ntf-section-label is-action">
              <span>Membutuhkan Tindakan</span>
              <span>{actionTasks.length} tugas aktif</span>
            </div>
            {actionTasks.map(task => (
              <article key={task.key} className="ntf-row">
                <Thumb item={task.item} />
                <div className="ntf-row-body">
                  <div className="ntf-row-top">
                    <span className="ntf-row-title">{task.title}</span>
                    <span className="msg-kind-tag is-claim">Perlu tindakan</span>
                  </div>
                  <p className="ntf-row-desc">{task.desc}</p>
                </div>
                <Link className="msg-action-btn is-primary ntf-cta" to={task.to}>
                  {task.cta} <ArrowUpRight size={14} />
                </Link>
              </article>
            ))}
          </section>
        )}

        <section className="ntf-card" aria-label="Aktivitas terbaru">
          <div className="ntf-section-label">
            <span>Aktivitas Terbaru</span>
            <span>{filteredNotices.length} pemberitahuan</span>
          </div>
          {groups.length > 0 ? (
            <>
              {groupsPaging.pagedItems.map(group => {
                const latest = group.entries[0]
                const canRevise = group.item?.hiddenFromPublic && group.item.editMode && latest.eventType === 'report_moderation'
                const primaryPath = canRevise ? '/laporan/' + group.item.id + '/edit' : latest.internalPath || (group.item ? `/barang/${group.item.id}` : '/notifikasi')
                const ctaLabel = canRevise ? 'Edit laporan' : latest.eventType === 'chat_message'
                  ? 'Buka chat'
                  : latest.internalPath?.startsWith('/klaim/')
                    ? 'Lihat klaim'
                    : latest.internalPath?.startsWith('/serah-terima/')
                      ? 'Serah terima'
                      : group.item
                        ? 'Lihat detail'
                        : 'Buka'

                return (
                  <article key={group.key} className={`ntf-row${group.unreadCount > 0 ? ' is-unread' : ''}`}>
                    {group.item ? (
                      <Thumb item={group.item} />
                    ) : (
                      <span className="msg-thumb" aria-hidden="true"><ShieldCheck size={18} /></span>
                    )}
                    <div className="ntf-row-body">
                      <div className="ntf-row-top">
                        <span className="ntf-row-title">
                          {group.item ? group.item.name : 'Akun & Sistem'}
                        </span>
                        {group.unreadCount > 0 && (
                          <span className="msg-thread-badge">{group.unreadCount} baru</span>
                        )}
                      </div>
                      <p className="ntf-row-desc">{latest.text}</p>
                      <span className="ntf-row-time">{latest.time}</span>

                      {group.entries.length > 1 && (
                        <ul className="ntf-sublist">
                          {group.entries.slice(1, 5).map((entry, idx) => {
                            const subPath = entry.internalPath || (group.item ? `/barang/${group.item.id}` : '/notifikasi')
                            return (
                              <li key={idx} className="ntf-subitem">
                                <Link to={subPath}>{entry.text}</Link>
                                <span className="ntf-row-time">{entry.time}</span>
                              </li>
                            )
                          })}
                        </ul>
                      )}
                    </div>
                    <Link className="msg-action-btn ntf-cta" to={primaryPath} onClick={() => { if (!latest.read && latest.noticeId != null) markNotificationsRead(latest.noticeId) }}>
                      {ctaLabel} <ArrowUpRight size={13} />
                    </Link>
                  </article>
                )
              })}
              <div style={{ padding: '0 14px 12px' }}>
                <Pagination page={groupsPaging.page} totalPages={groupsPaging.totalPages} totalItems={groupsPaging.totalItems} pageSize={groupsPaging.pageSize} onPage={groupsPaging.setPage} label="grup notifikasi" />
              </div>
            </>
          ) : (
            <div className="msg-empty">
              <h3>{filter === 'unread' ? 'Semua notifikasi telah dibaca' : 'Belum ada pemberitahuan'}</h3>
              <p>
                {filter === 'unread'
                  ? 'Tidak ada pemberitahuan yang belum dibaca saat ini.'
                  : 'Aktivitas laporan, klaim, pesan baru, dan pembaruan akun akan tampil di sini.'}
              </p>
            </div>
          )}
        </section>

        {showMatches && (
          <section className="ntf-card" aria-label="Barang berpotensi cocok">
            <div className="ntf-section-label">
              <span>Barang Berpotensi Cocok</span>
              <span>{availableMatches.length} rekomendasi</span>
            </div>
            {matchesPaging.pagedItems.map(({ lost, found, score, reasons }) => {
              const foundItem = reports.get(found)
              const lostItem = reports.get(lost)
              return (
                <article key={`${lost}-${found}`} className="ntf-row">
                  <Thumb item={foundItem} />
                  <div className="ntf-row-body">
                    <div className="ntf-row-top">
                      <span className="ntf-row-title">{foundItem?.name}</span>
                      <span className="msg-kind-tag is-claim">Kemiripan {score}%</span>
                    </div>
                    <p className="ntf-row-desc">
                      Berpotensi cocok dengan laporan kehilangan <strong>{lostItem?.name}</strong> (kemiripan pada {reasons.join(', ')}).
                    </p>
                  </div>
                  <Link className="msg-action-btn ntf-cta" to={`/barang/${found}`}>
                    Lihat barang <ArrowUpRight size={13} />
                  </Link>
                </article>
              )
            })}
            <div style={{ padding: '0 14px 12px' }}>
              <Pagination page={matchesPaging.page} totalPages={matchesPaging.totalPages} totalItems={matchesPaging.totalItems} pageSize={matchesPaging.pageSize} onPage={matchesPaging.setPage} label="rekomendasi" />
            </div>
          </section>
        )}
      </div>
    </Need>
  )
}
