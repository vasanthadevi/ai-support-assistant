import 'dotenv/config' // loads server/.env into process.env before anything else
import express from 'express'
import Anthropic from '@anthropic-ai/sdk'
import { pool, initDb } from './db.js'

const app = express()
const PORT = process.env.PORT || 3001

// The SDK reads ANTHROPIC_API_KEY from the environment automatically.
const anthropic = new Anthropic()

// The model does the work. Opus 4.8 is the most capable; if you want cheaper,
// faster iterations while developing, swap this to "claude-haiku-4-5".
const MODEL = 'claude-opus-4-8'

const SYSTEM_PROMPT =
  'You are a friendly, concise customer support assistant for a small software product. ' +
  'Answer clearly and briefly. If you do not know something, say so rather than guessing.'

app.use(express.json())

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' })
})

// List past conversations for the sidebar, newest first.
app.get('/api/conversations', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT id, title, created_at FROM conversations ORDER BY created_at DESC',
  )
  res.json(rows)
})

// Load one conversation's messages so the client can reopen it.
app.get('/api/conversations/:id/messages', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT role, content FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC',
    [req.params.id],
  )
  res.json(rows)
})

app.post('/api/chat', async (req, res) => {
  const { messages, conversationId } = req.body

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages must be a non-empty array' })
  }

  // Resolve the conversation: reuse the given id if it still exists,
  // otherwise start a new one titled from the first user message.
  let convId = null
  if (conversationId) {
    const { rows } = await pool.query(
      'SELECT id FROM conversations WHERE id = $1',
      [conversationId],
    )
    if (rows.length) convId = rows[0].id
  }
  let isNew = false
  if (convId === null) {
    const title = messages[0].content.slice(0, 60)
    const { rows } = await pool.query(
      'INSERT INTO conversations (title) VALUES ($1) RETURNING id',
      [title],
    )
    convId = rows[0].id
    isNew = true
  }

  // Persist the new user message (the last one the client sent).
  const lastUser = messages[messages.length - 1]
  await pool.query(
    'INSERT INTO messages (conversation_id, role, content) VALUES ($1, $2, $3)',
    [convId, 'user', lastUser.content],
  )

  // SSE headers — a long-lived response we write tokens to as they arrive.
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders?.()

  // First event tells the client which conversation this is (so a new chat
  // gets its id) and whether to refresh the sidebar.
  res.write(`data: ${JSON.stringify({ conversationId: convId, isNew })}\n\n`)

  try {
    const stream = anthropic.messages.stream({
      model: MODEL,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages,
    })

    // Accumulate the full reply so we can save it after streaming finishes.
    let fullText = ''
    stream.on('text', (delta) => {
      fullText += delta
      res.write(`data: ${JSON.stringify({ text: delta })}\n\n`)
    })

    const final = await stream.finalMessage()

    // Save the assistant's reply so the conversation persists.
    await pool.query(
      'INSERT INTO messages (conversation_id, role, content) VALUES ($1, $2, $3)',
      [convId, 'assistant', fullText],
    )

    const { input_tokens, output_tokens } = final.usage
    const cost = (input_tokens * 5 + output_tokens * 25) / 1_000_000
    console.log(
      `tokens in=${input_tokens} out=${output_tokens} · cost=$${cost.toFixed(5)}`,
    )

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`)
    res.end()
  } catch (err) {
    console.error('Claude API error:', err.status ?? '', err.message)
    res.write(
      `data: ${JSON.stringify({ error: 'The assistant is temporarily unavailable.' })}\n\n`,
    )
    res.end()
  }
})

// Ensure the schema exists before we start accepting requests.
initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`server listening on http://localhost:${PORT}`)
    })
  })
  .catch((err) => {
    console.error('failed to init db:', err.message)
    process.exit(1)
  })
