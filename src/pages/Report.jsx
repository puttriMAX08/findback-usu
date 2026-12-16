// Halaman pembuatan dan pengeditan laporan barang hilang maupun barang temuan
import { useState } from 'react'
import { useParams, useSearchParams, useNavigate, Link } from 'react-router-dom'
import { Need } from '../components/Layout'
import PhotoInput from '../components/PhotoInput'
import DateInput from '../components/DateInput'

// Memisahkan teks lokasi tersimpan menjadi preset area + detail tambahan
function splitLocation(loc, locations) {
  if (!loc) return { preset: locations[0], detail: '' }
  const preset = locations.find(location => loc === location || loc.startsWith(location + ' - ')) || 'lain'
  return { preset, detail: preset === 'lain' ? loc : loc.slice(preset.length + 3) }
}

// Pembungkus otorisasi halaman Lapor/Edit (hanya User & Petugas aktif)
export default function Report({ role, items, ...props }) {
  const { id, type } = useParams()
  const item = id ? items.find(item => String(item.id) === id) : null

  return <Need role={role} roles={['user', 'staff']}>
    {id && !item?.editMode ? <div className="box narrow"><h1>Edit laporan</h1><p>Edit laporan tidak tersedia untuk akun atau tahap ini.</p><Link to={`/barang/${id}`}>Lihat detail barang</Link></div> :
      <ReportForm key={item?.editMode || type} item={item} items={items} type={item?.type || type} role={role} {...props}/>}
  </Need>
}

function ReportForm({ role, item, items = [], type, create, act, staffOptions, catalog }) {
  const { categories, locations, today, futureReportDateError } = catalog
  const found = type === 'temuan'
  const [original] = useState(item)
  const [query]=useSearchParams()
  const linkedLostId = found ? query.get('hilang') : null
  const linkedLostItem = !original && linkedLostId ? items.find(i => String(i.id) === linkedLostId && i.type === 'hilang') : null
  const source = original || linkedLostItem
  const fullEdit = !original || original.editMode === 'full'
  const [f, setF] = useState(() => ({
    name: source?.name ?? '', cat: source?.cat ?? categories[0], color: source?.color ?? '',
    date: original?.date ?? '', desc: original?.desc ?? '', secret: original?.editSecret ?? '',
  }))
  const navigate = useNavigate()
  const [requestId]=useState(()=>original ? null : crypto.randomUUID())
  const [photo,setPhoto]=useState(), [removePhoto,setRemovePhoto]=useState(false)
  const [titip,setTitip]=useState(false), [to,setTo]=useState(() => staffOptions[0]?.id || '')
  const initialLoc = splitLocation(source?.loc, locations)
  const [lokPilih,setLokPilih]=useState(initialLoc.preset)
  const [lokDetail,setLokDetail]=useState(initialLoc.detail)
  const [done, setDone] = useState(null)
  const [busy, setBusy] = useState(false)
  const detailPath = original ? `/barang/${original.id}` : role === 'staff' ? '/petugas' : '/'
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    const loc = lokPilih === 'lain' ? lokDetail : (lokDetail ? lokPilih + ' - ' + lokDetail : lokPilih)
    setBusy(true)
    try {
      if (original) {
        const fields = fullEdit ? {...f, loc} : {loc, desc: f.desc}
        const baseline = {...original, desc: original.desc ?? '', secret: original.editSecret ?? ''}
        const changes = Object.fromEntries(Object.entries(fields).filter(([key,value]) => value !== baseline[key]))
        if (fullEdit && (photo || removePhoto)) changes.photo = photo || null
        const saved = !Object.keys(changes).length || await act(original.id, 'edit-report', {
          ...changes, version: original.reportVersion,
        })
        if (saved) navigate(detailPath)
      } else {
        const result = await create({...f, loc, titip, to, requestId, photo, linkedLost:found?query.get('hilang'):null, type: found ? 'temuan' : 'hilang'})
        if (result) setDone(result)
      }
    } finally {
      setBusy(false)
    }
  }
  if (done) return (
    <div className="box narrow">
      <h1>Laporan terkirim</h1>
      {done.code ? (
        <><p>Tunjukkan kode ini ke petugas saat menyerahkan barang:</p><div className="code">{done.code}</div></>
      ) : (
        <p className="note">{found
          ? 'Laporan temuan sudah tayang. Pantau notifikasi atau detail barang bila pemilik mengajukan klaim.'
          : 'Laporan kehilangan sudah tayang. Cek halaman Notifikasi secara berkala untuk melihat kecocokan temuan.'}</p>
      )}
      <div className="row report-actions">
        <Link className="btn" to={`/barang/${done.id}`}>Lihat laporan</Link>
        <Link className="btn alt" to="/">Kembali ke daftar barang</Link>
      </div>
    </div>
  )
  return (
      <form className="box report-form" onSubmit={submit}>
        <h1>{original ? 'Edit laporan' : role === 'staff' && found ? 'Catat barang temuan' : found ? 'Lapor barang temuan' : 'Lapor barang hilang'}</h1>
        {original?.hiddenFromPublic && <p className="note"><strong>Pesan admin</strong> {original.hiddenReason}<br/>Setelah disimpan, perubahan akan dikirim ke admin untuk ditinjau. Laporan tetap tersembunyi sampai disetujui.</p>}
        {!fullEdit && <p className="note">Pada tahap ini, kamu dapat mengubah lokasi dan deskripsi publik.</p>}
        {linkedLostItem ? <p className="note">Terhubung ke laporan kehilangan <b>{linkedLostItem.name}</b> (#{linkedLostItem.id}). Detail barang dan lokasi awal sudah diisi otomatis—sesuaikan bila berbeda.</p>
          : (!original && linkedLostId && <p className="note">Terhubung ke laporan kehilangan #{linkedLostId}.</p>)}
        <fieldset><legend>Informasi barang</legend>
          <label>Nama barang<input required disabled={!fullEdit} value={f.name} onChange={set('name')}/></label>
          <div className="field-pair"><label>Kategori<select disabled={!fullEdit} value={f.cat} onChange={set('cat')}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
          <label>Warna<input required disabled={!fullEdit} value={f.color} onChange={set('color')}/></label></div>
          <label>Deskripsi publik<textarea rows="2" value={f.desc} onChange={set('desc')}/></label>
          {fullEdit && <PhotoInput label={original?.hasReportPhoto ? 'Ganti foto barang (opsional)' : 'Foto barang (opsional)'} preview={removePhoto ? '' : original?.photo} onChange={setPhoto}/>}
          {fullEdit && original?.hasReportPhoto && !photo && <label className="inline"><input type="checkbox" checked={removePhoto} onChange={e=>setRemovePhoto(e.target.checked)}/>Hapus foto barang saat menyimpan</label>}
        </fieldset>
        <fieldset><legend>Tempat dan waktu</legend><div className="field-pair">
          <label>{found?'Lokasi ditemukan':'Lokasi terakhir'}<select value={lokPilih} onChange={e=>setLokPilih(e.target.value)}>{locations.map(l=><option key={l}>{l}</option>)}<option value="lain">Lokasi lain</option></select></label>
          <label>{found?'Tanggal ditemukan':'Perkiraan tanggal hilang'}
            <DateInput
              required
              disabled={!fullEdit}
              max={today}
              maxError={futureReportDateError}
              ariaLabel={found ? 'Tanggal ditemukan (dd/mm/yyyy)' : 'Perkiraan tanggal hilang (dd/mm/yyyy)'}
              value={f.date}
              onChange={val => setF(prev => ({ ...prev, date: val }))}
            />
          </label></div>
          <label>{lokPilih==='lain'?'Nama lokasi':'Detail lokasi (opsional)'}<input required={lokPilih==='lain'} placeholder="Misalnya, meja dekat pintu lab" value={lokDetail} onChange={e=>setLokDetail(e.target.value)}/></label>
        </fieldset>
        {fullEdit && <fieldset><legend>Verifikasi kepemilikan</legend><label>Ciri khusus barang<textarea required={found} rows="2" value={f.secret} onChange={set('secret')}/></label>
          <small>Ciri ini hanya digunakan saat memeriksa klaim.</small>
          {!original && found && role!=='staff' && <label className="inline"><input type="checkbox" checked={titip} onChange={e=>setTitip(e.target.checked)}/>Titipkan kepada petugas fakultas</label>}
          {!original && found && role!=='staff' && titip && <label>Petugas penerima<select value={to} onChange={e=>setTo(e.target.value)}>{staffOptions.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
        </fieldset>}
        <div className="form-end"><Link to={detailPath}>Batal</Link><button className="btn" disabled={busy}>{original ? 'Simpan perubahan' : 'Kirim laporan'}</button></div>
      </form>
  )
}
