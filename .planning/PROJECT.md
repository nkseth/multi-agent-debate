# PROJECT.md

## What This Is

A web app where a user assembles a panel of AI expert personas (Senior Software Developer, PR/Marketing, Researcher, Investor, Designer, etc., picked from a fixed role library) and pitches a project idea to them, Shark-Tank style. The panel doesn't just each give a one-shot opinion — they discuss the idea with each other, and mid-discussion they pause to ask the user clarifying questions when they need sharper detail before continuing. The session ends with a validated summary report the user can take directly into building the project.

## Core Value

**One session surfaces every angle at once** — technical feasibility, marketing, market research, design, etc. — so the user doesn't have to separately go consult each kind of expert one by one and then reconcile their opinions manually. This is the thing that must be true for the product to have done its job: after one session, the user has a multi-angle-validated view of their idea without having run five separate conversations to get it.

## How It Works

1. User picks panel members from a fixed role library (e.g. Senior Software Developer, PR/Marketing, Researcher, Investor, Designer).
2. User pitches their idea in free text.
3. Panelists discuss the idea with each other in a simulated multi-turn conversation (not independent parallel reviews — they respond to each other, agree, disagree, build on points).
4. When a panelist needs more clarity to continue, they pause the discussion and ask the user directly; the user's answer feeds back into the ongoing discussion.
5. At the end, the system generates a final report containing:
   - Per-role verdicts (validated / concerns / rejected, with reasoning)
   - A consolidated go/no-go style scorecard
   - Actionable next steps (concrete build/marketing/research tasks derived from the discussion)
   - The raw discussion transcript

## Users

Multi-user from v1 — needs accounts and per-user data isolation.

## Key Technical Notes

- Panelist personas are powered by multiple LLM providers (not a single model) — different providers per role is in scope, not deferred.
- Sessions and panel discussions are persisted so users can save and revisit past sessions/reports over time (not single-use/ephemeral).

## Explicitly Out of Scope for v1 (unless requirements say otherwise)

- Freeform/custom user-authored roles — panel is chosen from a fixed role library only.
