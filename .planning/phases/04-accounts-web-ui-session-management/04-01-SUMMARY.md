---
phase: 04-accounts-web-ui-session-management
plan: 01
subsystem: nextjs-auth-multitenancy
tags: [nextjs, better-auth, drizzle, multi-tenancy]
requires: ["01-01", "01-02", "02-01", "02-02", "03-01", "03-02"]
provides: [Next.js app scaffold, Better Auth, "sessions.userId", getSessionsForUser, seed-dev-user]
affects: ["04-02 (API routes need auth session + userId)", "04-03 (dashboard needs getSessionsForUser)"]
tech-stack:
  added: ["next@^16", "react@^19", "react-dom@^19", "better-auth@^1.6", "@better-auth/drizzle-adapter"]
  patterns: ["single-package Next.js + orchestrator (no monorepo split)", "ownership-check-before-mutate (never after)"]
key-files:
  created:
    - next.config.ts
    - src/auth/config.ts
    - src/auth/client.ts
    - app/layout.tsx
    - app/login/page.tsx
    - app/signup/page.tsx
    - app/api/auth/[...all]/route.ts
    - scripts/seed-dev-user.ts
  modified:
    - tsconfig.json
    - src/db/schema.ts
    - src/orchestrator/persistence.ts
    - src/orchestrator/session.ts
    - src/cli/run-debate.ts
    - src/cli/resume-debate.ts
    - (every internal relative import across src/, scripts/, app/ — .js suffix stripped)
metrics:
  completed: 2026-08-07
---

# Phase 4 Plan 01: Next.js + Better Auth + Multi-Tenancy Summary

Next.js 16 added to the same repo as the existing orchestrator/CLI code, Better Auth wired up for email/password accounts, and every debate session now belongs to a real user — verified with real signups, a real CLI-attributed session, and a real rejected cross-user resume attempt that left the session correctly resumable afterward.

## What Was Built

- **Next.js App Router** in the same `package.json` as the CLI/orchestrator code (single deployable unit, per research/STACK.md) — `app/layout.tsx`, `app/login`, `app/signup`, `app/api/auth/[...all]/route.ts`.
- **Better Auth** (`src/auth/config.ts`): Drizzle adapter over the existing Postgres connection, email/password only (no OAuth for v1). Auth's own tables explicitly named `authUser`/`authSession`/`authAccount`/`authVerification` — deliberately distinct from this project's own `sessions` table, since a debate session and an auth session are unrelated concepts that would be easy to confuse later if both were just called "session(s)".
- **`sessions.userId`**: NOT NULL, FK to `authUser.id`. `persistence.createSession` and `runSession` now require it; `resumeSession` verifies it.
- **`getSessionsForUser`**: added to `persistence.ts` now (ahead of 04-03 actually needing it), ordered newest-first.
- **`scripts/seed-dev-user.ts`**: creates/finds a fixed `dev@local.test` account via Better Auth's own signup flow, so the CLIs keep working without a browser auth flow. Both CLIs accept an optional `--user <id>` override.

## Decisions Made

- **Ownership check happens before `claimPausedSession`, not after.** Original draft checked ownership after claiming, which would have permanently stranded a session on a wrong-user request: `claimPausedSession` mutates status away from `paused_for_user`, and there's no path back to it except through the normal turn loop. Caught via re-reading the code before it was ever run, not via a failing test — but re-verified live afterward (see below).
- **`.js` suffixes stripped from every internal relative import project-wide.** Turbopack can't resolve `.js`-suffixed specifiers pointing at `.ts` source files, even though `tsc`'s `moduleResolution: Bundler` handles it fine for type-checking alone. Confirmed `tsx` tolerates extensionless imports equally well before making the change, so this is a root-cause fix usable by both the bundler and the CLI runtime, not a Next.js-only patch.
- **`tsconfig.json` moved from `NodeNext`/strict-ESM to `Bundler` resolution** — required for Next.js; `next dev` auto-added `isolatedModules`, `resolveJsonModule`, and `jsx: react-jsx` on first run.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Turbopack module resolution failure on first `pnpm dev`**
- **Found during:** Task 1 verification — first `next dev` startup, `Module not found` on the auth route's very first import.
- **Fix:** See "Decisions Made" above. Verified by rerunning the same curl signup request after the fix — succeeded.
- **Files modified:** every file with an internal relative import (broad but mechanical — a single project-wide suffix strip, not per-file judgment calls)
- **Commit:** ec75474

**2. [Rule 1 - Bug, caught before running] Ownership check ordering in `resumeSession`**
- **Found during:** Task 2, writing the ownership-check code — noticed the bug while re-reading the draft, before ever executing it.
- **Fix:** Reordered to check ownership via a read-only `loadSessionState` call before `claimPausedSession` runs. Verified live: a resume attempt with the wrong `--user` id is rejected, and the session's status remains `paused_for_user` afterward (confirmed via `psql`), not stranded.
- **Files modified:** `src/orchestrator/session.ts`
- **Commit:** ec75474

## Verification

- Real signup via curl: `authUser` row created, valid session cookie returned.
- Real CLI run (no `--user` flag): session correctly attributed to the seeded dev user (`psql` join confirms).
- Real cross-user resume attempt: rejected with a clear error; session status confirmed unchanged (`paused_for_user`, not stranded).

## Next Phase Readiness

Auth, multi-tenancy, and `getSessionsForUser` are all ready for 04-02 (API routes) and 04-03 (dashboard) to build on directly. `runSession`'s new `onSessionCreated` callback is specifically there for 04-02's "return the sessionId without awaiting the full debate" requirement.
