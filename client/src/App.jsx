import { useEffect, useRef, useState } from 'react'

export default function App() {
  const [messages, setMessages] = useState([])
  const [conversations, setConversations] = useState([])
  const [conversationId, setConversationId] = useState(null)
  const [input, setInput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [error, setError] = useState(null)
  const [ttft, setTtft] = useState(null) // time-to-first-token, ms
  const bottomRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isStreaming])

  // Load the sidebar's list of past conversations on first render.
  useEffect(() => {
    refreshConversations()
  }, [])

  async function refreshConversations() {
    const res = await fetch('/api/conversations')
    if (res.ok) setConversations(await res.json())
  }

  function newChat() {
    setMessages([])
    setConversationId(null)
    setError(null)
    setTtft(null)
  }

  async function openConversation(id) {
    const res = await fetch(`/api/conversations/${id}/messages`)
    if (!res.ok) return
    setMessages(await res.json())
    setConversationId(id)
    setError(null)
    setTtft(null)
  }

  function appendToLast(delta) {
    setMessages((m) => {
      const copy = [...m]
      const last = copy[copy.length - 1]
      copy[copy.length - 1] = { ...last, content: last.content + delta }
      return copy
    })
  }

  async function sendMessage(e) {
    e.preventDefault()
    const text = input.trim()
    if (!text || isStreaming) return

    const nextMessages = [...messages, { role: 'user', content: text }]
    setMessages([...nextMessages, { role: 'assistant', content: '' }])
    setInput('')
    setIsStreaming(true)
    setError(null)
    setTtft(null)

    const started = performance.now()
    let gotFirstToken = false

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: nextMessages, conversationId }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || `Request failed (${res.status})`)
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        const parts = buffer.split('\n\n')
        buffer = parts.pop()

        for (const part of parts) {
          const line = part.replace(/^data: /, '')
          if (!line) continue
          const evt = JSON.parse(line)
          if (evt.error) throw new Error(evt.error)
          if (evt.done) continue
          // First event: the server tells us the conversation id.
          if (evt.conversationId) {
            setConversationId(evt.conversationId)
            if (evt.isNew) refreshConversations() // show the new chat in the sidebar
            continue
          }
          // The server tells us which docs it searched — accumulate the
          // unique set (the model may search more than once).
          if (evt.sources) {
            setMessages((m) => {
              const copy = [...m]
              const last = copy[copy.length - 1]
              const merged = [...new Set([...(last.sources ?? []), ...evt.sources])]
              copy[copy.length - 1] = { ...last, sources: merged }
              return copy
            })
            continue
          }
          if (evt.text) {
            if (!gotFirstToken) {
              gotFirstToken = true
              setTtft(Math.round(performance.now() - started))
            }
            appendToLast(evt.text)
          }
        }
      }
    } catch (err) {
      setError(err.message)
      setMessages((m) => {
        const last = m[m.length - 1]
        if (last?.role === 'assistant' && last.content === '') return m.slice(0, -1)
        return m
      })
    } finally {
      setIsStreaming(false)
    }
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <button className="new-chat" onClick={newChat}>
          + New chat
        </button>
        <nav className="conv-list">
          {conversations.map((c) => (
            <button
              key={c.id}
              className={`conv-item ${c.id === conversationId ? 'active' : ''}`}
              onClick={() => openConversation(c.id)}
            >
              {c.title}
            </button>
          ))}
          {conversations.length === 0 && <p className="conv-empty">No chats yet</p>}
        </nav>
      </aside>

      <div className="app">
        <header className="header">
          <h1>AI Support Assistant</h1>
          <span className="badge">milestone 6 · docs + orders</span>
          {ttft !== null && <span className="ttft">first token: {ttft}ms</span>}
        </header>

        <main className="chat">
          {messages.length === 0 && (
            <p className="empty">Ask anything — your chats are saved.</p>
          )}
          {messages.map((m, i) => {
            const isLast = i === messages.length - 1
            const streamingThis = isStreaming && isLast && m.role === 'assistant'
            return (
              <div key={i} className={`message ${m.role}`}>
                <span className="who">{m.role === 'user' ? 'You' : 'Assistant'}</span>
                <p>
                  {m.content}
                  {streamingThis && <span className="cursor" />}
                </p>
                {m.sources?.length > 0 && (
                  <div className="sources">
                    {m.sources.map((s, j) => (
                      <span key={j} className="source-chip">
                        📄 {s}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
          {error && <p className="error">Something went wrong: {error}</p>}
          <div ref={bottomRef} />
        </main>

        <form className="composer" onSubmit={sendMessage}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type a message…"
            autoFocus
          />
          <button type="submit" disabled={!input.trim() || isStreaming}>
            Send
          </button>
        </form>
      </div>
    </div>
  )
}
