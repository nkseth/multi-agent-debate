# Technology Stack

**Analysis Date:** 2026-08-06

Scope: a multi-user web app where a user assembles a panel of AI expert personas (fixed role library), pitches an idea, and the panel debates it in a live, multi-turn, multi-provider LLM conversation — with mid-discussion pauses for user clarification — producing a persisted per-session report (per-role verdicts, scorecard, next steps, raw transcript).

---

## Languages

- **TypeScript, end to end** (frontend, backend/API, orchestration logic, DB schema/queries). One language for the whole app is the right call here — the team isn't juggling a Python ML pipeline, there's no training/inference workload that needs Python's ecosystem, and every provider SDK in scope (Anthropic, OpenAI, Google) has a first-class TypeScript SDK. Splitting into a Python backend "because agents" would just double the deployment surface and the type-sharing pain between frontend and backend for zero benefit.
- **SQL** for the Postgres schema/migrations (via an ORM's SQL-like builder, not hand-written strings in app code — see Frameworks).
- **What not to use:** Python for the backend. It's the default reach for "AI orchestration" because most agent frameworks (LangGraph, CrewAI, AutoGen) are Python-first, but none of those frameworks are actually needed here (see Frameworks → Orchestration below), and pulling in Python only to get a framework you don't need means maintaining two runtimes, two dependency systems, and a JSON-over-the-wire boundary between your streaming UI and your orchestration logic for no payoff.

---

## Runtime

- **Node.js 22 LTS** (Active LTS through 2026; "Jod"). Node 20 LTS is an acceptable floor if a deployment target hasn't caught up, but target 22 for new work — it's what current Next.js and the provider SDKs are tested against.
- **pnpm** as the package manager (not npm/yarn) — faster installs, strict dependency resolution catches phantom-dependency bugs early, and it's the de facto default for new Next.js/Vercel-ecosystem projects in 2026.
- **Two Node processes in production**, not one:
  1. The **Next.js app** (UI + short-lived API routes: auth, CRUD on sessions/reports, role-library endpoints).
  2. A **long-running orchestration/streaming service** (plain Node, framework below) that runs the actual panel debate loop and holds the SSE connection open for the duration of a session.

  This split exists because of a hard platform constraint, not because it's architecturally elegant: a panel debate with 4–6 personas, each doing at least one LLM call per round, across several rounds, easily runs past serverless function duration limits (Vercel: 300s on Hobby, up to ~800s on Pro with Fluid Compute) — see Platform Requirements. Keep it simple by running orchestration as one persistent process per active session, not a queue-backed distributed job system; you do not need Temporal/Inngest-style durable execution for this (see Frameworks → Orchestration).

---

## Frameworks

### Frontend — Next.js 16 (App Router) + React 19

- **Next.js `^16.0`** (current: `16.3.0`), **React `^19.2`**. App Router, Server Components by default, `"use client"` only where interactivity is needed (the live transcript view, the clarifying-question modal, the report page's interactive scorecard).
- Chosen because the app is fundamentally a form (assemble panel, submit idea) plus a live-updating read view (the debate) plus a document view (the report) — Next.js's mix of SSR for the dashboard/report pages and a client-rendered streaming panel is a good fit, and it's still the default choice for a TypeScript web app in 2026 with the largest ecosystem and hiring pool.
- **What not to use:** a separate SPA framework (plain Vite + React Router, or Remix) plus a standalone API server. It's a defensible alternative, but for a greenfield project Next.js's built-in routing, server actions for simple mutations, and Route Handlers for the CRUD endpoints remove a whole layer of "which framework glues frontend and backend together" decisions you don't need to make.

### Real-time UI — Server-Sent Events (SSE), not WebSockets

- The debate is fundamentally **one-directional, high-frequency server → client push** (agent turns, token-by-token text) with **infrequent client → server input** (the user's answer to a clarifying question, submitted as a normal POST). That's exactly SSE's sweet spot. Implement it as a Next.js Route Handler (for short sessions) or an endpoint on the dedicated orchestration service (for anything longer — see Runtime) returning a `ReadableStream` with `Content-Type: text/event-stream`, and always set `export const dynamic = "force-dynamic"` on the route — Next.js buffers the whole response otherwise and you get no streaming at all.
- Define your own SSE event types instead of forcing this into a single-assistant chat abstraction: `event: turn-start` / `event: token` / `event: turn-end` / `event: clarifying-question` / `event: report-ready`, each carrying the speaking persona's id. The Vercel AI SDK's `useChat` hook (see Orchestration below) models one user talking to one assistant — a multi-persona panel with a moderator doesn't map onto it, so use the AI SDK **server-side** for the actual provider calls (`streamText`) but write a small custom client-side reader (native `EventSource`, or a `fetch` + `ReadableStream` reader if you need to POST the initial payload) rather than fighting `useChat`'s data model.
- On the client, reconnect logic matters: `EventSource` auto-reconnects on drop, but pair it with event IDs (`Last-Event-ID`) so a reconnect after a Vercel timeout or a network blip resumes the transcript instead of replaying it from the start. Persist every turn to Postgres as it completes (see Database) so a resumed stream can be backfilled from the DB rather than from in-memory state that died with the old connection.
- **What not to use:** WebSockets (raw `ws`, or `socket.io`). They buy you bidirectional low-latency messaging you don't need here — the user's only inputs are "submit idea," "answer clarifying question," and "pause/cancel," all of which are fine as ordinary HTTP requests. WebSockets also require a stateful, sticky-session-aware server, which complicates deployment (see Platform Requirements) for no benefit over SSE in this request shape. Reach for WebSockets only if a later version adds true bidirectional low-latency interaction (e.g., the user barging in mid-sentence, voice).

### Orchestration — Vercel AI SDK for provider calls, hand-rolled turn-taking loop

- **`ai` (Vercel AI SDK) `^7.0` (current: `7.0.55`)** plus per-provider adapters: **`@ai-sdk/anthropic` `^4.0`**, **`@ai-sdk/openai` `^4.0`**, **`@ai-sdk/google` `^4.0`** (add `@ai-sdk/*` for any further provider a role needs — the whole point of the SDK is a common `generateText`/`streamText` interface across providers, which is exactly what "different provider per persona" needs). Each persona's config just carries a `provider` + `model` pair; the orchestration loop calls the same `streamText({ model, messages, tools })` regardless of which vendor is behind it.
- **The panel debate loop itself: hand-roll it as a plain async state machine, do not reach for LangGraph/CrewAI/AutoGen/OpenAI Agents SDK.** This is the one place worth being explicit about the tradeoff, because "multi-agent" reflexively triggers reaching for an agent framework:
  - What the debate actually is: a **bounded, moderated round-robin conversation** — a fixed (or moderator-selected) speaking order, each persona reads the transcript so far and produces one turn, occasionally a persona's turn is "ask the user a clarifying question" which suspends the loop until an HTTP request supplies the answer, and after N rounds a report is generated. That's a loop over an array with one `switch` on turn type and one `await` on user input — not a graph of independent tool-using agents planning and re-planning.
  - **The "pause to ask the user" requirement is the one place a framework's checkpointer earns its keep** (LangGraph's `interrupt()` + persisted checkpointer is built for exactly "stop mid-execution, resume later, possibly after a process restart"). But you get the same property for free here: persist each completed turn to Postgres as it happens (see Database), and model "waiting for the user" as a plain row (`session.status = 'awaiting_user_input'`, `session.pending_question`). Resuming is just: read the session row, read the transcript, continue the loop from the next turn. The database row *is* the checkpoint. You don't need a workflow engine's durable-execution machinery for a system where "durability" means "a row survived in Postgres," not "a years-long process needs to survive server restarts and replay side effects exactly once."
  - Concretely: a `runPanelSession(sessionId)` function that loads state from Postgres, loops through speaking order, calls `streamText()` with the right provider/model/persona-system-prompt per turn, writes each completed turn back to Postgres, emits SSE events as it goes, and either finishes (triggers report generation) or exits cleanly when a persona's turn is a clarifying question (the next user answer re-invokes the same function, which resumes from where the transcript left off).
  - **When to revisit this:** if later versions want personas to independently use tools (web search, code execution, calling out to other systems) with open-ended planning per persona — not just "speak, given the transcript" — that's the point where LangGraph.js's graph model and per-node tool loops start paying for themselves. Don't build that now for a v1 that's a scripted debate format.
- **What not to use and why:**
  - **LangGraph** (JS or Python) — graph-based state machine with checkpointing; genuinely the best-fit framework if you needed it, but it's built for cyclic, replanning agent graphs, and the debate format here doesn't have that shape. Adopting it now means learning its graph/checkpoint/interrupt vocabulary to express a round-robin loop that's shorter in plain TypeScript.
  - **CrewAI** — Python-only, role/goal/backstory abstraction tuned for autonomous task delegation between agents deciding their own coordination. The panel's turn order and pause points are a fixed protocol the *product* controls, not something you want the framework inferring.
  - **AutoGen / AG2** — Python-first, conversational multi-agent group-chat pattern that's actually closer in spirit to a panel debate (its `GroupChatManager` picks the next speaker), but it's Python (see Languages) and its human-in-the-loop pause/resume story is less first-class than what you get by just owning the loop.
  - **OpenAI Agents SDK** — designed around OpenAI's Responses API and tool-calling conventions first; using it for a genuinely multi-provider panel (Anthropic + OpenAI + Google personas) means fighting its OpenAI-centric defaults rather than using a framework built for the "any provider, uniform interface" case, which is exactly what the Vercel AI SDK already is.
  - **Temporal / Inngest / durable-execution platforms** — solve "a workflow that must survive for hours/days/weeks across process crashes with exactly-once side effects." A panel debate session that lasts minutes and checkpoints to Postgres on every turn doesn't have that failure mode. Reconsider only if sessions become long-running background jobs users check back on hours later (e.g., deep-research-style panels), not for the v1 shape described.

### Backend/API layer

- **Next.js Route Handlers** for everything short-lived: auth callbacks, session/report CRUD, role-library listing, submitting a new pitch, answering a clarifying question.
- **A small standalone Node service** (plain `http`/`node:http`-based or **Fastify `^5.x`** if you want routing/validation conveniences) for the long-running SSE + orchestration loop described above — this is the piece that can't live inside a Vercel serverless function once a session runs past the duration cap. Fastify over Express here: it's faster, has first-class TypeScript types, and built-in schema validation (pairs with `zod`), with no meaningful downside for a small service with a handful of routes.
- **`zod` `^4.x`** for all request/response and LLM-structured-output validation (tool-call inputs, the per-role verdict shape, the final report schema). Pair with the AI SDK's/Anthropic's structured-output support so a persona's verdict is a validated object, not a hand-parsed string.

### Database — PostgreSQL, relational, not document

- **PostgreSQL 16/17**, hosted on **Neon** or **Supabase's Postgres** (serverless-friendly connection pooling, generous free tier, works equally well whether the API layer lives on Vercel or Fly.io/Render).
- **Why relational over document (Mongo):** the data model here is genuinely relational and benefits from it — `users → sessions → panelists (role + provider/model) → messages (ordered, per-turn) → reports (per-role verdicts + scorecard + next steps)` is a clean foreign-key graph, and the product needs exactly the queries relational databases are good at: "all sessions for this user, newest first," "the full ordered transcript for session X," "every session where role Y participated," transactional writes when a session's status and its latest turn must update together. None of that needs schema-per-document flexibility, and Postgres's `jsonb` columns already cover the genuinely variable-shaped bits (a role's structured verdict payload, provider-specific metadata) without giving up joins or transactions. Multiple independent 2026 comparisons land on the same conclusion for this shape of app: Postgres as the transactional core, with jsonb absorbing the semi-structured parts, rather than a second database for "flexibility" you can get from one column type.
- **What not to use:** MongoDB as the primary store. It's not wrong, exactly — it's unnecessary. It would add a second query language and ops surface for a workload (structured session/report data with real relationships) that Postgres already fits, and current benchmarks show it using meaningfully more disk for equivalent data. If a future version adds heavy full-text or semantic search over past reports, add `pgvector`/`pg_trgm` extensions to the same Postgres instance rather than introducing a second datastore.
- **ORM: Drizzle `^0.45`** (over Prisma). Drizzle's query builder stays close to SQL (easier to reason about the exact query for the transcript/report joins above), has no separate binary/codegen engine to run in CI or cold-start a serverless function with, and its migrations are plain SQL you can read. Prisma (`^7.x` is current) is a legitimate alternative if the team already knows it and prefers its schema-first DX — it's not a wrong choice, just a heavier one for no extra capability here.

### Auth — multi-user accounts

- **Better Auth `^1.6`** (current: `1.6.26`). It's TypeScript-native, owns its schema in your own Postgres database (no user data sitting in a third party's system), supports the standard multi-user needs here (email/password + OAuth providers, sessions, email verification) without per-MAU pricing, and is the 2026 default recommendation for a greenfield TypeScript SaaS that owns its own Postgres.
- **What not to use:**
  - **Clerk** — genuinely the fastest to ship (drop-in components, hosted UI), and a defensible choice if you want auth solved in an afternoon and don't mind it. The tradeoffs to weigh: cost scales with MAU and becomes real money past ~50k users, and user data lives in Clerk's system rather than yours. Fine for a fast-moving MVP; worth revisiting before scale.
  - **NextAuth/Auth.js** — kept alive mostly by teams already using it; for a new project in 2026 it's the legacy option, superseded in ergonomics and multi-tenant/org support by Better Auth.
  - **Rolling your own** (bcrypt + hand-written session cookies) — session/token security, email verification flows, and OAuth handshakes are exactly the kind of thing not worth re-implementing; use a library.

---

## Key Dependencies

| Package | Version | Purpose |
|---|---|---|
| `next` | `^16.0` | App framework (frontend + short-lived API routes) |
| `react` / `react-dom` | `^19.2` | UI |
| `ai` | `^7.0` | Unified multi-provider LLM calls (`generateText`/`streamText`, structured output) |
| `@ai-sdk/anthropic` | `^4.0` | Anthropic provider adapter (Claude personas) |
| `@ai-sdk/openai` | `^4.0` | OpenAI provider adapter (GPT personas) |
| `@ai-sdk/google` | `^4.0` | Google provider adapter (Gemini personas) |
| `fastify` | `^5.x` | Standalone orchestration/SSE service (skip if folding it into a custom Next.js server instead) |
| `drizzle-orm` + `drizzle-kit` | `^0.45` | Postgres schema, queries, migrations |
| `postgres` (porsager/postgres) | latest | Postgres driver used by Drizzle |
| `better-auth` | `^1.6` | Authentication (multi-user accounts, sessions) |
| `zod` | `^4.x` | Runtime validation for API payloads and structured LLM output |

Notes:
- Pin exact versions in `package.json`/lockfile at project start; the ranges above are what to target, not what to leave floating in production.
- Do not add a second LLM client library (raw `openai` SDK, raw `@anthropic-ai/sdk`, `@google/genai`) alongside the Vercel AI SDK "just in case" — the whole point of the AI SDK layer is that persona code never needs to know which vendor SDK is underneath. Reach for a raw provider SDK only if a specific persona needs a vendor feature the AI SDK hasn't wrapped yet, and isolate that to one adapter file.
- Do not add Redis/a job queue for v1. Session state lives in Postgres; the orchestration loop runs as a plain in-process async function per active session on the dedicated Node service. Add a queue only if concurrent-session volume on one instance becomes a real bottleneck — not a day-one concern for a panel-discussion product.

---

## Configuration

Environment variables the app needs at minimum:

- `DATABASE_URL` — Postgres connection string (Neon/Supabase pooled connection).
- `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY` (or whichever provider set the role library actually uses) — one per LLM provider in scope; the AI SDK adapters read these by convention.
- `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` — auth session signing + canonical app URL.
- OAuth provider credentials (`GITHUB_CLIENT_ID`/`SECRET`, `GOOGLE_CLIENT_ID`/`SECRET`, etc.) if social login is offered alongside email/password.
- `ORCHESTRATION_SERVICE_URL` — if the SSE/orchestration service is deployed separately from the Next.js app, so the frontend/API layer knows where to open the stream.

Route-level configuration to get right (easy to miss, causes silent bugs):
- `export const dynamic = "force-dynamic"` on every SSE route handler — without it Next.js buffers the response and you get no streaming.
- Per-persona model config (which provider + model string each role in the fixed library maps to) belongs in a config table/file, not hardcoded in the orchestration loop — this is what makes "multiple providers per role" a data change, not a code change.
- Set a hard per-session round/turn cap (e.g., max rounds × max personas) server-side, independent of any client-side UI limit — an LLM-driven loop needs an explicit stop condition it can't talk itself out of.

---

## Platform Requirements

- **Deployment — pick one shape, don't split unnecessarily for v1:**
  - **Simplest default: one long-running Node deployment on Fly.io or Render**, running both the Next.js app (in standalone/custom-server mode) and the orchestration/SSE logic as one process (or two processes in the same app, behind one reverse proxy). This sidesteps Vercel's function-duration ceiling entirely and keeps operations to one thing to deploy and monitor. Render's durable background-worker model or a Fly.io persistent VM both fit a process that needs to hold SSE connections open for the length of a multi-round debate.
  - **Alternative if you want Vercel's frontend DX/CDN:** put the Next.js UI + short API routes on **Vercel**, and run only the orchestration/SSE service on **Fly.io or Render**, with the frontend opening its stream against that service's URL (`ORCHESTRATION_SERVICE_URL` above). This is more moving parts (two platforms, CORS between them) — justify it only if Vercel's preview-deployment workflow or edge network genuinely matters for the team; otherwise the single-deployment option is less to operate.
  - **Do not** try to force the whole orchestration loop through Vercel serverless functions with client-side polling/reconnect tricks to work around the timeout — that's fighting the platform instead of picking the right one; a panel debate with several personas and several rounds will routinely exceed even the Pro-plan extended limits.
- **Database hosting:** Neon or Supabase (managed Postgres with serverless-friendly pooling — needed if any part of the stack, even just the short API routes, runs on Vercel's serverless functions, since those need pooled/short-lived connections rather than a persistent connection pool).
- **Node version:** 22.x in production, matching the Runtime section above.
- **Browser support:** `EventSource`/SSE is universally supported in current evergreen browsers — no polyfill concerns. If you later need SSE with custom headers (auth) that `EventSource` can't send, use a `fetch` + `ReadableStream` reader on the client instead of reaching for a WebSocket library.
- **Secrets:** provider API keys and the auth secret must be available to both deployment targets if split (Vercel + Fly.io/Render) — keep them in each platform's own secret store, not committed, and remember the orchestration service needs the LLM provider keys, not the Next.js app (which only needs `DATABASE_URL` and auth config if it's not making LLM calls directly).
