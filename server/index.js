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

  try {
    // This is the whole API call. The conversation history the client sent
    // maps 1:1 onto the Anthropic `messages` format ({role, content}).
    // The API is stateless — we resend the full history every time.
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages,
    })

    // response.content is an array of blocks. For a plain text reply there's
    // one block of type "text" — pull its text out (guard the type).
    const text = response.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('')

    // Log token usage so we always know what a conversation costs.
    // Opus 4.8 pricing: $5 / 1M input tokens, $25 / 1M output tokens.
    const { input_tokens, output_tokens } = response.usage
    const cost = (input_tokens * 5 + output_tokens * 25) / 1_000_000
    console.log(
      `tokens in=${input_tokens} out=${output_tokens} · cost=$${cost.toFixed(5)}`,
    )

    res.json({ role: 'assistant', content: text })
  } catch (err) {
    // The SDK throws typed errors. Surface something useful to the client
    // and log the details for us.
    console.error('Claude API error:', err.status ?? '', err.message)
    if (err.status === 401) {
      return res.status(500).json({ error: 'Server is missing a valid API key.' })
    }
    res.status(500).json({ error: 'The assistant is temporarily unavailable.' })
  }
})

app.listen(PORT, () => {
  console.log(`server listening on http://localhost:${PORT}`)
})
