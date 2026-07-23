# AI Support Assistant

Real-time AI support assistant — streaming chat over the Claude API with tool use and Postgres-backed conversation memory.

> Project 1 of a 12-week Forward Deployed Engineer portfolio. **Status: Milestone 4 — Postgres persistence (conversations + messages).**

## Stack

- **Client:** React (Vite)
- **Server:** Node / Express
- **AI:** Claude API (streaming + tool use) — _coming in milestone 2–3_
- **DB:** Postgres (`pg`) — `conversations` + `messages` tables, schema auto-created on startup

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
- [ ] 5. Tool #1: docs search with citations
- [ ] 6. Tool #2: live order lookup
- [ ] 7. Guardrails, error handling, cost logging
- [ ] 8. Deploy + demo video

## Metrics

| Metric | Value |
| --- | --- |
| Time-to-first-token | ~1.7s (Opus 4.8, local dev) |
| Cost per conversation | _measured at milestone 7_ |
