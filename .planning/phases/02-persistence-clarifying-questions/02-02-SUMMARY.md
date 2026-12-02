---
phase: 02-persistence-clarifying-questions
plan: 02
subsystem: persisted-turn-loop-and-resume
tags: [event-sourcing, cli, pause-resume]
requires: [02-01]
provides: [runSession (persisted), resumeSession, "pnpm debate:resume CLI"]
affects: ["03-report-generation (consumes completed/paused sessions from Postgres)"]
tech-stack:
  added: []
  patterns: ["discriminated-union TranscriptEntry (agent_turn | user_answer)", "durable pause = status transition + return, not a blocked process"]
key-files:
  created:
    - src/orchestrator/resume.test.ts
    - src/cli/resume-debate.ts
    - src/cli/print-transcript.ts
  modified:
    - src/orchestrator/turn-schema.ts
    - src/orchestrator/llm-adapter.ts
    - src/orchestrator/session.ts
    - src/orchestrator/persistence.ts
    - src/cli/run-debate.ts
    - package.json
metrics:
  completed: 2026-08-06
---

# Phase 2 Plan 02: Persisted Turn Loop & Resume Summary

Phase 1's turn loop now writes every turn to Postgres immediately and pauses durably on `ask_user`; `resumeSession()` continues a paused session using only data loaded from the database — verified across genuinely separate process invocations (`pnpm debate` then `pnpm debate:resume` in a fresh terminal), including a real chained multi-resume conversation where each answer visibly shaped the next persona turn.

## What Was Built

- **`runSession`** (extended): persists every turn via `persistence.appendEvent` immediately after generation, transitions session status on pause (`paused_for_user` + question) or completion (`complete`).
- **`resumeSession(sessionId, answer)`**: claims the paused session (concurrency guard from 02-01), reconstructs full state from Postgres alone, appends a `user_answer` event, and continues the round-robin loop starting with the persona who asked — respecting the *original* `maxTurns` budget, not resetting it.
- **`TranscriptEntry`** is now a discriminated union (`AgentTurnEntry | UserAnswerEntry`) so the user's answer can be folded into the prompt context `llm-adapter.ts` builds for the next persona.
- **`pnpm debate:resume --session <id> --answer "..."`**: new CLI entry point; `pnpm debate` now prints the session id and the exact resume command when it pauses.
- **`print-transcript.ts`**: shared rendering helpers used by both CLIs.

## Decisions Made

- **The asking persona gets the next turn on resume** (not necessarily the next persona in rotation) — the round-robin index is set to that persona's position before continuing.
- **No literal multi-day sleep test.** The persistence mechanism has no time-based coupling at all (no in-memory TTL, no wall-clock dependency) — two genuinely separate process invocations already prove "resume after arbitrary elapsed time" as strongly as an artificial delay would; the two real resume cycles in this session's manual verification were separated by normal command-latency gaps, but the mechanism doesn't distinguish that from days.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Neither CLI exited after finishing**
- **Found during:** Task 2's real cross-process verification — a live `pnpm debate` run appeared to hang for 9+ minutes.
- **Root cause:** The open Postgres connection kept the Node process alive indefinitely; the run had actually completed and paused correctly within seconds, but nothing ever called `process.exit()`.
- **Fix:** Added explicit `process.exit(0)` at the end of both `run-debate.ts` and `resume-debate.ts`, after all output is printed.
- **Files modified:** `src/cli/run-debate.ts`, `src/cli/resume-debate.ts`
- **Commit:** fe15d13

**2. [Rule 1 - Bug] Session footer mislabeled turn count**
- **Found during:** Same verification run — footer read "3 agent turns" when Postgres had only 2 `agent_turn` events (plus 1 `user_answer`).
- **Root cause:** `printSessionFooter` was passed `transcript.length` (all entry types) but labeled the number "agent turns."
- **Fix:** Changed the function to accept the full transcript and compute the agent-turn count itself, rather than trusting each call site to pass the correct pre-filtered number — a root-cause fix, not a per-call-site patch.
- **Files modified:** `src/cli/print-transcript.ts`, `src/cli/run-debate.ts`, `src/cli/resume-debate.ts`
- **Commit:** fe15d13

### Notes

- Real verification produced an unplanned but useful demonstration: across two chained resumes, the Senior Software Developer persona kept raising sharper, more specific follow-up questions each time (LLM cost variance → validation mechanism → revised cost), each one directly referencing the user's prior answer — strong evidence the "fold the answer back into context" mechanic (REQ-5) works as intended, not just that it doesn't crash.

## Next Phase Readiness

Phase 2 goal met: turns persist immediately, pause is a durable status transition (not a blocked process), and resume works correctly from a fresh process using only Postgres state — demonstrated with real OpenRouter calls across multiple resume cycles, not just mocked tests.

Phase 3 (Report Generation) can now read any `complete` session's full event log from Postgres. One thing worth knowing: sessions killed mid-turn while `status = running` (not `paused_for_user`) have no resume path in this phase's design — only the explicit `ask_user` pause is resumable. That's consistent with what was scoped (REQ-5/REQ-9 cover pausing for the user, not general crash-recovery mid-LLM-call), not a gap introduced by this plan.
