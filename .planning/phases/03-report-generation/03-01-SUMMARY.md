---
phase: 03-report-generation
plan: 01
subsystem: report-generator
tags: [postgres, openrouter, structured-output, traceability]
requires: [02-01, 02-02]
provides: [generateReport, computeScorecard, generateNextSteps, reports table]
affects: ["03-02 (markdown export consumes Report)"]
tech-stack:
  added: []
  patterns: ["structured extraction over free-form summarization (verdicts never re-summarized)", "index-based citation instead of free-text quoting for traceability"]
key-files:
  created:
    - src/orchestrator/report.ts
    - src/orchestrator/next-steps.ts
    - src/orchestrator/report.test.ts
  modified:
    - src/db/schema.ts
    - src/orchestrator/persistence.ts
    - src/orchestrator/llm-adapter.ts
metrics:
  completed: 2026-08-07
---

# Phase 3 Plan 01: Report Generator Summary

Per-role verdicts, a deterministic scorecard, and citation-constrained next steps — generated and persisted for any completed session, verified end to end against a real 9-turn debate with genuine disagreement and one persona that never gave a verdict.

## What Was Built

- **`reports` table**: `sessionId` unique (upsert target), `perRoleVerdicts`/`scorecard`/`nextSteps` as jsonb.
- **`report.ts`**: `generateReport(sessionId)` — rejects non-`complete` sessions with a clear error; extracts verdicts directly from captured `Turn.verdict` data (zero re-summarization); `computeScorecard` (exported, pure, unit-tested) counts recommendations and picks the overall one, tie-broken toward the more cautious outcome; persists via upsert.
- **`next-steps.ts`**: `generateNextSteps(pitch, concerns)` — one structured LLM call where every step's `concernIndex` must reference a real entry in an explicit numbered concern list; out-of-range/non-integer indices are filtered in code after generation, never trusted from the schema alone.

## Decisions Made

- **Verdicts are never re-summarized.** They're already structured data captured during the debate itself (Phase 1's `Turn.verdict` field) — the report generator just extracts and formats them. This is the direct implementation of research/PITFALLS.md #5's prevention strategy.
- **Scorecard tie-break order: rejected > concerns > validated.** An ambiguous split never rounds up to a falsely reassuring "validated" — matches the "honest feedback by design" requirement. Verified with a dedicated unit test (no LLM involved, pure function).
- **Traceability enforced by index, not free-text quoting.** Asking a model to "quote the concern" invites paraphrase drift; asking it to pick an index from a list it can only reference (never author) makes citation a schema guarantee. Validated for real: all 9 next-step items in the verification run cited verbatim, correct concern text.
- **A persona with no `final_verdict` turn is omitted from the report, not fabricated.** Verified directly — the test session had one persona (Designer) that never concluded, and it correctly does not appear in `perRoleVerdicts`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] `z.number().int()` broke every Anthropic-backed call**
- **Found during:** Task 2's real-call verification — `generateNextSteps` failed immediately with `AI_APICallError` from all three of OpenRouter's Anthropic-routing backends (Azure, Bedrock, Anthropic direct): `"For 'integer' type, properties maximum, minimum are not supported"`.
- **Root cause:** `.int()` in zod, when converted to JSON Schema for the `response_format` payload, emits `minimum`/`maximum` bounds — not just an explicit `.min()`/`.max()` call. Anthropic's structured-output backend rejects any integer schema carrying those bounds outright.
- **Fix:** Changed `concernIndex` to a plain `z.number()`. Moved both integer-ness and range validation into application code after the call (`Number.isInteger(...) && index >= 0 && index < concerns.length`), matching the pattern already used for schema-can't-guarantee-everything validation elsewhere in the codebase.
- **Files modified:** `src/orchestrator/next-steps.ts`
- **Commit:** 7cee302

### Notes

- This is the third distinct Anthropic-via-OpenRouter structured-output quirk found this session (after the nullable/optional issue in Phase 1 and this integer-bounds issue) — worth remembering broadly: **any zod schema constraint beyond bare type + required-ness is a candidate for silently breaking one provider or another.** Validate constraints in code, keep the schema itself as bare as possible.

## Next Phase Readiness

`generateReport` returns a complete `Report` object ready for 03-02's markdown renderer — no additional data needed. `computeScorecard` is exported and independently testable if 03-02 or later phases need to reuse the aggregation logic.
