# REQUIREMENTS.md

## v1 Requirements

Scope: table stakes only, per user decision — ship the core loop, add differentiators after it's validated.

### Panel & Personas

- **REQ-1**: User can assemble a panel by picking personas from a fixed role library (e.g. Senior Software Developer, PR/Marketing, Researcher, Investor, Designer). No freeform/custom persona creation in v1.
- **REQ-2**: User can add/remove panelists for a session before it starts (not every idea needs every role).
- **REQ-3**: Each persona's LLM calls are routed through **OpenRouter** — one integration, any underlying model per persona (replaces the direct-per-provider-SDK approach from STACK.md; OpenRouter still satisfies "different personas can use different models").

### Discussion Engine

- **REQ-4**: Panelists discuss the pitch with each other in a genuine multi-turn, turn-taking conversation (propose → challenge → synthesize) — not N independent opinions concatenated together.
- **REQ-5**: A panelist can pause the discussion mid-session to ask the user a clarifying question; the user's answer is folded back into the discussion and it resumes from that point.
- **REQ-6**: Panel personas are designed/prompted to give honest, critical feedback — each role must surface at least one real risk or concern, not uniform positivity. (Product/prompting requirement, not just a UI feature.)
- **REQ-7**: Discussion has a hard turn/round cap enforced in code (not left to model judgment) — prevents runaway cost and never-ending debate.

### Session Management

- **REQ-8**: Multi-user accounts (auth) — sessions and reports are scoped per user.
- **REQ-9**: Sessions can be saved and resumed — including resuming after a mid-discussion clarifying question that wasn't answered immediately.
- **REQ-10**: User has a session history list/dashboard of past sessions and reports.

### Report & Output

- **REQ-11**: At the end of a session, the system generates: per-role verdicts (validated / concerns / rejected, with reasoning), a consolidated go/no-go scorecard, actionable next steps, and the raw discussion transcript.
- **REQ-12**: The report is exportable (markdown/PDF at minimum).

## v2 Requirements (Deferred)

Downstream of a stable v1 report format — not started until REQ-11/REQ-12 stop changing.

- Cross-role synthesis that explicitly reconciles disagreement between roles in the report (rather than listing verdicts side by side).
- Role-specific structured verdict rubrics (e.g. Investor: market size/moat/timing; Dev: feasibility/complexity/stack risk).
- Follow-up sessions that reference a past report ("I addressed your pricing concern, re-pitch v2 to the same panel").
- User-initiated mid-debate redirect ("Designer, what do you think about X specifically") — inverse of REQ-5.
- Configurable devil's-advocate intensity per panelist or session.
- Light citation of user-supplied docs (pitch deck, README) in panelist reasoning.

## Out of Scope

Explicitly excluded, mapped to real scope-creep risk against the core value (one session surfaces every angle at once):

- **Freeform/custom persona creation** — turns this into a general agent-builder product; fixed role library is the design.
- **Real-time voice** — substantial engineering investment (streaming STT/TTS, turn-taking latency) for a core loop that's inherently multi-party text; voice would need transcription anyway.
- **Public sharing / social feed of sessions or reports** — pitches are personal/business-sensitive; no comparable product in this category ships this.
- **Live multiplayer** (multiple humans pitching to the same session) — collaboration feature, not a "surface every angle" feature; multiplies turn-taking/state-sync complexity.
- **General-purpose open-ended chat with the panel** — undermines the structured verdict/report flow that differentiates this from just using a chatbot.
- **Fully autonomous, unbounded panelist debate** — runaway cost and rambling transcripts; REQ-7's hard cap exists specifically to prevent this.
- **Full web-research/RAG grounding per panelist** (live competitor lookups, market-data APIs) — expensive dedicated-validator-tool territory; a different, expensive product.
- **Multiple simultaneous/branching "what-if" panels** — adds branch/fork/diff semantics disproportionate to v1 value.

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| REQ-1 | Phase 1 | Done |
| REQ-2 | Phase 1 | Done |
| REQ-3 | Phase 1 | Done |
| REQ-4 | Phase 1 | Done |
| REQ-6 | Phase 1 | Done |
| REQ-7 | Phase 1 | Done |
| REQ-5 | Phase 2 | Done |
| REQ-9 | Phase 2 | Done |
| REQ-11 | Phase 3 | Done |
| REQ-12 | Phase 3 | Done |
| REQ-8 | Phase 4 | Done |
| REQ-10 | Phase 4 | Done |

## Core Value Validation

Core value (from PROJECT.md): *one session surfaces every angle at once, so the user doesn't have to separately consult each expert and reconcile opinions manually.*

- REQ-1/REQ-2 (assemble the right panel) + REQ-4 (real multi-turn debate, not isolated opinions) + REQ-11 (single consolidated report) together are what make this true. All three are v1. Cross-role synthesis (v2) would strengthen this further but isn't required for the core value to hold — a session with distinct per-role verdicts already saves the user from running N separate conversations.
