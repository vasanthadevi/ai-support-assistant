import 'dotenv/config' // loads server/.env into process.env before anything else
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import Anthropic from '@anthropic-ai/sdk'
import { pool, initDb, searchDocs, lookupOrder } from './db.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const app = express()
const PORT = process.env.PORT || 3001

// The SDK reads ANTHROPIC_API_KEY from the environment automatically.
const anthropic = new Anthropic()

// The model does the work. Opus 4.8 is the most capable; if you want cheaper,
// faster iterations while developing, swap this to "claude-haiku-4-5".
const MODEL = 'claude-opus-4-8'

const SYSTEM_PROMPT =
  'You are a friendly, concise customer support assistant for Nimbus, a note-taking app. ' +
  'For questions about how Nimbus works — features, plans, policies, troubleshooting — ' +
  'use search_docs and base your reply on what it returns, citing the document titles. ' +
  'For questions about a specific order (e.g. "where is order #1042?"), use lookup_order. ' +
  'If the docs or order data do not cover it, say so rather than guessing. ' +
  'Only help with Nimbus-related questions. If asked about something unrelated to Nimbus ' +
  '(general knowledge, other products, coding help, writing tasks), politely decline in one ' +
  'sentence and steer back to how you can help with Nimbus.'

// Guardrails on what a request may contain.
const MAX_MESSAGE_CHARS = 2000
const MAX_MESSAGES = 50

// Two tools. The model decides which to call (or both) based on the question.
const TOOLS = [
  {
    name: 'search_docs',
    description:
      'Search the Nimbus help documentation. Use this whenever the user asks about ' +
      'how the product works, its features, pricing/plans, policies, or troubleshooting.',
    input_schema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search keywords or the user question',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'lookup_order',
    description:
      'Look up the status of a specific customer order by its order number. ' +
      'Use this when the user asks about the status, shipping, or ETA of an order.',
    input_schema: {
      type: 'object',
      properties: {
        order_number: {
          type: 'integer',
          description: 'The order number, e.g. 1042',
        },
      },
      required: ['order_number'],
    },
  },
]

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
  if (messages.length > MAX_MESSAGES) {
    return res.status(400).json({ error: 'This conversation is too long. Start a new chat.' })
  }
  const latest = messages[messages.length - 1]
  if (typeof latest.content !== 'string' || latest.content.length > MAX_MESSAGE_CHARS) {
    return res
      .status(400)
      .json({ error: `Message is too long (max ${MAX_MESSAGE_CHARS} characters).` })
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

  // If the user closes the tab mid-answer, abort the Claude stream so we stop
  // generating (and paying for) tokens nobody will see.
  let aborted = false
  let currentStream = null
  req.on('close', () => {
    if (!res.writableEnded) {
      aborted = true
      currentStream?.abort()
    }
  })

  try {
    // The agentic loop: keep calling Claude until it stops asking for tools.
    // Each pass streams any text to the client. If the model wants to search
    // the docs, we run the search, feed results back, and loop again.
    const working = [...messages]
    let fullText = ''
    let inTokens = 0
    let outTokens = 0

    while (true) {
      const stream = anthropic.messages.stream({
        model: MODEL,
        max_tokens: 1024,
        system: SYSTEM_PROMPT,
        tools: TOOLS,
        messages: working,
      })
      currentStream = stream

      stream.on('text', (delta) => {
        fullText += delta
        res.write(`data: ${JSON.stringify({ text: delta })}\n\n`)
      })

      let final
      try {
        final = await stream.finalMessage()
      } catch (streamErr) {
        if (aborted) return // client left — stop quietly, don't save a partial
        throw streamErr
      }
      inTokens += final.usage.input_tokens
      outTokens += final.usage.output_tokens

      // Not asking for a tool → this is the final answer, stop looping.
      if (final.stop_reason !== 'tool_use') break

      // Append the assistant turn (which contains the tool_use blocks).
      working.push({ role: 'assistant', content: final.content })

      // Run every tool the model requested and collect the results.
      const toolResults = []
      for (const block of final.content) {
        if (block.type !== 'tool_use') continue

        let resultText
        let chip

        if (block.name === 'search_docs') {
          const results = await searchDocs(block.input.query)
          chip = results.map((r) => r.title) // one chip per doc
          resultText = results.length
            ? results.map((r) => `## ${r.title}\n${r.content}`).join('\n\n')
            : 'No matching documentation found.'
        } else if (block.name === 'lookup_order') {
          const n = block.input.order_number
          const order = await lookupOrder(n)
          chip = ['Order #' + n]
          resultText = order
            ? `Order #${order.order_number}\nCustomer: ${order.customer}\n` +
              `Item: ${order.item}\nStatus: ${order.status}\nETA: ${order.eta ?? 'n/a'}`
            : `No order found with number ${n}.`
        } else {
          chip = []
          resultText = `Unknown tool: ${block.name}`
        }

        // Show the user what the assistant consulted (source chips).
        res.write(`data: ${JSON.stringify({ sources: chip })}\n\n`)
        toolResults.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: resultText,
        })
      }

      // Send the tool results back as a user turn and loop for the answer.
      working.push({ role: 'user', content: toolResults })
    }

    // Save the assistant's final reply so the conversation persists.
    await pool.query(
      'INSERT INTO messages (conversation_id, role, content) VALUES ($1, $2, $3)',
      [convId, 'assistant', fullText],
    )

    const cost = (inTokens * 5 + outTokens * 25) / 1_000_000
    console.log(
      `tokens in=${inTokens} out=${outTokens} · cost=$${cost.toFixed(5)}`,
    )

    // Surface the real cost to the UI so it's visible, not just in the logs.
    res.write(
      `data: ${JSON.stringify({
        usage: { in: inTokens, out: outTokens, cost: Number(cost.toFixed(5)) },
      })}\n\n`,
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

// In production (e.g. inside the Docker image) there is no Vite dev server, so
// Express serves the built React app. In dev, Vite serves it and proxies /api.
if (process.env.NODE_ENV === 'production') {
  const clientDist = path.join(__dirname, '..', 'client', 'dist')
  app.use(express.static(clientDist))
  // SPA fallback: any non-API route returns index.html. Registered after the
  // /api routes, so those still take precedence.
  app.get(/^(?!\/api).*/, (req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'))
  })
}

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
