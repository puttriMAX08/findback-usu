import { Link,useNavigate } from 'react-router-dom'

const demoAccounts=[['ari','Ari · Penemu'],['nia','Nia · Mahasiswa'],['bima','Bima · Mahasiswa'],['satpam','Satpam Fasilkom-TI'],['kebersihan','Petugas Kebersihan'],['admin','Admin']]
export function Login({login}) {
  const nav=useNavigate()
  async function go(mode,data){
    const u=await login(mode,data)
    if(u)nav(u.role==='staff'?'/petugas':u.role==='admin'?'/admin':'/')
  }
  return <form className="box narrow" onSubmit={e=>{e.preventDefault();go('login',Object.fromEntries(new FormData(e.currentTarget)))}}>
    <small className="eyebrow accent">Fasilkom-TI Universitas Sumatera Utara</small><h1>Masuk</h1>
    <label>NIM / email<input name="login" required/></label><label>Kata sandi<input name="password" type="password" required/></label>
    <div className="row"><button className="btn">Masuk</button><Link to="/daftar">Daftar akun percobaan</Link></div>
    <p className="note">Untuk simulasi, pilih identitas dummy. Gunakan tab terpisah untuk mencoba dua pihak secara bersamaan.</p>
    <div className="row">{demoAccounts.map(([id,name])=><button type="button" className="btn alt sm" key={id} onClick={()=>go('demo',{id})}>{name}</button>)}</div>
  </form>
}
export function Register({login}) {
  const nav=useNavigate()
  return <form className="box narrow" onSubmit={async e=>{e.preventDefault();if(await login('register',Object.fromEntries(new FormData(e.currentTarget))))nav('/')}}>
    <small className="eyebrow accent">Akun mahasiswa Fasilkom-TI (dummy)</small><h1>Daftar</h1><p className="note">Gunakan identitas dan kata sandi percobaan. Akun dihapus saat server dimulai ulang.</p>
    <label>Nama lengkap<input name="name" required/></label><label>NIM<input name="nim" pattern="[0-9]+" required/></label>
    <label>Email<input name="email" type="email" required/></label><label>Kata sandi (minimal 8 karakter)<input name="password" type="password" minLength={8} required/></label>
    <button className="btn">Buat akun</button>
  </form>
}
