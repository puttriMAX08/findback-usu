import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bell, ImagePlus, MessageSquare, Send } from 'lucide-react'
import { CatIcon, Need, roles } from '../components/Layout'
import PhotoInput from '../components/PhotoInput'

function ItemMini({ item }) {
  if (!item) return null
  return <span className="mini-art">
    {item.photo ? <img src={item.photo} alt={item.name}/> : <CatIcon cat={item.cat} size={20}/>}
  </span>
}

export default function ChatCenter({ role, items = [], directChats = [], chatUnread = 0, sendDirectMessage, readDirectChat }) {
  const [params, setParams] = useSearchParams()
  const queryPeer = params.get('akun') || ''
  const queryItem = Number(params.get('barang')) || 0
  const [selected, setSelected] = useState(() => (queryPeer && queryItem ? { peerId: queryPeer, itemId: queryItem } : null))
  const [text, setText] = useState('')
  const [attachment, setAttachment] = useState()
  const [showPhoto, setShowPhoto] = useState(false)
  const [busy, setBusy] = useState(false)
  const markedRef = useRef('')

  const contactableReports = items.filter(item => !item.inArchive && !item.cancelled && item.contactPeer)
  const claimThreads = items.flatMap(item => item.claims.map((claim, index) => ({ item, claim, index })))
  const unreadDirect = directChats.filter(chat => chat.unread > 0)
  const unreadClaims = claimThreads.filter(({ claim }) => claim.unread > 0)

  const fallbackChat = unreadDirect[0] || directChats[0] || null
  const activePeerId = selected?.peerId || queryPeer || fallbackChat?.peer.id || ''
  const activeItemId = selected?.itemId || queryItem || fallbackChat?.itemId || 0

  const activeChat = directChats.find(chat => chat.peer.id === activePeerId && chat.itemId === activeItemId) || null
  const linkedItem = activeItemId ? items.find(item => item.id === activeItemId) || null : null
  const activePeer = activeChat?.peer || (linkedItem?.contactPeer?.id === activePeerId ? linkedItem.contactPeer : null)

  useEffect(() => {
    if (queryPeer && queryItem) setSelected({ peerId: queryPeer, itemId: queryItem })
  }, [queryPeer, queryItem])

  useEffect(() => {
    if (!activeChat || activeChat.unread <= 0) return
    const key = `${activeChat.peer.id}:${activeChat.itemId}:${activeChat.messages.length}`
    if (markedRef.current === key) return
    markedRef.current = key
    readDirectChat(activeChat.peer.id, activeChat.itemId)
  }, [activeChat, readDirectChat])

  function chooseThread(peerId, itemId) {
    if (!peerId || !itemId) {
      setSelected(null)
      setParams({}, { replace: true })
      return
    }
    setSelected({ peerId, itemId })
    setParams({ akun: peerId, barang: String(itemId) }, { replace: true })
  }

  async function submit(event) {
    event.preventDefault()
    if (!activePeer || !linkedItem || busy) return
    if (!text.trim() && !attachment) return
    setBusy(true)
    try {
      const ok = await sendDirectMessage(activePeer.id, {
        text: text.trim() || undefined,
        attachment,
        itemId: linkedItem.id,
      })
      if (ok) {
        setText('')
        setAttachment(undefined)
        setShowPhoto(false)
      }
    } finally {
      setBusy(false)
    }
  }

  const selectValue = activePeerId && activeItemId ? `${activeItemId}:${activePeerId}` : ''
  const peerRoleLabel = linkedItem
    ? (linkedItem.type === 'hilang'
      ? (linkedItem.owner === 'saya' ? 'Penemu / responden' : 'Pelapor kehilangan')
      : (linkedItem.holds ? 'Penanya / calon pemilik' : 'Penyimpan laporan'))
    : ''

  return <Need role={role} roles={['user', 'staff', 'admin']}>
    <header className="workspace-head">
      <div>
        <h1>Chat laporan &amp; kehilangan</h1>
        <p>Hubungi pemilik laporan temuan atau pelapor barang yang kehilangan.</p>
      </div>
      {chatUnread > 0 && <span className="chat-notif-pill" role="status"><Bell size={15}/> {chatUnread} pesan belum dibaca</span>}
    </header>

    {(unreadDirect.length > 0 || unreadClaims.length > 0) && (
      <section className="box chat-notif-box" aria-label="Notifikasi chat">
        <h2>Notifikasi pesan baru</h2>
        <div className="chat-notif-list">
          {unreadDirect.map(chat => {
            const chatItem = items.find(i => i.id === chat.itemId)
            return (
              <button key={chat.id} type="button" className="chat-notif-item" onClick={() => chooseThread(chat.peer.id, chat.itemId)}>
                <span><b>{chatItem?.name || 'Laporan #' + chat.itemId}</b> · {chat.peer.name}: {chat.messages.at(-1)?.text || 'Mengirim foto'}</span>
                <span className="nav-badge chat-badge">{chat.unread} baru</span>
              </button>
            )
          })}
          {unreadClaims.map(({ item, claim }) => (
            <Link key={claim.id} className="chat-notif-item" to={'/klaim/' + item.id + '/chat?klaim=' + claim.id}>
              <span><b>Klaim {item.name}</b> · {claim.messages.at(-1)?.text || 'Pesan baru'}</span>
              <span className="nav-badge chat-badge">{claim.unread} baru</span>
            </Link>
          ))}
        </div>
      </section>
    )}

    <div className="chat-hub">
      <aside className="box chat-sidebar">
        <label className="chat-start-label">Hubungi pemilik atau pelapor laporan
          <select value={contactableReports.some(i => `${i.id}:${i.contactPeer.id}` === selectValue) ? selectValue : ''} onChange={e => {
            const [itemId, peerId] = e.target.value.split(':')
            chooseThread(peerId || '', Number(itemId) || 0)
          }}>
            <option value="">Pilih laporan barang…</option>
            {contactableReports.map(item => (
              <option key={item.id} value={`${item.id}:${item.contactPeer.id}`}>
                [{item.type === 'hilang' ? 'Hilang' : 'Temuan'}] {item.name} — {item.contactPeer.name}
              </option>
            ))}
          </select>
        </label>

        <section className="chat-group">
          <h2>Chat laporan aktif</h2>
          {directChats.length ? directChats.map(chat => {
            const chatItem = items.find(i => i.id === chat.itemId)
            const last = chat.messages.at(-1)
            const isSelected = chat.peer.id === activePeerId && chat.itemId === activeItemId
            return (
              <button key={chat.id} type="button" className={'chat-thread' + (isSelected ? ' is-active' : '')} onClick={() => chooseThread(chat.peer.id, chat.itemId)}>
                <ItemMini item={chatItem}/>
                <span className="chat-thread-body">
                  <span className="chat-thread-top">
                    <b>{chatItem?.name || 'Laporan #' + chat.itemId}</b>
                    {chat.unread > 0 && <span className="nav-badge chat-badge">{chat.unread}</span>}
                  </span>
                  <small>{chat.peer.name} · {last ? (last.mine ? 'Kamu: ' : '') + (last.text || 'Foto terlampir') : 'Belum ada pesan'}</small>
                </span>
              </button>
            )
          }) : <p className="meta">Belum ada percakapan laporan.</p>}
        </section>

        <section className="chat-group">
          <h2>Chat klaim barang</h2>
          {claimThreads.length ? claimThreads.map(({ item, claim, index }) => (
            <Link key={claim.id} className="chat-thread" to={'/klaim/' + item.id + '/chat?klaim=' + claim.id}>
              <ItemMini item={item}/>
              <span className="chat-thread-body">
                <span className="chat-thread-top">
                  <b>{item.name}</b>
                  {claim.unread > 0 && <span className="nav-badge chat-badge">{claim.unread}</span>}
                </span>
                <small>{claim.mine ? 'Klaim saya' : 'Berkas klaim ' + (index + 1)} · {claim.state}</small>
              </span>
            </Link>
          )) : <p className="meta">Belum ada percakapan klaim aktif.</p>}
        </section>
      </aside>

      <section className="box chat-room">
        {activePeer && linkedItem ? <>
          <header className="chat-room-head">
            <span className="chat-avatar" aria-hidden="true">{activePeer.name.slice(0, 1).toUpperCase()}</span>
            <div>
              <h2>{activePeer.name}</h2>
              <small className="meta">{peerRoleLabel} · {roles[activePeer.role]}</small>
            </div>
          </header>

          <Link className="chat-linked-item" to={'/barang/' + linkedItem.id}>
            <ItemMini item={linkedItem}/>
            <span><b>[{linkedItem.type === 'hilang' ? 'Hilang' : 'Temuan'}] {linkedItem.name}</b><small>{linkedItem.loc} · {linkedItem.status}</small></span>
          </Link>

          <div className="chat chat-room-messages">
            {!activeChat?.messages.length ? (
              <p className="meta">Mulai percakapan terkait {linkedItem.name} dengan {activePeer.name}.</p>
            ) : activeChat.messages.map(m => (
              <div key={m.id} className={'msg' + (m.mine ? ' me' : '')}>
                <strong>{m.mine ? 'Kamu' : m.byName}</strong>
                {m.text && <div>{m.text}</div>}
                {m.attachment && <img className="evidence-photo chat-photo" src={m.attachment} alt="Lampiran foto chat"/>}
                <small className="meta">{m.time}</small>
              </div>
            ))}
          </div>

          <form className="chat-compose-wrap" onSubmit={submit}>
            {showPhoto && <PhotoInput label="Foto lampiran (opsional)" preview={attachment} onChange={setAttachment}/>}
            <div className="compose">
              <button type="button" className="btn alt sm" aria-label="Lampirkan foto" aria-pressed={showPhoto} onClick={() => setShowPhoto(v => !v)}>
                <ImagePlus size={17}/>
              </button>
              <input aria-label="Pesan ke akun" placeholder={'Tulis pesan untuk ' + activePeer.name + '…'} maxLength={1000} value={text} onChange={e => setText(e.target.value)}/>
              <button className="btn" disabled={busy || (!text.trim() && !attachment)}><Send size={16}/> Kirim</button>
            </div>
          </form>
        </> : (
          <div className="empty chat-empty">
            <MessageSquare size={32}/>
            <h3>Pilih laporan untuk mulai chat</h3>
            <p className="meta">Pilih laporan barang hilang atau temuan di sebelah kiri untuk menghubungi pelapor atau penyimpan barang.</p>
          </div>
        )}
      </section>
    </div>
  </Need>
}
