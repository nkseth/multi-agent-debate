---
phase: 02-persistence-clarifying-questions
plan: 01
subsystem: persistence-layer
tags: [postgres, drizzle, event-sourcing, concurrency]
requires: [01-01, 01-02]
provides: [sessions/events schema, createSession, appendEvent, loadSessionState, claimPausedSession]
affects: ["02-02 (turn loop wiring)"]
tech-stack:
  added: [drizzle-orm@^0.45, drizzle-kit@^0.31, postgres@^3.4]
  patterns: ["event sourcing (append-only events table, derived session state)", "atomic conditional UPDATE as concurrency guard (no advisory locks)"]
key-files:
  created:
    - drizzle.config.ts
    - src/db/schema.ts
    - src/db/client.ts
    - src/orchestrator/persistence.ts
    - src/orchestrator/persistence.test.ts
  modified:
    - .env.example
metrics:
  completed: 2026-08-06
---

# Phase 2 Plan 01: Local Postgres & Persistence Layer Summary

Event-sourced Postgres schema (append-only `events`, derived `sessions` status) and a full persistence API — create, append, load, and a concurrency-safe resume claim — verified against a real local database, including a genuine concurrent-write race.

## What Was Built

- **Schema** (`src/db/schema.ts`): `sessions` (id, pitch, personaIds, maxTurns, status, pendingQuestion) and `events` (sessionId, seqNo, personaId, type, payload jsonb) with a `unique(sessionId, seqNo)` constraint.
- **`persistence.ts`**: `createSession`, `appendEvent` (duplicate-safe — catches Postgres unique-violation `23505` and treats it as already-applied), `updateSessionStatus`, `loadSessionState` (reconstructs `TranscriptEntry[]` from `agent_turn` events, resolving persona names via `getPersona`), `claimPausedSession` (atomic conditional `UPDATE ... WHERE status = 'paused_for_user'`).
- Local Postgres 16 (already on this machine) running via `brew services`, `panal_dev` database created, schema pushed with `drizzle-kit push`.

## Decisions Made

- **Concurrency guard = one conditional UPDATE**, not an advisory lock. Resolves the open question flagged in STATE.md/research/SUMMARY.md. Verified directly: firing two `claimPausedSession` calls at the same paused session concurrently, exactly one returns `true`.
- **Local Postgres for now, hosted DB deferred to Phase 4.** The machine already has Postgres 16 installed; using it avoids an external Neon/Supabase signup gate for what's still CLI-only, pre-deployment development. Connection string is just `DATABASE_URL` — swapping to a hosted instance later is a config change, not a code change.
- **`loadSessionState` only reconstructs `agent_turn` events into the transcript.** `user_answer` events exist in the schema but aren't folded into `TranscriptEntry[]` yet — that's 02-02's job (extending `llm-adapter.ts`'s prompt builder to render them), scoped out of this plan deliberately.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug, self-caused] Corrupted `.env` while adding `DATABASE_URL`**
- **Found during:** Task 1, immediately after appending `DATABASE_URL` to `.env`
- **Issue:** `.env` had no trailing newline; a plain `>>` append landed `DATABASE_URL=...` on the same line as `OPENROUTER_API_KEY`, corrupting the key value.
- **Fix:** Parsed the corrupted line to recover the original key value, rewrote `.env` with correct line separation, verified the key still worked before proceeding (never printed the key itself).
- **Files modified:** `.env` (not committed — gitignored)
- **Commit:** ff22969 (fix itself wasn't a file under version control; documented here for the record)

### Notes

- No issues in the actual schema/persistence code — all three verification checks (round-trip ordering, non-paused claim rejection, concurrent claim race) passed on first real run against Postgres.

## Next Phase Readiness

`createSession`, `appendEvent`, `loadSessionState`, `updateSessionStatus`, and `claimPausedSession` are all ready for 02-02 to wire the Phase 1 turn loop through. One thing 02-02 needs to handle that this plan deliberately left open: rendering `user_answer` events into the prompt context that `llm-adapter.ts` builds (currently only `agent_turn`-derived `TranscriptEntry[]` is reconstructed).
