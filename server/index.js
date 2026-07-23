import 'dotenv/config' // loads server/.env into process.env before anything else
import express from 'express'
import Anthropic from '@anthropic-ai/sdk'

const app = express()
const PORT = process.env.PORT || 3001

// The SDK reads ANTHROPIC_API_KEY from the environment automatically.
// We loaded it from server/.env via `node --env-file-if-exists=.env`.
const anthropic = new Anthropic()

// The model does the work. Opus 4.8 is the most capable; if you want cheaper,
// faster iterations while developing, swap this to "claude-haiku-4-5".
const MODEL = 'claude-opus-4-8'

// The system prompt sets the assistant's role and scopes what it will answer.
const SYSTEM_PROMPT =
  'You are a friendly, concise customer support assistant for a small software product. ' +
  'Answer clearly and briefly. If you do not know something, say so rather than guessing.'

app.use(express.json())

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' })
})

app.post('/api/chat', async (req, res) => {
  const { messages } = req.body

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages must be a non-empty array' })
  }

  // Server-Sent Events: a long-lived response we write to as tokens arrive,
  // instead of building the whole reply and returning it at once.
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders?.()

  try {
    // .stream() instead of .create() — same arguments, but the SDK now exposes
    // the response incrementally. The API is still stateless; we resend history.
    const stream = anthropic.messages.stream({
      model: MODEL,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages,
    })

    // Fires once per token chunk. Each `data: ...` line is one SSE message.
    stream.on('text', (delta) => {
      res.write(`data: ${JSON.stringify({ text: delta })}\n\n`)
    })

    // Wait for completion to read final usage (streaming still reports it).
    const final = await stream.finalMessage()
    const { input_tokens, output_tokens } = final.usage
    const cost = (input_tokens * 5 + output_tokens * 25) / 1_000_000
    console.log(
      `tokens in=${input_tokens} out=${output_tokens} · cost=$${cost.toFixed(5)}`,
    )

    // Tell the client the stream is finished, then close the connection.
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`)
    res.end()
  } catch (err) {
    console.error('Claude API error:', err.status ?? '', err.message)
    // Headers are already sent, so we can't change the status code — send the
    // error as a final SSE message and let the client surface it.
    res.write(
      `data: ${JSON.stringify({ error: 'The assistant is temporarily unavailable.' })}\n\n`,
    )
    res.end()
  }
})

app.listen(PORT, () => {
  console.log(`server listening on http://localhost:${PORT}`)
})
