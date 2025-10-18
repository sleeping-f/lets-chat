import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'

const API = (path) => `${import.meta.env.VITE_API_BASE || 'http://localhost:4000'}${path}`

function useInterval(fn, ms) {
  useEffect(() => {
    if (!ms) return undefined
    const id = setInterval(fn, ms)
    return () => clearInterval(id)
  }, [fn, ms])
}

function App() {
  const [name, setName] = useState(() => localStorage.getItem('lc_name') || '')
  const [id, setId] = useState(() => localStorage.getItem('lc_id') || '')
  const [customId, setCustomId] = useState(() => localStorage.getItem('lc_custom_id') || '')
  const [password, setPassword] = useState(() => localStorage.getItem('lc_password') || '')
  const [passwordSaved, setPasswordSaved] = useState(false)
  const [profileError, setProfileError] = useState('')
  const [allUsers, setAllUsers] = useState([])
  const [q, setQ] = useState('')
  const [messages, setMessages] = useState([])
  const [msgText, setMsgText] = useState('')
  const [peer, setPeer] = useState(() => {
    try {
      const stored = localStorage.getItem('lc_peer')
      return stored ? JSON.parse(stored) : null
    } catch (error) {
      console.error(error)
      return null
    }
  })
  const [mode, setMode] = useState(() => localStorage.getItem('lc_mode') || 'world')
  const [flash, setFlash] = useState(false)
  const [copied, setCopied] = useState(false)
  const messagesEnd = useRef(null)
  const resetScrollRef = useRef(true)
  const lastMessageIdRef = useRef(null)
  const lastMessageCountRef = useRef(0)

  useEffect(() => {
    fetchUsers()
    fetchMessages({ force: true })
  }, [])

  useInterval(() => {
    if (id) {
      fetch(API('/api/users/ping'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id })
      }).catch((error) => {
        console.error('ping failed', error)
      })
    }
    fetchUsers()
    if (mode === 'dm' && peer) {
      fetchMessagesForPeer(peer.id)
    } else {
      fetchMessages()
    }
  }, 3000)

  useEffect(() => {
    if (!copied) return undefined
    const timer = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    if (!passwordSaved) return undefined
    const timer = setTimeout(() => setPasswordSaved(false), 2000)
    return () => clearTimeout(timer)
  }, [passwordSaved])

  const commitMessages = useCallback((data, options = {}) => {
    setMessages(data)
    const lastId = data.length ? data[data.length - 1].id : null
    const changed = lastId !== lastMessageIdRef.current || data.length !== lastMessageCountRef.current
    if (options.force || resetScrollRef.current || changed) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          messagesEnd.current?.scrollIntoView({ behavior: options.force || resetScrollRef.current ? 'smooth' : 'instant' })
        })
      })
    }
    lastMessageIdRef.current = lastId
    lastMessageCountRef.current = data.length
    resetScrollRef.current = false
  }, [])

  async function fetchUsers() {
    try {
      const res = await fetch(API('/api/users'))
      if (!res.ok) throw new Error('Failed to load users')
      const data = await res.json()
      setAllUsers(data)
    } catch (error) {
      console.error('users fetch failed', error)
    }
  }

  async function fetchMessages(options = {}) {
    try {
      const res = await fetch(API('/api/messages'))
      if (!res.ok) throw new Error('Failed to load messages')
      const data = await res.json()
      commitMessages(data, options)
    } catch (error) {
      console.error('messages fetch failed', error)
    }
  }

  async function fetchMessagesForPeer(peerId, options = {}) {
    try {
      const res = await fetch(API(`/api/messages?userId=${encodeURIComponent(id)}&peerId=${encodeURIComponent(peerId)}`))
      if (!res.ok) throw new Error('Failed to load private messages')
      const data = await res.json()
      commitMessages(data, options)
    } catch (error) {
      console.error('private messages fetch failed', error)
    }
  }

  function selectPeer(u) {
    setPeer(u)
    localStorage.setItem('lc_peer', JSON.stringify(u))
    setMode('dm')
    localStorage.setItem('lc_mode', 'dm')
    setFlash(true)
    setTimeout(() => setFlash(false), 600)
    resetScrollRef.current = true
    if (id) fetchMessagesForPeer(u.id, { force: true })
  }

  function backToWorld() {
    setPeer(null)
    localStorage.removeItem('lc_peer')
    setMode('world')
    localStorage.setItem('lc_mode', 'world')
    setFlash(true)
    setTimeout(() => setFlash(false), 400)
    resetScrollRef.current = true
    fetchMessages({ force: true })
  }

  async function createUser(e) {
    e.preventDefault()
    if (!name.trim()) return
    setProfileError('')
    try {
      const payload = { name: name.trim() }
      if (customId.trim()) payload.id = customId.trim()
      if (password.trim()) payload.password = password.trim()
      const res = await fetch(API('/api/users'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      })
      if (!res.ok) {
        if (res.status === 409) throw new Error('That ID is already taken. Try another one.')
        if (res.status === 400) throw new Error('Pick an ID that is at least 4 characters long.')
        throw new Error('Failed to save user')
      }
      const data = await res.json()
      const previousId = id
      if (data.id) {
        setId(data.id)
        localStorage.setItem('lc_id', data.id)
        setCustomId(data.id)
        localStorage.setItem('lc_custom_id', data.id)
        if (peer && peer.id === previousId) {
          const updatedPeer = { ...peer, id: data.id }
          setPeer(updatedPeer)
          localStorage.setItem('lc_peer', JSON.stringify(updatedPeer))
        }
      }
      localStorage.setItem('lc_name', name.trim())
      if (password.trim()) {
        localStorage.setItem('lc_password', password.trim())
        setPasswordSaved(true)
      } else {
        localStorage.removeItem('lc_password')
      }
      fetchUsers()
    } catch (error) {
      console.error('create user failed', error)
      setProfileError(error.message || 'Unable to save profile right now.')
    }
  }

  async function sendMessage(e) {
    e.preventDefault()
    const trimmed = msgText.trim()
    if (!trimmed) return
    const payload = { user_id: id || null, name: name || 'anon', message: trimmed }
    if (peer) payload.recipient_id = peer.id
    try {
      const res = await fetch(API('/api/messages'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      })
      if (!res.ok) throw new Error('Failed to send message')
      setMsgText('')
      if (peer) fetchMessagesForPeer(peer.id, { force: true })
      else fetchMessages({ force: true })
    } catch (error) {
      console.error('send message failed', error)
    }
  }

  function handleSearch(e) {
    e.preventDefault()
  }

  async function copyId() {
    if (!id || !navigator?.clipboard) return
    try {
      await navigator.clipboard.writeText(id)
      setCopied(true)
    } catch (error) {
      console.error('copy id failed', error)
    }
  }

  const activeCount = allUsers.filter((u) => u.active).length
  const totalUsers = allUsers.length
  const filteredUsers = useMemo(() => {
    const term = q.trim().toLowerCase()
    if (!term) return allUsers
    return allUsers.filter((u) => {
      const nameMatch = u.name?.toLowerCase().includes(term)
      const idMatch = u.id?.toLowerCase().includes(term)
      return nameMatch || idMatch
    })
  }, [allUsers, q])
  const isDM = mode === 'dm' && !!peer
  const isSelfChannel = isDM && peer?.id === id
  const chipLabel = isSelfChannel ? 'Personal note' : isDM ? 'Private channel' : 'World broadcast'
  const modeClass = isSelfChannel ? 'self-mode' : isDM ? 'dm-mode' : 'world-mode'
  const contextTitle = isSelfChannel ? 'Personal notebook' : isDM ? `Direct with ${peer?.name}` : 'World broadcast'
  const contextDescription = isSelfChannel
    ? 'Only you can read these notes when using this ID and password.'
    : isDM
      ? `Only you and ${peer?.name} can view this conversation.`
      : 'Everyone tuned in sees your message instantly.'
  return (
    <div className="app-shell">
      <header className="hero">
        <div className="hero-copy">
          <span className="spark">Live network</span>
          <h1>Let&apos;s Chat</h1>
          <p>Broadcast with the world or slip into focused conversations. Your custom ID keeps everything tied to you.</p>
        </div>
        <div className="hero-status">
          <div className={`status-card ${modeClass}`}>
            <span className="label">Current mode</span>
            <strong>{contextTitle}</strong>
            <p>{contextDescription}</p>
          </div>
          <div className="status-card world-highlight">
            <span className="label">Tap the globe</span>
            <strong>{activeCount}</strong>
            <p>{totalUsers} people connected right now.</p>
          </div>
        </div>
      </header>

      <div className="body-grid">
        <aside className="panel people-panel" style={{ '--delay': '0.05s' }}>
          <div className="panel-header">
            <div>
              <h2>Directory</h2>
              <p>Browse everyone in real time, see who is active, and open a private room.</p>
            </div>
            <button type="button" className="world-link" onClick={backToWorld}>
              <span className="icon" aria-hidden="true">🌍</span>
              <span>World chat</span>
            </button>
          </div>
          <form className="search-row" onSubmit={handleSearch}>
            <input placeholder="Search by name or id" value={q} onChange={(e) => setQ(e.target.value)} />
            <button type="submit" className="button-ghost">Search</button>
          </form>
          <div className="people-scroll">
            {filteredUsers.map((u) => {
              const selected = peer && peer.id === u.id
              const isSelf = id && u.id === id
              return (
                <button
                  type="button"
                  key={u.id}
                  className={`person ${u.active ? 'online' : ''} ${selected ? 'selected' : ''} ${isSelf ? 'self' : ''}`}
                  onClick={() => selectPeer(u)}
                  aria-pressed={selected}
                >
                  <div className="avatar">{u.name?.[0]?.toUpperCase() || 'A'}</div>
                  <div className="meta">
                    <div className="name">{u.name}{isSelf ? ' (you)' : ''}</div>
                    <div className="id">{u.id}</div>
                  </div>
                  <div className="status" title={u.active ? 'Active' : 'Away'}>{u.active ? '●' : '○'}</div>
                </button>
              )
            })}
          </div>
        </aside>

        <section className={`panel chat-panel ${modeClass}`} style={{ '--delay': '0.1s' }}>
          <div className={`chat-top ${modeClass} ${flash ? 'flash' : ''}`}>
            <div>
              <span className={`chip ${modeClass}`}>{chipLabel}</span>
              <h2>{isSelfChannel ? 'Message yourself' : isDM ? `Conversation with ${peer?.name}` : 'World chat stream'}</h2>
            </div>
            <div className="mode-switch">
              <button
                type="button"
                className={`world-control ${mode !== 'dm' ? 'active' : ''}`}
                onClick={backToWorld}
              >
                🌍 World
              </button>
              <button
                type="button"
                className={mode === 'dm' ? 'active' : ''}
                disabled={!peer}
                onClick={() => {
                  if (!peer) return
                  setMode('dm')
                  localStorage.setItem('lc_mode', 'dm')
                  resetScrollRef.current = true
                  fetchMessagesForPeer(peer.id, { force: true })
                  setFlash(true)
                  setTimeout(() => setFlash(false), 400)
                }}
              >
                🔒 Direct
              </button>
            </div>
          </div>

          <div className="messages" role="log">
            {messages.length === 0 ? (
              <div className="empty-state">
                <strong>No messages yet</strong>
                <span>
                  {isSelfChannel
                    ? 'Leave yourself a quick reminder — it stays visible only to you.'
                    : isDM
                      ? 'Send the first private note and invite the other person to respond.'
                      : 'Kick off the conversation with a hello — everyone tuned in will see it.'}
                </span>
              </div>
            ) : (
              messages.map((m) => {
                const isPrivate = !!m.recipient_id
                const mine = m.user_id === id
                const isSelfNote = isSelfChannel && mine
                const cls = `message ${isPrivate ? 'private' : 'public'} ${mine ? 'mine' : ''} ${isSelfNote ? 'self-note' : ''}`
                const created = m.created_at ? new Date(m.created_at) : null
                const timeLabel = created && !Number.isNaN(created.valueOf())
                  ? created.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                  : ''
                return (
                  <div className={cls} key={m.id}>
                    <div className="m-head">
                      <div className="sender">
                        <strong>
                          {isSelfNote ? 'You' : m.name}
                          {isSelfNote ? <span className="badge personal">self</span> : isPrivate ? <span className="badge">private</span> : null}
                        </strong>
                        {m.user_id ? <span className="sender-id">{m.user_id}</span> : null}
                      </div>
                      <span className="time">{timeLabel}</span>
                    </div>
                    <div className="m-body">{m.message}</div>
                  </div>
                )
              })
            )}
            <div ref={messagesEnd} />
          </div>

          <form className={`composer ${isDM ? 'dm' : ''} ${isSelfChannel ? 'self' : ''}`} onSubmit={sendMessage}>
            <input
              placeholder={isSelfChannel ? 'Leave a note for future you...' : isDM ? `Send a note to ${peer?.name}` : 'Say something to the world...'}
              value={msgText}
              onChange={(e) => setMsgText(e.target.value)}
            />
            <button type="submit" className="button-primary">Send</button>
          </form>
        </section>

        <aside className="panel detail-panel" style={{ '--delay': '0.15s' }}>
          <div className="profile-card">
            <h2>Your space</h2>
            <p>Create your custom ID and password so teammates can find you instantly.</p>
            <form className="identity-form" onSubmit={createUser}>
              <input placeholder="Display name" value={name} onChange={(e) => setName(e.target.value)} />
              <input placeholder="Choose your chat ID" value={customId} onChange={(e) => setCustomId(e.target.value)} />
              <input type="password" placeholder="Set a password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <button type="submit" className="button-primary">Save profile</button>
            </form>
            {profileError ? <div className="profile-feedback error">{profileError}</div> : null}
            {passwordSaved ? <div className="profile-feedback success">Password updated locally.</div> : null}
            <p className="form-note">Your ID and password are stored securely on the backend, and a copy lives locally for quick login.</p>
            <div className="id-card">
              <div>
                <span className="label">Your ID</span>
                <strong title={id || 'Not created yet'}>{id || 'Not created yet'}</strong>
              </div>
              <button type="button" className="button-ghost" disabled={!id} onClick={copyId}>
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          {isDM && !isSelfChannel && (
            <div className="peer-card">
              <span className="label">Direct channel</span>
              <strong>{peer?.name}</strong>
              <p>Only visible to you and {peer?.name}. Switch back to the world feed anytime.</p>
            </div>
          )}

          {isSelfChannel && (
            <div className="peer-card self">
              <span className="label">Personal board</span>
              <strong>Just you</strong>
              <p>Use this space to jot ideas, reminders, or drafts. No one else will ever see them.</p>
            </div>
          )}

          <div className="info-card">
            <h3>Tips</h3>
            <ul className="tips">
              <li>Presence pings every 3 seconds to keep active status fresh.</li>
              <li>Hit the glowing globe or World button anytime to rejoin the main chat.</li>
              <li>Need privacy? Select anyone in the directory to start a direct channel.</li>
            </ul>
          </div>
        </aside>
      </div>

      <footer className="app-footer">Developed by Md. Farhan Sadique | 2025 Let&apos;s Chat. Built for joyful conversations.</footer>
    </div>
  )
}

export default App
