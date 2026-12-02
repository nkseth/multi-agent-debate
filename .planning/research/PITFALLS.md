# Common Pitfalls
**Analysis Date:** 2026-08-06

## Critical Pitfalls

### 1. Agents converge to bland consensus instead of real debate

Multi-agent debate systems are documented to collapse toward artificial agreement: agents conform to perceived majority opinion (sycophancy carried over from RLHF training), and measured convergence scores between opposing personas exceed 0.88 in some studies — meaning the "Investor" and "Researcher" personas end up saying the same thing in different words. A single confidently-argued adversarial agent can also swing the whole panel, lowering accuracy 10-40% while increasing false consensus 30%+. Separately, research on "stance homogenization" shows factual detail gets sanded off turn over turn as agents implicitly agree to agree.

**Warning Signs:**
- Manually reading a transcript and being unable to tell which persona said which line without the label.
- Panelists' final verdicts all land in the same narrow band (e.g., everyone says "7/10, promising but needs validation").
- Disagreement present in turn 1-2 but gone by turn 4+.
- No panelist ever pushes back on another's stated claim.

**Prevention Strategy:** Give each persona a structurally different system prompt (not just a name swap) with distinct priorities, risk tolerance, and an explicit instruction to challenge weak claims from other personas by name. Force turn-taking structure that requires each agent to explicitly state agree/disagree/partial before elaborating (typed response, not free text). Track a "diversity of opinion" signal between turns and consider stopping or flagging when it drops too fast. Do not let the debate run until agents naturally converge — cap turns and treat convergence-before-cap as a signal for the report generator to note ("panel reached quick consensus," not necessarily "panel validated the idea").

**Build phase:** Persona/prompt design + orchestration loop (walking skeleton stage, before adding polish).

---

### 2. No clear termination condition → runaway turns and cost blowup

Agentic multi-turn workloads are reported to consume 10-100x the tokens of single-turn chat, with unbounded agent-to-agent loops being the single biggest driver: full conversation history gets re-sent on every turn, so a 10-turn discussion can multiply a 2,000-token opening pitch into tens of thousands of tokens by the end, before verdicts and reports are even generated. Most agent frameworks (LangChain, CrewAI, AutoGen) expose token counts as a post-hoc metric, not a pre-execution budget — teams report discovering five-figure bills after the fact. Without an explicit "when does this end" rule, LLM-to-LLM loops can also literally never terminate (agents keep saying "any final thoughts?" back and forth).

**Warning Signs:**
- No hard cap on turns/tokens per session exists anywhere in the code — the loop's exit condition is "the LLM decides to stop."
- Cost per session isn't computed or logged; you find out from the provider's monthly invoice.
- QA notices sessions that run 20+ turns for a simple pitch.
- Context sent to each agent grows unbounded (full transcript every turn) rather than being summarized/truncated.

**Prevention Strategy:** Hard-code a max turn count and a max wall-clock/token budget per session, enforced in code (not left to model judgment), with a "moderator" step forced to produce closing verdicts once the cap is hit or a natural stopping signal fires (e.g., every persona has spoken at least once post-clarification and no new objections raised). Log and surface per-session cost in real time, and set a per-user/per-day spend ceiling before launch, not after the first surprise bill. Send agents a running summary rather than full transcript once history exceeds a threshold, and use prompt caching for the shared system/persona prompts that repeat every turn.

**Build phase:** Orchestration loop / walking skeleton — this is a load-bearing design decision, not a later optimization.

---

### 3. Human-in-the-loop pause corrupts session state or loses context

When a panelist asks the user a clarifying question mid-discussion, the system must suspend and later resume exact state (which agent asked, what turn we're on, what context led there) — this is the same problem frameworks like LangGraph solve with a checkpointer; without an equivalent, "pause" is really just "lose the run." Documented failure modes: state going stale between interrupt and resume (world/context changed while waiting on the human, and the resumed flow acts on outdated assumptions), and race conditions when a resume event and a timeout/cleanup event fire close together. If the user takes an hour, a day, or never responds, sessions can leak (never cleaned up) or silently corrupt (two processes both think they own the resume).

**Warning Signs:**
- Session/interrupt state lives only in server memory (process-local variable, in-flight request) rather than a persisted store — a server restart or scale-out event loses the paused discussion.
- No explicit session status field (e.g., `active` / `awaiting_user` / `resumed` / `expired`) — resumption logic infers state from whatever's in the DB, ad hoc.
- No timeout/expiry policy for an unanswered clarifying question — a paused session can wait forever and no one decided what "forever" means.
- Testing only the happy path (user answers immediately) and never testing "answer after server redeploy" or "answer twice."

**Prevention Strategy:** Persist full discussion state (transcript so far, whose turn, pending question, turn/cost counters) to durable storage the moment a pause is triggered — treat the pause as a checkpoint write, not an in-memory wait. Model session state as an explicit finite state machine with a status column, and make resume idempotent (resuming an already-resumed or expired session is a no-op / clear error, not undefined behavior). Set and enforce an expiry for unanswered clarifying questions (e.g., 24-48h) with a defined resume-after-expiry behavior (discussion continues with a default/"user unavailable" note, doesn't just hang). Re-validate context on resume rather than trusting it's still accurate (e.g., re-confirm cost budget/turn budget haven't already been exhausted by a stale double-resume).

**Build phase:** Persistence layer — must be designed before human-in-the-loop interruption is added, not retrofitted.

---

### 4. Multi-provider mixing breaks consistency (voice, format, latency, cost)

Routing different personas to different LLM providers (e.g., GPT for one persona, Claude for another, Gemini for a third) is reported as a genuine engineering challenge: each provider has different message formats, different tool-calling schemas, different streaming behavior, and different failure/rate-limit characteristics. Teams that don't centralize this hit two distinct problems: (a) technical — provider A's rate limit trips mid-discussion with no fallback, breaking the whole session; (b) product — persona voice consistency degrades because raw prompting technique that works well on one model reads oddly on another, so "the Investor" sounds like a different character depending on which provider is under the hood that day, undermining the illusion of a coherent panel.

**Warning Signs:**
- Provider-specific request/response shapes leak into orchestration logic (lots of `if provider == "openai"` branching scattered through the codebase instead of one adapter boundary).
- No fallback/retry path when a provider errors or rate-limits mid-session — the whole discussion just fails.
- No latency budget per persona turn — one slow provider silently makes every session feel sluggish, and users can't tell if it's stuck or thinking.
- QA/users notice a persona's "personality" shifts between sessions for reasons unrelated to the pitch content.

**Prevention Strategy:** Build one internal adapter interface (single method signature: persona + conversation history in, structured turn out) and put all provider-specific translation behind it — never let provider quirks leak into the debate orchestration logic. Normalize streaming and tool-calling behind that same interface so the rest of the app never branches on provider. Define a fallback provider (or graceful degradation, e.g., "persona sits this turn out" with a visible note) for rate-limit/outage cases so one provider's bad day doesn't kill every in-flight session. Anchor each persona's voice with a strong, provider-agnostic persona spec (tone, vocabulary, stance) tested across providers, not tuned against just one model's quirks — otherwise the persona reads as "GPT being an investor" vs "Claude being an investor" instead of a consistent character.

**Build phase:** Multi-provider integration layer — build the adapter boundary before wiring a second provider in, not after.

---

### 5. Reports/scorecards read as generic and disconnected from the actual debate

A report generated by summarizing an open debate is prone to the same hedging and genericness that plagues LLM-as-judge and LLM-summarization systems generally: verdicts that could apply to almost any pitch ("promising idea, needs more validation, consider your target market"), and scorecards whose per-category scores don't visibly trace back to anything a specific persona actually said in the transcript. This is worse here than in single-shot summarization because the input is a long, meandering multi-turn debate with digressions, clarifying-question interruptions, and possibly contradicting statements from the same persona at different times — easy for a summarizer to flatten into mush.

**Warning Signs:**
- Verdicts/scorecard could be regenerated with the pitch topic swapped out and still sound plausible (no specific reference to what was actually pitched or debated).
- No traceability from a scorecard line item back to a specific transcript turn/quote.
- Every session's report has roughly the same structure and tone regardless of how contentious or one-sided the actual debate was.
- Users say "the report doesn't reflect what they actually argued about."

**Prevention Strategy:** Generate the report from structured extraction, not free-form summarization: require each persona to emit a structured closing verdict (score + concrete claims + cited turn references) as part of the debate itself, rather than asking a separate summarizer model to reconstruct verdicts after the fact from raw transcript. Force the report generator to quote or cite specific transcript turns for each scorecard line, so genericness is structurally harder (a claim with no supporting quote is a bug, not a style choice). Make "next steps" concrete by constraining the output format (e.g., must reference a specific objection raised in the debate) rather than open-ended free text. Spot-check by reading raw transcripts against generated reports during QA — this failure mode is easy to miss reading only the polished report.

**Build phase:** Report generation stage (after the debate/persistence layers exist, but design the "structured verdict" requirement into the persona turn schema early — retrofitting citations onto free-text transcripts later is much harder).

---

## Additional Notes (Secondary but Worth Tracking)

- **Streaming UX:** SSE is the pragmatic default for streaming a live multi-agent conversation to a browser — works through standard HTTP infra, browser `EventSource` auto-reconnects, and covers the "server streams, client displays" pattern this app needs. Reach for WebSockets only if the user needs to interrupt/steer mid-stream with low latency (which this app does, for clarifying-question pauses) — plan for a bidirectional channel or a hybrid (SSE for output + a separate POST/WS for the user's answer) rather than bolting interruption onto pure SSE late. Time-to-first-token, not total generation time, is what determines whether the UI feels responsive — stream each persona's turn token-by-token rather than waiting for a full turn to complete before displaying it.
- **Cost control is a first-class feature, not an ops afterthought:** given the core loop is "many LLM calls per session," build per-session and per-user cost tracking and caps before launch, not as a reaction to a bill. Cap panel size, turn count, and clarifying-question rounds explicitly.
