# AI Support Assistant

Real-time AI support assistant — streaming chat over the Claude API with tool use and Postgres-backed conversation memory.

> Project 1 of a 12-week Forward Deployed Engineer portfolio. **Status: Milestone 7 — guardrails, error handling, cost surfaced in UI.**

## Stack

- **Client:** React (Vite)
- **Server:** Node / Express
- **AI:** Claude API — streaming responses + tool use (`search_docs`)
- **DB:** Postgres (`pg`) — `conversations`, `messages`, and `docs` tables, schema + seed auto-created on startup

## Setup

Requires a local Postgres. Create the database, then set `server/.env`:

```bash
createdb ai_support_assistant
```

`server/.env`:
```
ANTHROPIC_API_KEY=sk-ant-...
DATABASE_URL=postgresql://<user>@localhost:5432/ai_support_assistant
```

## Run locally

```bash
npm install
npm run dev
```

Client: http://localhost:5173 · Server: http://localhost:3001

## Milestones

- [x] 1. Repo + skeleton — chat UI round-trips to Express, hardcoded reply
- [x] 2. Real Claude API call (non-streaming) — with per-conversation token/cost logging
- [x] 3. Token streaming via SSE — live word-by-word rendering + time-to-first-token
- [x] 4. Conversation persistence in Postgres — sidebar of past chats, reopen to restore history
- [x] 5. Tool #1: docs search with citations — full-text search over a docs table, cited in the UI
- [x] 6. Tool #2: live order lookup — orders table, model picks between (or combines) tools
- [x] 7. Guardrails, error handling, cost logging — off-topic decline, input caps, abort-on-disconnect, retry, live cost
- [ ] 8. Deploy + demo video

## Metrics

| Metric | Value |
| --- | --- |
| Time-to-first-token | ~1.7s (Opus 4.8, local dev) |
| Cost per message (with tools) | ~$0.017 (Opus 4.8; tool loop + retrieved docs) |
