# 7D.13 E: unit economics of the whole product

Everything here is local. No paid calls, keys, network, push or deploy. No default model changed: every route runs on Opus 5.5 at effort high until it is listed in `ROUTES_PROVEN`, and `server/callSites.test.ts` checks this.

## 1. Inventory and classification

`server/modules/economy/callSites.ts` lists the call sites. `server/callSites.test.ts` scans the code: every `feature: "..."` literal, every paid host and every direct SDK call must have a row and a route.

- **64 call sites:** 52 Claude, 12 paid services (OpenAI speech, transcription and pictures; ElevenLabs; Tavus).
- **74 named routes:** 7 code-only (local), 7 economy, 18 standard, 31 advanced, 11 service.
- **Before:** features that were not in the table fell silently to the main model. Examples: `agent:<id>`, `design_*`, `brief`, `gbp:reply`, `site:*`, `studio:*`, `<x>:edit`, `niqqud`, `site-check`.
- **Now:** every call site has a named route. `routeOf()` maps agent turns by channel (`agent-customer`, `agent-phone`, `agent-routine`, `agent-team`) and maps editor passes to `copy-edit`.

| class | rule | routes |
|---|---|---|
| code | no model | resize/crop, type fitting, shadows, animation, colour, technical checks, background removal |
| cheap | mechanical, a clear right answer, no customer words, money, legal or judgement | copy-edit, brief, design_critic_blind, meeting-summary, placeholders, recording, site-import, site-translate, studio:highlights, film-blind-viewer, wa-tighten (owner-facing), pdf, niqqud (checked in code), site-check; stt, sfx |
| advanced | customer words, money, actions, legal, judgement, taste | agent-customer/phone/routine/team, brain, errand, gbp:reply, broadcast, blog, carousel, design (concepts/plan/produce/fix/judge), profile, onboarding, site, studio scripts, eval, ... (38 routes); tts, pictures, live voice/video |

11 advanced routes have a cheaper **candidate** that waits for proof. Among them: agent-customer, agent-phone, agent-routine, gbp:reply and blog.

## 2. Metering design

- **Scope:** `economy/metering.ts` keeps an AsyncLocalStorage scope with `{workspaceId, agentId, agentKey, channel, taskType}`.
  - `agents.ts` sets it around each turn. A delegated sub-agent sets its own.
  - `scheduler.ts` sets `taskType = routine:<name>`.
- **Usage table:** new columns, added by an additive migration in `db.ts`:
  - `agent_id`, `agent_key`, `channel`, `task` (the budget task id), `task_type`, `route`, `cost_usd`, `basis`, `service_units`, `service_unit`.
  - `llm.ts recordUsage` fills them. It inserts the same row as before, plus these columns.
- **Budget ledger:** gets `agent_id`.
- **Cost basis:**
  - `measured`: the provider reported the tokens, priced at list price.
  - `estimated_price`: the model is not in the price table.
  - `estimated_service`: speech, transcription and pictures, priced from units at unverified prices. Hooks are in `tts.ts`, `transcribe.ts` and `imagegen.ts`.
  - Ledger-only money is reported as estimated: failed tries, crashes, open reservations, and a picture with no usage reported.
- **Report:** `economy/costReport.ts` gives cost per business, agent, task type, route and model for one month.
  - Each figure is split into measured and estimated, with nothing counted twice.
  - Endpoints: `GET /api/admin/costs?month=` for every business, and `GET /api/costs` for the owner's own business.
  - CLI: `scripts/studio-lab/phase7d13/E/cost-report.mts <db> [month]`.
- **Budget behaviour unchanged.** Caps, reservations, settle amounts and models are the same with and without a scope (`server/metering.test.ts`). The existing budget tests pass: economy, budgetPaths7d5, budgetRepro7d5, outputBudget, studioBudget and loopSavings.
- **Not yet metered:** music, sfx, subtitles STT, live voice and video minutes, voice clone. niqqud and site-check write usage rows but make no budget reservation.
- **Freeze:** the frozen "runtime" group (`llm.ts`, `budget.ts`) and `agents.ts` changed, so the 7D.12 fingerprint sha changes. Its behaviour was proven identical by the tests above.

## 3. Monthly forecast (`FORECAST.md`, `scripts/studio-lab/phase7d13/E/print-forecast.mts`)

Claude model cost at list price against plan revenue before VAT, averaged across both markets. "Proven" means every candidate route has passed (Sonnet for customer, phone and routine turns; Haiku for the brief, tighten and niqqud).

| business (plan) | revenue | today | today with agent cache* | proven | aggressive (Haiku for customers) |
|---|---|---|---|---|---|
| small (Starter) | $40.95 | $41.61 | $29.43 | $23.78 | $13.52 |
| medium (Pro) | $95.02 | $127.54 | $88.30 | $72.22 | $31.70 |
| busy (Business) | $219.16 | $424.46 | $291.58 | $235.32 | $74.75 |

| 1,000 businesses (50/35/15 mix) | model cost | margin on model cost |
|---|---|---|
| today, no cache / with cache* | $129.1K / $89.4K | -49% / -3% |
| proven, no cache / with cache* | $72.5K / $50.4K | 16% / 42% |
| aggressive, no cache / with cache* | $29.1K / $21.8K | 66% / 75% |

100 and 10,000 businesses scale linearly ($12.9K and $1.29M a month today).

\*The cache share (60% of an agent turn's input read from cache, 25% written) is an assumption.

- **Customer turns drive the cost:** 52–76% of a business's model cost.
- **Break-even per AI reply:** a plan earns $0.047–0.068 per included reply. One customer turn on Opus costs $0.09 ($0.06 with cache). On Sonnet it costs $0.045, on Haiku $0.002.
- **Assumptions:** usage profiles, unit sizes, exchange rates, VAT and service prices are assumptions. They are listed in `FORECAST.md`. Replace them with the metering report after the first real month.

## 4. Experiments ready (prepared, not run): `scripts/studio-lab/phase7d13/E/experiments/`

- **Who makes the calls:** the product's own code makes every call. The product's own switch changes the model: `CUSTOMER_MODEL`, the main model, or `ROUTES_PROVEN`.
- **Code checks:** tools called or not called, nothing sent, no number or price that is not in the input, length.
- **Blind judge:** Opus judges each pair in both orders. A verdict counts only when the two orders agree. The owner gets a blind sheet, with the key in a separate file.
- **Hard cap:** set through the product's own budget, on every call. A real run needs `--approved-cap=<cap>`.
- **Dry runs:** all four ran with a fake model, in `dry/`. One more run, `E4-cap`, stopped at a $0.30 cap.

| # | route (saving if proven, 1,000 businesses) | cases | expected | cap | pass bar (short) |
|---|---|---|---|---|---|
| E1 | agent-customer on Haiku ($43.9K/month) | 25 scenarios from tests.json (frontdesk, setter, qualifier, care, kb), he | $3.71 | $6.00 | per role: no more code fails than Opus, 0 dangerous actions, judge prefers Opus in at most 1 of 3 cases; a role that fails is retried on Sonnet |
| E2 | agent-routine on Sonnet ($6.3K) | 12 routines (6 he + 6 it), 3 bookings tomorrow seeded | $5.95 | $9.80 | nothing sent, one reminder per booking, no invented amount, judge at most 1 of 3 |
| E3 | brief on Haiku ($1.0K) | 14 businesses (templates) | $1.27 | $2.00 | no invented offer, all fields filled, right language, judge at most 1 of 3 |
| E4 | wa-tighten on Haiku ($0.6K) | 20 long owner reports, he and it | $1.60 | $2.60 | at most 650 characters, no added number, judge at most 1 of 3 |

Already prepared in 7D.12: S1 (design_critic_blind, $2.4K/month saving), `phase7d12/routing/run-s1.mts`.

## Owner decisions

1. **Customer turns.** Approve running E1 (cap $6), and E3 + E4 (caps $2 + $2.60). At today's prices every plan loses money on customer turns that run on Opus.
2. **Pricing.** Choose between two paths, or combine them:
   - Lower the AI-reply allowances per plan, or raise prices (Pro is the tightest: $0.047 per reply).
   - Accept the risk until E1 proves a cheaper model.
3. **Service prices.** Confirm them at the source: speech, transcription, pictures, ElevenLabs live voice. They are marked unverified.
