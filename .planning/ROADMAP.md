# ROADMAP.md

## Overview

Build the debate mechanic first and prove it survives a multi-day pause before wrapping it in a web app. Each phase delivers a coherent, independently-verifiable capability — the riskiest and most novel piece (multi-agent turn-taking with a durable pause-for-user) ships early while it's cheap to fix, and the familiar parts (auth, dashboard) ship last around a proven core.

**Depth:** Quick (per config.json)
**Phases:** 4
**Coverage:** 12/12 v1 requirements mapped

## Phases

### Phase 1 — Core Debate Engine (Walking Skeleton)

**Goal:** Given a pitch and a chosen panel, the system runs a genuine multi-turn debate between personas and always stops within a hard cap.

**Dependencies:** None — this is the foundation.

**Requirements:** REQ-1, REQ-2, REQ-3, REQ-4, REQ-6, REQ-7

**Success Criteria:**
1. A pitch plus a set of personas chosen from the fixed role library can be submitted (via API/script — no UI yet) and a discussion runs.
2. Personas respond to each other in sequential turns, visibly reacting to what prior personas said — not independent one-shot opinions.
3. Each persona's LLM calls route through OpenRouter, and different personas can be configured to use different underlying models.
4. Every panelist surfaces at least one concrete concern or risk — never uniform positivity.
5. The discussion always terminates at or before a hard-coded turn/round cap, regardless of what any model "wants" to do.

**Addresses pitfalls:** #1 (bland consensus) and #2 (cost blowup) — both are load-bearing design decisions for this phase, not later polish.

---

### Phase 2 — Persistence & Clarifying Questions

**Goal:** Discussions survive process restarts and can pause for days waiting on the user, without losing or corrupting state.

**Dependencies:** Phase 1 (needs a working discussion loop to persist and pause).

**Requirements:** REQ-5, REQ-9

**Success Criteria:**
1. Every turn is persisted as it happens — killing and restarting the process mid-discussion doesn't lose the transcript.
2. A panelist can pause the discussion to ask the user a clarifying question; the session sits in a durable "awaiting answer" state, not an in-memory wait.
3. Submitting an answer resumes the discussion from exactly where it paused, with the answer folded into context for the remaining turns.
4. A session resumes correctly even after a significant time gap (verified with a simulated multi-day pause, not just the happy-path immediate answer).

**Addresses pitfall:** #3 (human-in-the-loop pause corrupting state) — this phase exists specifically to prevent "pause" from silently meaning "lose the run."

---

### Phase 3 — Report Generation

**Goal:** Every completed session produces a report the user can act on and take directly into building the project.

**Dependencies:** Phase 1 (needs completed discussions to summarize) and Phase 2 (a discussion isn't reliably "complete" until pause/resume works).

**Requirements:** REQ-11, REQ-12

**Success Criteria:**
1. When a discussion completes, the system generates per-role verdicts with concrete reasoning tied to what that persona actually said.
2. The report includes a consolidated go/no-go-style scorecard.
3. The report includes actionable next steps that reference specific points raised in the debate (not generic boilerplate).
4. The full raw transcript is available alongside the summary.
5. The report can be exported (markdown/PDF at minimum).

**Addresses pitfall:** #5 (generic/disconnected reports) — verdicts are captured as structured output during the debate itself (see Phase 1's turn schema), not reconstructed after the fact by a separate summarizer.

---

### Phase 4 — Accounts, Web UI & Session Management

**Goal:** Multiple users can sign up, run panel sessions through a real web app, and manage their own session history.

**Dependencies:** Phases 1-3 (wraps the proven core loop in a product shell — this is deliberately last).

**Requirements:** REQ-8, REQ-10

**Success Criteria:**
1. A user can create an account and log in.
2. A logged-in user can assemble a panel (add/remove panelists from the role library), submit a pitch, and watch the live discussion update in the browser as it happens.
3. A user sees a history list of their own past sessions and can open any of them to view its report and transcript.
4. Session and report data is strictly scoped per user — one user cannot see another user's sessions.

**Addresses pitfall:** #4 (multi-provider voice/consistency) gets its final hardening pass here once the UI surfaces personas directly to end users — verify persona "voice" reads consistently across the different underlying models configured in Phase 1.

## Progress

| Phase | Status | Requirements | Notes |
|-------|--------|---------------|-------|
| 1 — Core Debate Engine | Complete | REQ-1, 2, 3, 4, 6, 7 | Verified via `pnpm debate` against real multi-provider OpenRouter calls |
| 2 — Persistence & Clarifying Questions | Complete | REQ-5, 9 | Verified via chained `pnpm debate:resume` calls across separate processes |
| 3 — Report Generation | Complete | REQ-11, 12 | Verified via `pnpm report` against a real completed session |
| 4 — Accounts, Web UI & Session Management | Complete | REQ-8, 10 | Verified via real browser automation + two-account isolation tests |

## Deferred (v2, not in this roadmap)

Cross-role synthesis, role-specific verdict rubrics, follow-up sessions referencing past reports, user-initiated panelist redirect, devil's-advocate intensity dial, citations — see REQUIREMENTS.md § v2 Requirements. None are scheduled; revisit after v1 ships and is validated.
