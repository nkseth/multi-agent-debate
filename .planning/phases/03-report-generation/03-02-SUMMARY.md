---
phase: 03-report-generation
plan: 02
subsystem: report-export
tags: [markdown, cli]
requires: [03-01]
provides: [renderMarkdown, "pnpm report CLI"]
affects: ["04-accounts-web-ui (dashboard will likely reuse Report/renderMarkdown or export similar data)"]
tech-stack:
  added: []
  patterns: []
key-files:
  created:
    - src/orchestrator/report-export.ts
    - src/cli/report.ts
  modified:
    - package.json
    - .gitignore
metrics:
  completed: 2026-08-07
---

# Phase 3 Plan 02: Markdown Export & CLI Summary

`pnpm report --session <id>` generates a report and writes a readable markdown file to `reports/<id>.md` — verified end to end against a real completed session, producing a document that reads as genuinely usable, not just structurally complete.

## What Was Built

- **`report-export.ts`**: `renderMarkdown(report, pitch)` — pure string templating, no new dependencies. Five sections: title, scorecard, per-role verdicts (omitting personas with no verdict, matching 03-01's design), next steps (each showing its cited concern inline so traceability is visible to the reader, not just stored internally), raw transcript.
- **`report.ts` CLI**: generates the report, prints a scorecard + next-steps preview to stdout, writes the full markdown to `reports/<sessionId>.md`, exits cleanly.
- `reports/` added to `.gitignore` — generated output, not source.

## Decisions Made

- **PDF export skipped entirely**, per the plan. REQUIREMENTS.md's "markdown/PDF at minimum" is satisfied by markdown alone; PDF would need a new rendering dependency (puppeteer or similar) for a format nobody has asked for yet.

## Deviations from Plan

None — plan executed as written. No bugs found during verification.

## Verification

Ran `pnpm report --session e4c9a54d-d04c-45c4-9716-c787771ec6a8` against the real completed session from 03-01's verification. Read the resulting `reports/e4c9a54d-d04c-45c4-9716-c787771ec6a8.md` file directly: coherent title, correct CONCERNS scorecard, PR/Marketing's verdict with full reasoning (Designer correctly absent — no verdict), 6 next steps each with a visible, verbatim-matching cited concern, and the complete 9-entry raw transcript rendered readably. Process exited in under 9 seconds with no hang.

## Next Phase Readiness

Phase 3 goal met — REQ-11 and REQ-12 both done. Every completed session can now produce a per-role-verdict, scorecard, next-steps, and full-transcript report, exported to a markdown file the user can open and act on directly, matching PROJECT.md's stated goal in practice, not just on paper.

Phase 4 (Accounts, Web UI & Session Management) can build a browser-facing view around `generateReport` and `renderMarkdown` — both are already framework-agnostic (no CLI or filesystem coupling in `report.ts`/`report-export.ts` themselves, only in the CLI entry point that calls them).
