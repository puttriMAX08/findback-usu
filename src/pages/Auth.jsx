import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Eye, EyeOff, RefreshCw } from 'lucide-react'
import { Artwork } from '../assets/Artwork'
import PhotoInput from '../components/PhotoInput'

function AccessPage({ login, verifyOtp, resendOtp, forgotPassword, resetPassword, reportIdentityDispute, catalog, register = false }) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const rawNext = params.get('next') || ''
  const nextPath = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : ''
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [proofAttachment, setProofAttachment] = useState()
  const [step, setStep] = useState('form') // register: 'form'|'otp'|'pending_approval' ; login: 'form'|'forgot'|'reset'|'dispute'|'done'
  const [otpWhatsapp, setOtpWhatsapp] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [cooldown, setCooldown] = useState(0)
  const [statusMessage, setStatusMessage] = useState('')
  const [resetLogin, setResetLogin] = useState('')
  const [maskedTarget, setMaskedTarget] = useState('')

  const identityTypes = catalog?.identityTypes || [
    { id: 'NIM', label: 'NIM (Mahasiswa)' },
    { id: 'NIP', label: 'NIP (Dosen / Tendik)' },
    { id: 'NIDN', label: 'NIDN (Dosen)' },
    { id: 'ID_PETUGAS', label: 'ID Petugas Kampus' },
  ]
  const requestableRoles = catalog?.requestableRoles || [
    { id: 'user', label: 'Pengguna kampus (Mahasiswa / Dosen / Tendik)' },
    { id: 'staff', label: 'Petugas layanan (Satpam / Kebersihan)' },
  ]
  const proofEnabled = Boolean(catalog?.features?.registrationProof)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setInterval(() => setCooldown(prev => (prev > 0 ? prev - 1 : 0)), 1000)
    return () => clearInterval(timer)
  }, [cooldown])

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const formData = new FormData(event.currentTarget)
    const fields = Object.fromEntries(formData)
    if (register) {
      fields.privacyConsent = formData.get('privacyConsent') === 'on'
      fields.waOptIn = formData.get('waOptIn') === 'on'
      fields.honestyPledge = formData.get('honestyPledge') === 'on'
      if (proofEnabled && proofAttachment) fields.proofAttachment = proofAttachment
    }
    setBusy(true)
    try {
      const result = await login(register ? 'register' : 'login', fields)
      if (!result) return
      if (register && result.status === 'PENDING_OTP') {
        setOtpWhatsapp(result.whatsapp)
        setCooldown(result.cooldownSeconds || 60)
        setStep('otp')
        return
      }
      if (result.role) {
        if (result.needsProfileCompletion) {
          navigate('/profil')
          return
        }
        const fallback = ({ admin: '/admin', staff: '/petugas' })[result.role] || '/'
        const canUseNext = nextPath && (result.role !== 'admin' || !nextPath.startsWith('/lapor'))
        navigate(canUseNext ? nextPath : fallback)
      }
    } finally { setBusy(false) }
  }

  async function submitOtp(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const result = await verifyOtp({ whatsapp: otpWhatsapp, code: otpCode.trim(), purpose: 'registration' })
      if (result?.status === 'PENDING_APPROVAL') {
        setStatusMessage(result.message || 'OTP terverifikasi. Pendaftaran Anda sedang menunggu persetujuan admin.')
        setStep('pending_approval')
      }
    } finally { setBusy(false) }
  }

  async function handleResend() {
    if (busy || cooldown > 0) return
    setBusy(true)
    try {
      const result = await resendOtp({ whatsapp: otpWhatsapp, purpose: 'registration' })
      if (result?.status === 'PENDING_OTP') {
        setCooldown(result.cooldownSeconds || 60)
        setOtpCode('')
      }
    } finally { setBusy(false) }
  }

  async function handleForgot(event) {
    event.preventDefault()
    if (busy) return
    const loginVal = new FormData(event.currentTarget).get('login')
    setBusy(true)
    try {
      const res = await forgotPassword({ login: loginVal })
      if (res) {
        setResetLogin(String(loginVal))
        setMaskedTarget(res.maskedWhatsapp || '')
        setCooldown(res.cooldownSeconds || 60)
        setStep('reset')
      }
    } finally { setBusy(false) }
  }

  async function handleReset(event) {
    event.preventDefault()
    if (busy) return
    const fd = new FormData(event.currentTarget)
    setBusy(true)
    try {
      const res = await resetPassword({ login: resetLogin, code: otpCode.trim(), newPassword: fd.get('newPassword') })
      if (res) {
        setStatusMessage(res.message)
        setOtpCode('')
        setStep('done')
      }
    } finally { setBusy(false) }
  }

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
    { id: 'form', num: 1, title: 'Data identitas', desc: 'Identitas kampus, WA & peran' },
    { id: 'otp', num: 2, title: 'Verifikasi OTP WA', desc: 'Kode 6 digit berlaku 5 menit' },
    { id: 'pending_approval', num: 3, title: 'Persetujuan admin', desc: 'Aktif setelah ditinjau admin' },
  ]
  const currentStepIndex = registerSteps.findIndex(s => s.id === step)

  return <section className={`access-shell${register ? ' is-register' : ''}`}>
    <aside className="access-art">
      <div className="access-art-inner">
        <div className="access-brand">
          <span>FindBack</span>
          <p>Fakultas Ilmu Komputer dan Teknologi Informasi</p>
        </div>
        {register && (
          <ol className="access-steps" aria-label="Tahap pendaftaran">
            {registerSteps.map((s, idx) => {
              const state = idx < currentStepIndex ? 'done' : idx === currentStepIndex ? 'active' : 'upcoming'
              return (
                <li key={s.id} className={`access-step is-${state}`}>
                  <span className="step-dot">{idx < currentStepIndex ? '✓' : s.num}</span>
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
          <Artwork kind="kampus" label="Ilustrasi kampus"/>
        </div>
      </div>
    </aside>

    {register && step === 'otp' ? (
      <form className="access-form" onSubmit={submitOtp}>
        <h1>Verifikasi OTP WhatsApp</h1>
        <p>Masukkan kode OTP 6 digit yang dikirim ke WhatsApp <b>+{otpWhatsapp}</b>. Kode berlaku 5 menit (maksimal 5 kali percobaan).</p>
        <label>Kode OTP 6 digit
          <input value={otpCode} onChange={e => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="123456" required/>
        </label>
        <button className="btn primary-access" disabled={busy || otpCode.length !== 6}>{busy ? 'Memverifikasi…' : 'Verifikasi OTP'} <ArrowRight size={17}/></button>
        <div className="row">
          <button type="button" className="btn alt" disabled={busy || cooldown > 0} onClick={handleResend}>
            <RefreshCw size={15}/> {cooldown > 0 ? `Kirim ulang (${cooldown} dtk)` : 'Kirim ulang OTP'}
          </button>
          <button type="button" className="btn alt" disabled={busy} onClick={() => setStep('form')}>Ubah data</button>
        </div>
      </form>
    ) : register && step === 'pending_approval' ? (
      <div className="access-form">
        <h1><CheckCircle2 size={24}/> Menunggu persetujuan admin</h1>
        <p>{statusMessage}</p>
        <p className="note">Selama akun belum berstatus aktif (<code>ACTIVE</code>), Anda tetap dapat melihat daftar barang publik, namun belum dapat membuat laporan, klaim, atau chat.</p>
        <div className="row">
          <Link className="btn" to="/">Lihat daftar publik</Link>
          <Link className="btn alt" to="/masuk">Ke halaman Masuk</Link>
        </div>
      </div>
    ) : !register && step === 'forgot' ? (
      <form className="access-form" onSubmit={handleForgot}>
        <h1>Lupa kata sandi</h1>
        <p>Masukkan nomor identitas, email, atau nomor WhatsApp akun aktif Anda. Kode OTP 6 digit akan dikirim ke WhatsApp terdaftar.</p>
        <label>Identitas, WhatsApp, atau email<input name="login" required/></label>
        <button className="btn primary-access" disabled={busy}>{busy ? 'Mengirim…' : 'Kirim OTP pemulihan'} <ArrowRight size={17}/></button>
        <button type="button" className="btn alt" onClick={() => setStep('form')}>Kembali ke Masuk</button>
      </form>
    ) : !register && step === 'reset' ? (
      <form className="access-form" onSubmit={handleReset}>
        <h1>Atur ulang kata sandi</h1>
        <p>Masukkan kode OTP 6 digit yang dikirim ke WhatsApp <b>{maskedTarget}</b> dan kata sandi baru Anda.</p>
        <label>Kode OTP 6 digit<input value={otpCode} onChange={e => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required/></label>
        <label>Kata sandi baru (min. 8 karakter)<input name="newPassword" type="password" minLength={8} required/></label>
        <button className="btn primary-access" disabled={busy || otpCode.length !== 6}>{busy ? 'Menyimpan…' : 'Simpan sandi baru'} <ArrowRight size={17}/></button>
        <button type="button" className="btn alt" onClick={() => setStep('form')}>Batal</button>
      </form>
    ) : !register && step === 'dispute' ? (
      <form className="access-form" onSubmit={handleDispute}>
        <h1>Laporkan penyalahgunaan identitas</h1>
        <p>Jika NIM/NIP/NIDN atau ID petugas atas nama Anda sudah dipakai orang lain, kirim laporan ini agar segera ditinjau admin.</p>
        <label>Nama lengkap Anda<input name="reporterName" maxLength={80} required/></label>
        <div className="field-pair">
          <label>Jenis identitas
            <select name="identityType" defaultValue="NIM" required>
              {identityTypes.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          <label>Nomor identitas<input name="identityNumber" maxLength={32} required/></label>
        </div>
        <label>Nomor WhatsApp aktif Anda (untuk dihubungi admin)<input name="contactWhatsapp" inputMode="tel" placeholder="08xx / 628xx / +628xx" required/></label>
        <label>Kronologi / keterangan<textarea name="description" rows={3} maxLength={1000} placeholder="Jelaskan kronologi agar admin dapat memverifikasi." required/></label>
        <button className="btn primary-access" disabled={busy}>{busy ? 'Mengirim…' : 'Kirim ke antrean admin'} <ArrowRight size={17}/></button>
        <button type="button" className="btn alt" onClick={() => setStep('form')}>Kembali ke Masuk</button>
      </form>
    ) : !register && step === 'done' ? (
      <div className="access-form">
        <h1><CheckCircle2 size={24}/> Permintaan diproses</h1>
        <p>{statusMessage}</p>
        <button type="button" className="btn primary-access" onClick={() => setStep('form')}>Kembali ke Masuk <ArrowRight size={17}/></button>
      </div>
    ) : (
      <form className="access-form" onSubmit={submit}>
        <h1>{register ? 'Daftar akun' : 'Masuk ke FindBack'}</h1>
        <p>{register ? 'Lengkapi identitas kampus dan verifikasi WhatsApp. Akun aktif setelah disetujui admin.' : 'Gunakan nomor identitas (NIM/NIP/NIDN/ID petugas), nomor WhatsApp, atau email yang terdaftar.'}</p>

        {register ? <>
          <label>Nama lengkap<input name="name" autoComplete="name" maxLength={80} required/></label>
          <div className="field-pair">
            <label>Jenis identitas
              <select name="identityType" defaultValue="NIM" required>
                {identityTypes.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </label>
            <label>Nomor identitas<input name="identityNumber" maxLength={32} placeholder="Contoh: 241401001" required/></label>
          </div>
          <div className="field-pair">
            <label>Nomor WhatsApp<input name="whatsapp" inputMode="tel" placeholder="08xx / 628xx / +628xx" required/></label>
            <label>Email (opsional)<input name="email" type="email" autoComplete="email" placeholder="nama@usu.ac.id"/></label>
          </div>
          <label>Peran yang diminta
            <select name="requestedRole" defaultValue="user" required>
              {requestableRoles.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </label>
        </> : (
          <label>Identitas, WhatsApp, atau email<input name="login" autoComplete="username" autoCapitalize="none" required/></label>
        )}

        <label htmlFor="password">Kata sandi</label>
        <div className="password-field">
          <input id="password" name="password" type={visible ? 'text' : 'password'} minLength={register ? 8 : undefined} autoComplete={register ? 'new-password' : 'current-password'} required/>
          <button type="button" aria-label={visible ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
        </div>
        {register && <small>Gunakan minimal 8 karakter.</small>}

        {register && proofEnabled && (
          <PhotoInput label="Bukti status kampus (privat, opsional — dihapus setelah keputusan admin)" preview={proofAttachment} onChange={setProofAttachment}/>
        )}

        {register && (
          <fieldset className="consent-group">
            <legend>Persetujuan wajib</legend>
            <label className="consent-check"><input type="checkbox" name="privacyConsent" required/> Saya menyetujui kebijakan privasi dan pemrosesan data identitas untuk verifikasi akun FindBack.</label>
            <label className="consent-check"><input type="checkbox" name="waOptIn" required/> Saya menyetujui pengiriman kode OTP dan pemberitahuan akun melalui WhatsApp.</label>
            <label className="consent-check"><input type="checkbox" name="honestyPledge" required/> Saya menyatakan data yang diisi benar dan bertanggung jawab atas penggunaannya.</label>
          </fieldset>
        )}

        <button className="btn primary-access" disabled={busy}>{busy ? 'Memproses…' : register ? 'Kirim OTP WhatsApp' : 'Masuk'} <ArrowRight size={17}/></button>
        {!register && (
          <div className="access-links">
            <button type="button" className="link-btn" onClick={() => setStep('forgot')}>Lupa kata sandi?</button>
            <button type="button" className="link-btn" onClick={() => setStep('dispute')}>Akun atas nama saya dipakai orang lain</button>
          </div>
        )}
        <p className="access-switch">{register ? 'Sudah punya akun?' : 'Belum punya akun?'} <Link to={(register ? '/masuk' : '/daftar') + (nextPath ? '?next=' + encodeURIComponent(nextPath) : '')}>{register ? 'Masuk' : 'Daftar akun'}</Link></p>
      </form>
    )}
  </section>
}
export function Login(props) { return <AccessPage {...props}/> }
export function Register(props) { return <AccessPage {...props} register/> }
