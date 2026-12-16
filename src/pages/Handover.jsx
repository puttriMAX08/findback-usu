// Halaman Serah Terima dua arah: konfirmasi penerimaan pemilik & verifikasi kode 6 digit penyimpan
import { Link, useParams, useNavigate } from 'react-router-dom'
import { ItemArt } from '../components/ItemCard'

// Mengatur penerbitan kode pengambilan (pemilik) dan verifikasi kode penyerahan (penemu/petugas)
export default function Handover({ items, act }) {
  const { id } = useParams(), nav = useNavigate(), item = items.find(i => i.id == id)
  const claim = item?.claims.find(c => c.state === 'Disetujui')
  if (!claim || !(claim.mine || item.holds) || item.returned) return <p>Serah terima tidak tersedia. <Link to={'/barang/' + id}>Detail barang</Link></p>
  const needsNewCode = claim.pickup && (claim.locked || claim.pickupExpired)
  return <div className="box narrow handover"><small className="eyebrow">{claim.mine ? 'Pemilik' : 'Penyimpan'}</small><h1>Serah terima</h1><ItemArt item={item}/><p><b>{item.name}</b> · {item.storage || item.loc}</p>
    {item.handoverHeld && <p className="notice-error">Serah terima sedang ditahan. {item.handoverHoldReason}</p>}
    {!item.handoverHeld && item.physicalCheckRequired && <p className="note">Pemeriksaan fisik perlu diselesaikan sebelum serah terima.</p>}
    {claim.attachment && <div className="handover-proof"><small className="eyebrow">Foto bukti klaim</small><img className="evidence-photo" src={claim.attachment} alt="Foto bukti kepemilikan"/></div>}
    {!item.handoverHeld && !item.physicalCheckRequired && (needsNewCode ? <>
      <p className="note">{claim.pickupExpired ? 'Kode pengambilan kedaluwarsa.' : 'Kode pengambilan terkunci setelah lima percobaan salah.'} {claim.mine ? 'Terbitkan kode baru.' : 'Minta pemilik menerbitkan kode baru.'}</p>
      {claim.mine && <button className="btn" onClick={() => act(id, 'renew', { claim: claim.id })}>Perbarui kode pengambilan</button>}
    </> : claim.mine ? claim.pickup ? <><p>Berikan kode kepada penyimpan yang telah menyerahkan barang.</p><div className="code">{claim.code}</div></>
      : <><p>Temui penyimpan di lokasi yang disepakati. Konfirmasikan hanya setelah kamu memeriksa dan menerima barang secara langsung.</p>{claim.waitUntil > Date.now() && <p className="note">Masa keberatan berlangsung hingga {new Date(claim.waitUntil).toLocaleTimeString('id-ID')}. Setelah itu penerimaan dapat dikonfirmasi.</p>}<button className="btn" disabled={claim.waitUntil > Date.now()} onClick={() => act(id, 'accept', { claim: claim.id })}>Saya sudah memeriksa dan menerima barang</button></>
    : claim.pickup ? <form onSubmit={async e => { e.preventDefault(); const code = new FormData(e.currentTarget).get('code'); if (await act(id, 'handover', { claim: claim.id, code })) nav('/barang/' + id) }}>
      <label>Kode pengambilan dari pemilik<input required name="code" pattern="[0-9]{6}" maxLength={6} inputMode="numeric"/></label><button className="btn">Konfirmasi barang telah diserahkan</button></form>
    : <p className="note">Menunggu pemilik memeriksa dan menerima barang. Halaman diperbarui otomatis.</p>)}
    <p className="report-actions"><Link className="btn alt sm" to={'/barang/' + id}>Kembali ke detail barang</Link></p></div>
}
