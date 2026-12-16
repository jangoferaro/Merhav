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
| Lead | Done: password reset, team invites, workspace switcher, deploy files, merged i18n. Next: real API run (blocked on key), deploy (blocked on user OK), then WhatsApp sending, follow-ups, bookings, reviews | in progress |
| Italy | A, B, C done (privacy/consent for forms + widget, phone normalisation, consents table); D Italian templates merged; E Italian landing merged. Next: template picker UI (both markets) | in progress |

## Decisions (source of truth: read this before starting work)
- Templates: types and registry in `shared/templates/{types,index}.ts` (lead owns them). One file per template.
  Placeholders: `[name]` in text, bare `name` in `placeholders`, none in greetings. Routines use `every_minutes`.
  Install endpoint and routine behaviour (installed paused) belong to the lead.
- Stage C (privacy/consent) is approved with the lead's adjustments: phones normalised on write and never rejected,
  Italian leading 0 kept; privacy fields owner-only; notice marked as a template to review, Anthropic as processor;
  consents store ip hash (salted), user agent, withdrawn_at.
- The template picker (Dashboard card, both markets) belongs to the Italy session.
- Israel and Italy are two separate products: separate sites, domains, servers, databases and audiences. One codebase; `MARKET` (he default, it) picks the product. No language picker, ever. Code must not assume a server serves both.
- After the lead merges your branch, reset to the integration branch before new work:
  `git fetch && git reset --hard origin/claude/stoic-babbage-5od09h`.

## Proposals
(Write proposed core changes here: what, why, which files.)

### Italy: i18n (approved by lead, implemented on `claude/italy-market`)
- `workspaces.locale` (`he` | `it`, default `he`) + idempotent `migrate()` / `addColumnIfMissing()` in `server/db.ts`.
- Register and `PATCH /workspace` accept optional `locale` (z.enum); `/me` and the admin list return it.
- One place per market: `shared/locale.ts` (language, dir, Intl tag, currency, phone prefix, market hosts,
  `answerLanguageRule()`), `shared/brand.ts` `brandFor(locale)` (Italy = AIGENTI.it), dictionaries in
  `shared/i18n/{he,it}.ts` (TypeScript forces every locale to have every key).
- The 4 prompts (agents, brain, app builder, team builder) use the workspace locale as the default answer
  language and the market brand name.
- Public app / widget JSON carry `locale`; the widget, WhatsApp fallback and public-form errors that customers
  see follow the workspace language (`server/locale.ts` `wsText()`).

### Italy: single-market deployments (user decision, 6 Dec)
AIGENTI.it runs as its own deployment from this same codebase: `MARKET=it` env (server/env.ts). Additive: register and
PATCH /workspace force the market locale, `/me` returns `market`, index.html is served with lang/dir/title/data-market
of the market (shared/marketHtml.ts, used by server/vite.ts in dev and prod), the client hides language pickers.
Empty MARKET = today's behaviour. This makes the remaining Hebrew server strings visible to Italian owners.

### Italy: server strings (done, approved by lead)
Route errors go through `tr(req, key)` (server/locale.ts: workspace locale, else MARKET, else Accept-Language, else he);
thrown `UserError(key, vars, status)` (server/errors.ts) is translated once in routes/util.ts `h()`; zod messages
may be keys (e.g. `"err.passwordShort"`). `friendlyError(err, locale)`. Activity log, record authors and routine titles
are written in the workspace language with `wsText()`. Tool catalog labels are English (prompt-facing); the UI shows
them from `tool.*` keys. Response shapes unchanged. New server text: add a key in he.ts (next to its group) + it.ts.
