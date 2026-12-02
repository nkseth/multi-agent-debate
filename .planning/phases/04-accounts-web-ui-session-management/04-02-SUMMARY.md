---
phase: 04-accounts-web-ui-session-management
plan: 02
subsystem: session-api-and-live-ui
tags: [sse, react, api-routes, fire-and-forget]
requires: ["04-01"]
provides: ["POST /api/sessions", "GET /api/sessions/[id]/stream", "POST /api/sessions/[id]/answer", panel assembly UI, live session UI]
affects: ["04-03 (dashboard links into these same session pages)"]
tech-stack:
  added: []
  patterns: ["SSE via polling (no pub/sub infra)", "fire-and-forget via early-resolving callback (onSessionCreated / onResumed)", "rebuild-per-connection instead of append-with-dedup for non-resumable SSE reconnects"]
key-files:
  created:
    - app/api/sessions/route.ts
    - app/api/sessions/[id]/stream/route.ts
    - app/api/sessions/[id]/answer/route.ts
    - src/auth/get-current-user.ts
    - app/page.tsx
    - app/panel-form.tsx
    - app/sessions/[id]/page.tsx
    - app/sessions/[id]/live-session.tsx
  modified:
    - src/orchestrator/session.ts
metrics:
  completed: 2026-08-07
---

# Phase 4 Plan 02: Session API & Live Debate UI Summary

The actual product surface: assemble a panel, submit a pitch, watch the debate stream in live via SSE, answer clarifying questions inline — all wired directly onto the unchanged Phases 1-3 orchestrator. Verified with a real headless-browser session, not just curl.

## What Was Built

- **`POST /api/sessions`**: creates a session, returns as soon as the row exists (not after the debate finishes) via a new `onSessionCreated` callback on `runSession`.
- **`GET /api/sessions/[id]/stream`**: SSE, polls Postgres every 700ms for new events, closes on `paused_for_user`/`complete`. 404s (not 403) on a non-owned session.
- **`POST /api/sessions/[id]/answer`**: resumes a paused session, same fire-and-forget shape via a new `onResumed` callback on `resumeSession`.
- **`app/page.tsx` + `panel-form.tsx`**: persona checkboxes + pitch textarea → POST → navigate to the session.
- **`app/sessions/[id]`**: live transcript view. `EventSource` per connection; answering reopens a fresh connection to keep watching.

## Decisions Made

- **`onSessionCreated`/`onResumed` callbacks, not a separate "just create the row" function.** Keeps `runSession`/`resumeSession` as the single entry points; the callback fires at the right moment inside the existing flow rather than requiring API routes to duplicate persistence calls.
- **SSE reconnects rebuild the transcript from scratch, not append-with-dedup.** The stream route has no `Last-Event-ID` support — every new connection replays full history from Postgres. Fighting that with client-side dedup logic was the wrong layer to solve it at; rebuilding per-connection is simpler and correct.
- **No Playwright/browser-testing dependency added to the project.** Used it as a throwaway tool (installed to the scratchpad, not `package.json`) purely to verify this plan's UI actually renders and behaves correctly in a real browser, then deleted it.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug, caught before running] Answer route would have blocked on the entire remaining debate**
- **Found during:** Writing Task 1's answer route, before ever testing it — noticed `await resumeSession(...)` doesn't resolve until the full turn loop completes, not just after the claim/ownership checks, which contradicted the plan's explicit fire-and-forget requirement.
- **Fix:** Added `onResumed` callback to `resumeSession` (mirroring `onSessionCreated` on `runSession`), restructured the route to resolve on that callback instead of the full promise.
- **Files modified:** `src/orchestrator/session.ts`, `app/api/sessions/[id]/answer/route.ts`
- **Commit:** 3d4b686

**2. [Rule 1 - Bug, caught before running] SSE reconnect would have duplicated or dropped transcript entries**
- **Found during:** Task 2, writing the live session page's reconnect logic — reasoned through what a second `EventSource` connection actually sends (full replay, not a delta) before running it.
- **Fix:** Rebuild the transcript from a local per-connection array instead of appending onto previous state.
- **Files modified:** `app/sessions/[id]/live-session.tsx`
- **Commit:** 422ec4a

## Verification

Real headless-browser run (Playwright, throwaway install): login → pick 2 personas → submit pitch → navigate to session → live turn renders via SSE with no manual refresh → clarifying question form appears → answer submitted → debate visibly continues referencing the answer (confirmed by reading the rendered page text, not just checking for "no error"). Zero browser console errors. Screenshots confirmed real content rendering, not a blank page.

## Next Phase Readiness

The session pages exist and work; 04-03 just needs to add a dashboard listing them (`getSessionsForUser` already exists from 04-01) and a report view/download for completed sessions.
