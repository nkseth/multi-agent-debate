---
phase: 01-core-debate-engine
plan: 01
subsystem: persona-config-and-llm-adapter
tags: [typescript, openrouter, zod, ai-sdk, structured-output]
requires: []
provides: [ROLE_LIBRARY, generateTurn, TurnSchema]
affects: [01-02]
tech-stack:
  added: [ai@^7, "@openrouter/ai-sdk-provider@^3", zod@^4, dotenv, typescript, tsx]
  patterns: ["structured-output via generateObject", "fail-open fallback on malformed model output"]
key-files:
  created:
    - package.json
    - tsconfig.json
    - .env.example
    - .gitignore
    - pnpm-workspace.yaml
    - src/personas/roles.ts
    - src/orchestrator/turn-schema.ts
    - src/orchestrator/llm-adapter.ts
    - src/orchestrator/llm-adapter.test.ts
  modified: []
metrics:
  completed: 2026-08-06
---

# Phase 1 Plan 01: Persona Role Library & OpenRouter Adapter Summary

TypeScript project bootstrapped; fixed 5-persona role library (Senior Software Developer, PR/Marketing, Researcher, Investor, Designer) spanning 3 OpenRouter providers, each with a structurally distinct system prompt; zod-validated `generateTurn()` adapter over `@openrouter/ai-sdk-provider`'s `generateObject`, verified end to end against real API calls on all 3 providers.

## What Was Built

- **Role library** (`src/personas/roles.ts`): 5 personas, each with `id`, `name`, `bio`, `model` (OpenRouter slug), and a `systemPrompt` combining a role-specific evaluation lens with a shared `STANCE_PROTOCOL` instruction block (explicit agree/disagree/partial stance, name-check disagreements, mandatory concrete concern every turn, when to emit `ask_user`/`final_verdict`).
- **Turn schema** (`src/orchestrator/turn-schema.ts`): zod schema for one structured turn — `stance`, `message`, `concern`, `action`, `question` (nullable), `verdict` (nullable) — with refinements requiring `question` when `action="ask_user"` and `verdict` when `action="final_verdict"`.
- **LLM adapter** (`src/orchestrator/llm-adapter.ts`): `generateTurn(persona, transcript, pitch)` calls `generateObject` against the persona's OpenRouter model with the schema; retries once on schema failure with an explicit reminder; returns a visible fallback `Turn` (never throws) if it still fails.
- **Verification script** (`src/orchestrator/llm-adapter.test.ts`): asserts malformed output fails schema validation, and that a real OpenRouter call returns a schema-valid turn.

## Decisions Made

- **question/verdict are nullable, not optional.** Discovered live: OpenAI's strict structured-output mode requires every schema property to appear in `required`; an absent (optional) field causes every OpenAI-backed persona call to fail outright. Modeled as present-but-nullable instead — works across all 3 providers.
- **Persona-to-model assignment**: `anthropic/claude-haiku-4.5`, `openai/gpt-5-nano`, `google/gemini-2.5-flash-lite` — chosen for low cost during development, but only after confirming each one via a real call that it reliably honors the structured-output schema. `anthropic/claude-3-haiku` was tried first (cheaper) and rejected: it ignores the JSON-schema instruction and returns plain prose.
- **Fail-open on malformed model output**: after one retry, the adapter returns a fallback `Turn` with a visible placeholder message rather than throwing — matches research/PITFALLS.md guidance to fail open on conversation flow, not on data integrity, while still flagging the failure in the turn content itself.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] `question`/`verdict` changed from `.optional()` to `.nullable()`**
- **Found during:** Task 2 verification (real call to `openai/gpt-5-nano`)
- **Issue:** OpenAI's strict `response_format: json_schema` mode rejects schemas where optional properties are absent from `required` — every OpenAI-backed call failed with `AI_APICallError`.
- **Fix:** Changed both fields to `z.nullable()`, updated the two `.refine()` checks to compare against `null` instead of `undefined`, updated the adapter's fallback `Turn` literal to include explicit `null`s.
- **Files modified:** `src/orchestrator/turn-schema.ts`, `src/orchestrator/llm-adapter.ts`
- **Commit:** 44cc783

**2. [Rule 1 - Bug] Swapped `anthropic/claude-3-haiku` → `anthropic/claude-haiku-4.5`**
- **Found during:** Task 2 verification (real call to `anthropic/claude-3-haiku`)
- **Issue:** Model returned well-formed prose that never attempted JSON at all (`AI_NoObjectGeneratedError` / `JSONParseError` on `"Stance: Agree\n\nMessage: ..."`), even after the adapter's built-in retry.
- **Fix:** Switched the two Anthropic-assigned personas to `anthropic/claude-haiku-4.5`, confirmed via a raw debug call to reliably produce schema-valid structured output.
- **Files modified:** `src/personas/roles.ts`
- **Commit:** 44cc783

**3. [Rule 3 - Blocking] Added `.gitignore`**
- **Found during:** Task 1 (before first commit)
- **Issue:** No `.gitignore` existed; without one, `node_modules/` and `.env` (containing the OpenRouter secret) would be committed.
- **Fix:** Added `.gitignore` excluding `node_modules/`, `dist/`, `.env`.
- **Files modified:** `.gitignore`
- **Commit:** f32e2f8

### Authentication Gates

- `OPENROUTER_API_KEY` required for Task 2's real-call verification. User created `.env` with the key mid-session; execution resumed immediately once confirmed present (checked via `grep`, key value never displayed).

## Next Phase Readiness

`ROLE_LIBRARY` and `generateTurn` are ready for 01-02's turn-taking scheduler to consume directly. No blockers. One thing worth knowing for later phases: the cheap dev-tier models above are intentionally swappable per-persona `model` string — no code changes needed to upgrade for production use, just a data edit in `roles.ts`.
