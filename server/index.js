import express from 'express'

const app = express()
const PORT = process.env.PORT || 3001

app.use(express.json())

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' })
})

// Milestone 1: hardcoded reply. Milestone 2 swaps this for a real Claude API call.
// The contract is already the real one: client sends the full message history,
// server returns the assistant's next message.
app.post('/api/chat', async (req, res) => {
  const { messages } = req.body

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages must be a non-empty array' })
  }

  const lastUserMessage = messages[messages.length - 1]

  // Simulate model latency so the UI's loading state is honest
  await new Promise((resolve) => setTimeout(resolve, 600))

  res.json({
    role: 'assistant',
    content: `(hardcoded reply) You said: "${lastUserMessage.content}". Once the Claude API is wired in, a real answer streams here.`,
  })
})

app.listen(PORT, () => {
  console.log(`server listening on http://localhost:${PORT}`)
})
