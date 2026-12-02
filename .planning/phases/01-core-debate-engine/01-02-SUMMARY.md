---
phase: 01-core-debate-engine
plan: 02
subsystem: turn-scheduler-and-cli
tags: [orchestration, state-machine, cli]
requires: [01-01]
provides: [runSession, "pnpm debate CLI"]
affects: ["01-core-debate-engine phase goal", "02-persistence-clarifying-questions (builds on ask_user hook)"]
tech-stack:
  added: []
  patterns: ["deterministic turn scheduler (plain code decides next speaker, LLM only decides content/action)", "injectable collaborator for testing (generateTurnFn)"]
key-files:
  created:
    - src/orchestrator/session.ts
    - src/orchestrator/session.test.ts
    - src/cli/run-debate.ts
  modified:
    - src/orchestrator/llm-adapter.ts
    - package.json
metrics:
  completed: 2026-08-06
---

# Phase 1 Plan 02: Turn-Taking Scheduler & CLI Summary

Deterministic round-robin turn scheduler with a hard turn cap that's genuinely hard (verified: never exceeds it, even under a mocked adapter that always says "continue"), clean halt on `ask_user`, and a runnable CLI that streams a live multi-persona debate to stdout. Verified end to end against real OpenRouter calls — Phase 1's goal (personas genuinely respond to each other, cap always respected) is demonstrated, not just asserted.

## What Was Built

- **`runSession()`** (`src/orchestrator/session.ts`): round-robin turn scheduler. Plain code decides who speaks next and when to stop; the LLM only ever decides turn content and its requested `action`. Reserves budget for a closing round so the hard cap can never be exceeded (see Deviations). Halts immediately on `ask_user` without letting other personas take a turn first. Accepts an injectable `generateTurnFn` for testing without hitting the real API.
- **`src/cli/run-debate.ts`**: `pnpm debate --pitch "..." --personas id1,id2,...` — streams each turn to stdout as it resolves, then prints a per-persona closing summary.
- **`llm-adapter.ts` (extended)**: `generateTurn` now accepts a `closing` flag that instructs the model to emit a `final_verdict` on its forced closing turn.

## Decisions Made

- **Closing-round budget is reserved, not appended.** The scheduler stops the main loop at `maxTurns - personas.length` so the forced closing round always fits inside the cap — total transcript length can never exceed `maxTurns`, full stop.
- **`ask_user` always wins immediately**, including during the closing round — a genuine clarifying question is respected over forcing a verdict, but the session still reports `endReason: "cap"` in that specific edge case since the cap is what triggered the closing round to begin with.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Closing round exceeded the cap instead of respecting it**
- **Found during:** Task 1 verification — `session.test.ts`'s cap test (`maxTurns=4`, 2 personas, mocked adapter always returns `continue`) initially produced 6 turns, not ≤4.
- **Root cause:** The closing round was appended after the main loop exited, with no accounting for how much budget was left.
- **Fix:** Main loop condition now checks `transcript.length + personas.length <= maxTurns`, reserving exactly enough room for one closing turn per persona. Re-verified: test now passes at exactly 4 turns.
- **Files modified:** `src/orchestrator/session.ts`
- **Commit:** cc92413

### Notes (not deviations, but worth recording)

- Live runs against real pitches repeatedly had the Senior Software Developer persona halt the session on turn 1 with `ask_user` — this is correct behavior (its system prompt explicitly rewards probing for missing technical detail), not a bug, but it meant several early manual verification runs terminated before any cross-persona referencing could be observed. Reordering the persona list (technical persona last) and pitch order in a later run surfaced the cross-referencing behavior cleanly: Investor explicitly said "I'm going to push back on the Researcher's framing here" and engaged directly with Researcher's prior point rather than giving an isolated opinion.

## Next Phase Readiness

Phase 1 goal is met and manually verified via the CLI: personas visibly respond to each other, every observed turn surfaced a concrete concern, and every run terminated cleanly via a defined `endReason` (no hangs, no unhandled errors) across multiple real pitches and persona combinations.

`runSession`'s `ask_user` halt is currently a dead end in a single CLI invocation — Phase 2 builds the actual persist/resume machinery on top of this exact hook (`endReason: "ask_user"` + the pending question already sitting in the last transcript entry). No rework needed on this phase's output to support that; the resume path is additive.
