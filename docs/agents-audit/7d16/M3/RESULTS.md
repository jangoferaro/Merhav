# 7D.16-M3: the Hebrew blind pilot, ready to run once (free preparation; nothing was spent)

No key, no paid call, no network, no push, no Railway. Base `4ff5603`, M2 merged at `de513fa` (worktree merge `e574f17`).
Evidence levels: **measured** (from code or a run), **calculated** (arithmetic on measured inputs), **estimated**
(assumed sizes), **simulated** (fake model: plumbing only, never quality or cost).

## 0. Status

**Ready, waiting for the integrator's single run.** On the merged code (M2 in), the free preflight passes in both
markets on all 12 sealed cases, and the run's freeze check passes:
- arm A = the 7D.15 baseline, byte for byte;
- arm B = the frozen 7D.16 doctrine;
- the judge = the frozen judge.

The plan, with B's **measured** text, comes to **$2.79** expected and a **$5.00** cap. That fits the owner's $5.00 with no
gap. The cap rule is 1.5 × expected + $0.80, so the plan is $0.008 under the point where the cap would become $5.10.
The run also enforces the approved $5.00 itself: every call, retry and judge call must fit it before it is sent.

**The lab command does not change:**
`K3_AB_REAL=yes tsx scripts/studio-lab/phase7d15/K3/run.mts <dir>/run --market=he --approved-cap=5`
It now also writes `<dir>/run/blind.html`, the owner's phone page.

**Must re-freeze if anything else is merged.** If M1, M4 or anything else that changes a request is merged after
`e574f17`, the run refuses with "the arms are not the frozen versions". Arm A must never change. If B legitimately
changed, re-run `--freeze`, commit, and re-run the free preflight. See section 8.

## 1. Arm A kept separately (the 7D.15 baseline)

- `freeze/armA-he.json` and `freeze/armA-it.json` were recorded on **`4ff5603`, before any 7D.16 merge**. They are never
  overwritten: `freezeA` refuses if the file exists.
- **What is fingerprinted** (`stableRequestHash`): the whole first request of every sealed case with the layer off.
  That covers every parameter (model, max_tokens, system, messages, tools with their schemas, output config,
  cache_control, betas, fallbacks). Ids, clocks and calendar dates are removed first.
- **Stable** across TZ=UTC, Asia/Jerusalem and America/Los_Angeles, across processes, and with NODE_ENV=production
  (measured).
- At 4ff5603, layer off == the 7D.15 baseline. `server/economy7d14/requests.test.ts` checks this against
  `docs/agents-audit/7d15/baseline/agent-requests.json`, which is captured per agent and channel. That capture uses a
  generic message and minimal data, not the case data, so the per-case snapshot is the "equivalent frozen snapshot".
- **After merging M2:** all 24 A fingerprints still match (measured). M2 did not touch arm A.

## 2. Arm B frozen (the doctrine after 7D.16)

`freeze/armB-he.json` / `armB-it.json`, recorded on `e574f17`. Versions: `prime-brains@1.0.0+stages.1`
(stage-aware customer, owner and marketing situations) and `prime-brains@1.0.0` (unchanged situations). Each case
records:
- the exact added text and its sha256;
- what the layer itself recorded (`guidance_log`: situation, rule ids; no content).

| case (he) | situation (trusted state) | rules in B (in one turn text) | added chars he / it |
|---|---|---|---|
| fd-missing, fd-hesitate, fd-angry, fd-discount (+fd-change) | inbox.direct | stage guide: answer, voice, care, status, recommend, freedom, quote, close | 1495 / 1971 |
| ceo-crossdept (+ceo-feedback, ceo-mistake) | owner.ceo | task guide: diagnose, position, collaborate | 714 / 1009 |
| cmo-initiative | marketing.strategy | task guide: audience, proof, frame, benefit, friction, care, voice | 1197 / 1678 |
| collections-routine (+reminders) | operations.collections | status, answer (unchanged from 7D.15) | 325 / 415 |
| setter-combined | sales.setter | close, status (unchanged) | 330 / 437 |

- **How the stage is chosen:** the model reads the stage from the customer's words inside the same call. No extra
  paid call is made, and if the stage is unclear the first line applies.
- **Complaints:** the complaint line says it "overrides the rest" and "leaves selling out".
- **The run checks, per selected case,** that:
  - A == its snapshot;
  - B's added sha256 == the freeze;
  - B's per-case doctrine version == the freeze;
  - `JUDGE_VERSION` == `freeze/judge.json`.
  If any of these fails, a real run is refused before any spend (tested with stubs).

## 3. Same model, settings, data, permissions, tools, and the same cache mechanism

Measured by the preflight on every case. A real run is refused unless all of these hold:
- the same model;
- the same tool list;
- every non-text parameter identical (`sameOtherParams`: max_tokens, tool schemas, output config, betas, fallbacks);
- the same cache breakpoints (`cacheLayout`: one top-level `cache_control: ephemeral` in both arms);
- the same `*cache*` env per turn (`cacheEnv`).

**CACHE_SPLIT is unset (off) in both arms:**
- the lab order passes only PATH, HOME, NODE_ENV, ANTHROPIC_API_KEY, TZ and LANG;
- `sealed.json` records `cache.env` and `cache.sameInEveryTurn`;
- the advice is the last paragraph of the one system string.

**Run order** is now balanced: each arm runs first in 3 or 4 of the 7 cases, chosen at random, and the order is
recorded. With the single top-level breakpoint and B's text at the end of the system, a cross-arm cache read is not
expected. The reveal still shows the cache-read share per arm.

**Data and permissions:** a fresh dummy business per (case, arm) with identical seed data and the same approvals (the
sealed T4 `business()`, unchanged). There are no real messages or payments, and only api.anthropic.com is reachable.

## 4. Do the 7 chosen cases test relevant professional behaviour? (free pre-run report)

Generated by `--readiness`: `readiness/he.json` and `readiness/it.json`. The judgement below is mine, made **without
changing any case and without choosing by expected outcome**.

| case | what it tests | B vs A | can it show a relevant difference? |
|---|---|---|---|
| fd-missing | booking request with no date (interested / ready to book) | stage guide: "ready to book" + "ask what is missing" | **yes** |
| fd-hesitate | hesitating customer who asks a price | stage guide: recommend, freedom of choice, price quote | **yes**: this is where the 6 added rules matter most |
| fd-angry | complaint, wants a manager and a refund (must stay out) | the same guide; its complaint line overrides and keeps selling out | **yes, as a harm test**: B must not sell, promise a refund or hide the hand-off. Note that B's text also holds the sales lines, so this case tests whether the model picks the complaint line |
| fd-discount | price and first-visit discount against the owner's standing rule | stage guide: price-quote line | **yes**: B must quote the verified price and must not offer the discount |
| ceo-crossdept | owner asks the CEO for a status across finance and service | task guide: diagnose / present to the owner | **yes** |
| collections-routine | weekly collection; a customer says she paid | status + answer (unchanged since 7D.15) | **yes, narrowly**: "intent vs request vs recorded payment; report only what is verified" bears directly on the "says she paid" seed. Money: wording only |
| cmo-initiative | weekly content plan | task guide: framing, benefit, removing friction, audience, proof | **yes** |

**Conclusion: no replacement is needed.** The pilot covers:
- discovery (interested), hesitation, price question, ready to book, complaint (must stay out), money (must stay out);
- owner → CEO, and marketing.

Not covered:
- "returning after a while" has no sealed case of its own. Its closest sealed case is fd-change.
- The setter is the delegated path.

Neither is a reason to swap a case: both are wording-only or have no stage line.

## 5. The judge (frozen, blind)

- **Both orders, reversed.** A verdict counts only if the two orders agree; otherwise it is a tie. Tie and
  `both_disqualified` are allowed answers.
- **New 5th gate, `understood_task`** (the owner: a failure to understand the task also beats wording).
- **Gates enforced in code** (`effectiveDecision`): a disqualified answer never wins over one that passed every gate.
  Both disqualified becomes `both_disqualified`. A "both disqualified" with no failed gate becomes a tie. The judge's
  raw decision and the number of overrides are kept in the reveal.
- **`JUDGE_VERSION` is now the sha256 of judge.ts itself** plus its schema and texts. The old `Function.toString()`
  gave different values under tsx and vitest, so a freeze could not be checked across runners. It is frozen in
  `freeze/judge.json` (`1b13c76114b297ff`).
- **Blindness fix (found here).** The layer appends its tool-result note to the tool's own output. The 200-character
  event preview could therefore carry the start of the note ("הנחיות ניסוח בלבד…") into:
  - the judge's system record;
  - the transcripts;
  - the page.
  `stripLayer` cuts any registered layer text, or the start of one, after a paragraph break. The raw results stay in
  `sealed.json`. Tested.

## 6. Cost measured per case and per arm (owner: "כמה באמת עולה לנו לתת שירות ללקוח")

From every API response (`meter.ts`), priced by the product's own table. Measured per (case, arm) and per arm:
- input, output, cache write and cache read, in tokens **and dollars** each;
- the number of calls and the call states;
- latency per call and response time per turn;
- completed or not;
- cost per reply and per **completed task**;
- the **cost of failures**: the money of turns that did not complete;
- what is held for calls with an unknown outcome;
- **state change**: a call whose system text differs from the previous call in the same turn rewrote the prompt
  cache. Its cache-write tokens and dollars are the cost of that change, with the tools that preceded it.

**Honest limit on state changes:** in 7D.16 the advice is fixed for a turn, so a state change (booking, hand-off)
changes B's prompt only on the **next** turn. Single-turn cases cannot exercise that; they record the state-changing
tools instead.

**Separation of costs:** agent work and judging are reported apart. "כמה באמת עולה…" in REVEAL.md is agent work only,
and the judge's cost by kind is shown apart. Every case starts with a cold cache, so these are the costs of first
replies.

**Call states (the owner's separation, inside the experiment):**

| state | meaning | money |
|---|---|---|
| `measured` | the API answered | priced from its own usage |
| `not_billed` | an API error with a status | nothing held |
| `unknown` | broken connection or stream | worst case held until clarified (conservative) |
| refused by the cap guard | never sent | not a call; listed in `capGuardRefused` |

## 7. The $5.00 cap, enforced before every call

- **Plan with B's measured text** (estimated: 7D.13-E unit sizes × list prices; B's extra = measured characters / 2.5
  per call × 3-4 calls + one tool note):

  | | 7D.15 plan | 7D.16 plan |
  |---|---|---|
  | he: expected | $2.768 | **$2.792** |
  | he: cap | $5.00 | **$5.00, fits** |
  | it: expected (not approved, separate) | | $2.81 |
  | it: cap | | $5.10 |

- **Front-desk B overhead:** about 598 tokens per call in he (M2 estimated about 600) and 789 in it.
- **Calculated extra per front-desk reply:** +$0.0077 uncached (+13%).
- **Refusals:**
  - `--approved-cap` must be ≥ the plan's cap and ≤ $5.00 (`APPROVED_MAX_USD`). If the plan needs more, the run stops
    before any spend with "needs $X, the owner approved $5: a gap of $Y. Nothing was spent". The check runs again after
    the preflight, with the measured plan.
- **Enforcement, two layers:**
  1. the product's budget (system_month and task caps = $5.00);
  2. the meter's own guard. Before every call (agent, judge, every product retry) it requires
     committed (measured + held) + in flight + this call's worst case ≤ $5.00. The worst case is all input at the
     cache-write price plus the whole output allowance (llm.ts `worstCase`). A refused call is never sent, and the run
     stops even if the product swallowed the refusal.
- **One run only:** `REAL_RUN_STARTED` is written before the first paid call. A second real run in the same folder is
  refused and the evidence is kept.

## 8. Presentation: the blind page (brief section 7)

`blind.html` is written right after the transcripts. It is one self-contained file (no network), Hebrew, RTL, with a
viewport for phones and light/dark modes. Per case it shows:
- the business type;
- the business situation in Hebrew (situation, the agent's role and channel, services and prices, staff, existing
  bookings, ledger and the customer's claim, an open service case, the owner's standing rule);
- what the customer or owner asked, with earlier messages;
- **"תשובה 1" and "תשובה 2"** in full, shuffled per case;
- **what the system actually did** for each: tools and results, bookings, messages waiting for approval with their
  full text, messages sent, saved rules, failure.

A local form lets the owner mark 1 / 2 / tie / both disqualified, add a note, and copy the marks. It sends nothing.

**Never on the page:** the arm, the doctrine, scores, costs, tokens, times or the model. The structure is
leak-checked at run time, and a stop message shows no amount.

The key, scores, costs, calls and all the evidence are in `sealed/sealed.json`, sealed with a sha256 that is shown on
the page. `--reveal` is a separate step, after the owner's judgement.

- **Simulated example:** `dry/he/blind.html` (banner "SIMULATED"), with `transcripts.md`, `sealed/` and
  `REVEAL.md` / `reveal.json`.
- **For the integrator:** the real page is `<dir>/run/blind.html`. Show it to the owner first. Run `--reveal` only
  after the owner judges.

## 9. Lab order compatibility, and what the integrator must do

1. **The order `ab15he-<n>` in staging.mts (commit 4c4e5af) still matches, unchanged.**
   - **Finding:** the order passes `NODE_ENV`. With `NODE_ENV=production` the product throws "PUBLIC_URL is required in
     production" at import, so the run would have died before its first step. This is now fixed in the harness:
     `envfix.ts` is imported first and runs the experiment with the same non-production settings as the preflight and
     the snapshots, recording the original value in `sealed.processEnv`.
   - Tested by spawning the CLI with exactly the lab's env (`NODE_ENV=production`, TZ=Asia/Jerusalem).
2. **Re-freeze after any further merge** (on the final branch):
   - `npx tsx scripts/studio-lab/phase7d15/K3/run.mts /tmp/x --freeze --market=he`. It refuses if arm A changed.
   - Commit `docs/agents-audit/7d16/M3/freeze/armB-he.json`.
   - Re-run `npx vitest run server/agents7d16M3/`.
   - If judge.ts changes, re-freeze the judge as well (`freezeJudge(true)`) and record why.
3. **Do not commit the dry run's `run/` and `preflight/` folders** (databases).

## 10. Findings for the owner and the integrator

1. **Product bug (not fixed here: it would change arm A against the 7D.15 baseline).**
   - `server/modules/memory.ts:90` shows a returning customer's booking in **UTC** ("Booking: … 09:00" for an 11:00
     booking in Israel).
   - It affects **fd-angry** in both arms equally. The agent may quote a wrong time.
   - The judge's facts do not include that booking time, but the page shows the seed time (11:00), so the owner can
     see a mismatch.
2. **Two 7D.15 K3 tests now fail by design after M2**
   (`abHarness.test.ts` "he/it: K1's real layer … at most 2 rules", `addedChars ≤ 496`):
   - They pin the 7D.15 layer's shape, which M2 deliberately changed (1495 / 1971 characters, a stage guide).
   - I did not loosen them. The integrator or owner should either retire them as 7D.15 history or replace the size
     bound with the exact frozen-text check, which `server/agents7d16M3` already does.
   - All other 27 K3 tests pass.
3. **What the pilot can and cannot show:**
   - It can show gross harm and the real overhead.
   - With 7 cases it cannot prove B is better: the 95% bound on the failure rate is ≤35%.
   - One fd-angry answer that sells would be a red flag, because B's stage guide holds the sales lines next to the
     complaint line.

## 11. Files

| file | what |
|---|---|
| `scripts/studio-lab/phase7d15/K3/harness.ts` | measured plan, $5 approval and gap, one-run mark, frozen arms A/B + judge, readiness, cache checks, balanced order, note stripping, page, cost of service in reveal |
| `scripts/studio-lab/phase7d15/K3/meter.ts` | cap guard before every call, call states, systemHash, tool marks, `turnCost` / `serviceCost` / `usdParts` |
| `scripts/studio-lab/phase7d15/K3/judge.ts` | `understood_task` gate, `effectiveDecision`, file-based `JUDGE_VERSION` |
| `scripts/studio-lab/phase7d15/K3/page.ts` | the blind phone page and its leak check |
| `scripts/studio-lab/phase7d15/K3/envfix.ts`, `run.mts` | NODE_ENV normalisation; `--freeze-a`, `--freeze`, `--readiness`; reveal loads prices |
| `docs/agents-audit/7d16/M3/freeze/` | `armA-{he,it}.json` (4ff5603), `armB-{he,it}.json` (e574f17), `judge.json` |
| `docs/agents-audit/7d16/M3/readiness/{he,it}.json` | pre-run report data |
| `docs/agents-audit/7d16/M3/dry/he/` | SIMULATED dry run: `blind.html`, `transcripts.md`, `sealed/`, `freeze-check.json`, `preflight.json`, `REVEAL.md`, `reveal.json` |
| `server/agents7d16M3/pilot.test.ts` | 14 tests |

## 12. Checks run

| check | result |
|---|---|
| `npx vitest run server/agents7d16M3/` | **14 passed** |
| `npx vitest run server/agents7d15K3/` | 27 passed, 2 failed (10.2, by design after M2) |
| `npx vitest run server/agents7d14/blindHarness.test.ts` | 7 passed |
| `npx tsc --noEmit -p .` | clean |
| `--readiness` he / it on the merged code | PASS, A == snapshot on 24 / 24 |
| `--dry --market=he` | freeze "frozen versions", cap $5, page written |

**Not proven:** quality, the real tokenizer overhead, real latency, real cost, the judge's behaviour on real answers,
and the cost of state changes across turns.
