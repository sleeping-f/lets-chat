import React, { useEffect, useState, useRef } from 'react'
import './App.css'

const API = (path) => `${import.meta.env.VITE_API_BASE || 'http://localhost:4000'}${path}`

function useInterval(fn, ms) {
  useEffect(() => {
    if (!ms) return
    const id = setInterval(fn, ms)
    return () => clearInterval(id)
  }, [fn, ms])
}

function App() {
  const [name, setName] = useState(() => localStorage.getItem('lc_name') || '')
  const [id, setId] = useState(() => localStorage.getItem('lc_id') || '')
  const [users, setUsers] = useState([])
  const [q, setQ] = useState('')
  const [messages, setMessages] = useState([])
  const [msgText, setMsgText] = useState('')
  const [peer, setPeer] = useState(() => {
    try {
      const p = localStorage.getItem('lc_peer')
      return p ? JSON.parse(p) : null
    } catch (e) { return null }
  }) // selected user for private chat
  const [mode, setMode] = useState(() => (localStorage.getItem('lc_mode') || 'world'))
  const [flash, setFlash] = useState(false)
  const messagesEnd = useRef(null)

  useEffect(() => { fetchUsers(); fetchMessages() }, [])

  useInterval(() => {
    if (id) fetch(API('/api/users/ping'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })
    fetchUsers()
    // fetch messages depending on mode/peer selection
    if (mode === 'dm' && peer) fetchMessagesForPeer(peer.id)
    else fetchMessages()
  }, 5000)

  async function fetchUsers() {
    const res = await fetch(API(`/api/users?q=${encodeURIComponent(q || '')}`))
    const data = await res.json()
    setUsers(data)
  }

  async function fetchMessages() {
    const res = await fetch(API('/api/messages'))
    const data = await res.json()
    setMessages(data)
    // scroll to bottom after messages update
    setTimeout(() => messagesEnd.current?.scrollIntoView({ behavior: 'smooth' }), 50)
  }

  async function fetchMessagesForPeer(peerId) {
    const res = await fetch(API(`/api/messages?userId=${encodeURIComponent(id)}&peerId=${encodeURIComponent(peerId)}`))
    const data = await res.json()
    setMessages(data)
    setTimeout(() => messagesEnd.current?.scrollIntoView({ behavior: 'smooth' }), 50)
  }

  function selectPeer(u) {
    setPeer(u)
    localStorage.setItem('lc_peer', JSON.stringify(u))
    setMode('dm')
    localStorage.setItem('lc_mode', 'dm')
    // flash animation
    setFlash(true); setTimeout(() => setFlash(false), 600)
    if (id) fetchMessagesForPeer(u.id)
  }

  function backToWorld() {
    setPeer(null)
    localStorage.removeItem('lc_peer')
    setMode('world')
    localStorage.setItem('lc_mode', 'world')
    setFlash(true); setTimeout(() => setFlash(false), 400)
    fetchMessages()
  }

  async function createUser(e) {
    e.preventDefault()
    if (!name) return
    const res = await fetch(API('/api/users'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) })
    const data = await res.json()
    if (data.id) setId(data.id)
    // persist
    if (data.id) localStorage.setItem('lc_id', data.id)
    localStorage.setItem('lc_name', name)
    fetchUsers()
  }

  async function sendMessage(e) {
    e.preventDefault()
    if (!msgText) return
    // include recipient_id when peer selected
    const payload = { user_id: id, name: name || 'anon', message: msgText }
    if (peer) payload.recipient_id = peer.id
    await fetch(API('/api/messages'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
    setMsgText('')
    if (peer) fetchMessagesForPeer(peer.id)
    else fetchMessages()
  }

  return (
    <div id="root">
      <header className="topbar">
        <h1>Let's Chat</h1>
        <form onSubmit={createUser} className="user-form">
          <input placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit">Set</button>
          <div className="easy-id">{id ? `Your id: ${id}` : 'No id yet'}</div>
        </form>
      </header>

      <main className="layout">
        <section className="sidebar">
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:8}}>
            <strong>People</strong>
            <button onClick={backToWorld} style={{padding:'6px 8px',borderRadius:8,border:'none',background:'transparent',color:'var(--muted)',cursor:'pointer'}}>Back to World</button>
          </div>
          <div className="search">
            <input placeholder="Search users" value={q} onChange={(e) => { setQ(e.target.value); }} />
            <button onClick={(e) => { e.preventDefault(); fetchUsers() }}>Search</button>
          </div>
          <div className="users-list">
            {users.map(u => (
              <div
                className={`user ${u.active ? 'active' : ''} ${peer && peer.id === u.id ? 'selected' : ''}`}
                key={u.id}
                onClick={() => selectPeer(u)}
                style={{ cursor: 'pointer' }}
              >
                <div className="avatar">{u.name?.[0]?.toUpperCase() || 'A'}</div>
                <div className="meta">
                  <div className="name">{u.name}</div>
                  <div className="id">{u.id}</div>
                </div>
                <div className="status">{u.active ? '\u25cf' : '\u25cb'}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="chat">
          <div className={`chat-header ${flash ? 'flash' : ''}`}>
            <div className={`tabs`}>
              <button className={mode === 'world' ? 'active' : ''} onClick={() => { backToWorld() }}>World</button>
              <button className={mode === 'dm' ? 'active' : ''} disabled={!peer} onClick={() => { if (peer) { setMode('dm'); localStorage.setItem('lc_mode','dm'); setFlash(true); setTimeout(()=>setFlash(false),400) } }}>Direct</button>
            </div>
            <div className="chat-title">
              {mode === 'world' ? <span>World Chat</span> : (peer ? <span>DM with <strong>{peer.name}</strong></span> : <span>No user selected</span>)}
            </div>
          </div>

          <div className="messages" role="log">
            {messages.map((m) => {
              const isPrivate = !!m.recipient_id
              const mine = m.user_id === id
              const cls = `message ${isPrivate ? 'private' : 'public'} ${mine ? 'mine' : ''}`
              return (
                <div className={cls} key={m.id}>
                  <div className="m-head">
                    <strong>{m.name}{isPrivate ? <span className="badge">private</span> : null}</strong>
                    <span className="time">{new Date(m.created_at).toLocaleTimeString()}</span>
                  </div>
                  <div className="m-body">{m.message}</div>
                </div>
              )
            })}
            <div ref={messagesEnd} />
          </div>

          <form className={`composer ${mode === 'dm' ? 'dm' : ''}`} onSubmit={sendMessage}>
            <input placeholder={mode === 'dm' && peer ? `Message ${peer.name}...` : 'Say something to the world...'} value={msgText} onChange={(e) => setMsgText(e.target.value)} />
            <button type="submit">Send</button>
          </form>
        </section>
      </main>

      <footer className="foot">Public world chat — be kind. Active status updates every 5s.</footer>
    </div>
  )
}

export default App
