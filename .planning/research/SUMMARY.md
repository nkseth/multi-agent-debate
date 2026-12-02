# Research Summary

**Analysis Date:** 2026-08-06

## Executive Summary

This is a turn-taking multi-agent conversation product with human-in-the-loop interruption — not a "parallel panel of reviewers" (the simpler, more common pattern, and explicitly not what's wanted here). The closest real-world analogs are AutoGen's GroupChat (a manager broadcasts turns through a shared transcript) and LangGraph's `interrupt()`/resume model (a pause is a durable state transition, not a suspended process) — but neither framework should actually be adopted. The debate is a bounded, moderated round-robin: a deterministic scheduler (plain code) decides who speaks next and when to pause for the user; an LLM is only ever used to decide *what a persona says*, never *whose turn it is*. Recommended build: TypeScript end-to-end, Next.js 16 for the UI/short API routes, a separate long-running Node service for the panel-orchestration loop and SSE stream (because a multi-round, multi-provider debate exceeds serverless duration limits), Vercel AI SDK for the actual multi-provider LLM calls with the turn-taking loop hand-rolled on top, Postgres (Drizzle) with an event-sourced transcript as the source of truth, and Better Auth for multi-user accounts.

The recommended approach is to prove the riskiest mechanic first and wrap it in product scaffolding last: two hardcoded personas talking with no persistence, then persistence/resumability, then the pause-for-user state machine (highest risk, keep it to 2 personas/1 provider while getting it right), then expand to the full role library and multi-provider adapters, then the report generator, then the web/auth/API shell. Table-stakes features (panel assembly, multi-turn discussion, mid-discussion clarifying questions, session save/resume, per-role verdicts + report, raw transcript, exportable report) map directly onto this build order — nothing table-stakes requires the deferred differentiators (cross-role synthesis, follow-up sessions referencing past reports, citations/RAG) to ship v1.

The key risks are all about what happens when multiple LLM calls talk to each other without a human moderator in the loop the whole time: debates collapsing into bland agreement instead of real disagreement, uncapped turns quietly blowing up cost (agentic loops resend full history each turn — 10-100x the tokens of single-turn chat), the pause-for-user mechanic silently losing or corrupting state if it isn't backed by durable, resumable storage, multi-provider personas losing voice consistency or breaking outright on a provider outage, and reports reading as generic filler disconnected from what was actually argued. Every one of these has a concrete, code-level prevention strategy (see PITFALLS.md) and none of them are "figure it out later" risks — they need to be designed for starting at the walking-skeleton stage, not bolted on after the UI is built.

## Key Findings

### Stack (STACK.md)
- TypeScript end-to-end (frontend, backend, orchestration) — no Python, despite "multi-agent" reflexively suggesting Python agent frameworks; every provider SDK in scope has a first-class TS SDK.
- Next.js 16 + React 19 for UI/short API routes; a **separate long-running Node/Fastify service** for the orchestration loop + SSE stream — required because sessions with several personas × several rounds exceed Vercel's serverless duration limits.
- **SSE, not WebSockets**, for streaming the live debate — traffic is server-push-heavy with only occasional client input (submit idea, answer clarifying question); reconnect via `EventSource` + `Last-Event-ID`, backfilled from Postgres.
- **Vercel AI SDK (`ai` + `@ai-sdk/*` adapters)** for unified multi-provider calls; **hand-roll the turn-taking loop** — do not adopt LangGraph/CrewAI/AutoGen/OpenAI Agents SDK/Temporal/Inngest. The "pause and resume" property those frameworks sell comes for free here from persisting each turn to Postgres.
- **PostgreSQL + Drizzle** (not Mongo) — the session/panelist/message/report data is genuinely relational; `jsonb` columns absorb the semi-structured bits (verdict payloads).
- **Better Auth** for multi-user accounts (owns its own schema in your Postgres, no per-MAU pricing, no third-party data lock-in).

### Features (FEATURES.md)
- **Table stakes:** panel assembly from a fixed role library, real multi-turn back-and-forth (not N independent opinions), mid-discussion clarifying questions with the answer folded back in, session save/resume, per-role verdicts + consolidated report, raw transcript access, add/remove panelists per session, exportable report, session history list, and — critically — **honest/critical feedback by design**, not uniform positivity (a documented market gap in comparable "validator" tools).
- **Differentiators (fast-follow, not launch-blocking):** cross-role synthesis that reconciles disagreement instead of listing opinions side by side, follow-up sessions that reference a past report, user-initiated "jump in and redirect a specific panelist," configurable devil's-advocate intensity per role, role-specific structured verdict rubrics, light citation of user-supplied docs.
- **Deliberately out of scope for v1:** freeform custom personas, real-time voice, public sharing/social features, live multiplayer, general-purpose unstructured chat with the panel, fully autonomous unbounded debate, full web-research/RAG grounding, parallel branching "what-if" sessions.
- **Dependency chain:** role library → session model → discussion engine (turn-taking) → {clarifying-question pause/resume, transcript view} → per-role verdict extraction → consolidated scorecard → export. Every differentiator sits downstream of a stable report format — don't start them until that format stops changing.

### Architecture (ARCHITECTURE.md)
- **Deterministic turn scheduler, not an LLM-orchestrated one.** A plain-code state machine decides who speaks next and when to pause; the LLM only decides message content and emits a structured `action` field (`continue` / `ask_user` / `final_verdict`).
- **Six layers:** API/presentation → session orchestrator (pure control flow, testable without hitting any LLM) → panel/persona config (mostly static data) → LLM provider adapter (one per provider, normalized error taxonomy) → persistence (event-sourced) → report generator (isolated so its failures never corrupt or re-run the discussion).
- **Event sourcing is the load-bearing architectural bet:** an append-only `events` table is the source of truth (transcript IS the product, and it gives resumability + audit trail for free); a denormalized `sessions` row is a derived read cache only. This costs more upfront than a mutable-session-row design but is what makes "pause for days, resume exactly where it left off" actually work.
- **The turn loop runs as a background job, never inside the HTTP request/response cycle** — a multi-persona, multi-round discussion will exceed any reasonable HTTP timeout; the pause pattern mirrors LangGraph's `interrupt()`/`Command(resume=...)`: a pause is a return with saved state, not a blocked thread.
- **Suggested build order:** (1) 2 hardcoded personas, no persistence — proves the core loop; (2) add persistence/resumability; (3) add the pause-for-user state machine with just 2 personas/1 provider — highest-risk piece, isolate it; (4) expand to full role library + per-persona provider/model; (5) harden multi-provider adapters (retries, error normalization); (6) report generator; (7) web/auth/multi-user shell; (8) background job/queue infra if not already in place.

### Pitfalls (PITFALLS.md)
1. **Debate collapses into bland consensus** — documented convergence >0.88 between opposing personas in research; prevention is structurally distinct persona prompts, forced explicit agree/disagree/partial stance per turn, and capping turns rather than letting agents talk until they agree. *(Address at: persona/prompt design + orchestration loop, walking-skeleton stage.)*
2. **No termination condition → cost blowup** — agentic multi-turn workloads run 10-100x single-turn chat token cost because full history resends every turn; needs a hard-coded turn/token cap and per-session cost logging enforced in code, never left to model judgment. *(Address at: orchestration loop / walking skeleton — load-bearing, not a later optimization.)*
3. **Human-in-the-loop pause corrupts state** — without a persisted checkpoint (explicit status FSM, durable transcript snapshot), "pause" is really "lose the run"; needs an expiry policy for unanswered questions and idempotent resume. *(Address at: persistence layer — must exist before the interruption feature is added.)*
4. **Multi-provider mixing leaks complexity** — provider-specific format/rate-limit/latency differences need one adapter boundary or persona "voice" drifts by provider and one outage kills the whole session. *(Address at: multi-provider integration layer — build the adapter boundary before wiring in a second provider.)*
5. **Reports read as generic/disconnected from the actual debate** — same failure mode as LLM-as-judge summarization; fix is requiring structured verdicts with transcript citations captured *during* the debate, not reconstructed after the fact. *(Address at: report generation stage, but design the structured-verdict requirement into the turn schema early.)*

## Implications for Roadmap

Suggested phase structure, derived from the build order above and the feature dependency chain:

1. **Walking skeleton: core turn-taking loop** — 2 hardcoded personas, 1 provider, no persistence, no pause. Proves the debate mechanic and bakes in anti-consensus + turn-cap prevention from day one. *(Addresses pitfalls #1, #2.)*
2. **Persistence & resumability** — event-sourced transcript in Postgres, session status derived from events. No product surface yet; this is infrastructure the pause feature depends on.
3. **Pause-for-user mechanic** — `ASK_USER` action, `paused_for_user` status, resume-from-answer path, expiry policy. Highest-risk phase; keep scope to 2 personas/1 provider. *(Addresses pitfall #3.)*
4. **Full role library + multi-provider adapters** — expand to the complete fixed role library, wire the provider adapter interface, add a second and third real provider with normalized errors/fallback. *(Addresses pitfall #4.)*
5. **Report generation** — structured per-role verdicts captured during the debate (not reconstructed after), consolidated scorecard, next steps, raw transcript export. *(Addresses pitfall #5.)*
6. **Web app shell: auth, session CRUD, live UI** — Better Auth, session history dashboard, SSE-driven live transcript view, panel-assembly UI (add/remove panelists), report page.
7. **(Fast-follow / v2 candidates, not v1):** cross-role synthesis, follow-up sessions referencing past reports, devil's-advocate intensity dial, citations.

## Research Flags

- **Needs deeper research during planning:** the pause-for-user phase (phase 3) — the concurrency guard (single active worker per session) and expiry/timeout behavior need a concrete implementation decision (DB advisory lock vs status-based lock) before that phase is planned in detail.
- **Well-documented, skip re-research:** SSE implementation (Next.js Route Handler streaming, `EventSource` reconnect), Postgres/Drizzle schema design, Better Auth setup — these are standard, well-trodden patterns.

## Confidence Assessment

| Area | Confidence | Notes |
|---|---|---|
| Stack | High | Versions verified live via `npm view`, not recalled from training data; recommendations are consistent with current (2026) ecosystem defaults. |
| Features | High | Cross-referenced against multiple named comparable products (ValidatorAI, IdeaProof, MindMesh AI, Council AI, Skillflo) and general multi-agent debate literature. |
| Architecture | High | Converges independently across three different framework patterns (AutoGen, LangGraph, CrewAI) on the same layering and event-sourcing recommendation. |
| Pitfalls | High | Each pitfall is backed by documented failure modes (convergence scores, token-cost multipliers), not speculation. |

## Gaps to Address During Planning

- Exact concurrency-control mechanism for the pause/resume path (DB advisory lock vs status-column lock) — flagged above, needs a decision before phase 3 is planned.
- Deployment topology decision (single Fly.io/Render deployment vs split Vercel + Fly.io/Render) is presented as an open choice in STACK.md, not a hard recommendation — should be resolved during requirements/roadmap, not deferred indefinitely.
- Provider set for v1 (which 2-3 providers, and which roles map to which) isn't fixed yet — needed before phase 4 can be scoped concretely.
