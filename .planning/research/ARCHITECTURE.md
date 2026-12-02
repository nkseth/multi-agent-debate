# Architecture Analysis
**Analysis Date:** 2026-08-06

## Pattern Overview

This system is a **turn-taking multi-agent conversation with human-in-the-loop interruption**, not a parallel fan-out/fan-in review (which is the simpler, more common "panel of reviewers" pattern and explicitly NOT what's wanted here). The closest real-world analogs:

- **AutoGen's GroupChat pattern**: a `GroupChatManager` sits above N `ConversableAgent`s. It does not let agents talk directly to each other — every message is broadcast through the manager, which (a) decides who speaks next (round-robin, LLM-based selection, or a fixed order) and (b) appends the message to a shared transcript that becomes context for the next speaker. This "manager decides next speaker, broadcasts to shared history" shape is the right base pattern for a panel discussion, because it keeps turn logic in one place instead of scattered across agents.
- **LangGraph's graph-of-nodes + `interrupt()`**: the conversation is modeled as a state graph where each node is a step (an agent's turn, or a "wait for user" step). Execution is driven by a checkpointer that persists the full graph state after every node ("super-step"). Calling `interrupt()` inside a node pauses execution, persists state, and returns control to the caller; calling the graph again with `Command(resume=<user answer>)` picks up exactly where it left off. This is the pattern to borrow for "pause discussion, ask user, resume" — you do not need LangGraph itself, but you should copy its core idea: **the pause is a durable state, not a suspended process/thread**.
- **CrewAI's hierarchical manager**: worth noting as a cautionary pattern — several sources report the manager/delegation logic is unreliable and often degrades to sequential execution. Take the concept (a coordinator role above the workers) but implement the scheduler yourself rather than depending on an LLM to reliably self-orchestrate turn order.

Net recommendation: build a **deterministic turn scheduler** (plain code, not LLM-decided) that walks a fixed or lightly-adaptive speaking order, with each agent turn being a discrete, resumable unit of work. Only use an LLM call to decide *what a persona says*, never to decide *whose turn it is next* or *whether to interrupt* — that logic should be explicit and inspectable (see Key Abstractions).

## Layers

A clean separation, roughly matching what AutoGen/LangGraph/CrewAI all converge on independently:

1. **Presentation / API layer** — HTTP(S) endpoints (REST or similar) + auth. Handles: create session, submit pitch, fetch session/transcript state, submit answer to a pending clarifying question, fetch report. If live-updating UI is wanted, this layer also owns a push channel (SSE/WebSocket) that streams new turns as they're produced — but the push channel is a *view* onto persisted state, never the source of truth.

2. **Session orchestrator (the scheduler)** — the core of the system. Owns the turn-taking state machine (see Data Flow / Key Abstractions). Given a session's current state, decides the next action: "run persona X's turn," "pause and wait for user," or "finalize and generate report." This layer is pure control flow — it should be framework-agnostic and testable without hitting any LLM.

3. **Panel/persona config layer** — the fixed role library (Senior Software Developer, PR/Marketing, Researcher, Investor, Designer, etc.), each with a system prompt template, "personality"/evaluation lens, and default LLM provider/model. This is largely static config (data, not code) plus the logic to instantiate a persona for a given session (which providers/models the user picked per role, if configurable).

4. **LLM provider adapter layer** — one adapter per provider (Anthropic, OpenAI, Google, etc.) behind a single interface, e.g. `generate(messages, system_prompt, tools?) -> {text, usage, stop_reason}`. Each adapter's job is exactly: convert the internal unified message format to that provider's wire format, call it, parse the response back to the unified format, and normalize errors (rate limit, timeout, content filter, auth) into a small set of typed error cases the orchestrator can react to uniformly (retry, fail turn, fail session). This isolates all provider-specific quirks (message role conventions, system prompt placement, streaming format) from the orchestrator.

5. **Persistence layer** — stores sessions, persona configs used per session, the append-only transcript of turns/events, pending-question state, and final reports. This needs to support: resuming a session after the process restarts, and appending events transactionally so a crash mid-turn doesn't corrupt state.

6. **Report generator** — a layer that runs once a discussion is deemed complete: reads the full transcript + persona verdicts, produces the consolidated scorecard, per-role verdicts, and actionable next steps. Can itself be an LLM call (a "synthesis" pass) or programmatic aggregation of structured per-turn outputs (better — see below).

## Data Flow

```
User submits pitch
      │
      ▼
Session created (status=running), persona set instantiated from role library
      │
      ▼
┌─────────────────────── Turn loop (orchestrator) ───────────────────────┐
│                                                                          │
│  scheduler picks next speaker (fixed/round-robin/config order)          │
│         │                                                               │
│         ▼                                                               │
│  build that persona's context = pitch + full transcript so far          │
│  (+ persona system prompt) → call provider adapter                      │
│         │                                                               │
│         ▼                                                               │
│  persona's structured response includes:                                │
│    - message text (what they say to the room)                           │
│    - action: CONTINUE | ASK_USER | VERDICT_READY                        │
│         │                                                               │
│         ├─ CONTINUE ─────────► append turn event to transcript, loop    │
│         │                                                               │
│         ├─ ASK_USER ─────────► append "question" event,                 │
│         │                       session.status = paused_for_user,       │
│         │                       persist pending_question,               │
│         │                       return/notify caller — exit loop        │
│         │                       (durable pause; no thread is blocked)   │
│         │                                                               │
│         └─ VERDICT_READY ────► mark persona as done; when all personas  │
│                                 have verdicts (or turn/round budget      │
│                                 exhausted), exit loop                    │
└──────────────────────────────────────────────────────────────────────────┘
      │
      │  (on ASK_USER) later: user submits answer via API
      ▼
Load persisted session state, append "user_answer" event,
session.status = running, re-enter turn loop at the SAME point
(the asking persona's next turn, or continue rotation)
      │
      ▼
Loop continues until completion condition met
      │
      ▼
Report generator reads full event transcript
      │
      ▼
Persist: per-role verdicts, consolidated scorecard, next steps, raw transcript
      │
      ▼
Session status = complete → API returns report / notifies user
```

Key property: **every arrow into and out of the turn loop is a persisted state transition**, not an in-memory continuation. That's what makes "pause and resume" work across process restarts, browser refreshes, and multi-day gaps between the question and the user's answer.

## Key Abstractions

- **Session** — top-level aggregate: id, owner user, pitch text, persona roster (which roles + which provider/model each uses), status enum, timestamps.
- **Event / Turn** (append-only log, event-sourcing style) — the atomic unit of the transcript: `{session_id, seq_no, type, persona_role?, content, metadata, created_at}` where `type` ∈ `{pitch, agent_message, question, user_answer, verdict, system}`. Event sourcing here isn't over-engineering — it's the natural fit because: (a) the transcript *is* the product (raw transcript is a required output), (b) it gives you resumability for free (replay/read events to reconstruct "where were we"), and (c) it gives you an audit trail without extra bookkeeping. Current session state (whose turn, paused-or-not) can be derived from the latest events, or cached as a denormalized `status`/`current_turn` field on Session for fast reads — cache, with events as source of truth.
- **Turn scheduler / state machine** — states: `running (persona A's turn) → running (persona B's turn) → ... → paused_for_user → running → ... → generating_report → complete` (plus `failed`). This should be an explicit enum + transition function, not implicit control flow buried in a loop, so it can be unit-tested and so "resume" is just "load state, call transition function again."
- **Persona** — role definition (system prompt, evaluation lens) + assigned provider/model, resolved per session at creation time so later role-library edits don't retroactively change a past session's transcript.
- **Provider adapter interface** — unified `Message`, `LLMResponse` types; one implementation per provider; normalized error taxonomy (`RateLimited`, `Timeout`, `InvalidResponse`, `ProviderDown`) so the orchestrator's retry/fallback logic is provider-agnostic.
- **Structured turn output** — don't parse free text to detect "the persona wants to ask a question." Force the LLM call to return structured output (tool-call / JSON mode) with an explicit `action` field (`continue` / `ask_user` / `final_verdict`) plus the message and, for verdicts, a score/recommendation field. This turns "does the agent want to interrupt" from a fragile NLP-parsing problem into a schema field the orchestrator branches on directly.
- **Report** — derived, regenerable artifact: scorecard + verdicts + next steps, built from the event log; store it, but treat it as reproducible from transcript + persona verdicts rather than as the primary source of truth.

## Entry Points

- `POST /sessions` — create session from a pitch + selected personas → kicks off async turn loop (background job/worker, not the request thread, since a full discussion may take many LLM calls).
- Turn loop worker/job — the actual driver of the state machine; triggered on session creation and again on user-answer submission. Should be idempotent per invocation (safe to retry after a crash without double-appending events) — check the last persisted event/seq_no before acting.
- `POST /sessions/{id}/answer` — user answers a pending clarifying question → appends event, flips status, re-triggers the turn loop worker.
- `GET /sessions/{id}` / `GET /sessions/{id}/transcript` — read current state/transcript (polling) or subscribe via SSE/WebSocket for push.
- `GET /sessions/{id}/report` — fetch final report once status=complete.
- Report generation job — triggered when the turn loop reaches a completion condition; separate from the turn loop itself so report generation failures don't corrupt discussion state.

## Error Handling

- **Per-provider failures** (rate limit, timeout, content filter, 5xx): caught at the adapter layer, normalized, and handled by the orchestrator with a small, explicit policy — retry with backoff N times, then either skip that persona's turn with a placeholder ("X was unable to respond") or fail the session with a resumable `failed` state the user can retry from. Never let a single provider outage crash the whole session un-recoverably — since state is persisted per-event, retry = re-run the same turn step.
- **Malformed/unparseable structured output**: retry the call once with a stricter prompt/schema reminder; if it still fails, fall back to treating it as a plain `continue` message (fail open on the conversation flow, not on data integrity) and flag it for visibility.
- **Mid-turn crash**: because each turn is "call LLM → append one event → advance scheduler state" as a unit, recovery on restart is "find the last committed event, resume the loop from there." The dangerous case is *append succeeded but scheduler-state-advance did not* (or vice versa) — wrap that as a single transaction, or make the scheduler state a pure function of the event log so there's nothing separate to get out of sync.
- **User never answers a pending question**: sessions can sit in `paused_for_user` indefinitely — this is a valid, expected long-lived state, not an error. Consider a timeout/reminder policy at the product level, not the architecture level.
- **Report generation failure**: isolate from the discussion state machine; session can be `complete` (discussion done) while report generation is retried independently, so a report bug never re-runs (and re-bills) the LLM discussion.

## Cross-Cutting Concerns

- **Idempotency & exactly-once-ish turn execution**: since turn loop invocations may be retried (job requeue, crash recovery), each turn's LLM call + event append must be guarded so a retry doesn't duplicate a transcript entry (e.g., check `next expected seq_no` before writing, or use the job's dedupe key).
- **Cost/latency control**: a full panel debate is many sequential LLM calls (not parallel), which is slow and costly. Consider a max-turns-per-persona / max-total-turns budget in the scheduler as a hard stop, independent of persona-declared completion, to bound cost.
- **Auth & multi-tenancy**: every session, event, and report row scoped to `user_id`; enforce at the persistence layer (row-level scoping), not just in API handlers.
- **Observability**: since the transcript is both the product and the debugging tool, structured logging can mostly piggyback on the event log itself — log provider latency/tokens/cost per turn as event metadata rather than a separate logging pipeline.
- **Provider key management / secrets**: adapter layer should pull provider credentials from a secrets store/env, never from user-supplied session config, even though the user picks *which* provider a persona uses.
- **Long-running async execution**: the turn loop must run outside the HTTP request/response cycle (background worker/queue) because a multi-persona, multi-round discussion will exceed any reasonable HTTP timeout — this is non-negotiable for the "pause and resume across possibly-days" requirement.

## Suggested Build Order (Walking Skeleton)

1. **Two hardcoded personas, no persistence, no pause** — a single script: pitch in, persona A and B alternate turns via one provider, transcript printed to stdout. Proves the core loop and turn/context-building logic.
2. **Add persistence** — move the event log and session state into a real store; make the loop resumable by re-running it from persisted state (even before adding the pause feature, this validates the event-sourcing/state-machine design against restarts).
3. **Add the pause-for-user state** — introduce `ASK_USER` action, `paused_for_user` status, and the resume-from-answer path. This is the highest-risk piece; get it working with just 2 personas and one provider before adding more surface area.
4. **Add the rest of the fixed role library** and configurable per-persona provider/model — expand from 2 to N personas, wire the provider adapter interface, add a second real provider.
5. **Add multi-provider adapters properly** (error normalization, retries) — once the happy path across N personas works, harden the adapter layer.
6. **Add the report generator** — build scorecard/verdicts/next-steps synthesis from the transcript once discussions reliably complete.
7. **Add API + auth + multi-user** — wrap the now-proven core in the web app shell (accounts, session list, live transcript view).
8. **Add background job/queue infra** for the turn loop if not already present from step 2 (needed once real HTTP request cycles are in play).

This order defers the two hardest cross-cutting concerns (pause/resume state machine, multi-provider abstraction) to right after the core loop is proven, but before the app is wrapped in web/auth scaffolding — so mistakes in the trickiest logic are cheap to fix.

## State Management Approach

For a long-running, resumable, multi-turn session, use **event sourcing with a derived-state cache**, not raw mutable session rows and not in-memory process state:

- **Source of truth**: append-only `events` table per session (see Key Abstractions). Never update or delete rows — resumability, the raw-transcript requirement, and audit/debugging all fall out of this for free.
- **Derived/cached state**: a `sessions` row with denormalized `status`, `current_speaker`, `pending_question_id`, `round_number` — recomputed (or incrementally updated) each time an event is appended. This is a read optimization only; if it ever disagrees with the event log, the event log wins and the cache is rebuilt from it.
- **No in-memory-only session state.** The orchestrator must be able to fully reconstruct "what happens next" from the database alone. This is what makes the system survive process restarts, deploys, and multi-day gaps in `paused_for_user`.
- **Trigger model, not a blocking call**: submitting the pitch or the user's answer should enqueue a job that runs the turn loop; the loop runs until it either pauses, completes, or fails, then exits — it does not hold a thread/connection open waiting for user input. This is the same shape as LangGraph's `interrupt()`/`Command(resume=...)`: the "pause" is a return from the function with saved state, not a blocked thread.
- **Concurrency guard**: only one turn-loop worker should be actively advancing a given session at a time (a simple `status`-based lock or a DB-level advisory lock keyed on session id) to prevent two triggers (e.g., a retry and a fresh user answer) from racing and double-appending events.

---

*Ponytail note: event sourcing and a background-job turn loop are called out above as the deliberate architectural bet for this project — they cost more upfront than a simple mutable-session-row + synchronous-request design, but the "pause days later, resume exactly where it left off" requirement is exactly the case that mutable in-memory/request-scoped state cannot satisfy, so this isn't gold-plating, it's the one place complexity is load-bearing.*
