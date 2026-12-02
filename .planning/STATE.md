# STATE.md

## Project Reference

**Core value:** One session surfaces every angle (technical, marketing, research, etc.) at once, so the user doesn't have to separately consult each kind of expert and reconcile their opinions manually.

**Current focus:** v1 complete. No active phase — next work is v2 (deferred differentiators) or production hardening, at the user's discretion.

## Current Position

**Phase:** 4 of 4 complete — Core Debate Engine ✅, Persistence & Clarifying Questions ✅, Report Generation ✅, Accounts/Web UI/Session Management ✅
**Plan:** All phases done (01-01 through 04-03). v1 shipped.
**Status:** v1 complete — 12/12 requirements done
**Progress:** `[ ████████████████████████████████████████████ ] 100% (4/4 phases complete)`

## Performance Metrics

Not yet applicable — no phases executed.

## Accumulated Context

**Key decisions:**
- Multi-agent orchestration is hand-rolled (plain async state machine), not a framework (LangGraph/CrewAI/AutoGen) — see research/STACK.md and research/ARCHITECTURE.md for rationale.
- Event sourcing (append-only transcript) is the persistence model, not mutable session rows — required for the "pause for days, resume exactly" property.
- LLM calls route through OpenRouter (single integration, per-persona model choice) instead of separate per-provider SDKs — user decision, deviates from STACK.md's original per-provider-adapter recommendation but preserves the "different personas, different models" requirement with less integration surface.
- v1 scope is table-stakes only — no differentiators (cross-role synthesis, rubrics, etc.) until the core loop is validated.
- Deployment topology (single Fly.io/Render deployment vs split Vercel + Fly.io/Render) is still open — flagged in research/SUMMARY.md, needs a decision during Phase 1 or 4 planning.
- Turn/round cap is enforced in code, never left to model judgment — direct mitigation for the cost-blowup pitfall.
- Turn schema uses `.nullable()`, not `.optional()`, for question/verdict — OpenAI's strict structured-output mode requires every property in `required`; discovered live via a failing real API call, not anticipated in planning. See 01-01-SUMMARY.md.
- Dev-tier models per persona: `anthropic/claude-haiku-4.5`, `openai/gpt-5-nano`, `google/gemini-2.5-flash-lite` — chosen for cost and confirmed via real calls to reliably honor structured output (unlike `claude-3-haiku`, which silently returns prose). Swappable per-persona via `roles.ts`, no code change needed to upgrade later.

- `runSession`'s closing-round budget is reserved up front (`transcript.length + personas.length <= maxTurns`), not appended after the cap — an early implementation appended it, which broke the "never exceeds cap" guarantee; caught by session.test.ts before it shipped. See 01-02-SUMMARY.md.
- Phase 1 walking skeleton is in-memory only (no persistence yet, by design) — `runSession`'s `ask_user` halt is the exact hook Phase 2 builds persist/resume on top of; no rework needed on Phase 1's output.

- Concurrency guard implemented as a single atomic conditional `UPDATE ... WHERE status = 'paused_for_user'` — no advisory lock library. Verified directly: firing two concurrent resume attempts at the same paused session, exactly one wins. See 02-01-SUMMARY.md.
- `TranscriptEntry` is a discriminated union (`AgentTurnEntry | UserAnswerEntry`), not a single shape — needed so a user's answer can be folded into the next persona's prompt context on resume. Touches `turn-schema.ts`, `llm-adapter.ts`, `session.ts`, `persistence.ts`, both CLIs.
- Local Postgres 16 (already installed on this machine) used for development instead of a hosted Neon/Supabase account — avoids an external signup gate; swapping to a hosted instance later is a `DATABASE_URL` config change, not a code change. Revisit at Phase 4 deployment.
- On resume, the persona who originally asked the question gets the next turn (round-robin position is set to them, not reset to index 0).

- Report verdicts are extracted directly from already-captured `Turn.verdict` data — zero re-summarization LLM calls. Only next-steps generation makes an LLM call, and it's constrained to cite an existing concern by index (validated in code, not trusted from the schema). See 03-01-SUMMARY.md.
- Scorecard tie-break order is `rejected > concerns > validated` — an ambiguous split never rounds up to a falsely reassuring outcome. Deterministic, pure function, unit-tested (no LLM).
- A persona with no `final_verdict` turn is omitted from the report entirely, never fabricated — verified with a real session where one of two personas never concluded.
- `reports` table added, unique on `sessionId` — regenerating a report upserts rather than duplicating.
- **Recurring cross-provider gotcha (3rd time this project):** any zod schema constraint beyond bare type + required-ness is a candidate for silently breaking one OpenRouter-routed provider or another. `.optional()` broke OpenAI (needs `.nullable()`, Phase 1); `.int()`/`.min()`/`.max()` broke Anthropic (needs a bare `z.number()` + code-level validation, Phase 3). Default to bare types in schemas passed to `generateObject`, validate everything else in application code.
- PDF export was explicitly skipped for v1 — markdown alone satisfies REQUIREMENTS.md's "at minimum" bar; add PDF only if someone actually asks for it.

- Next.js 16 app added to the SAME package.json as the CLI/orchestrator code — one deployable unit, per research/STACK.md. `next dev` auto-adjusted tsconfig.json to Bundler resolution (from NodeNext), which required stripping `.js` suffixes from every internal relative import project-wide — Turbopack can't resolve `.js`-suffixed specifiers pointing at `.ts` source the way `tsc`'s Bundler mode does for type-checking alone. `tsx` tolerates extensionless imports fine, so this was a safe root-cause fix, not a Next-only patch.
- Better Auth's own tables are explicitly named `authUser`/`authSession`/`authAccount`/`authVerification` — deliberately distinct from this project's own `sessions` table (an auth session and a debate session are unrelated concepts).
- `sessions.userId` is NOT NULL from Phase 4 onward. `runSession`/`resumeSession` both require a `userId`; `resumeSession` verifies ownership BEFORE calling `claimPausedSession` (checking after would permanently strand a session on a wrong-user request, since claiming mutates status away from `paused_for_user` with no path back except the normal turn loop).
- `scripts/seed-dev-user.ts` creates a fixed `dev@local.test` account so the CLIs (`pnpm debate`, `pnpm debate:resume`, `pnpm report`) keep working without a browser auth flow; both accept an optional `--user <id>` override.
- API routes (`POST /api/sessions`, `POST /api/sessions/[id]/answer`) use an early-resolving callback pattern (`onSessionCreated`/`onResumed` on `runSession`/`resumeSession`) to return to the client immediately instead of blocking on the full remaining debate — fire-and-forget works because this is one long-running `next dev`/`next start` process, not a serverless function that freezes after responding. **If this ever deploys to a platform that does freeze (e.g. Vercel functions), the turn loop needs a real background job queue instead** — flagged with a `# ponytail:` comment at the call site.
- SSE stream (`GET /api/sessions/[id]/stream`) is poll-based (700ms against Postgres), not pub/sub, and has no `Last-Event-ID`/resume support — every reconnect replays full history from scratch. The live UI is written to rebuild its transcript per-connection accordingly, not append-with-dedup.
- `computeScorecard` has a distinct `no_verdict` outcome (not folded into the `rejected > concerns > validated` tie-break) for the case where every persona hits the cap without ever concluding — found by viewing a real report page for a session with zero verdicts; the tie-break was mislabeling it "REJECTED."
- No cloud deployment was pursued in v1 — neither REQ-8 nor REQ-10 requires hosting, only a working multi-user web app. Everything ran and was verified against `pnpm dev` (local Next.js) + local Postgres. Deployment topology (single Fly.io/Render vs split Vercel + Fly.io/Render) and swapping to hosted Postgres (Neon/Supabase) remain open, unforced decisions for whenever actual deployment is wanted.

**Open items (not blockers, not currently planned):**
- Exact provider/model choices for production (vs the cheap dev-tier models currently in `roles.ts`) — swappable via `roles.ts` data, no code change needed.
- Sessions killed mid-turn while `status = "running"` (not `paused_for_user`) have no resume path — only the explicit `ask_user` pause is resumable by design.
- v2 differentiators (cross-role synthesis, role-specific rubrics, follow-up sessions referencing past reports, user-initiated panelist redirect, devil's-advocate intensity, citations) are deferred per REQUIREMENTS.md — none scheduled.
- No production deployment yet — see decision above.

**Todos:** None yet.

**Blockers:** None.

## Session Continuity

**Last session:** Executed 04-01, 04-02, 04-03 — Phase 4 (Accounts, Web UI & Session Management) is complete, and with it, v1 in full. Next.js + Better Auth (email/password), full multi-tenancy, live SSE debate UI, session history dashboard, and a browser report view with markdown download — all wired directly onto the unchanged Phases 1-3 orchestrator/persistence/report logic. Verified with real browser automation (Playwright, throwaway install, not a project dependency) for the live debate flow, and real two-account curl testing for every ownership/isolation boundary (dashboard, live stream, answer, report page, report download). 5 real bugs found and fixed live this phase (see 04-01/04-02/04-03 SUMMARY.md): Turbopack's `.js`-import resolution, an ownership-check-after-claim bug that would have stranded sessions, an answer route that would have blocked on the full remaining debate instead of firing-and-forgetting, an SSE reconnect that would have duplicated transcript entries, and a scorecard tie-break that mislabeled zero-verdict sessions as "REJECTED."

**Next step:** None required — v1 is feature-complete per REQUIREMENTS.md. Natural next steps if the user wants to continue: (1) production deployment (needs the topology decision above), (2) v2 differentiators, or (3) a `/code-review` pass before either. All are unscheduled — ask the user which, if any, they want next.
