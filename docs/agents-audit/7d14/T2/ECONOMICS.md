# 7D.14 T2: unit economics, the $424 explained and rebuilt

No paid call, no key, no network. Everything here comes from the code, from earlier paid runs that are already in the repo, and from a local measurement with a fake model (`scripts/studio-lab/phase7d14/T2/measure-requests.mts`).

- Machine-readable: `docs/agents-audit/7d14/T2/breakdown.json`. Every constant in it has `tag` and `source` fields.
- Produced by: `scripts/studio-lab/phase7d14/T2/economics.ts` and `build-breakdown.mts`.
- Checked by: `server/economics7d14T2.test.ts`. 6 tests pass. They check that the parts add up to the totals, that E's $424.46 is reproduced exactly, that E1's cap is derived the same way `defs.ts` derives it, and that the JSON matches the code.

**Tags used for every number:**

- **measured**: read from a run, or from the code itself. This covers request sizes measured locally from the product's own request assembly, plan prices and allowances, list prices, the 7D.3 designer ledgers and the 7D.5 tokens-per-character calibration.
- **calculated**: arithmetic on measured numbers only.
- **estimated**: at least one assumption is involved.

## 1. The answer in short

1. **How E reached $424.46** (`docs/agents-audit/7d13/E/FORECAST.md`, `forecast.ts`): it multiplied E's assumed monthly volumes for a "busy" Business business by E's unit sizes and by the Opus 5.5 list price ($4 per million input tokens, $20 per million output tokens). It assumed **no prompt cache at all**.
   - **$324.00 (76%) comes from one line:** 3,600 customer replies × (15,000 input + 1,500 output tokens) = **$0.090 a reply**.
   - **Revenue of $219.16:** E averaged the two markets: Israel ₪949 incl. VAT = $223.40, and Italy €199 = $214.92.
2. **What holds up:**
   - **List prices.** `prices.ts` matches Anthropic's model table (cached 2026-11-03): Opus 5.5 $4 / $20, cache read $0.20; Sonnet 5.5 $2 / $10, cache read $0.10; Haiku 5.5 $0.10 / $0.50.
   - **The plan prices** in `shared/plans.ts:51-55`.
   - **The VAT removal** (18%).
   - **The size of a customer reply.** Rebuilt from the requests the product really assembles, a reply in a booking conversation reads **15.4K tokens (he) and 17.1K tokens (it)** (estimated: measured characters ÷ 2.05, plus thinking carried in the history). E's 15K is the right order.
3. **What does not hold up:**
   - **(a) No cache.** The product sends `cache_control` on every agent call (`server/llm.ts:450`). With it, the same reply costs **$0.0485, not $0.090** (estimated).
   - **(b) "Busy" does not fit inside the Business plan.**
     - **AI replies:** 4,185 against the 4,000 allowed. Every phone reply is an AI reply (`agents.ts:806`, `plans.ts:86-89`).
     - **Team tasks:** 277 against the 200 allowed. Routines count as team tasks (`shared/plans.ts:46`, `scheduler.ts:26`).
     - **The product refuses the excess** (`agents.ts:606-618`).
   - **(c) Owner requests are under-sized.** The CEO's first call alone carries 49 tool definitions, about 19K tokens. The rebuilt request costs $0.256, against E's $0.17.
   - **(d) Not in the figure:**
     - compute;
     - WhatsApp and phone carrier fees;
     - card fees;
     - retries;
     - paid services, which sit on a separate line at unverified prices.
4. **The same business, corrected:**
   - Cutting it to what the plan allows: **$393.55** (calculated).
   - Rebuilt unit sizes with the product's cache: **$253.87 a month on Opus**, against $219.16 revenue (estimated).
   - It still loses money. But it is not the $424 business: that business cannot exist on the Business plan.
5. **What "busy" was:** a theoretical extreme. It uses more than every allowance at once, and the product would refuse part of it. It is not a realistic busy business. Section 3 below has the details.
6. **Corrected scenarios (Opus as today, product cache), model cost a month:**

   | plan | light 20% | typical 45% | busy-realistic 75% | full allowance |
   |---|---|---|---|---|
   | Starter | $9.19 | $19.41 | $31.68 | $41.90 |
   | Pro | $25.94 | $57.09 | $94.48 | $125.64 |
   | Business | $50.96 | $113.41 | $188.34 | $250.78 |

   - The usage shares are estimated: there is no real month of usage yet.
   - Gross margin after model cost, services and a 3% card fee: from **66-74% (light)** down to **-8% to -51% (full allowance)**. Section 8 has the per-market table.
   - **No plan reaches 70% in the typical scenario on today's routing.** That is a forecast, not a measurement.

## 2. The $424.46, every factor and its source

Source of every row: `scripts/studio-lab/phase7d13/E/forecast.ts`. Units are E's `PROFILES.busy.units`; unit sizes are `ACTIONS`; prices come from `phase7d12/routing/prices.ts`. The tag column is the tag the size really deserves. E's "calculated" for the customer reply is really an estimate: it is 7D.12's first-request characters plus an assumed 3 calls.

| line | group | units/month | calls/unit | in tok/unit | out tok/unit | input tok/month | output tok/month | input $ | output $ | total $ | unit tag |
|---|---|---|---|---|---|---|---|---|---|---|---|
| customer_turn | front desk (customer replies) | 3600.0 | 3 | 15000 | 1500 | 54,000,000 | 5,400,000 | $216.00 | $108.00 | $324.00 | calculated |
| phone_call | phone receptionist | 65.0 | 9 | 45000 | 1800 | 2,925,000 | 117,000 | $11.70 | $2.34 | $14.04 | estimated |
| team_request | team for the owner (CEO + delegations) | 200.0 | 4 | 30000 | 2500 | 6,000,000 | 500,000 | $24.00 | $10.00 | $34.00 | estimated |
| routine_daily | routines | 60.0 | 4 | 25000 | 3000 | 1,500,000 | 180,000 | $6.00 | $3.60 | $9.60 | estimated |
| routine_weekly | routines | 17.2 | n/a | 60000 | 6000 | 1,032,000 | 103,200 | $4.13 | $2.06 | $6.19 | estimated |
| morning_brief | content and small jobs | 30.0 | 1 | 900 | 1500 | 27,000 | 45,000 | $0.11 | $0.90 | $1.01 | calculated |
| owner_wa_tighten | content and small jobs | 60.0 | 1 | 900 | 1000 | 54,000 | 60,000 | $0.22 | $1.20 | $1.42 | calculated |
| studio_post | content and small jobs | 40.0 | 1.3 | 3500 | 3000 | 140,000 | 120,000 | $0.56 | $2.40 | $2.96 | estimated |
| designed_ad | designer + critic | 40.0 | n/a | - | - | - | - | - | - | $27.48 | measured |
| blog | content and small jobs | 8.0 | 1 | 4000 | 6000 | 32,000 | 48,000 | $0.13 | $0.96 | $1.09 | estimated |
| review_reply | content and small jobs | 30.0 | 1 | 1500 | 1200 | 45,000 | 36,000 | $0.18 | $0.72 | $0.90 | estimated |
| broadcast | content and small jobs | 8.0 | 1 | 2000 | 1500 | 16,000 | 12,000 | $0.06 | $0.24 | $0.30 | estimated |
| meeting | content and small jobs | 15.0 | 1 | 12000 | 2500 | 180,000 | 37,500 | $0.72 | $0.75 | $1.47 | estimated |
| niqqud | content and small jobs | 0.0 | 1 | 800 | 500 | 0 | 0 | $0.00 | $0.00 | $0.00 | calculated |
| total | | | | | | 65,951,000 | 6,658,700 | $263.80 | $133.17 | $424.46 (+ $27.48 fixed-$ designer lines inside) | |

By group: front desk (customer replies) $324.00 (76%); phone receptionist $14.04 (3%); team for the owner (CEO + delegations) $34.00 (8%); routines $15.79 (4%); content and small jobs $9.15 (2%); designer + critic $27.48 (6%)

- **By agent (E):**
  - front desk $324.00 (76%);
  - team for the owner $34.00 (8%);
  - designer + critic $27.48 (6%);
  - routines $15.79 (4%);
  - phone $14.04 (3%);
  - content and small jobs $9.15 (2%).
- **By model:** all on Opus 5.5. E's "today" really is today's routing: `env.ts:10-12` uses Opus everywhere, and `ROUTES_PROVEN` is empty.
- **Input and output tokens:**
  - 65.95M input → $263.80;
  - 6.66M output → $133.17;
  - designer lines priced per piece → $27.48;
  - total $424.46 (calculated from E's assumptions).
- **Model calls a month implied by E's own sources:** 12,628, for the lines that state a count.

**The factors the brief lists, one by one:**

| factor | in E's $424.46 | source | tag | what the code and the measurement say |
|---|---|---|---|---|
| actions per month | 3,600 replies, 65 calls, 200 owner requests, 77 routine runs, 40 ads, 191 content jobs | forecast.ts:76-81 | estimated (E) | 277 team tasks > 200 allowed; 4,185 AI replies > 4,000 allowed (section 3) |
| customer conversations | not defined | - | - | 3,600 replies ÷ 6 messages (the measured booking conversation) ≈ 600 conversations, about 20 a day (estimated) |
| messages | 120 a day × 30 | forecast.ts:76 | estimated (E) | one inbound message = one turn = one AI reply (`public.ts:522`, `agents.ts:806`). WhatsApp messages are not batched for customers |
| model calls per action | customer 3, phone 9, owner 4, daily routine 4 | forecast.ts:37-42 (source text) | estimated (E) | measured in the booking conversation: **1.83 calls a reply** (1-3). The loop allows 12 (`llm.ts:386`) and 20 for design |
| cost per agent | see above | calculated | - | section 6: rebuilt per unit |
| cost per model | 100% Opus | env.ts:10-12 | measured | `CUSTOMER_MODEL` and `PHONE_MODEL` exist but are unset (Opus) |
| input/output tokens | 15K/1.5K a reply | forecast.ts:37 | estimated (E) | rebuilt: 15.4K/0.93K (he) and 17.1K/0.93K (it) (estimated) |
| cache write/read | 0 / 0 | forecast.ts `today` | - | the product caches every agent call (`llm.ts:450`, top-level automatic cache). Rebuilt, a he reply is 10.2K read + 5.3K written (estimated). The minimum cacheable prompt on these models is 512 tokens, so every call qualifies |
| tool definitions | inside the 15K | - | - | **measured:** the front desk sends 10 tools = 4,604 characters (~2.2K tokens) on every call; the CEO for the owner sends **49 tools = 26,361 characters (~12.9K tokens)**; a specialist sends 0-7 (345-3,701 characters) (`requests.json`) |
| conversation history | inside the 15K | - | - | customers: the last 40 messages, tool calls and results included; the team: 120 (`agents.ts:785`, `trimHistory`); a thread restarts after 24 hours or 150 messages (`agents.ts:831`). Measured growth: from 55 characters (first message) to 3,963 by message 6 |
| business memory | inside the 15K | - | - | system prompt **6,302 characters (he) / 8,159 (it)** with the profile, the role, the rules and the style (measured). The owner's preferences: at most 25 (`memory.ts:32`), +1,851 / +2,701 characters on every call when full (measured). The customer's own record: ≤5 bookings + ≤5 records (`memory.ts:65-80`). The knowledge base is not injected: it is read only through the `search_knowledge` tool (top 6 chunks) |
| routines | 60 daily + 17.2 weekly = $15.79 | forecast.ts:72-81 | estimated (E) | installed **off** (`team.ts:69` enabled=0); each run is a team task; **a routine runs even when nothing is new** (`scheduler.ts:9-33`) |
| content production | posts, blog, reviews, broadcast, brief, meeting = $9.15; designed ads $27.48 | forecast.ts:43-50; unitEconomics.ts:18-20 | designer **measured** (7D.3, 3 paid runs); the rest estimated | unchanged |
| pictures, voice, transcription | **not in the $424.46**; services line $36.40 | forecast.ts:107 | **unverified prices** | conflicts with `serviceMeter.ts:11-16`: a picture is $0.05 there and $0.20 in E; speech is ~$0.015 a minute there and $0.10 in E |
| infrastructure, outside providers | not included | - | - | Railway compute and storage, Twilio WhatsApp and voice fees, Meta template fees (reminders and broadcasts are business-initiated), card fees: none of these is in any price table in the code |
| retries and failures | not included | - | - | `llm.ts:466-473` re-sends a call whose streamed tool input did not parse, up to 2 times, and each try is billed. The SDK retries 429/5xx errors. The budget ledger books failed tries as "estimated" (7D.13 G). No failure rate has ever been measured |

## 3. Is "busy" realistic? Against the allowances the code enforces

Allowances: `shared/plans.ts:34-41`. How they are counted: `server/plans.ts:86-110`.

| profile (E) | plan | AI replies used / allowed | team tasks used / allowed | media used / allowed | phone minutes |
|---|---|---|---|---|---|
| small | Starter | 240 / 600 (40%) | **90 / 30 (300%)** | 6 / 60 | 0 / 0 |
| medium | Pro | 1,080 / 2,000 (54%) | **157 / 100 (157%)** | 18 / 150 | 60 / 60 |
| busy | Business | **4,185 / 4,000 (105%)** | **277 / 200 (139%)** | 55 / 400 | 200 / 200 |

- **"Busy" is beyond the full allowance.**
  - The product hands the last 185 customer messages to a person, with a holding reply (`agents.ts:607-618`).
  - It refuses 77 team tasks with `err.planTeamLimit` (`agents.ts:606`).
  - So it is a theoretical extreme, not a realistic busy business.
  - E gave it 15% of the fleet.
- **It assumes more than full messaging volume:**
  - 120 customer messages every day of the month;
  - 7 owner requests a day;
  - 10 designed ads a week.
- **All three profiles exceed the team-task allowance once the routines E assumed are on.** This is a product finding, not just a forecast error:
  - On Starter, **two daily routines alone (60 runs) use twice the 30 team tasks**.
  - After about day 15 the owner can no longer ask the team anything that month.
  - The routines are installed off, so this happens only after the owner turns them on.
  - Raised as a product decision, not changed here.

## 4. Currency, VAT, billing period, consistency

- **Cost:** in USD at Anthropic list prices. Anthropic bills in USD.
- **Revenue:**
  - Israel: `₪169/399/949` incl. 18% VAT (`shared/plans.ts:53`). E removed the VAT correctly.
  - Italy: `€39/89/199` before IVA (`shared/plans.ts:54`). Correct.
- **Exchange rates ₪3.6/$ and $1.08/€:** E's assumption (`forecast.ts:93`), not read from any rate source (estimated). With ±10% FX, margins move by about ±10% of revenue.
- **Averaging the markets:** E averaged Israel and Italy for revenue. Here every scenario is shown per market. The difference is small: Business $223.40 vs $214.92; Starter $39.78 vs $42.12.
- **Billing period:**
  - The allowances reset on the workspace's usage cycle (`plans.ts:65-81`, monthly from its anchor).
  - E's month is 30 days and 4.3 weeks.
  - Consistent.
- **Not netted out of revenue:**
  - card fees: 3% assumed here (estimated);
  - add-on revenue: upside, not counted;
  - trial months: a cost with no revenue, not in the mix.
- **A per-market cost difference E did not see:** Italian prompts are longer. The system prompt is 8,159 characters against 6,302, so an Italian reply costs about 6% more ($0.0500 vs $0.0470). The scenarios below use the average of the two.

## 5. One customer reply, rebuilt from the real request

**How it was measured** (`measure-requests.mts` → `requests.json`):

- the 7D.13 E1 test salon on the Business plan, with the full 31-member team installed (he and it) and booking on;
- the product's own `runAgentTurn` → `runToolLoop` built every request;
- a fake model recorded each one and answered from a script;
- real tools ran against the local database (`check_availability` returned real free times, and `book_appointment` made the booking).

**Characters to tokens:** the only paid calibration in the repo is the 7D.5-01 designer call. It billed 19,952 tokens for 5,182 system + 32,107 tool characters, which is **2.05 characters a token** (measured: `docs/agents-audit/7d5/D/REPORT.md:23-28`, `phase7d5d/simulate.mts:33-37`). There is no tokenizer offline, and the free `count_tokens` call needs a key and the network.

**The front desk's first call:**

| | he | it |
|---|---|---|
| system | 6,302 characters | 8,159 characters |
| tool definitions | 10 tools, 4,604 characters | 10 tools, 4,604 characters |
| message | 55 characters | 65 characters |
| total | ≈5,350 tokens | ≈6,260 tokens |

- The phone channel's system prompt is 9,090 / 10,947 characters.
- Effort is `medium` for written channels (`env.ts:14`) and `low` for the phone (`agents.ts:800`). Both measured.

**The conversation:** 6 customer messages: a price question, availability, a booking, parking (knowledge search), an add-on, a lookup. That is 11 calls in each market, 1.83 a reply.

| market | model | cache | calls/turn | prompt tok/turn | cache read/turn | cache write/turn | uncached/turn | output tok/turn | $ per turn |
|---|---|---|---|---|---|---|---|---|---|
| he | opus | none (E) | 1.83 | 15440 | 0 | 0 | 15440 | 933 | $0.0804 |
| he | opus | product (auto) | 1.83 | 15440 | 10173 | 5267 | 0 | 933 | $0.0470 |
| he | sonnet | none (E) | 1.83 | 15440 | 0 | 0 | 15440 | 933 | $0.0402 |
| he | sonnet | product (auto) | 1.83 | 15440 | 10173 | 5267 | 0 | 933 | $0.0235 |
| he | haiku | none (E) | 1.83 | 15440 | 0 | 0 | 15440 | 933 | $0.0020 |
| he | haiku | product (auto) | 1.83 | 15440 | 10173 | 5267 | 0 | 933 | $0.0012 |
| it | opus | none (E) | 1.83 | 17132 | 0 | 0 | 17132 | 933 | $0.0872 |
| it | opus | product (auto) | 1.83 | 17132 | 11325 | 5807 | 0 | 933 | $0.0500 |
| it | sonnet | none (E) | 1.83 | 17132 | 0 | 0 | 17132 | 933 | $0.0436 |
| it | sonnet | product (auto) | 1.83 | 17132 | 11325 | 5807 | 0 | 933 | $0.0250 |
| it | haiku | none (E) | 1.83 | 17132 | 0 | 0 | 17132 | 933 | $0.0022 |
| it | haiku | product (auto) | 1.83 | 17132 | 11325 | 5807 | 0 | 933 | $0.0013 |


**Assumptions in this table:**

- thinking: 400 tokens a call, carried in the history the product re-sends;
- visible output: 150 tokens for a reply, 60 for a tool call;
- 50% of messages arrive within the 5-minute cache.

All three are estimated: no customer reply has ever been measured in a paid run (`7d12/STATUS.md:47`).

**Per reply, he, Opus with the cache:**

| reply | tools | calls | prompt tokens | output tokens | cost |
|---|---|---|---|---|---|
| 1 | none | 1 | 5.4K | 550 | $0.038 |
| 2 | check_availability | 2 | 12.6K | 1,010 | $0.043 |
| 3 | check_availability + book_appointment | 3 | 23.8K | 1,470 | $0.059 |
| 4 | search_knowledge | 2 | 18.8K | 1,010 | $0.050 |
| 5 | none | 1 | 10.1K | 550 | $0.038 |
| 6 | find_booking | 2 | 21.9K | 1,010 | $0.055 |

**Sensitivity** (Opus with the cache, he/it average; base $0.0485):

| input | values tried | cost per reply |
|---|---|---|
| characters per token | 2.05 / 2.5 / 3.2 | $0.0485 / $0.0445 / $0.0405 |
| thinking per call | 150 / 400 / 1,000 | $0.0347 / $0.0485 / $0.0817 |
| messages inside the 5-minute cache | 0 / 50 / 100% | $0.0656 / $0.0485 / $0.0314 |

- The whole range is **$0.017 to $0.104**.
- With no cache, it is $0.0838, close to E's $0.09.
- **Thinking length is the largest unknown.** Experiment A (EXPERIMENTS.md) measures it for under a dollar.

## 6. Unit costs, rebuilt (Opus today; Sonnet or Haiku only if a route is proven)

| unit | Opus today | Sonnet | Haiku | E's Opus | tag | how |
|---|---|---|---|---|---|---|
| customer_turn | $0.0485 | $0.0243 | $0.0013 | $0.0900 | estimated | measured request sizes of a 6-message booking conversation (12 turns, 22 calls, he+it) / 2.05 chars a token, + estimated thinking 400/call carried in the history, product cache (auto), 50% of messages within 5 minutes |
| phone_call | $0.1013 | $0.0506 | $0.0029 | $0.2160 | estimated | measured phone first call 7160 tokens (effort low) + call history; 1.2 calls a reply; cache warm inside the call |
| team_request | $0.2559 | $0.1280 | $0.0066 | $0.1700 | estimated | measured CEO first call 19431 tokens (49 tool definitions); 3 CEO calls + 1 delegation (2 calls of a 3557-token specialist) |
| routine_daily | $0.1016 | $0.0508 | $0.0026 | $0.1600 | estimated | measured routine first call 5220 tokens; 3 calls, tool results ~1.5K each |
| routine_weekly | $0.3298 | $0.1649 | $0.0084 | $0.3600 | estimated | 4 CEO calls + 3 delegations of 2 calls (the CEO brief asks each department head; the content plan writes drafts) |
| morning_brief | $0.0336 | $0.0168 | $0.0008 | $0.0336 | estimated | unchanged from E (calculated): 900 in / 1500 out, no cache |
| owner_wa_tighten | $0.0236 | $0.0118 | $0.0006 | $0.0236 | estimated | unchanged from E (calculated): 900 in / 1000 out, no cache |
| studio_post | $0.0740 | $0.0370 | $0.0019 | $0.0740 | estimated | unchanged from E (assumed): 3500 in / 3000 out, no cache |
| designed_ad | $0.6870 | $0.4877 | $0.4877 | $0.6870 | measured | unchanged: 7D.3 measured ledgers (unitEconomics.ts perPiece) |
| blog | $0.1360 | $0.0680 | $0.0034 | $0.1360 | estimated | unchanged from E (assumed): 4000 in / 6000 out, no cache |
| review_reply | $0.0300 | $0.0150 | $0.0008 | $0.0300 | estimated | unchanged from E (assumed): 1500 in / 1200 out, no cache |
| broadcast | $0.0380 | $0.0190 | $0.0009 | $0.0380 | estimated | unchanged from E (assumed): 2000 in / 1500 out, no cache |
| meeting | $0.0980 | $0.0490 | $0.0024 | $0.0980 | estimated | unchanged from E (assumed): 12000 in / 2500 out, no cache |


**Main differences from E:**

- **Customer reply:** $0.0485 instead of $0.090. The cache is the reason.
- **Phone call:** $0.101 instead of $0.216. The phone prompt is ~7.2K tokens and the cache covers the call.
- **Owner request:** $0.256 instead of $0.170. 49 tool definitions are sent on every CEO call.
- **Routines:** daily $0.102 instead of $0.160; weekly $0.330 instead of $0.360.
- **Unchanged:** the content lines (still E's estimates) and the designer (measured).

## 7. The bridge from $424.46 (E's busy business, Business plan, Opus)

| step | monthly model cost | tag |
|---|---|---|
| E's forecast: E's volumes and unit sizes, no cache | **$424.46** | estimated |
| the same, cut to what the product lets through (4,000 AI replies incl. phone replies; 200 team tasks incl. routines) | **$393.55** | calculated |
| unit sizes rebuilt from the measured requests, with the product's own cache | **$253.87** | estimated |

- Revenue: $219.16 (E's two-market average).
- Even the corrected business loses money on Opus. It was also never a business the plan allows.

## 8. Corrected scenarios, per plan and market

**How the scenarios are built** (all estimated):

- **Share of the allowances used:** light 20%, typical 45%, busy-realistic 75%, full allowance 100%.
  - "Full" uses every allowance at once: the plan's AI replies (phone replies included), team tasks, phone minutes, and E's content volumes.
  - The morning brief runs 30 times a month in every scenario.
- **The split inside the allowances:**
  - phone calls: 3 minutes and 9 replies each;
  - team tasks: 60% owner requests, 40% routines, of which 80% daily;
  - designed ads: Starter 6, Pro 15, Business 40 at full.
- **Services:** E's unverified prices, scaled the same way.
- **Card fee:** 3%.
- **Not included:** compute and carrier fees.

**Routings:**

- **Opus today:** what runs now.
- **Sonnet-proven:** every candidate route on its named candidate. Customer, phone, routines and content on Sonnet; the brief and wa-tighten on Haiku; the designer's critic as in E's `after_eval`.
- **Haiku-customer:** the same, with customer and phone replies on Haiku. This is what E1 would test.

**Nothing on Sonnet or Haiku is proven.** Those columns show what proof would be worth, not a result.

| plan | market | scenario | AI replies | team tasks | revenue net | model Opus today | margin today | model Sonnet-proven | margin | model Haiku-customer | margin |
|---|---|---|---|---|---|---|---|---|---|---|---|
| starter | he | light | 120 | 6 | $39.78 (ILS 143.22) | $9.22 | 72% | $4.84 | 83% | $2.08 | 90% |
| starter | he | typical | 270 | 14 | $39.78 (ILS 143.22) | $19.48 | 45% | $10.86 | 66% | $4.65 | 82% |
| starter | he | busy_realistic | 450 | 23 | $39.78 (ILS 143.22) | $31.79 | 12% | $18.08 | 46% | $7.74 | 72% |
| starter | he | full_allowance | 600 | 30 | $39.78 (ILS 143.22) | $42.05 | -15% | $24.10 | 30% | $10.31 | 64% |
| starter | it | light | 120 | 6 | $42.12 (EUR 39.00) | $9.22 | 74% | $4.84 | 84% | $2.08 | 91% |
| starter | it | typical | 270 | 14 | $42.12 (EUR 39.00) | $19.48 | 48% | $10.86 | 69% | $4.65 | 83% |
| starter | it | busy_realistic | 450 | 23 | $42.12 (EUR 39.00) | $31.79 | 17% | $18.08 | 50% | $7.74 | 74% |
| starter | it | full_allowance | 600 | 30 | $42.12 (EUR 39.00) | $42.05 | -9% | $24.10 | 34% | $10.31 | 67% |
| pro | he | light | 400 | 20 | $93.93 (ILS 338.14) | $26.04 | 66% | $14.62 | 78% | $6.06 | 87% |
| pro | he | typical | 900 | 45 | $93.93 (ILS 338.14) | $57.32 | 29% | $32.85 | 55% | $13.60 | 76% |
| pro | he | busy_realistic | 1500 | 75 | $93.93 (ILS 338.14) | $94.87 | -15% | $54.74 | 28% | $22.65 | 62% |
| pro | he | full_allowance | 2000 | 100 | $93.93 (ILS 338.14) | $126.15 | -51% | $72.97 | 5% | $30.19 | 51% |
| pro | it | light | 400 | 20 | $96.12 (EUR 89.00) | $26.04 | 67% | $14.62 | 79% | $6.06 | 88% |
| pro | it | typical | 900 | 45 | $96.12 (EUR 89.00) | $57.32 | 31% | $32.85 | 57% | $13.60 | 77% |
| pro | it | busy_realistic | 1500 | 75 | $96.12 (EUR 89.00) | $94.87 | -12% | $54.74 | 30% | $22.65 | 64% |
| pro | it | full_allowance | 2000 | 100 | $96.12 (EUR 89.00) | $126.15 | -47% | $72.97 | 8% | $30.19 | 52% |
| business | he | light | 800 | 40 | $223.40 (ILS 804.24) | $50.96 | 70% | $29.52 | 80% | $13.23 | 87% |
| business | he | typical | 1800 | 90 | $223.40 (ILS 804.24) | $113.41 | 38% | $66.38 | 59% | $29.73 | 76% |
| business | he | busy_realistic | 3000 | 150 | $223.40 (ILS 804.24) | $188.34 | 0% | $110.62 | 34% | $49.54 | 62% |
| business | he | full_allowance | 4000 | 200 | $223.40 (ILS 804.24) | $250.78 | -33% | $147.48 | 14% | $66.05 | 50% |
| business | it | light | 800 | 40 | $214.92 (EUR 199.00) | $50.96 | 70% | $29.52 | 80% | $13.23 | 87% |
| business | it | typical | 1800 | 90 | $214.92 (EUR 199.00) | $113.41 | 36% | $66.38 | 58% | $29.73 | 75% |
| business | it | busy_realistic | 3000 | 150 | $214.92 (EUR 199.00) | $188.34 | -4% | $110.62 | 32% | $49.54 | 61% |
| business | it | full_allowance | 4000 | 200 | $214.92 (EUR 199.00) | $250.78 | -37% | $147.48 | 11% | $66.05 | 49% |
(margin = 1 - (model + services at E's unverified prices + 3% payment fee) / net revenue; compute and carrier fees not included)

**Where a Business month goes**, typical 45%, Opus today ($113.41):

| group | cost |
|---|---|
| front desk | $74.34 |
| team for the owner | $14.16 |
| designer + critic | $12.37 |
| routines | $5.10 |
| content | $4.42 |
| phone | $3.01 |

**The same month in the Haiku-customer routing ($29.73):**

| group | cost |
|---|---|
| team for the owner (Opus) | $14.16 |
| designer + critic | $8.78 |
| routines | $2.55 |
| content | $2.21 |
| front desk (Haiku) | $1.94 |
| phone | $0.09 |

Once customer replies are cheap, the **owner's requests (49 tool definitions a call) and the designer** become the cost to work on.

**Services at full allowance:** Business **$37.40** ($16 phone voice, $15 read-aloud speech), Pro $12.70, Starter $2.48.

- All at unverified prices.
- At full allowance on Business, services alone take 17% of revenue.
- They must be checked at the source before any margin is promised.

## 9. Gross-margin ceilings (the most a business may cost: model + services + card fee)

| plan | market | net revenue | max cost @60% | @70% | @75% | @80% | max $ per AI reply @70% (allowance used in full) |
|---|---|---|---|---|---|---|---|
| starter | he | $39.78 | $15.91 | $11.94 | $9.95 | $7.96 | $0.0199 |
| starter | it | $42.12 | $16.85 | $12.64 | $10.53 | $8.42 | $0.0211 |
| pro | he | $93.93 | $37.57 | $28.18 | $23.48 | $18.79 | $0.0141 |
| pro | it | $96.12 | $38.45 | $28.84 | $24.03 | $19.22 | $0.0144 |
| business | he | $223.40 | $89.36 | $67.02 | $55.85 | $44.68 | $0.0168 |
| business | it | $214.92 | $85.97 | $64.48 | $53.73 | $42.98 | $0.0161 |


**Reading the ceilings:**

- **At 70%, a fully used Business plan may cost $64-67 in total. That is $0.016-0.017 per included AI reply**, everything included.
- A customer reply today costs about $0.048 on Opus (estimated), and about $0.024 on Sonnet. Haiku would cost about $0.0013, but it is not proven.
- **Full allowance cannot reach 70% unless customer replies go to a much cheaper model and the owner/designer costs shrink.** The haiku-customer column reaches 49-67% at full allowance.
- **The typical scenario reaches 75-83% only in that same unproven routing.** On Sonnet-proven it reaches 56-69%.

**What could move these numbers without touching quality.** These are levers for track 3 (T3), not tested here:

1. An explicit cache breakpoint at the end of the static prefix (tools + system before the customer's own context). Then the front desk prefix (~4-5K tokens) is read at 0.05× across all customers of a business, not only inside one conversation.
2. Fewer tool definitions for the owner's CEO turn: 49 tools ≈ 12.9K tokens on every call.
3. A routine that checks in code whether anything is new before it calls the model (`scheduler.ts:26` runs it regardless).
4. Prior-turn thinking left out of the re-sent history. Whether it is billed when carried is exactly what experiment A measures.

Each one needs its own measurement before any saving is claimed.

## 10. Limits of this analysis

- **No paid measurement of any agent turn except the designer exists.** Characters per token (2.05) is calibrated on a designer request (English tool JSON + Hebrew), not on a customer request. Thinking length, cache timing and calls per reply in real traffic are estimated.
- **The conversation is one scripted booking flow.** Real conversations vary: longer threads cost more per reply, single questions cost less.
- **Usage shares are guesses until the metering report** (`costReport.ts`, `GET /api/admin/costs`) has a real month.
- **Services and every non-Anthropic provider are unverified.** Compute is excluded.

## Files

- `scripts/studio-lab/phase7d14/T2/measure-requests.mts`: local measurement (fake model, real request assembly) → `requests.json`.
- `scripts/studio-lab/phase7d14/T2/economics.ts`: every formula, tagged constants with sources.
- `scripts/studio-lab/phase7d14/T2/build-breakdown.mts`: writes `breakdown.json` and the tables above.
- `server/economics7d14T2.test.ts`: 6 tests that the numbers add up and match the JSON.
