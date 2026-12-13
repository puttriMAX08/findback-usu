import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, ExternalLink, FileCheck2, LoaderCircle, MessageSquare,
  Paperclip, Search, Send, ShieldCheck, X,
} from 'lucide-react'
import { CatIcon, Need, roles } from '../components/Layout'
import { request } from '../config/api'
import { prepareJpeg } from '../components/PhotoInput'
import {
  chatImageType, chatImageMaxBytes, chatImageSizeError,
  chatImageFormatError, chatImageUploadError,
} from '../../backend/schema/chatImageFormat.js'

const acceptedImages = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

async function readImageFile(file, kind) {
  if (file.size > chatImageMaxBytes) throw new Error(chatImageSizeError)
  const type = file.type || acceptedImages[file.name.split('.').pop().toLowerCase()]
  const header = await file.slice(0, 24).arrayBuffer().catch(() => { throw new Error(chatImageUploadError) })
  if (!type || chatImageType(new Uint8Array(header)) !== type) throw new Error(chatImageFormatError)
  if (kind !== 'claim') return { name: file.name, dataUrl: await prepareJpeg(file) }
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  }).catch(() => { throw new Error(chatImageUploadError) })
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  return { name: file.name, type, data: base64, dataUrl }
}

function ItemThumb({ item, fallback }) {
  return (
    <span className="msg-thumb" aria-hidden="true">
      {item?.photo ? (
        <img src={item.photo} alt="" />
      ) : item ? (
        <CatIcon cat={item.cat} size={20} />
      ) : (
        (fallback || '?').slice(0, 1).toUpperCase()
      )}
    </span>
  )
}

function SecureClaimImage({ path, onOpen, onLoad }) {
  const [src, setSrc] = useState('')
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let url = ''
    request(path, { signal: controller.signal, responseType: 'blob' }).then(blob => {
      if (controller.signal.aborted) return
      url = URL.createObjectURL(blob)
      setSrc(url)
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [path, attempt])

  if (failed) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
        <span>Gambar gagal dimuat.</span>
        <button type="button" className="msg-action-btn" onClick={() => { setFailed(false); setAttempt(a => a + 1) }}>
          Muat ulang
        </button>
      </div>
    )
  }
  if (!src) return <span style={{ fontSize: 12, opacity: 0.8 }}>Memuat gambar…</span>
  return (
    <button type="button" className="msg-bubble-img-btn" aria-label="Perbesar gambar lampiran" onClick={() => onOpen(src)}>
      <img className="msg-bubble-img" src={src} alt="Lampiran foto chat" onLoad={onLoad} />
    </button>
  )
}

export default function ChatCenter({
  role,
  items = [],
  directChats = [],
  caseThreads = [],
  chatUnread = 0,
  sendDirectMessage,
  readDirectChat,
  sendClaimMessage,
  sendCaseMessage,
  readCaseMessages,
  act,
}) {
  const [params, setParams] = useSearchParams()
  const queryPeer = params.get('akun') || ''
  const queryClaim = params.get('klaim') || ''
  const queryCase = Number(params.get('kasus')) || 0
  const queryItem = Number(params.get('barang')) || 0

  const [filter, setFilter] = useState('all') // all | unread | report | claim | case
  const [search, setSearch] = useState('')
  const [mobileRoomOpen, setMobileRoomOpen] = useState(() => Boolean(queryCase || (queryPeer && queryItem) || (queryClaim && queryItem)))
  const [activeKey, setActiveKey] = useState(() => {
    if (queryCase) return `case:${queryCase}`
    if (queryClaim && queryItem) return `claim:${queryItem}:${queryClaim}`
    if (queryPeer && queryItem) return `report:${queryItem}:${queryPeer}`
    return ''
  })

  const [text, setText] = useState('')
  const [attachment, setAttachment] = useState(null)
  const [readingImg, setReadingImg] = useState(false)
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [lightboxSrc, setLightboxSrc] = useState('')

  const pickerRef = useRef(null)
  const scrollRef = useRef(null)
  const markedRef = useRef('')
  const requestIdRef = useRef(null)

  const itemMap = new Map(items.map(i => [i.id, i]))

  // Build unified thread list (merge report chat into claim chat when item & peer are identical)
  const unifiedThreads = []
  const seenKeys = new Set()
  const directChatByItemPeer = new Map(directChats.map(c => [`${c.itemId}:${c.peer.id}`, c]))
  const mergedDirectToClaimKey = new Map()

  for (const item of items) {
    for (let idx = 0; idx < (item.claims || []).length; idx += 1) {
      const claim = item.claims[idx]
      const key = `claim:${item.id}:${claim.id}`
      const peerUserId = claim.mine ? item.custodianId : claim.claimantId
      const directKey = peerUserId ? `${item.id}:${peerUserId}` : ''
      const priorDirect = directKey ? directChatByItemPeer.get(directKey) : null
      if (priorDirect) mergedDirectToClaimKey.set(directKey, key)

      const priorMsgs = (priorDirect?.messages || []).map(m => ({ ...m, _source: 'report' }))
      const claimMsgs = (claim.messages || []).map(m => ({ ...m, _source: 'claim' }))
      const mergedMessages = priorMsgs.length > 0
        ? [
            ...priorMsgs,
            { id: `divider:${claim.id}`, _divider: true, text: 'Klaim diajukan — percakapan berlanjut pada berkas klaim' },
            ...claimMsgs,
          ]
        : claimMsgs

      const lastMsg = claimMsgs.at(-1) || priorMsgs.at(-1) || null
      const peerName = claim.mine
        ? (item.keeper || priorDirect?.peer?.name || 'Penyimpan barang')
        : (claim.claimantName || priorDirect?.peer?.name || `Pengaju klaim #${idx + 1}`)
      unifiedThreads.push({
        key,
        kind: 'claim',
        itemId: item.id,
        item,
        claim,
        mergedDirectPeerId: priorDirect?.peer?.id || null,
        mergedDirectUnread: priorDirect?.unread || 0,
        peer: { id: claim.id, name: peerName, role: claim.mine ? (item.holder === 'petugas' ? 'staff' : 'user') : 'user' },
        unread: (claim.unread || 0) + (priorDirect?.unread || 0),
        messages: mergedMessages,
        lastTime: lastMsg?.time || '',
        lastPreview: lastMsg
          ? `${(lastMsg._source === 'report' ? lastMsg.mine : (claim.mine && lastMsg.by === 'Pengaju') || (item.holds && lastMsg.by === 'Penyimpan')) ? 'Anda: ' : ''}${lastMsg.text || 'Mengirim gambar'}`
          : `Status klaim: ${claim.state}`,
        statusLabel: claim.state,
      })
    }
  }

  for (const chat of directChats) {
    const directKey = `${chat.itemId}:${chat.peer.id}`
    if (mergedDirectToClaimKey.has(directKey)) continue
    const item = itemMap.get(chat.itemId) || null
    const key = `report:${chat.itemId}:${chat.peer.id}`
    seenKeys.add(key)
    const last = chat.messages.at(-1)
    unifiedThreads.push({
      key,
      kind: 'report',
      itemId: chat.itemId,
      item,
      peer: chat.peer,
      unread: chat.unread || 0,
      messages: (chat.messages || []).map(m => ({ ...m, _source: 'report' })),
      lastTime: last?.time || '',
      lastPreview: last ? `${last.mine ? 'Anda: ' : ''}${last.text || 'Mengirim gambar'}` : 'Belum ada pesan',
      statusLabel: item?.status || '',
      chat,
    })
  }

  // If deep-linked to a new direct report chat that doesn't exist yet (and isn't already merged into a claim)
  if (queryPeer && queryItem) {
    const directKey = `${queryItem}:${queryPeer}`
    const draftKey = `report:${queryItem}:${queryPeer}`
    if (!seenKeys.has(draftKey) && !mergedDirectToClaimKey.has(directKey)) {
      const item = itemMap.get(queryItem) || null
      if (item?.contactPeer?.id === queryPeer) {
        seenKeys.add(draftKey)
        unifiedThreads.unshift({
          key: draftKey,
          kind: 'report',
          itemId: queryItem,
          item,
          peer: item.contactPeer,
          unread: 0,
          messages: [],
          lastTime: 'Baru',
          lastPreview: 'Mulai percakapan baru terkait barang ini',
          statusLabel: item.status,
          chat: null,
        })
      }
    }
  }

  // Add Admin Case Communication threads (Komunikasi Kasus)
  for (const ct of caseThreads) {
    const item = itemMap.get(ct.reportId) || null
    const key = `case:${ct.reportId}`
    const last = (ct.messages || []).at(-1)
    unifiedThreads.push({
      key,
      kind: 'case',
      itemId: ct.reportId,
      item,
      caseThread: ct,
      peer: { id: `admin:${ct.reportId}`, name: 'Admin FindBack', role: 'admin' },
      unread: ct.unread || 0,
      openRequests: ct.openRequests || 0,
      messages: (ct.messages || []).map(m => ({ ...m, _source: 'case' })),
      lastTime: last?.time || '',
      lastPreview: last ? `${last.mine ? 'Anda: ' : 'Admin: '}${last.text || 'Mengirim lampiran'}` : 'Komunikasi Kasus Resmi',
      statusLabel: ct.openRequests > 0 ? `${ct.openRequests} permintaan keterangan` : (item?.status || 'Pemeriksaan Kasus'),
    })
  }

  unifiedThreads.sort((a, b) => (b.unread - a.unread) || ((b.openRequests || 0) - (a.openRequests || 0)) || (b.messages.length - a.messages.length))

  useEffect(() => {
    if (queryCase) {
      setActiveKey(`case:${queryCase}`)
      setMobileRoomOpen(true)
    } else if (queryClaim && queryItem) {
      setActiveKey(`claim:${queryItem}:${queryClaim}`)
      setMobileRoomOpen(true)
    } else if (queryPeer && queryItem) {
      const mergedKey = mergedDirectToClaimKey.get(`${queryItem}:${queryPeer}`)
      setActiveKey(mergedKey || `report:${queryItem}:${queryPeer}`)
      setMobileRoomOpen(true)
    }
  }, [queryCase, queryPeer, queryClaim, queryItem])

  const activeThread = unifiedThreads.find(t => t.key === activeKey) || unifiedThreads[0] || null

  const filteredThreads = unifiedThreads.filter(t => {
    if (filter === 'unread' && t.unread <= 0) return false
    if (filter === 'report' && t.kind !== 'report') return false
    if (filter === 'claim' && t.kind !== 'claim') return false
    if (filter === 'case' && t.kind !== 'case') return false
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      const hay = `${t.peer.name} ${t.item?.name || ''} ${t.statusLabel}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  // Mark active thread as read
  useEffect(() => {
    if (!activeThread || activeThread.unread <= 0) return
    const sig = `${activeThread.key}:${activeThread.messages.length}`
    if (markedRef.current === sig) return
    markedRef.current = sig
    if (activeThread.kind === 'case') {
      if (readCaseMessages) readCaseMessages(activeThread.itemId)
    } else if (activeThread.kind === 'report') {
      readDirectChat(activeThread.peer.id, activeThread.itemId)
    } else if (activeThread.kind === 'claim' && !activeThread.claim.chatReadOnly) {
      if (activeThread.claim.unread > 0) act(activeThread.itemId, 'read-chat', { claim: activeThread.claim.id })
      if (activeThread.mergedDirectPeerId && activeThread.mergedDirectUnread > 0) {
        readDirectChat(activeThread.mergedDirectPeerId, activeThread.itemId)
      }
    }
  }, [activeThread, readDirectChat, readCaseMessages, act])

  // Scroll to bottom when messages change
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [activeThread?.key, activeThread?.messages?.length])

  function selectThread(thread) {
    setActiveKey(thread.key)
    setMobileRoomOpen(true)
    setSendError('')
    setAttachment(null)
    requestIdRef.current = null
    if (thread.kind === 'case') {
      setParams({ kasus: String(thread.itemId) }, { replace: true })
    } else if (thread.kind === 'report') {
      setParams({ akun: thread.peer.id, barang: String(thread.itemId) }, { replace: true })
    } else {
      setParams({ klaim: thread.claim.id, barang: String(thread.itemId) }, { replace: true })
    }
  }

  async function handleSelectImage(event) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setReadingImg(true)
    setSendError('')
    try {
      const read = await readImageFile(file, activeThread?.kind)
      setAttachment(read)
      requestIdRef.current = null
    } catch (err) {
      setSendError(err.message || chatImageUploadError)
    } finally {
      setReadingImg(false)
    }
  }

  // Determine read-only & custody transfer state
  const linkedItem = activeThread?.item || null
  const isArchived = Boolean(!linkedItem || linkedItem.inArchive || linkedItem.returned)
  const custodyTransferred = Boolean(
    activeThread?.kind === 'report' &&
    linkedItem?.type === 'temuan' &&
    !linkedItem.holds &&
    linkedItem.contactPeer &&
    linkedItem.contactPeer.id !== activeThread.peer.id,
  )
  const isReadOnly = Boolean(
    activeThread?.kind === 'case'
      ? false
      : (isArchived || custodyTransferred || activeThread?.claim?.chatReadOnly),
  )

  // Check if user already has a claim on this report when chatting on a report thread
  const myExistingClaim = activeThread?.kind === 'report' && linkedItem
    ? (linkedItem.claims || []).find(c => c.mine)
    : null

  async function handleSend(event) {
    event.preventDefault()
    if (!activeThread || isReadOnly || sending || readingImg) return
    if (!text.trim() && !attachment) return
    requestIdRef.current ||= crypto.randomUUID()
    setSending(true)
    setSendError('')
    try {
      if (activeThread.kind === 'case') {
        const ok = await sendCaseMessage(activeThread.itemId, {
          text: text.trim() || undefined,
          attachment: attachment?.dataUrl,
        })
        if (!ok) {
          setSendError('Tanggapan gagal dikirim. Silakan coba lagi.')
          return
        }
      } else if (activeThread.kind === 'report') {
        const ok = await sendDirectMessage(activeThread.peer.id, {
          text: text.trim() || undefined,
          attachment: attachment?.dataUrl,
          itemId: activeThread.itemId,
          requestId: requestIdRef.current,
        })
        if (!ok) {
          setSendError('Pesan gagal dikirim. Silakan coba lagi.')
          return
        }
      } else {
        await sendClaimMessage(activeThread.itemId, {
          claim: activeThread.claim.id,
          text: text.trim(),
          image: attachment ? { type: attachment.type, data: attachment.data } : undefined,
          requestId: requestIdRef.current,
        })
      }
      setText('')
      setAttachment(null)
      requestIdRef.current = null
    } catch (err) {
      setSendError(err?.message || 'Pesan gagal dikirim. Periksa koneksi Anda dan coba lagi.')
    } finally {
      setSending(false)
    }
  }

  return (
    <Need role={role} roles={['user', 'staff']}>
      <div className={`msg-shell${mobileRoomOpen && activeThread ? ' is-room-open' : ''}`}>
        {/* LEFT PANEL: UNIFIED INBOX */}
        <aside className="msg-inbox" aria-label="Daftar percakapan">
          <div className="msg-inbox-head">
            <div className="msg-inbox-title">
              <h1>Pesan</h1>
              {chatUnread > 0 && <span className="msg-unread-pill">{chatUnread} belum dibaca</span>}
            </div>
            <div className="msg-search-wrap">
              <Search size={14} aria-hidden="true" />
              <input
                className="msg-search-input"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Cari barang atau lawan bicara…"
                aria-label="Cari percakapan"
              />
            </div>
            <div className="msg-filters" role="group" aria-label="Filter percakapan">
              {[
                ['all', 'Semua'],
                ['unread', 'Belum dibaca'],
                ['report', 'Laporan'],
                ['claim', 'Klaim'],
                ['case', 'Kasus'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`msg-filter-btn${filter === id ? ' is-active' : ''}`}
                  onClick={() => setFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="msg-thread-list">
            {filteredThreads.length > 0 ? filteredThreads.map(thread => {
              const active = activeThread?.key === thread.key
              return (
                <button
                  key={thread.key}
                  type="button"
                  className={`msg-thread${active ? ' is-active' : ''}`}
                  onClick={() => selectThread(thread)}
                >
                  <ItemThumb item={thread.item} fallback={thread.peer.name} />
                  <div className="msg-thread-main">
                    <div className="msg-thread-row">
                      <span className="msg-thread-peer">{thread.peer.name}</span>
                      <span className="msg-thread-time">{thread.lastTime}</span>
                    </div>
                    <div className="msg-thread-item">
                      <span className={`msg-kind-tag${thread.kind === 'claim' || thread.kind === 'case' ? ' is-claim' : ''}`}>
                        {thread.kind === 'case' ? 'Kasus' : thread.kind === 'claim' ? 'Klaim' : 'Laporan'}
                      </span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {thread.item?.name || `Laporan #${thread.itemId}`}
                      </span>
                    </div>
                    <div className="msg-thread-row">
                      <span className="msg-thread-preview">{thread.lastPreview}</span>
                      {thread.unread > 0 && <span className="msg-thread-badge">{thread.unread}</span>}
                    </div>
                  </div>
                </button>
              )
            }) : (
              <div className="msg-empty">
                <MessageSquare size={26} />
                <h3>Tidak ada percakapan</h3>
                <p>
                  {unifiedThreads.length === 0
                    ? 'Mulai percakapan dengan menekan tombol Hubungi pada halaman detail laporan barang.'
                    : 'Tidak ada percakapan yang cocok dengan filter atau pencarian Anda.'}
                </p>
              </div>
            )}
          </div>
        </aside>

        {/* RIGHT PANEL: CONVERSATION ROOM */}
        <section className="msg-room" aria-label="Ruang percakapan">
          {activeThread && linkedItem ? (
            <>
              <header className="msg-room-head">
                <div className="msg-room-head-left">
                  <button
                    type="button"
                    className="msg-back-btn"
                    aria-label="Kembali ke daftar percakapan"
                    onClick={() => setMobileRoomOpen(false)}
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <ItemThumb item={linkedItem} fallback={activeThread.peer.name} />
                  <div className="msg-room-meta">
                    <h2>{activeThread.peer.name}</h2>
                    <div className="msg-room-sub">
                      <span>{roles[activeThread.peer.role] || 'Pengguna'}</span>
                      <span>·</span>
                      <span>{linkedItem.name}</span>
                      <span>·</span>
                      <strong>{activeThread.statusLabel}</strong>
                    </div>
                  </div>
                </div>

                <div className="msg-room-actions">
                  <Link className="msg-action-btn" to={`/barang/${linkedItem.id}`}>
                    Detail Barang <ExternalLink size={12} />
                  </Link>
                  {activeThread.kind === 'claim' && (
                    <Link className="msg-action-btn is-primary" to={`/klaim/${linkedItem.id}/chat?klaim=${activeThread.claim.id}`}>
                      <FileCheck2 size={13} /> Detail Klaim
                    </Link>
                  )}
                  {activeThread.kind === 'report' && myExistingClaim && (
                    <Link className="msg-action-btn is-primary" to={`/klaim/${linkedItem.id}/chat?klaim=${myExistingClaim.id}`}>
                      <FileCheck2 size={13} /> Detail Klaim
                    </Link>
                  )}
                  {activeThread.kind === 'report' && !myExistingClaim && linkedItem.canClaim && (
                    <Link className="msg-action-btn is-primary" to={`/klaim/${linkedItem.id}`}>
                      <ShieldCheck size={13} /> Ajukan Klaim
                    </Link>
                  )}
                  {activeThread.kind === 'report' && linkedItem.type === 'hilang' && !linkedItem.inArchive && linkedItem.owner !== 'saya' && (
                    <Link className="msg-action-btn is-primary" to={`/lapor/temuan?hilang=${linkedItem.id}`}>
                      Saya Menemukan
                    </Link>
                  )}
                </div>
              </header>

              {custodyTransferred && (
                <div className="msg-context-banner" role="status">
                  <span>Barang ini telah dititipkan ke petugas. Percakapan lama bersifat baca saja.</span>
                  <button
                    type="button"
                    className="msg-action-btn is-primary"
                    onClick={() => selectThread({
                      key: `report:${linkedItem.id}:${linkedItem.contactPeer.id}`,
                      kind: 'report',
                      itemId: linkedItem.id,
                      item: linkedItem,
                      peer: linkedItem.contactPeer,
                    })}
                  >
                    Hubungi Petugas ({linkedItem.contactPeer.name})
                  </button>
                </div>
              )}

              {isArchived && (
                <div className="msg-context-banner" role="status">
                  <span>Transaksi laporan ini telah selesai atau diarsipkan. Riwayat percakapan hanya dapat dibaca.</span>
                  {linkedItem.canComplain && (
                    <Link className="msg-action-btn" to={`/barang/${linkedItem.id}`}>
                      Ajukan Pengaduan
                    </Link>
                  )}
                </div>
              )}

              <div ref={scrollRef} className="msg-scroll" role="log" aria-label="Riwayat pesan">
                {activeThread.messages.length === 0 ? (
                  <div className="msg-empty">
                    <MessageSquare size={24} />
                    <h3>Belum ada pesan</h3>
                    <p>
                      Kirim pesan pertama terkait <strong>{linkedItem.name}</strong> kepada {activeThread.peer.name}.
                    </p>
                  </div>
                ) : activeThread.messages.map((m, idx) => {
                  if (m._divider) {
                    return (
                      <div key={m.id || idx} style={{ textAlign: 'center', margin: '8px 0' }}>
                        <span style={{ display: 'inline-block', padding: '4px 12px', borderRadius: 999, fontSize: 12, background: 'var(--surface-alt)', border: '1px solid var(--line)', color: 'var(--muted)' }}>
                          {m.text}
                        </span>
                      </div>
                    )
                  }
                  const isCaseMsg = m._source === 'case' || activeThread.kind === 'case'
                  const isReportMsg = m._source === 'report' || activeThread.kind === 'report'
                  const isMine = (isReportMsg || isCaseMsg)
                    ? Boolean(m.mine)
                    : Boolean((activeThread.claim.mine && m.by === 'Pengaju') || (linkedItem.holds && m.by === 'Penyimpan'))
                  return (
                    <div key={m.id || idx} className={`msg-bubble-row${isMine ? ' is-mine' : ''}`}>
                      <div className="msg-bubble">
                        {isCaseMsg && m.kind === 'admin_request' && (
                          <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 4, opacity: 0.9 }}>
                            Permintaan Keterangan Resmi Admin
                            {m.requestStatus === 'ANSWERED' ? ' · Sudah dijawab' : m.requestStatus === 'REVIEWED' ? ' · Selesai diperiksa' : m.overdue ? ' · Melewati batas waktu' : ' · Menunggu tanggapan Anda'}
                          </div>
                        )}
                        {(isReportMsg || isCaseMsg) && m.attachment && (
                          <button
                            type="button"
                            className="msg-bubble-img-btn"
                            aria-label="Perbesar lampiran foto"
                            onClick={() => setLightboxSrc(m.attachment)}
                          >
                            <img className="msg-bubble-img" src={m.attachment} alt="Lampiran foto chat" />
                          </button>
                        )}
                        {activeThread.kind === 'claim' && m.hasImage && (
                          <SecureClaimImage
                            path={`/items/${linkedItem.id}/claims/${activeThread.claim.id}/messages/${m.id}/image`}
                            onOpen={setLightboxSrc}
                            onLoad={() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight }}
                          />
                        )}
                        {m.text && <span>{m.text}</span>}
                      </div>
                      <span className="msg-bubble-time">{m.time}</span>
                    </div>
                  )
                })}
              </div>

              {!isReadOnly && (
                <form className="msg-composer" onSubmit={handleSend} aria-busy={sending}>
                  {attachment && (
                    <div className="msg-attach-preview">
                      <img src={attachment.dataUrl} alt="Pratinjau lampiran" />
                      <span>{attachment.name}</span>
                      <button
                        type="button"
                        className="msg-icon-btn"
                        aria-label="Batalkan lampiran"
                        disabled={sending}
                        onClick={() => { setAttachment(null); requestIdRef.current = null }}
                      >
                        <X size={15} />
                      </button>
                    </div>
                  )}
                  {sendError && <div className="msg-error-line" role="alert">{sendError}</div>}
                  <div className="msg-compose-bar">
                    <button
                      type="button"
                      className="msg-icon-btn"
                      aria-label="Lampirkan gambar"
                      disabled={readingImg || sending}
                      onClick={() => pickerRef.current?.click()}
                    >
                      <Paperclip size={17} />
                    </button>
                    <input
                      ref={pickerRef}
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp"
                      hidden
                      onChange={handleSelectImage}
                    />
                    <input
                      className="msg-compose-input"
                      value={text}
                      onChange={e => { setText(e.target.value); setSendError('') }}
                      placeholder={`Tulis pesan untuk ${activeThread.peer.name}…`}
                      maxLength={1000}
                      disabled={sending}
                      aria-label="Tulis pesan"
                    />
                    <button
                      type="submit"
                      className="msg-send-btn"
                      disabled={sending || readingImg || (!text.trim() && !attachment)}
                    >
                      {sending ? <LoaderCircle size={15} className="chat-spinner" /> : <Send size={15} />}
                      {sending ? 'Mengirim…' : 'Kirim'}
                    </button>
                  </div>
                </form>
              )}
            </>
          ) : (
            <div className="msg-empty">
              <MessageSquare size={32} />
              <h3>Pilih percakapan</h3>
              <p>
                Pilih percakapan di sebelah kiri atau buka halaman detail laporan barang untuk menghubungi pelapor, penemu, atau petugas.
              </p>
              <Link className="msg-action-btn is-primary" to="/">Lihat Daftar Barang</Link>
            </div>
          )}
        </section>
      </div>

      {lightboxSrc && (
        <div
          className="msg-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau gambar lampiran"
          onClick={e => { if (e.target === e.currentTarget) setLightboxSrc('') }}
        >
          <button
            type="button"
            className="msg-lightbox-close"
            aria-label="Tutup gambar"
            onClick={() => setLightboxSrc('')}
          >
            <X size={20} />
          </button>
          <img src={lightboxSrc} alt="Gambar lampiran ukuran penuh" />
        </div>
      )}
    </Need>
  )
}
