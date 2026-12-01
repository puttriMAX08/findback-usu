import { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { Need } from '../components/Layout'
import { CATS } from '../data/mock'

export default function Report({ role, addItem }) {
  const found = useParams().type === 'temuan'
  const [f, setF] = useState({ name: '', cat: CATS[0], color: '', loc: '', date: '', desc: '', secret: '', titip: false, to: 'Satpam' })
  const [done, setDone] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const submit = (e) => {
    e.preventDefault()
    const titip = role === 'staff' || f.titip
    const item = {
      ...f, id: Date.now(), type: found ? 'temuan' : 'hilang', owner: found ? '' : 'saya',
      holder: found ? (titip ? 'petugas' : 'penemu') : '', keeper: titip ? f.to : '', code: titip ? 'FB-' + Math.floor(1000 + Math.random() * 9000) : '',
      status: !found ? 'Dicari' : role === 'staff' ? 'Dititipkan ke petugas' : titip ? 'Menunggu diserahkan' : 'Disimpan penemu',
      log: [new Date().toLocaleDateString('id-ID') + ' - Laporan dibuat'],
    }
    delete item.titip; delete item.secret; delete item.to // ciri khusus rahasia nanti dikirim terpisah ke backend
    addItem(item); setDone(item)
  }
  if (done) return (
    <div className="box narrow">
      <h1>Laporan terkirim</h1>
      {done.code && <><p>Tunjukkan kode ini ke petugas saat menyerahkan barang:</p><div className="code">{done.code}</div></>}
      <Link className="btn" style={{ marginTop: 16 }} to={`/barang/${done.id}`}>Lihat laporan</Link>
    </div>
  )
  return (
    <Need role={role} roles={['user', 'staff']}>
      <form className="box narrow" onSubmit={submit}>
        <h1>{role === 'staff' ? 'Catat barang titipan' : found ? 'Lapor barang temuan' : 'Lapor barang hilang'}</h1>
        <label>Nama barang</label><input required value={f.name} onChange={set('name')} />
        <label>Kategori</label><select value={f.cat} onChange={set('cat')}>{CATS.map((c) => <option key={c}>{c}</option>)}</select>
        <label>Warna</label><input required value={f.color} onChange={set('color')} />
        <label>{found ? 'Lokasi ditemukan' : 'Lokasi terakhir'}</label><input required value={f.loc} onChange={set('loc')} />
        <label>{found ? 'Tanggal ditemukan' : 'Perkiraan waktu hilang'}</label><input required type="date" value={f.date} onChange={set('date')} />
        <label>Deskripsi umum (tampil ke publik)</label><textarea rows="2" value={f.desc} onChange={set('desc')} />
        <label>Ciri khusus (rahasia, hanya untuk verifikasi)</label><textarea rows="2" value={f.secret} onChange={set('secret')} />
        <label>Foto (opsional, pastikan aman dipublikasikan)</label><input type="file" accept="image/*" />
        {found && role !== 'staff' && <label className="inline"><input type="checkbox" checked={f.titip} onChange={set('titip')} />Titipkan ke petugas kampus</label>}
        {found && (role === 'staff' || f.titip) && <select value={f.to} onChange={set('to')}><option>Satpam</option><option>Petugas Kebersihan</option></select>}
        <button className="btn" style={{ marginTop: 16 }}>Kirim laporan</button>
      </form>
    </Need>
  )
}