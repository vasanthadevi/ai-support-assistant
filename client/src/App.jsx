import { useEffect, useRef, useState } from 'react'

export default function App() {
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [error, setError] = useState(null)
  const [ttft, setTtft] = useState(null) // time-to-first-token, ms
  const bottomRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isStreaming])

  // Append streamed text to the last (assistant) message.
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
    // Add the user turn plus an empty assistant bubble we'll fill as tokens arrive.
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
        body: JSON.stringify({ messages: nextMessages }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || `Request failed (${res.status})`)
      }

      // Read the SSE stream chunk by chunk. EventSource only does GET, so we
      // parse the `data: ...` lines ourselves from the response body.
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        // SSE messages are separated by a blank line.
        const parts = buffer.split('\n\n')
        buffer = parts.pop() // keep any incomplete trailing message

        for (const part of parts) {
          const line = part.replace(/^data: /, '')
          if (!line) continue
          const evt = JSON.parse(line)
          if (evt.error) throw new Error(evt.error)
          if (evt.done) continue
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
      // Drop the empty assistant bubble if nothing streamed into it.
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
    <div className="app">
      <header className="header">
        <h1>AI Support Assistant</h1>
        <span className="badge">milestone 3 · streaming</span>
        {ttft !== null && <span className="ttft">first token: {ttft}ms</span>}
      </header>

      <main className="chat">
        {messages.length === 0 && (
          <p className="empty">Ask anything to test the round-trip.</p>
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
  )
}
