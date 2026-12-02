---
phase: 04-accounts-web-ui-session-management
plan: 03
subsystem: dashboard-and-report-ui
tags: [dashboard, report, markdown-export]
requires: ["04-01", "04-02"]
provides: [session history dashboard, browser report view, report.md download]
affects: []
tech-stack:
  added: []
  patterns: []
key-files:
  created:
    - app/dashboard/page.tsx
    - app/sessions/[id]/report/page.tsx
    - app/api/sessions/[id]/report.md/route.ts
  modified:
    - src/orchestrator/report.ts
    - src/orchestrator/report-export.ts
    - src/orchestrator/report.test.ts
metrics:
  completed: 2026-08-07
---

# Phase 4 Plan 03: Dashboard & Report UI Summary

The last piece of v1: a session history dashboard and a browser report view with markdown download — closing the loop from PROJECT.md's original description all the way to a real, revisitable product. Verified with two real accounts side by side, confirming actual per-user isolation, not just code review.

## What Was Built

- **`app/dashboard`**: lists the logged-in user's sessions newest-first, status-based link (live view for in-progress/paused, report page for complete), empty state when a user has none.
- **`app/sessions/[id]/report`**: full report as JSX — scorecard, per-role verdicts, next steps with their cited concerns, raw transcript. Redirects to the live session view if not yet complete; 404s if not owned by the requester.
- **`GET /api/sessions/[id]/report.md`**: the same markdown `pnpm report` produces, served as a real file download.

## Decisions Made

- **`no_verdict` is a distinct scorecard outcome, not folded into the existing tie-break.** Found by actually looking at a rendered report page for a session where every persona hit the cap without concluding — the old tie-break logic labeled it "REJECTED," which misrepresents "nobody reached a conclusion" as "the panel positively rejected this." See Deviations.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Zero-verdict sessions mislabeled as REJECTED**
- **Found during:** Task 2 verification — viewing the real report page for an old test session where no persona ever gave a final verdict.
- **Root cause:** `computeScorecard`'s tie-break (`rejected > concerns > validated`) treated 0-0-0 as a three-way tie and picked "rejected," the most cautious option — technically consistent with the tie-break's own stated logic, but wrong: a session where nobody concluded anything isn't the same situation as one the panel positively rejected, and reporting it that way is misleading.
- **Fix:** Added a distinct `no_verdict` outcome to the `OverallRecommendation` type, returned explicitly when `verdicts.length === 0`, before the tie-break logic runs at all. Updated the markdown renderer and the report page to render it as "NO VERDICT REACHED" rather than a raw enum value.
- **Files modified:** `src/orchestrator/report.ts`, `src/orchestrator/report-export.ts`, `src/orchestrator/report.test.ts` (added a regression test), `app/sessions/[id]/report/page.tsx`
- **Commit:** 7e22932

## Verification

Real running dev server, two real logged-in accounts (`realuser@example.com`, `dev@local.test`) with genuinely different session sets: dashboards compared side by side confirmed each shows only its own sessions; report page renders full real content for an owned completed session and 404s for a session owned by the other account (both the HTML page and the `.md` download route); a non-complete session's report page correctly redirects to the live view instead of erroring; markdown download returns correct `Content-Disposition`/`Content-Type` headers with real content matching what the CLI's `pnpm report` produces for the same data shape.

## Phase 4 Complete

REQ-8 and REQ-10 — the final two v1 requirements — are done. All 12 v1 requirements across all 4 phases are now complete. PitchPanel exists as a real, running, multi-user web app: sign up, assemble a panel, submit a pitch, watch it live, answer questions inline, revisit past sessions from a dashboard, and read or download the final report — all backed by the same orchestrator, persistence, and report-generation logic proven via CLI in Phases 1-3, now with zero changes needed to that core logic to support the web layer.
