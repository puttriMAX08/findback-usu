import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { Artwork } from '../components/Artwork'

function AccessPage({ login, register = false }) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const rawNext = params.get('next') || ''
  const nextPath = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : ''
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    try {
      const user = await login(register ? 'register' : 'login', fields)
      if (user) {
        const fallback = ({admin:'/admin', staff:'/petugas'})[user.role] || '/'
        const canUseNext = nextPath && (user.role !== 'admin' || !nextPath.startsWith('/lapor'))
        navigate(canUseNext ? nextPath : fallback)
      }
    } finally { setBusy(false) }
  }
  return <section className="access-shell">
    <aside className="access-art"><div><span>FindBack</span><p>Fakultas Ilmu Komputer dan Teknologi Informasi</p></div><Artwork kind="kampus" label="Ilustrasi kampus"/></aside>
    <form className="access-form" onSubmit={submit}><h1>{register ? 'Daftar akun' : 'Masuk ke FindBack'}</h1>
      <p>{register ? 'Buat akun mahasiswa untuk melaporkan dan mengklaim barang.' : 'Gunakan NIM atau email yang terdaftar di FindBack.'}</p>
      {register ? <><label>Nama lengkap<input name="name" autoComplete="name" required/></label>
        <label>NIM<input name="nim" inputMode="numeric" pattern="[0-9]+" required/></label>
        <label>Email<input name="email" type="email" autoComplete="email" required/></label></> :
        <label>NIM atau email<input name="login" autoComplete="username" autoCapitalize="none" required/></label>}
      <label htmlFor="password">Kata sandi</label><div className="password-field"><input id="password" name="password" type={visible?'text':'password'} minLength={register?8:undefined} autoComplete={register?'new-password':'current-password'} required/>
      <button type="button" aria-label={visible?'Sembunyikan kata sandi':'Tampilkan kata sandi'} onClick={()=>setVisible(!visible)}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button></div>
      {register && <small>Gunakan minimal 8 karakter.</small>}
      <button className="btn primary-access" disabled={busy}>{busy?'Memproses…':register?'Buat akun':'Masuk'} <ArrowRight size={17}/></button>
      <p className="access-switch">{register?'Sudah punya akun?':'Belum punya akun?'} <Link to={(register?'/masuk':'/daftar') + (nextPath ? '?next=' + encodeURIComponent(nextPath) : '')}>{register?'Masuk':'Daftar sebagai mahasiswa'}</Link></p>
    </form>
  </section>
}
export function Login(props) { return <AccessPage {...props}/> }
export function Register(props) { return <AccessPage {...props} register/> }
