import { useNavigate, Link } from 'react-router-dom'

export function Login({ setRole }) {
  const nav = useNavigate()
  const go = (r, to) => { setRole(r); nav(to) }
  return (
    <form className="box narrow" onSubmit={(e) => { e.preventDefault(); go('user', '/') }}>
      <h1>Masuk</h1>
      <label>NIM / Email</label><input required placeholder="251401xxx" />
      <label>Kata sandi</label><input required type="password" />
      <div className="row" style={{ marginTop: 16 }}><button className="btn">Masuk</button><Link to="/daftar">Belum punya akun?</Link></div>
      <p className="note" style={{ marginTop: 16 }}>Mode demo, pilih peran:</p>
      <div className="row">
        <button type="button" className="btn alt sm" onClick={() => go('user', '/')}>Mahasiswa</button>
        <button type="button" className="btn alt sm" onClick={() => go('staff', '/petugas')}>Petugas</button>
        <button type="button" className="btn alt sm" onClick={() => go('admin', '/admin')}>Admin</button>
      </div>
    </form>
  )
}

export function Register({ setRole }) {
  const nav = useNavigate()
  return (
    <form className="box narrow" onSubmit={(e) => { e.preventDefault(); setRole('user'); nav('/') }}>
      <h1>Daftar</h1>
      <label>Nama lengkap</label><input required />
      <label>NIM</label><input required />
      <label>Email</label><input required type="email" />
      <label>Kata sandi</label><input required type="password" />
      <button className="btn" style={{ marginTop: 16 }}>Buat akun</button>
      <p className="note" style={{ marginTop: 16 }}>Akun petugas dibuat atau disetujui oleh admin.</p>
    </form>
  )
}