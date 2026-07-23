import { useEffect, useRef, useState } from 'react'

export default function App() {
  const [messages, setMessages] = useState([])
  const [conversations, setConversations] = useState([])
  const [conversationId, setConversationId] = useState(null)
  const [input, setInput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [error, setError] = useState(null)
  const [ttft, setTtft] = useState(null) // time-to-first-token, ms
  const [totalCost, setTotalCost] = useState(0) // running cost for this view
  const lastUserText = useRef(null) // for retry
  const bottomRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isStreaming])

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
    setTotalCost(0)
  }

  async function openConversation(id) {
    const res = await fetch(`/api/conversations/${id}/messages`)
    if (!res.ok) return
    setMessages(await res.json())
    setConversationId(id)
    setError(null)
    setTtft(null)
    setTotalCost(0)
  }

  function updateLast(patch) {
    setMessages((m) => {
      const copy = [...m]
      const last = copy[copy.length - 1]
      copy[copy.length - 1] = { ...last, ...patch(last) }
      return copy
    })
  }

  async function send(text) {
    if (!text || isStreaming) return
    lastUserText.current = text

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
          if (evt.conversationId) {
            setConversationId(evt.conversationId)
            if (evt.isNew) refreshConversations()
            continue
          }
          if (evt.sources) {
            updateLast((last) => ({
              sources: [...new Set([...(last.sources ?? []), ...evt.sources])],
            }))
            continue
          }
          if (evt.usage) {
            updateLast(() => ({ usage: evt.usage }))
            setTotalCost((t) => Number((t + evt.usage.cost).toFixed(5)))
            continue
          }
          if (evt.text) {
            if (!gotFirstToken) {
              gotFirstToken = true
              setTtft(Math.round(performance.now() - started))
            }
            updateLast((last) => ({ content: last.content + evt.text }))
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

  function onSubmit(e) {
    e.preventDefault()
    const text = input.trim()
    if (text) send(text)
  }

  function retry() {
    // Drop the failed user turn so we don't duplicate it, then resend.
    setMessages((m) => {
      const last = m[m.length - 1]
      if (last?.role === 'user') return m.slice(0, -1)
      return m
    })
    if (lastUserText.current) send(lastUserText.current)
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
          <span className="badge">milestone 7 · hardened</span>
          <span className="stats">
            {ttft !== null && <span>first token {ttft}ms</span>}
            {totalCost > 0 && <span>· ${totalCost.toFixed(4)} this chat</span>}
          </span>
        </header>

        <main className="chat">
          {messages.length === 0 && (
            <p className="empty">Ask about Nimbus — plans, features, or an order.</p>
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
                {m.usage && (
                  <span className="msg-cost">
                    {m.usage.in}→{m.usage.out} tok · ${m.usage.cost.toFixed(5)}
                  </span>
                )}
              </div>
            )
          })}
          {error && (
            <p className="error">
              Something went wrong: {error}{' '}
              <button className="retry" onClick={retry}>
                Retry
              </button>
            </p>
          )}
          <div ref={bottomRef} />
        </main>

        <form className="composer" onSubmit={onSubmit}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type a message…"
            maxLength={2000}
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
