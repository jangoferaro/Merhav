# Coordination between sessions

One codebase, several markets. Do **not** fork the product per country: a market is a locale +
market config on top of the shared platform.

## Roles
- **Lead session (Israel / core)**: owns the architecture and the core: `server/` (db, llm, auth,
  modules, routes), `shared/appSpec.ts`, deployment. Reviews and merges market branches.
  Branch: `claude/stoic-babbage-5od09h` (the integration branch).
- **Italy session**: owns the Italian market: i18n infrastructure + Italian locale, Italian
  landing/marketing pages, Italian market config (legal, payments, channels, vertical templates).
  Branch: `claude/italy-market`.

## Rules
1. Start your branch from the integration branch. Before every push, `git fetch` and merge the
   integration branch into yours. Resolve conflicts in favour of core behaviour, keep your text.
2. Small, focused commits. Never force-push the integration branch. Never push to another
   session's branch.
3. Core changes (DB schema, `llm.ts`, auth, route shapes, `shared/appSpec.ts`): **propose first**
   (message the lead, or write it under "Proposals" below), don't just do them. Additive
   changes behind a market flag are fine.
4. All user-facing text goes through i18n keys once the i18n layer lands. No new hard-coded
   Hebrew or Italian strings in components.
5. AI prompts stay in English inside the code; tell the model which language to answer in from
   the workspace locale.
6. `npm run typecheck` and `npm test` must pass before every push. Add tests for new logic.
7. Nothing that sends real messages, charges money or touches a real customer's data without
   the user's explicit OK.

## Status board
Each session updates its own line when it starts or finishes a piece of work.

| Session | Working on | Status |
|---|---|---|
| Lead | Phase 0: real API run, deploy, password reset, team invites; then WhatsApp sending, follow-ups, bookings, reviews | in progress |
| Italy | i18n layer + Italian locale + market research | not started |

## Proposals
(Write proposed core changes here: what, why, which files.)
