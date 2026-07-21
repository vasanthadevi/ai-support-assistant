# AI Support Assistant

Real-time AI support assistant — streaming chat over the Claude API with tool use and Postgres-backed conversation memory.

> Project 1 of a 12-week Forward Deployed Engineer portfolio. **Status: Milestone 2 — live Claude API (non-streaming).**

## Stack

- **Client:** React (Vite)
- **Server:** Node / Express
- **AI:** Claude API (streaming + tool use) — _coming in milestone 2–3_
- **DB:** Postgres — _coming in milestone 4_

## Run locally

```bash
npm install
npm run dev
```

Client: http://localhost:5173 · Server: http://localhost:3001

## Milestones

- [x] 1. Repo + skeleton — chat UI round-trips to Express, hardcoded reply
- [x] 2. Real Claude API call (non-streaming) — with per-conversation token/cost logging
- [ ] 3. Token streaming via SSE
- [ ] 4. Conversation persistence in Postgres
- [ ] 5. Tool #1: docs search with citations
- [ ] 6. Tool #2: live order lookup
- [ ] 7. Guardrails, error handling, cost logging
- [ ] 8. Deploy + demo video

## Metrics

| Metric | Value |
| --- | --- |
| Time-to-first-token | _measured at milestone 3_ |
| Cost per conversation | _measured at milestone 7_ |
