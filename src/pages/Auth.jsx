// Halaman autentikasi: Masuk, Daftar, Pemulihan kata sandi, Atur ulang sandi, & Sengketa identitas
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, Eye, EyeOff, KeyRound, ShieldAlert, ShieldCheck, TicketCheck } from 'lucide-react'
import { Artwork } from '../assets/Artwork'
import PhotoInput from '../components/PhotoInput'

function AccessPage({ login, forgotPassword, resetPassword, reportIdentityDispute, catalog, register = false }) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const rawNext = params.get('next') || ''
  const nextPath = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : ''
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [userType, setUserType] = useState('mahasiswa')
  const [proofAttachment, setProofAttachment] = useState()
  const [step, setStep] = useState('form') // login: 'form'|'forgot'|'reset'|'dispute'|'done' ; register: 'form'|'registered'
  const [statusMessage, setStatusMessage] = useState('')
  const [registeredInfo, setRegisteredInfo] = useState(null)
  const [localError, setLocalError] = useState('')

  const userTypes = catalog?.userTypes || [
    { id: 'mahasiswa', label: 'Mahasiswa', defaultIdentity: 'NIM', role: 'user' },
    { id: 'dosen', label: 'Dosen', defaultIdentity: 'NIP', role: 'user' },
    { id: 'tendik', label: 'Tenaga Kependidikan', defaultIdentity: 'NIP', role: 'user' },
    { id: 'petugas', label: 'Petugas Layanan Fakultas', defaultIdentity: 'ID_PETUGAS', role: 'staff' },
  ]
  const studyPrograms = catalog?.studyPrograms || [
    'S1 Ilmu Komputer',
    'S1 Teknologi Informasi',
    'S2 Teknik Informatika',
    'S2 Sains Data dan Kecerdasan Buatan',
    'S3 Ilmu Komputer',
  ]
  const identityTypes = catalog?.identityTypes || [
    { id: 'NIM', label: 'NIM (Mahasiswa)' },
    { id: 'NIP', label: 'NIP (Dosen / Tendik)' },
    { id: 'NIDN', label: 'NIDN (Dosen)' },
    { id: 'ID_PETUGAS', label: 'ID Petugas Kampus' },
  ]

  const activeUserType = userTypes.find(t => t.id === userType) || userTypes[0]

// Menangani pengiriman form login atau pendaftaran akun baru
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setLocalError('')
    const formData = new FormData(event.currentTarget)
    const fields = Object.fromEntries(formData)
    if (register) {
      if (fields.password !== fields.passwordConfirm) {
        setLocalError('Konfirmasi kata sandi tidak cocok.')
        return
      }
      fields.userType = userType
      fields.requestedRole = activeUserType.role
      fields.privacyConsent = formData.get('privacyConsent') === 'on'
      fields.termsConsent = formData.get('termsConsent') === 'on'
      if (proofAttachment) fields.proofAttachment = proofAttachment
    }
    setBusy(true)
    try {
      const result = await login(register ? 'register' : 'login', fields)
      if (!result) return
      const u = result.user || result
      if (register) {
        setRegisteredInfo({
          name: fields.name || u?.name || '',
          hasSession: Boolean(u?.role),
          message: result.message || 'Pendaftaran berhasil dikirim dan sedang menunggu verifikasi Admin FASILKOM-TI.',
        })
        setStep('registered')
        return
      }
      if (u?.status && u.status !== 'ACTIVE') {
        navigate('/profil')
        return
      }
      if (u?.role) {
        if (u.needsProfileCompletion) {
          navigate('/profil')
          return
        }
        const fallback = ({ admin: '/admin', staff: '/petugas' })[u.role] || '/'
        const canUseNext = nextPath && (u.role !== 'admin' || !nextPath.startsWith('/lapor'))
        navigate(canUseNext ? nextPath : fallback)
      }
    } finally { setBusy(false) }
  }

// Mengirim permintaan pemulihan kata sandi ke antrean verifikasi Admin
  async function handleForgot(event) {
    event.preventDefault()
    if (busy) return
    const fd = new FormData(event.currentTarget)
    setBusy(true)
    try {
      const res = await forgotPassword({ login: fd.get('login'), note: fd.get('note') })
      if (res) {
        setStatusMessage(res.message)
        setStep('done')
      }
    } finally { setBusy(false) }
  }

// Mengatur ulang kata sandi menggunakan kode sekali pakai dari Admin
  async function handleReset(event) {
    event.preventDefault()
    if (busy) return
    setLocalError('')
    const fd = new FormData(event.currentTarget)
    const newPassword = String(fd.get('newPassword') || '')
    const confirmPassword = String(fd.get('confirmPassword') || '')
    if (newPassword !== confirmPassword) {
      setLocalError('Konfirmasi kata sandi baru tidak cocok.')
      return
    }
    setBusy(true)
    try {
      const res = await resetPassword({ token: fd.get('token'), newPassword })
      if (res) {
        setStatusMessage(res.message)
        setStep('done')
      }
    } finally { setBusy(false) }
  }

// Melaporkan penyalahgunaan identitas kampus ke antrean pengaduan Admin
  async function handleDispute(event) {
    event.preventDefault()
    if (busy) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    try {
      const res = await reportIdentityDispute(fields)
      if (res) {
        setStatusMessage(res.message)
        setStep('done')
      }
    } finally { setBusy(false) }
  }

  const registerSteps = [
    { num: 1, title: 'Lengkapi data identitas', desc: 'Identitas institusional & kontak' },
    { num: 2, title: 'Verifikasi oleh Admin', desc: 'Pemeriksaan identitas & aktivasi akun' },
  ]

  return (
    <section className={`access-shell${register ? ' is-register' : ''}`}>
      <aside className="access-art">
        <div className="access-art-inner">
          <div className="access-brand">
            <span>FindBack</span>
            <p>Fakultas Ilmu Komputer dan Teknologi Informasi</p>
          </div>
          {register && (
            <ol className="access-steps" aria-label="Tahap pendaftaran">
              {registerSteps.map((s, idx) => {
                const stateClass = step === 'registered'
                  ? (idx === 0 ? 'done' : 'active')
                  : (idx === 0 ? 'active' : 'upcoming')
                return (
                  <li key={s.num} className={`access-step is-${stateClass}`}>
                    <span className="step-dot">{s.num}</span>
                    <div>
                      <strong>{s.title}</strong>
                      <small>{s.desc}</small>
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
          <div className="access-illustration">
            <Artwork kind="kampus" label="Ilustrasi kampus" />
          </div>
        </div>
      </aside>

      {!register && step === 'forgot' ? (
        <form className="access-form" onSubmit={handleForgot}>
          <h1>Pemulihan kata sandi</h1>
          <p>Permintaan pemulihan diperiksa oleh Admin fakultas tanpa OTP WhatsApp. Admin akan memverifikasi identitas Anda sebelum menerbitkan kode reset sekali pakai.</p>
          <label>Email atau nomor identitas<input name="login" required /></label>
          <label>Keterangan pendukung (opsional)<textarea name="note" rows={2} maxLength={400} placeholder="Contoh: Lupa sandi setelah ganti perangkat" /></label>
          <button className="btn primary-access" disabled={busy}>{busy ? 'Mengirim…' : 'Ajukan pemulihan ke Admin'} <ArrowRight size={17} /></button>
          <div className="access-help">
            <div className="access-help-row">
              <button type="button" className="link-chip" onClick={() => setStep('reset')}>
                <TicketCheck size={14} aria-hidden="true" /> Sudah menerima kode reset dari Admin?
              </button>
              <button type="button" className="link-chip" onClick={() => setStep('form')}>
                <ArrowLeft size={14} aria-hidden="true" /> Kembali ke Masuk
              </button>
            </div>
          </div>
        </form>
      ) : !register && step === 'reset' ? (
        <form className="access-form" onSubmit={handleReset}>
          <h1>Atur ulang kata sandi</h1>
          <p>Masukkan kode pemulihan sekali pakai yang diberikan Admin setelah verifikasi identitas.</p>
          {localError && <p className="notice-error" role="alert">{localError}</p>}
          <label>Kode pemulihan dari Admin<input name="token" placeholder="Contoh: FB-XXXXXXXXXXXX" required /></label>
          <label>Kata sandi baru (min. 8 karakter)<input name="newPassword" type="password" minLength={8} required /></label>
          <label>Konfirmasi kata sandi baru<input name="confirmPassword" type="password" minLength={8} required /></label>
          <button className="btn primary-access" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan kata sandi baru'} <ArrowRight size={17} /></button>
          <button type="button" className="btn alt" onClick={() => setStep('form')}>Batal</button>
        </form>
      ) : !register && step === 'dispute' ? (
        <form className="access-form" onSubmit={handleDispute}>
          <h1>Laporkan penyalahgunaan identitas</h1>
          <p>Jika NIM/NIP/NIDN atau ID petugas atas nama Anda sudah dipakai akun lain, laporkan ke Admin untuk pemeriksaan.</p>
          <label>Nama lengkap Anda<input name="reporterName" maxLength={80} required /></label>
          <div className="field-pair">
            <label>Jenis identitas
              <select name="identityType" defaultValue="NIM" required>
                {identityTypes.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </label>
            <label>Nomor identitas<input name="identityNumber" maxLength={32} required /></label>
          </div>
          <label>Nomor telepon aktif Anda<input name="contactWhatsapp" inputMode="tel" placeholder="08xx / +628xx" required /></label>
          <label>Kronologi / keterangan<textarea name="description" rows={3} maxLength={1000} required /></label>
          <button className="btn primary-access" disabled={busy}>{busy ? 'Mengirim…' : 'Kirim ke antrean Admin'} <ArrowRight size={17} /></button>
          <button type="button" className="btn alt" onClick={() => setStep('form')}>Kembali ke Masuk</button>
        </form>
      ) : !register && step === 'done' ? (
        <div className="access-form">
          <h1><CheckCircle2 size={24} /> Permintaan tercatat</h1>
          <p>{statusMessage}</p>
          <div className="access-actions">
            <button type="button" className="btn primary-access" onClick={() => setStep('form')}>Kembali ke Masuk <ArrowRight size={17} /></button>
            <button type="button" className="btn alt" onClick={() => setStep('reset')}>Masukkan kode reset</button>
          </div>
        </div>
      ) : register && step === 'registered' ? (
        <div className="access-form access-registered">
          <div className="reg-success-head">
            <span className="reg-success-icon" aria-hidden="true">
              <CheckCircle2 size={28} />
            </span>
            <div>
              <span className="reg-status-pill"><Clock size={13} /> Menunggu verifikasi Admin</span>
              <h1>Pendaftaran berhasil dikirim</h1>
            </div>
          </div>

          <p className="reg-lead">
            {registeredInfo?.name ? <>Halo <strong>{registeredInfo.name}</strong>, </> : null}
            {registeredInfo?.message || 'Data pendaftaran Anda telah masuk ke antrean pemeriksaan Admin FASILKOM-TI. Silakan tunggu hingga identitas Anda diverifikasi dan akun diaktifkan.'}
          </p>

          <ol className="reg-progress-list" aria-label="Tahapan aktivasi akun">
            <li className="reg-progress-item is-done">
              <span className="reg-progress-dot"><CheckCircle2 size={15} /></span>
              <div>
                <strong>Pendaftaran berhasil</strong>
                <small>Data identitas institusional &amp; kontak Anda telah tercatat.</small>
              </div>
            </li>
            <li className="reg-progress-item is-current">
              <span className="reg-progress-dot"><Clock size={15} /></span>
              <div>
                <strong>Pemeriksaan identitas oleh Admin</strong>
                <small>Admin FASILKOM-TI sedang meninjau kelengkapan dan keabsahan data Anda.</small>
              </div>
            </li>
            <li className="reg-progress-item is-upcoming">
              <span className="reg-progress-dot"><ShieldCheck size={15} /></span>
              <div>
                <strong>Aktivasi akun penuh</strong>
                <small>Setelah disetujui, Anda dapat membuat laporan, mengajukan klaim, dan menggunakan chat.</small>
              </div>
            </li>
          </ol>

          <div className="reg-info-box">
            <strong>Informasi akses sementara</strong>
            <p>
              Selama menunggu persetujuan Admin, Anda tetap dapat masuk untuk memantau status pendaftaran dan melihat daftar barang publik, namun belum dapat melakukan transaksi pelaporan atau klaim.
            </p>
          </div>

          <div className="access-actions">
            {registeredInfo?.hasSession ? (
              <Link className="btn primary-access" to="/profil">Lihat status pendaftaran <ArrowRight size={17} /></Link>
            ) : (
              <Link className="btn primary-access" to="/masuk" onClick={() => window.alert('Cek Email Usu')}>Masuk untuk pantau status <ArrowRight size={17} /></Link>
            )}
            <Link className="btn alt" to="/">Kembali ke Beranda</Link>
          </div>
        </div>
      ) : (
        <form className="access-form" onSubmit={submit}>
          <h1>{register ? 'Daftar akun FindBack' : 'Masuk ke FindBack'}</h1>
          <p>
            {register
              ? 'Lengkapi identitas institusional FASILKOM-TI. Pendaftaran diverifikasi oleh Admin dan seluruh pemberitahuan dikirim melalui website.'
              : 'Masuk menggunakan email, nomor identitas institusional, atau nomor telepon terdaftar.'}
          </p>
          {localError && <p className="notice-error" role="alert">{localError}</p>}

          {register ? (
            <>
              <label>Nama lengkap resmi<input name="name" autoComplete="name" maxLength={80} required /></label>

              <div className="field-pair">
                <label>Jenis pengguna
                  <select value={userType} onChange={e => setUserType(e.target.value)} required>
                    {userTypes.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </label>
                {userType === 'mahasiswa' && (
                  <label>Program studi
                    <select name="studyProgram" defaultValue={studyPrograms[0]} required>
                      {studyPrograms.map(p => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </label>
                )}
                {userType === 'petugas' && (
                  <label>Unit layanan yang diajukan
                    <input name="requestedServiceUnit" placeholder="Contoh: Pos Satpam Fasilkom-TI" maxLength={80} required />
                  </label>
                )}
              </div>

              <div className="field-pair">
                <label>Jenis identitas
                  <select name="identityType" key={activeUserType.defaultIdentity} defaultValue={activeUserType.defaultIdentity} required>
                    {identityTypes.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </label>
                <label>Nomor identitas institusional
                  <input name="identityNumber" maxLength={32} placeholder={userType === 'mahasiswa' ? 'Contoh: 241401001' : 'Masukkan nomor identitas'} required />
                </label>
              </div>

              <div className="field-pair">
                <label>Email<input name="email" type="email" autoComplete="email" placeholder="nama@usu.ac.id" required /></label>
                <label>Nomor telepon / WhatsApp<input name="whatsapp" inputMode="tel" placeholder="08xx / +628xx" required /></label>
              </div>
            </>
          ) : (
            <label>Email, nomor identitas, atau nomor telepon<input name="login" autoComplete="username" autoCapitalize="none" required /></label>
          )}

          {register ? (
            <>
              <div className="field-pair">
                <div>
                  <label htmlFor="password">Kata sandi</label>
                  <div className="password-field">
                    <input id="password" name="password" type={visible ? 'text' : 'password'} minLength={8} autoComplete="new-password" required />
                    <button type="button" aria-label={visible ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button>
                  </div>
                </div>
                <label>Konfirmasi kata sandi<input name="passwordConfirm" type={visible ? 'text' : 'password'} minLength={8} autoComplete="new-password" required /></label>
              </div>
              <small>Gunakan minimal 8 karakter.</small>
              <PhotoInput label="Bukti identitas kampus (opsional, privat — hanya untuk pemeriksaan Admin)" preview={proofAttachment} onChange={setProofAttachment} />
              <fieldset className="consent-group">
                <legend>Persetujuan wajib</legend>
                <label className="consent-check"><input type="checkbox" name="privacyConsent" required /> Saya menyetujui kebijakan privasi dan pemrosesan data identitas untuk verifikasi akun FindBack.</label>
                <label className="consent-check"><input type="checkbox" name="termsConsent" required /> Saya menyetujui ketentuan penggunaan dan menyatakan seluruh data yang diisi benar.</label>
              </fieldset>
            </>
          ) : (
            <>
              <label htmlFor="password">Kata sandi</label>
              <div className="password-field">
                <input id="password" name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" required />
                <button type="button" aria-label={visible ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button>
              </div>
            </>
          )}

          <button className="btn primary-access" disabled={busy}>
            {busy ? 'Memproses…' : register ? 'Kirim Pendaftaran' : 'Masuk'} <ArrowRight size={17} />
          </button>

          {!register && (
            <div className="access-help">
              <div className="access-help-row">
                <button type="button" className="link-chip" onClick={() => setStep('forgot')}>
                  <KeyRound size={14} aria-hidden="true" /> Lupa kata sandi?
                </button>
                <button type="button" className="link-chip" onClick={() => setStep('reset')}>
                  <TicketCheck size={14} aria-hidden="true" /> Punya kode reset Admin?
                </button>
              </div>
              <button type="button" className="link-subtle" onClick={() => setStep('dispute')}>
                <ShieldAlert size={14} aria-hidden="true" /> Identitas saya dipakai orang lain
              </button>
            </div>
          )}

          <div className="access-switch-box">
            <span>{register ? 'Sudah punya akun FindBack?' : 'Belum punya akun FindBack?'}</span>
            <Link
              className="access-switch-cta"
              to={(register ? '/masuk' : '/daftar') + (nextPath ? '?next=' + encodeURIComponent(nextPath) : '')}
            >
              {register ? 'Masuk ke akun' : 'Daftar akun'} <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </form>
      )}
    </section>
  )
}

export function Login(props) { return <AccessPage {...props} /> }
export function Register(props) { return <AccessPage {...props} register /> }
