import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowUpRight, Plus, ShieldCheck, LogOut } from 'lucide-react'
import { CatIcon, Need } from '../components/Layout'
import ItemCard from '../components/ItemCard'
import ReportActions from '../components/ReportActions'

function Thumb({ item }) {
  if (!item) return null
  return <span className="mini-art">
    {item.photo ? <img src={item.photo} alt={item.name}/> : <CatIcon cat={item.cat} size={20}/>}
  </span>
}

export function Profile({ role, items, user, catalog, notificationPrefs = [], act, completeProfile, requestWhatsappChange, verifyWhatsappChange, updateNotificationPreferences, logoutAll }) {
  const navigate = useNavigate()
  const [tab, setTab] = useState(user?.needsProfileCompletion ? 'Keamanan' : 'Laporan')
  const [waStep, setWaStep] = useState('idle') // 'idle' | 'verify'
  const [waMsg, setWaMsg] = useState('')
  const [waCode, setWaCode] = useState('')
  const [busy, setBusy] = useState(false)

  const mine = items.filter(i => i.owner === 'saya')
  const claims = items.filter(i => i.claims.some(c => c.mine))
  const activity = mine.flatMap(item => item.log.map((text, index) => ({ item, text, index })))
  const identityTypes = catalog?.identityTypes || [
    { id: 'NIM', label: 'NIM (Mahasiswa)' },
    { id: 'NIP', label: 'NIP (Dosen / Tendik)' },
    { id: 'NIDN', label: 'NIDN (Dosen)' },
    { id: 'ID_PETUGAS', label: 'ID Petugas Kampus' },
  ]

  async function handleComplete(event) {
    event.preventDefault()
    if (busy) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    try {
      await completeProfile(fields)
    } finally { setBusy(false) }
  }

  async function handleWaRequest(event) {
    event.preventDefault()
    if (busy) return
    const newWhatsapp = new FormData(event.currentTarget).get('newWhatsapp')
    setBusy(true)
    try {
      const res = await requestWhatsappChange({ newWhatsapp })
      if (res) {
        setWaMsg(res.message)
        setWaStep('verify')
      }
    } finally { setBusy(false) }
  }

  async function handleWaVerify(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const res = await verifyWhatsappChange({ code: waCode.trim() })
      if (res) navigate('/masuk')
    } finally { setBusy(false) }
  }

  async function handleLogoutAll() {
    if (busy) return
    setBusy(true)
    try {
      await logoutAll()
      navigate('/masuk')
    } finally { setBusy(false) }
  }

  return <Need role={role} roles={['user', 'staff']}>
    <header className="workspace-head"><div className="account-title"><span className="initial" aria-hidden="true">{user?.name.slice(0, 1)}</span><div><h1>{user?.name}</h1><p>{role === 'staff' ? 'Petugas' : 'Pengguna'} Fasilkom-TI{user?.maskedWhatsapp ? ` · WA ${user.maskedWhatsapp}` : ''}</p></div></div><Link className="btn" to="/lapor/hilang"><Plus size={16}/>Lapor kehilangan</Link></header>

    {user?.needsProfileCompletion && (
      <section className="box" style={{ marginBottom: 16 }}>
        <h2>Lengkapi identitas &amp; nomor WhatsApp</h2>
        <p className="note">Akun lama Anda belum memiliki nomor identitas atau WhatsApp lengkap. Lengkapi data di bawah ini agar pemulihan akun dan notifikasi OTP dapat berjalan.</p>
        <form onSubmit={handleComplete}>
          <div className="field-pair">
            {!user.identityNumber && (
              <>
                <label>Jenis identitas
                  <select name="identityType" defaultValue="NIM" required>
                    {identityTypes.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </label>
                <label>Nomor identitas<input name="identityNumber" maxLength={32} required/></label>
              </>
            )}
            {!user.maskedWhatsapp && (
              <label>Nomor WhatsApp<input name="whatsapp" inputMode="tel" placeholder="08xx / 628xx / +628xx" required/></label>
            )}
          </div>
          <button className="btn sm" style={{ marginTop: 10 }} disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan profil'}</button>
        </form>
      </section>
    )}

    <div className="section-tabs" role="group" aria-label="Aktivitas saya">
      {[['Laporan', mine.length], ['Klaim', claims.length], ['Riwayat', activity.length], ['Keamanan', null]].map(([label, count]) => (
        <button key={label} aria-pressed={tab === label} onClick={() => setTab(label)}>
          {label}{count !== null && <span>{count}</span>}
        </button>
      ))}
    </div>

    {tab === 'Laporan' && (mine.length ? <div className="grid">{mine.map(item => <article key={item.id}><ItemCard item={item}/><ReportActions item={item} act={act}/></article>)}</div> : <p className="box">Laporan yang kamu kirim akan muncul di sini.</p>)}
    {tab === 'Klaim' && <section className="box"><h2>Klaim saya</h2>{claims.length ? claims.map(i => {
      const mineClaim = i.claims.find(c => c.mine)
      return <Link className="record-link" key={i.id} to={'/barang/' + i.id}>
        <Thumb item={i}/>
        <b>{i.name}</b>
        {mineClaim?.attachment && <img className="claim-thumb-sm" src={mineClaim.attachment} alt="Foto bukti klaim"/>}
        <span>{mineClaim?.state}</span><ArrowUpRight size={16}/>
      </Link>
    }) : <p>Belum ada klaim yang diajukan.</p>}</section>}
    {tab === 'Riwayat' && <section className="box"><h2>Riwayat laporan</h2>{activity.length ? <ul className="log">{activity.map(({ item, text, index }) => <li key={item.id + '-' + index}><Link to={'/barang/' + item.id}>{item.name}</Link><br/>{text}</li>)}</ul> : <p>Belum ada aktivitas.</p>}</section>}
    {tab === 'Keamanan' && (
      <div className="two">
        <section className="box">
          <h2><ShieldCheck size={18}/> Identitas &amp; WhatsApp</h2>
          <p className="meta">Identitas: <b>{user?.identityNumber ? `${user.identityType || 'NIM'} ${user.identityNumber}` : 'Belum diisi'}</b></p>
          <p className="meta">WhatsApp Anda (tersamar): <b>{user?.maskedWhatsapp || 'Belum terdaftar'}</b></p>
          <p className="note">Mengganti nomor WhatsApp memerlukan OTP di nomor baru dan persetujuan ulang admin. Semua sesi aktif akan dicabut setelah verifikasi.</p>
          {waStep === 'verify' ? (
            <form onSubmit={handleWaVerify}>
              <p className="note">{waMsg}</p>
              <label>Kode OTP 6 digit di nomor baru
                <input value={waCode} onChange={e => setWaCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required/>
              </label>
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn sm" disabled={busy || waCode.length !== 6}>Verifikasi &amp; Ajukan Persetujuan Ulang</button>
                <button type="button" className="btn alt sm" onClick={() => setWaStep('idle')}>Batal</button>
              </div>
            </form>
          ) : (
            <form className="compact-action" onSubmit={handleWaRequest}>
              <input name="newWhatsapp" inputMode="tel" placeholder="Nomor WA baru (08xx / +628xx)" required/>
              <button className="btn alt sm" disabled={busy}>Kirim OTP ke nomor baru</button>
            </form>
          )}
        </section>
        <section className="box">
          <h2><LogOut size={18}/> Sesi perangkat</h2>
          <p className="meta">Sesi login otomatis kedaluwarsa setelah 24 jam. Anda dapat mencabut semua sesi aktif di perangkat lain kapan saja.</p>
          <button type="button" className="btn alt" disabled={busy} onClick={handleLogoutAll}>Keluar dari semua perangkat</button>
        </section>
        {notificationPrefs.length > 0 && (
          <section className="box" style={{ gridColumn: '1 / -1' }}>
            <h2>Preferensi notifikasi WhatsApp &amp; In-App</h2>
            <p className="meta">Notifikasi OTP dan keamanan akun bersifat wajib dan tidak dapat dinonaktifkan. Pengiriman WA dibatasi maksimal 10 pesan utilitas per jam.</p>
            <div className="reg-list">
              {notificationPrefs.map(pref => (
                <div className="reg-head" key={pref.eventType} style={{ padding: '6px 0', borderBottom: '1px solid var(--line, #2a3a35)' }}>
                  <div>
                    <b>{pref.label}</b>{' '}
                    {pref.mandatory && <span className="tag">Wajib</span>}
                  </div>
                  <div className="row">
                    <label className="consent-check">
                      <input
                        type="checkbox"
                        checked={pref.waEnabled}
                        disabled={pref.mandatory || busy}
                        onChange={e => updateNotificationPreferences([{ eventType: pref.eventType, waEnabled: e.target.checked, inAppEnabled: pref.inAppEnabled }])}
                      /> WA
                    </label>
                    <label className="consent-check">
                      <input
                        type="checkbox"
                        checked={pref.inAppEnabled}
                        disabled={pref.mandatory || busy}
                        onChange={e => updateNotificationPreferences([{ eventType: pref.eventType, waEnabled: pref.waEnabled, inAppEnabled: e.target.checked }])}
                      /> In-App
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    )}
  </Need>
}

export function Notifications({ role, items, notices = [], unreadNotices = 0, matches = [], markNotificationsRead }) {
  const reports = new Map(items.map(i => [i.id, i]))
  const chronological = [...notices].reverse()
  return <Need role={role} roles={['user', 'staff', 'admin']}>
    <header className="workspace-head">
      <div>
        <h1>Notifikasi</h1>
        <p className="meta">{unreadNotices} belum dibaca · Mencakup kabar laporan dan peristiwa akun.</p>
      </div>
      {unreadNotices > 0 && <button className="btn alt sm" onClick={markNotificationsRead}>Tandai semua dibaca</button>}
    </header>
    <div className="two">
      <section className="box"><h2>Kabar akun &amp; laporan</h2>{chronological.length ? <ul className="log">{chronological.map((n, k) => {
        const item = n.item ? reports.get(n.item) : null
        const targetPath = n.internalPath || (item ? `/barang/${item.id}` : '/notifikasi')
        return <li key={k} className="notice-entry">
          {item ? <Thumb item={item}/> : <span className="tag">Akun</span>}
          <div>
            <Link to={targetPath}>{item ? `${item.name} — ` : ''}{n.text}</Link>
            {!n.read && <span className="nav-badge chat-badge" style={{ marginLeft: 6 }}>Baru</span>}
            <small className="meta">{n.time}</small>
          </div>
        </li>
      })}</ul> : <p>Belum ada pemberitahuan baru.</p>}</section>
    <section className="box"><h2>Barang yang mungkin cocok</h2>{matches.length ? matches.map(({ lost, found, score, reasons }) => {
      const foundItem = reports.get(found)
      return <article key={lost + '-' + found} className="record-link">
        <Thumb item={foundItem}/>
        <div><Link to={'/barang/' + found}><b>{foundItem?.name}</b></Link><br/>
          <small>Terkait {reports.get(lost)?.name}. Kecocokan pada {reasons.join(', ')}.</small></div>
        <span className="tag">{score}% cocok</span>
      </article>
    }) : <p>Belum ada temuan yang cocok dengan laporanmu.</p>}</section>
  </div></Need>
}
