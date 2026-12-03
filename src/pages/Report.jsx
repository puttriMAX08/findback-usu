import { useState } from 'react'
import { useParams, useSearchParams, Link } from 'react-router-dom'
import { Need } from '../components/Layout'
import PhotoInput from '../components/PhotoInput'
import { CATS } from '../data/categories'
import { LOKASI_PRESET } from '../data/lokasi'

export default function Report({ role, create, staffOptions }) {
  const found = useParams().type === 'temuan'
  const [f, setF] = useState({ name: '', cat: CATS[0], color: '', loc: '', date: '', desc: '', secret: '', titip: false, to: 'satpam' })
  const [query]=useSearchParams()
  const [requestId]=useState(()=>crypto.randomUUID())
  const [photo,setPhoto]=useState()
  const [lokPilih,setLokPilih]=useState(LOKASI_PRESET[0]), [lokDetail,setLokDetail]=useState('')
  const [done, setDone] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const submit = async (e) => {
    e.preventDefault()
    const loc = lokPilih === 'lain' ? lokDetail : (lokDetail ? lokPilih + ' - ' + lokDetail : lokPilih)
    const result = await create({...f, loc, requestId, photo, linkedLost:found?query.get('hilang'):null, type: found ? 'temuan' : 'hilang'})
    if (result) setDone(result)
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
      <form className="box report-form" onSubmit={submit}>
        <h1>{role === 'staff' && found ? 'Catat barang temuan' : found ? 'Lapor barang temuan' : 'Lapor barang hilang'}</h1>
        {found && query.get('hilang') && <p className="note">Terhubung ke laporan kehilangan #{query.get('hilang')}.</p>}
        <fieldset><legend>Informasi barang</legend>
          <label>Nama barang<input required value={f.name} onChange={set('name')}/></label>
          <div className="field-pair"><label>Kategori<select value={f.cat} onChange={set('cat')}>{CATS.map(c=><option key={c}>{c}</option>)}</select></label>
          <label>Warna<input required value={f.color} onChange={set('color')}/></label></div>
          <label>Deskripsi publik<textarea rows="2" value={f.desc} onChange={set('desc')}/></label>
          <PhotoInput label="Foto barang (opsional)" onChange={setPhoto}/>
        </fieldset>
        <fieldset><legend>Tempat dan waktu</legend><div className="field-pair">
          <label>{found?'Lokasi ditemukan':'Lokasi terakhir'}<select value={lokPilih} onChange={e=>setLokPilih(e.target.value)}>{LOKASI_PRESET.map(l=><option key={l}>{l}</option>)}<option value="lain">Lokasi lain</option></select></label>
          <label>{found?'Tanggal ditemukan':'Perkiraan tanggal hilang'}<input required type="date" value={f.date} onChange={set('date')}/></label></div>
          <label>{lokPilih==='lain'?'Nama lokasi':'Detail lokasi (opsional)'}<input required={lokPilih==='lain'} placeholder="Misalnya, meja dekat pintu lab" value={lokDetail} onChange={e=>setLokDetail(e.target.value)}/></label>
        </fieldset>
        <fieldset><legend>Verifikasi kepemilikan</legend><label>Ciri khusus barang<textarea required={found} rows="2" value={f.secret} onChange={set('secret')}/></label>
          <small>Ciri ini hanya digunakan saat memeriksa klaim.</small>
          {found && role!=='staff' && <label className="inline"><input type="checkbox" checked={f.titip} onChange={set('titip')}/>Titipkan kepada petugas fakultas</label>}
          {found && role!=='staff' && f.titip && <label>Petugas penerima<select value={f.to} onChange={set('to')}>{staffOptions.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
        </fieldset><div className="form-end"><Link to={role==='staff'?'/petugas':'/'}>Batal</Link><button className="btn">Kirim laporan</button></div>
      </form>
    </Need>
  )
}
