import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bell, ImagePlus, MessageSquare, Send } from 'lucide-react'
import { CatIcon, Need, roles } from '../components/Layout'
import PhotoInput from '../components/PhotoInput'

function Avatar({ name }) {
  return <span className="chat-avatar" aria-hidden="true">{(name || '?').slice(0, 1).toUpperCase()}</span>
}

function ItemMini({ item }) {
  return <span className="mini-art">
    {item.photo ? <img src={item.photo} alt={item.name}/> : <CatIcon cat={item.cat} size={20}/>}
  </span>
}

export default function ChatCenter({ role, items = [], chatPeers = [], directChats = [], chatUnread = 0, sendDirectMessage, readDirectChat }) {
  const [params, setParams] = useSearchParams()
  const queryPeer = params.get('akun') || ''
  const queryItem = params.get('barang') || ''
  const [selectedPeer, setSelectedPeer] = useState(queryPeer)
  const [text, setText] = useState('')
  const [attachment, setAttachment] = useState()
  const [showPhoto, setShowPhoto] = useState(false)
  const [busy, setBusy] = useState(false)
  const markedRef = useRef('')

  const claimThreads = items.flatMap(item => item.claims.map((claim, index) => ({ item, claim, index })))
  const unreadDirect = directChats.filter(chat => chat.unread > 0)
  const unreadClaims = claimThreads.filter(({ claim }) => claim.unread > 0)

  const activePeerId = selectedPeer || queryPeer || unreadDirect[0]?.peer.id || directChats[0]?.peer.id || ''
  const activeChat = directChats.find(chat => chat.peer.id === activePeerId) || null
  const activePeer = activeChat?.peer || chatPeers.find(peer => peer.id === activePeerId) || null
  const linkedItemId = activeChat?.itemId || (queryItem ? Number(queryItem) : null)
  const linkedItem = linkedItemId ? items.find(item => item.id === linkedItemId) : null

  useEffect(() => {
    if (queryPeer) setSelectedPeer(queryPeer)
  }, [queryPeer])

  useEffect(() => {
    if (!activeChat || activeChat.unread <= 0) return
    const key = `${activeChat.peer.id}:${activeChat.messages.length}`
    if (markedRef.current === key) return
    markedRef.current = key
    readDirectChat(activeChat.peer.id)
  }, [activeChat, readDirectChat])

  function choosePeer(peerId) {
    setSelectedPeer(peerId)
    const next = {}
    if (peerId) next.akun = peerId
    if (queryItem) next.barang = queryItem
    setParams(next, { replace: true })
  }

  async function submit(event) {
    event.preventDefault()
    if (!activePeer || busy) return
    if (!text.trim() && !attachment) return
    setBusy(true)
    try {
      const ok = await sendDirectMessage(activePeer.id, {
        text: text.trim() || undefined,
        attachment,
        itemId: linkedItem?.id,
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

  return <Need role={role} roles={['user', 'staff', 'admin']}>
    <header className="workspace-head">
      <div>
        <h1>Chat sesama akun</h1>
        <p>Kirim pesan antar pengguna Fasilkom-TI atau buka percakapan klaim barang.</p>
      </div>
      {chatUnread > 0 && <span className="chat-notif-pill" role="status"><Bell size={15}/> {chatUnread} pesan belum dibaca</span>}
    </header>

    {(unreadDirect.length > 0 || unreadClaims.length > 0) && (
      <section className="box chat-notif-box" aria-label="Notifikasi chat">
        <h2>Notifikasi pesan baru</h2>
        <div className="chat-notif-list">
          {unreadDirect.map(chat => (
            <button key={chat.id} type="button" className="chat-notif-item" onClick={() => choosePeer(chat.peer.id)}>
              <span><b>{chat.peer.name}</b> ({roles[chat.peer.role]}) · {chat.messages.at(-1)?.text || 'Mengirim foto'}</span>
              <span className="nav-badge chat-badge">{chat.unread} baru</span>
            </button>
          ))}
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
        <label className="chat-start-label">Mulai chat dengan akun
          <select value={activePeerId} onChange={e => choosePeer(e.target.value)}>
            <option value="">Pilih akun tujuan…</option>
            {chatPeers.map(peer => (
              <option key={peer.id} value={peer.id}>{peer.name} ({roles[peer.role]})</option>
            ))}
          </select>
        </label>

        <section className="chat-group">
          <h2>Percakapan akun</h2>
          {directChats.length ? directChats.map(chat => {
            const last = chat.messages.at(-1)
            return (
              <button key={chat.id} type="button" className={'chat-thread' + (chat.peer.id === activePeerId ? ' is-active' : '')} onClick={() => choosePeer(chat.peer.id)}>
                <Avatar name={chat.peer.name}/>
                <span className="chat-thread-body">
                  <span className="chat-thread-top">
                    <b>{chat.peer.name}</b>
                    {chat.unread > 0 && <span className="nav-badge chat-badge">{chat.unread}</span>}
                  </span>
                  <small>{last ? (last.mine ? 'Kamu: ' : '') + (last.text || 'Foto terlampir') : 'Belum ada pesan'}</small>
                </span>
              </button>
            )
          }) : <p className="meta">Belum ada percakapan langsung.</p>}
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
        {activePeer ? <>
          <header className="chat-room-head">
            <Avatar name={activePeer.name}/>
            <div>
              <h2>{activePeer.name}</h2>
              <small className="meta">{roles[activePeer.role]}</small>
            </div>
          </header>

          {linkedItem && (
            <Link className="chat-linked-item" to={'/barang/' + linkedItem.id}>
              <ItemMini item={linkedItem}/>
              <span><b>{linkedItem.name}</b><small>{linkedItem.loc} · {linkedItem.status}</small></span>
            </Link>
          )}

          <div className="chat chat-room-messages">
            {!activeChat?.messages.length ? (
              <p className="meta">Mulai percakapan dengan {activePeer.name}.</p>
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
            <h3>Pilih akun untuk mulai chat</h3>
            <p className="meta">Pilih akun dari daftar sebelah kiri atau mulai percakapan baru.</p>
          </div>
        )}
      </section>
    </div>
  </Need>
}
