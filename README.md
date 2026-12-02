# Multi-agent debate panel

Pitch an idea to a panel of AI experts (Senior Developer, PR/Marketing, Researcher, Investor, Designer). They **argue with each other** rather than giving independent reviews, stop to ask you clarifying questions when a fact is missing, and finish with per-role verdicts, a go/no-go scorecard and next steps.

## How it works

- **Personas on different models.** Each role has its own system prompt and its own OpenRouter model (Claude, GPT and others), so the panel isn't one model talking to itself. `src/personas/roles.ts`
- **Stance protocol.** Every turn must agree or disagree with a named panelist's specific claim and raise at least one concrete risk. This stops the panel from simply agreeing with each other.
- **Typed turns.** Each turn is a schema-validated object whose `action` is one of `continue`, `ask_user` or `final_verdict`. The orchestrator routes on that action. `src/orchestrator/turn-schema.ts`, `routing.ts`
- **Human in the loop.** `ask_user` pauses the session and the answer is fed back into the discussion. Sessions are persisted, so they can be resumed later (`resume.test.ts`).
- **Episode memory.** Long debates are summarised into episodes, which keeps the prompt context bounded. `src/orchestrator/episode-memory.ts`
- **Optional web grounding.** Personas can use live web search instead of relying on their training data.
- **Report.** Verdicts are combined into a scorecard, next steps and an exportable report. `src/orchestrator/report.ts`

## Stack

Next.js · TypeScript · Vercel AI SDK · OpenRouter · Drizzle + Postgres · Better Auth

## Run

```bash
cp .env.example .env          # OPENROUTER_API_KEY, DATABASE_URL, auth secret
pnpm install
pnpm debate                   # run a debate from the CLI
pnpm debate:resume            # resume a paused session
pnpm report                   # print the final report
pnpm dev                      # web UI
```

Product spec and roadmap: `.planning/`.
