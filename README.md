# AI Support Assistant

A real-time AI customer-support assistant: streaming chat over the Claude API that **searches a knowledge base and looks up live order data mid-conversation**, cites its sources, and refuses to guess when it doesn't know — with persistent history and per-message cost tracking.

> Project 1 of a 12-week Forward Deployed Engineer portfolio.

🔗 **Live demo:** _<!-- add Railway/Render URL after deploy -->_
🎥 **Demo video:** _<!-- add Loom/YouTube link -->_

---

## In plain English

Think of the little chat box on a company's help page. Usually those bots either make
up answers or can't see your real account, so they're not much use.

This project is a **support chat that actually looks things up before it answers**. You
type a question and it:

1. **Answers live**, word by word, as it thinks — like a person typing back to you.
2. **Decides on its own where to look** — it searches the company's help articles for a
   "how do I…" question, or checks your live order for "where's my order #1042?".
3. **Only tells you what it can back up** — it shows which document it used, and says
   *"I couldn't find that"* instead of guessing. It won't answer off-topic questions.
4. **Remembers past chats** and even shows what each answer cost to generate.

Think of it as a **support agent with a help binder and an orders screen** who only
tells you things they can actually look up — and never bluffs. That "look it up, cite
it, don't guess" honesty is the whole point.

*(The rest of this README is the technical detail behind that.)*

## What it does

- **Streaming answers** — tokens render word-by-word as Claude generates them (SSE), first token in ~1.7s.
- **Tool use with citations** — the model decides when to call `search_docs` (a Postgres knowledge base) or `lookup_order` (live order data), and shows which sources it used.
- **Grounded, not hallucinated** — answers only from retrieved docs/data; says "I couldn't find that" otherwise; declines off-topic requests.
- **Persistent history** — conversations saved in Postgres, with a sidebar to reopen past chats.
- **Cost visible** — every reply shows tokens in/out and dollar cost, with a running total per chat.

## Architecture

```mermaid
flowchart TD
    User(("User"))
    Client["React client (Vite)<br/>streaming chat UI"]
    Server["Express server<br/>SSE + tool loop"]
    Claude["Claude API<br/>claude-opus-4-8"]
    PG[("Postgres<br/>conversations · messages<br/>docs · orders")]

    User <-->|SSE stream| Client
    Client <-->|POST /api/chat| Server
    Server <-->|messages + 2 tool defs| Claude
    Claude -.->|"tool_use → run tool → tool_result (loop)"| Server
    Server <-->|search_docs / lookup_order / save| PG
```

**How one request flows:** the client POSTs the conversation to `/api/chat` and reads back a Server-Sent Events stream. The server calls Claude with the message history plus two tool definitions. If Claude returns `stop_reason: "tool_use"`, the server runs the requested tool against Postgres, feeds the result back, and loops — until Claude produces a final answer, which streams token-by-token to the client. User and assistant messages are persisted; the consulted doc titles and the token cost are streamed alongside the text.

## Tech stack

| Layer | Choice |
| --- | --- |
| Client | React + Vite |
| Server | Node + Express (SSE streaming) |
| AI | Claude API (`claude-opus-4-8`) — streaming + tool use |
| Data | PostgreSQL (`pg`) — full-text doc search, relational history |
| Deploy | Docker (multi-stage) + docker-compose |

## Metrics

| Metric | Value |
| --- | --- |
| Time-to-first-token | ~1.7s (Opus 4.8) |
| Cost per message (with tools) | ~$0.017 (2 model calls + retrieved docs) |
| Cost per plain message (no tools) | ~$0.001 |

## Run locally

**Option A — Docker (app + Postgres, one command):**

```bash
# put your key in server/.env first (see below)
docker compose up --build
```
App at http://localhost:3001

**Option B — native (requires local Postgres):**

```bash
createdb ai_support_assistant
npm install
npm run dev
```
Client http://localhost:5173 · Server http://localhost:3001

`server/.env`:
```
ANTHROPIC_API_KEY=sk-ant-...
DATABASE_URL=postgresql://<user>@localhost:5432/ai_support_assistant
```

The schema and a small demo knowledge base + orders are auto-created on first run.

## Decisions & trade-offs

- **Keyword search now, vector search later.** Doc search uses Postgres full-text (OR-ing query terms for recall). It's fast to ship and needs no extra infra, but won't match paraphrases ("get my stuff out" → the *export* doc). Semantic search with pgvector is the next project.
- **SSE, not WebSockets.** Token delivery is one-way (server → client), so Server-Sent Events over plain HTTP is simpler than a WebSocket and needs no extra protocol.
- **Two kinds of memory.** Postgres is the durable record, but Claude's API is stateless — so the full message array is resent on every call for in-context memory. The database persists *across sessions*; the resent array gives the model context *within a call*.
- **Persist visible text, not raw tool blocks.** Reopening a chat restores the answer the user saw, not the internal `tool_use`/`tool_result` blocks. Simpler storage; the trade-off is tool context isn't reconstructed on reload.
- **Cost is a first-class concern.** Tool use costs ~17× a plain message (two model calls + retrieved content in the prompt), so the app streams the cost to the UI and aborts the model stream if the user disconnects — you stop paying for tokens nobody will read.
- **One container serves everything.** In production Express serves the built React app *and* the API from a single origin (no CORS, one deploy unit); in dev, Vite serves the client and proxies `/api`.

## Build log

Built in 8 milestones, one commit each — see the git history: skeleton → live API → streaming → persistence → tool #1 (docs) → tool #2 (orders) → guardrails/cost → deploy.
