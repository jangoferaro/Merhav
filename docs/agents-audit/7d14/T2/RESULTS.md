# 7D.14 T2 RESULTS: tracks 2 (unit economics) and 7 (paid-experiment plan)

**Status:** done. Local only.

- No paid call, no key, no network, no push or deploy.
- No product code changed. The work adds analysis scripts and one test only.
- No runtime file was touched, so no studio regression re-run is needed.

## Deliverables

- `ECONOMICS.md`: the $424.46 decomposed factor by factor. Every number has a source and a measured / calculated / estimated tag. The file also has the allowance check, currency/VAT/period checks, the customer reply rebuilt from the real request, the corrected unit costs, the bridge, scenarios per plan × market × routing, and the 60/70/75/80% margin ceilings.
- `EXPERIMENTS.md`: experiments 0, A, B, C, D (and E1). Each has its question, calls, expected cost with derivation, hard cap, success and stop conditions, the exact derivation of E1's $6 cap, and what $1, $2 and $3 can and cannot show (Clopper-Pearson bounds).
- `SUMMARY.he.md`: a short Hebrew summary.
- `requests.json`: **measured.** The assembled request sizes of all 31 agents in he and it, a 6-message booking conversation, 25 preferences, the CEO for the owner, a routine and the phone.
- `breakdown.json`: the machine-readable breakdown.
- **Scripts:**
  - `scripts/studio-lab/phase7d14/T2/measure-requests.mts`: fake model, product's own request assembly, real local tools.
  - `scripts/studio-lab/phase7d14/T2/economics.ts`
  - `scripts/studio-lab/phase7d14/T2/build-breakdown.mts`
- **Test:** `server/economics7d14T2.test.ts`, 6 pass, together with `server/forecast7d13.test.ts` (5 pass). `tsc --noEmit` is clean for these files.

## Key findings

1. **$424.46 = E's volumes × E's sizes × Opus list price, with no cache.** 76% of it is 3,600 replies × $0.09.
2. **E's 15K input per reply is the right order.** Rebuilt, it is 15.4K (he) and 17.1K (it).
   - Measured characters ÷ 2.05 characters a token, the 7D.5 paid calibration.
   - Plus an estimated 400 thinking tokens per call carried in the history.
   - 1.83 calls a reply (measured in the scripted conversation).
3. **The product's prompt cache (`llm.ts:450`) makes a reply ~$0.0485 instead of $0.09** (estimated). The sensitivity range is $0.017-0.104. Thinking length is the largest unknown.
4. **E's "busy" profile exceeds the Business plan**: AI replies 105% (phone replies count) and team tasks 139% (routines count). The product refuses the excess. It is a theoretical extreme.
   - Capped to the plan: $393.55.
   - Rebuilt with the cache: $253.87 against $219.16 revenue.
5. **Product finding (needs an owner decision, nothing changed).** Routines count as team tasks. Two daily routines alone use 2× Starter's 30 team tasks, and 157% of Pro's 100 once the medium profile's routines are on. Routines also run even when nothing is new (`scheduler.ts:26`).
6. **The owner's CEO turn sends 49 tool definitions** (26.4K characters, ~12.9K tokens) on every call. Rebuilt, an owner request costs $0.256 (E: $0.17). Once customer replies are cheap, this and the designer are the next costs to work on.
7. **Unverified and inconsistent service prices.** `forecast.ts` charges $0.20 a picture and $0.10 a speech minute; `serviceMeter.ts` charges $0.05 and ~$0.015. At full allowance on Business they are 17% of revenue.
8. **Scenarios, Opus today:**
   - typical usage gives a 30-48% gross margin;
   - full allowance gives -8% to -51%;
   - 70% is reached only in light use.
   - The unproven Haiku-customer routing gives 75-83% (typical) and 49-67% (full).
   - No target is claimed: nothing is measured.

## Open questions and blockers

- **No paid measurement of any agent turn except the designer exists.** Experiment 0 (count_tokens, $0, needs the key) and experiment A (≤$1.50) would replace the three estimated inputs with measurements. Both need owner approval.
- **Compute, carrier fees (Twilio/Meta) and card fees** have no price in the code, and their sources were not read.
- **The FX rates** (₪3.6/$, $1.08/€) are E's assumption.
