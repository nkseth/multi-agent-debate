# Features Analysis
**Analysis Date:** 2026-08-06

## Table Stakes

These are baseline expectations set by the multi-agent debate / AI-advisor / pitch-practice category. Missing any of these makes the product feel broken or incomplete relative to what users already encounter elsewhere.

- **Panel assembly from a role library.** Pick which expert personas join (Dev, Marketing, Research, Investor, Designer, etc.). Every comparable product (agent chat rooms, "expert panel" configs, MindMesh AI's 7 agents) starts with the user picking/configuring seats. Fixed role library (not freeform) is fine and actually reduces scope — see Anti-features.
- **Multi-turn simulated discussion, not single-shot answers.** Users expect the panel to actually respond to each other in rounds (propose → challenge → synthesize), not just return N independent opinions concatenated together. This is the entire premise of the "debate" pattern seen in MindMesh AI, Council AI, agent-chat-room implementations.
- **Mid-discussion clarifying questions to the user, with the answer folded back in.** This is explicitly called out as the differentiator in pitch-practice tools like Skillflo ("interrupts, catches contradictions, asks follow-up questions") and is core to how a real advisory session works. Without it, the panel is just guessing at ambiguous info — a known complaint about validator tools ("hollow validation," generic answers because the tool never asked a follow-up).
- **Session save/resume.** Users don't finish a panel discussion in one sitting. Persisting session state (which round it's in, pending clarifying questions, partial transcript) per-user is non-negotiable for anything more than a toy demo.
- **Per-role verdicts + a consolidated report at the end.** ValidatorAI's whole value prop is a "Startup Score" + structured output (value prop, gaps, next steps). Users expect the panel's chatter to distill into a scannable, structured artifact, not just a long transcript they have to re-read.
- **Raw transcript access.** Even with a summary/scorecard, users want to see (and scroll) the actual back-and-forth for a specific role's reasoning — trust in AI-generated verdicts is low unless the "showing your work" is visible (this is echoed in the multi-agent debate literature: "review the knowledge sources used").
- **Ability to add/remove panelists per session.** Not every idea needs an Investor or a Designer. Users expect to tailor the panel to the pitch, matching how "expert panel" configs let you choose domain-specific personas per topic.
- **Exportable/shareable report.** Basic PDF/markdown export or copy-out of the scorecard + next steps. Every idea-validation competitor (ValidatorAI, IdeaProof, etc.) treats the output artifact as the product, not the chat itself — users came for something they can act on or forward, not for a chat log.
- **Session history list per user.** Multi-user + persisted sessions implies a dashboard of past sessions/reports. Table stakes the moment you have >1 session.
- **Honest/critical feedback, not uniform positivity.** Explicitly flagged as a market gap: competitor analyses note validator tools tend toward "the same enthusiasm and hollow validation for competing ideas." A panel that only cheerleads defeats the core value prop (surfacing real risk across angles). This isn't a UI feature so much as a prompting/product requirement, but it needs to be designed for from day one (e.g., each role prompted to find at least one real risk).

## Differentiators

Features that would set this apart from the validator tools and generic multi-agent debate demos found in research — worth strongly considering for v1 or fast-follow, but not blocking launch.

- **Cross-role synthesis / consolidated scorecard that reconciles disagreement.** Most competitors (Council AI, MindMesh, generic debate frameworks) show N opinions side-by-side or a naive average. The stated core value here — "reconcile disagreement across angles automatically" — is a real differentiator if done well: e.g., a report section that explicitly says "Dev and Investor disagree on timeline; here's the tension" rather than just listing scores.
- **Follow-up sessions that reference a past report.** "I addressed your pricing concern, re-pitch this v2 to the same panel" — none of the researched products do longitudinal tracking across sessions. This turns the tool from one-shot validation into an ongoing advisor relationship, which is a meaningfully different value prop than ValidatorAI/IdeaProof's single-pass scoring.
- **Live "pause and ask a specific panelist" (user-initiated, not just panelist-initiated).** Research tools let the AI interrupt the user (Skillflo) or let panelists ask the user questions (your stated core loop). The inverse — user can jump in mid-debate and redirect a specific panelist ("Designer, what do you think about X specifically") — is a natural, well-liked-in-category extension not commonly shipped.
- **Configurable devil's-advocate intensity per panelist or per session.** The devil's-advocate agent pattern is well-established as a standalone tool (multiple GitHub projects, "gentle/balanced/ruthless" intensity dials) but isn't integrated into expert-panel products. Grafting a tunable adversarial dial onto specific roles (e.g., make Investor default-skeptical) is a differentiator that directly counters the "hollow validation" complaint above.
- **Role-specific structured verdict schemas.** Instead of every role writing prose, give each a role-appropriate rubric (Investor: market size / moat / timing scores; Dev: feasibility / complexity / stack risk; Designer: usability / differentiation). This is cheap to add on top of table-stakes verdicts and makes the scorecard genuinely comparable across sessions.
- **Citing sources / grounding claims (RAG).** Some multi-agent debate research explicitly notes agents "grounded by RAG" and "knowledge sources used" as a trust signal. Full web-grounded research per panelist is expensive (see Complexity below) but even lightweight citation of user-provided docs (their own pitch deck, README) is a differentiator over pure-LLM-opinion competitors.
- **Named, fixed personas with a consistent "voice"/bio.** Slight differentiator over generic "Agent 1 / Agent 2" debate demos — a fixed role library with a bio (e.g., "Senior Software Developer, 15 years, ex-FAANG") gives verdicts more perceived credibility and is nearly free since the library is fixed anyway.

## Anti-features

Deliberately excluded from v1. Each maps to real scope creep risk given the stated core value (single session surfaces every angle, so user doesn't have to consult each expert separately).

- **Custom/freeform persona creation.** Letting users write their own expert personas turns this into a general agent-builder product and explodes prompt-QA surface area (every custom persona needs its own quality bar). The fixed role library is explicitly the design — keep it fixed for v1; freeform personas are a different product.
- **Real-time voice.** Voice pitch practice (like ValidatorAI's "Val") is a substantial engineering investment (streaming STT/TTS, turn-taking latency) for a product whose core loop is inherently text/multi-party (5+ panelists talking over each other doesn't work well as voice). Text-first also makes transcripts/reports trivial; voice would require transcription anyway.
- **Public sharing / social feed of sessions or reports.** No comparable product in this category ships public sharing as a core feature (these are personal/business-sensitive pitches — the opposite of shareable-by-default). Adding a social layer invites moderation, privacy, and discoverability problems unrelated to the core value.
- **Live multiplayer (multiple humans pitching to the same panel session together).** Interesting but orthogonal — it's a collaboration feature, not a "surface every angle" feature, and multiplies state-sync/turn-taking complexity (whose clarifying answer counts, concurrent edits) for a use case not in the stated core value.
- **General-purpose chat with the panel outside the structured session flow.** Don't let panelists become an open-ended chatbot ("ask the panel anything, anytime") — that's a different product (a chatbot) and undermines the structured verdict/report flow that makes this valuable versus just using ChatGPT.
- **Panelist-vs-panelist unstructured free debate with no user control.** Full autonomous multi-round debate (agents keep going for arbitrary rounds, converge/diverge on their own, as in "Council AI" 30-LLM debates) risks runaway cost and rambling transcripts. Bound rounds and give the user checkpoints instead — unstructured is a cost and quality risk, not a differentiator here.
- **Automated web research / live market-data pulls per panelist (full RAG pipeline).** Full grounding (live competitor lookups, market-size APIs) is expensive to build and maintain, and is what dedicated validator tools (ValidatorAI, IdeaProof) specialize in. Light citation of user-supplied docs is a v2 differentiator (above); full autonomous web research is a different, expensive product.
- **Multiple simultaneous panels / branching what-if sessions in parallel.** Running several forked debates from one pitch (e.g., "what if we cut the Investor and add a second Designer, run both, diff them") is a nice-to-have power feature that adds real session-model complexity (branch/fork semantics, diffing reports) disproportionate to v1 value.

## Feature Complexity

Rough build-cost ranking and dependency notes, to sequence v1 work.

**Cheap (build first, few dependencies):**
- Fixed role library with static bios/system prompts — just data + prompt templates, no new architecture.
- Session CRUD (create/list/resume/delete) — standard per-user persistence, depends only on auth + a sessions table.
- Add/remove panelist before a session starts — UI + prompt selection, no new backend beyond the sessions schema.
- Raw transcript view — just rendering stored messages, depends on the discussion engine writing structured turn records.
- Markdown/PDF export of the report — templating over already-computed report data; depends on the report-generation step existing first.

**Medium (real design work, but bounded):**
- Multi-turn panelist discussion engine (turn-taking, round limits, who-speaks-next logic) — the core engine. Everything else (clarifying questions, verdicts, transcript) depends on this existing and producing structured, storable turns.
- Mid-discussion clarifying-question flow (panelist pauses → user prompted → answer resumes discussion) — depends on the discussion engine supporting an explicit "pause" state that can be persisted and resumed later (user might not answer immediately), which also gives you session resume "for free" once built generally.
- Consolidated scorecard / per-role verdict extraction — a structured-output pass over the finished transcript per role. Depends on the discussion engine's turns being clean enough to summarize; cheap once role-specific rubrics (a differentiator) are defined, more expensive if you want cross-role synthesis (see below).
- Devil's-advocate intensity toggle — mostly a prompt-parameter change per role, but needs a UI control and interacts with the discussion engine's turn-taking (an aggressive devil's-advocate role changes pacing).

**Expensive (defer or scope carefully):**
- Cross-role synthesis that reconciles disagreement (a differentiator) — requires an extra LLM pass reasoning *about* multiple verdicts simultaneously, harder to get reliably useful than independent per-role summaries; needs its own prompt-quality iteration separate from the per-role verdicts.
- Follow-up sessions referencing a past report (a differentiator) — needs a session-linking data model (session B has a pointer to session A's report + which points got addressed) and prompt context that pulls prior report data into the new discussion without blowing context budget. Depends on the report/scorecard format being stable first, since it becomes an input, not just an output.
- Grounded citations / RAG (a differentiator, deferred anti-feature for full version) — needs retrieval infrastructure (embeddings, vector store or search API) and per-panelist tool-use, a meaningfully larger system than pure-LLM-opinion generation. Only worth it after the core loop is validated.
- Live voice interruption (anti-feature) — excluded, but noted here because it's the most expensive item researched (streaming STT/TTS + turn-taking latency across 5+ simulated speakers) and should stay excluded unless the product pivots to a voice-first pitch-practice tool.

**Dependency chain summary:** role library → session model → discussion engine (turn-taking) → {clarifying-question pause/resume, transcript view} → per-role verdict extraction → consolidated scorecard → export. Differentiators (cross-role synthesis, follow-up sessions, citations) all sit downstream of a stable report/scorecard format — don't start them until that format stops changing.
