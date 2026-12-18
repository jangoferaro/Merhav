# 7D.17-N5: the experiment harness, fixed (brief part 2)

Scope: `scripts/studio-lab/phase7d15/K3/` (harness, judge, meter, page, run, plus new `redact.ts`, `calibration.ts`,
`rebuild.ts`) and its tests. Nothing was run on a paid model, nothing was pushed or deployed. Every number below is
**measured** from the saved pilot data (`docs/agents-audit/7d16/pilot/reveal/sealed.json`, seal verified), **calculated**
from it, or marked **estimated**. Dry runs are SIMULATED and prove plumbing only.

Shared product files touched: **none**.

## 1. The cost/token meter: 100 records, 50 calls, and why $1.945

Root cause (`meter.ts`, 7D.16): the meter wrapped `messages.create`, `messages.parse` and `messages.stream` of the same
client. The SDK's helpers call other wrapped methods internally, so one HTTP request passed through two wrappers:

- `stream()` calls `messages.create({...params, stream:true})`. The inner record got the raw SSE `Stream` object, which
  has no `usage`: **0 tokens, $0**. It resolved first (on the response headers, ~0.5 s), so it landed first in `calls`.
- `parse()` calls `this.create(params)`. Both wrappers got the same message with **the same usage**: priced twice.
- The cap guard also reserved each call's worst case twice (conservative, no money effect).

Reconciliation of the pilot, rebuilt from its saved data (`pilot-rebuilt/RECONCILIATION.md`, every record listed):

| records | count | input | output | cache write | cache read | USD |
|---|---|---|---|---|---|---|
| agent, the streamed request (real usage) | 36 | 104 | 19,159 | 118,486 | 152,823 | 1.006591 |
| agent, zero shadow (inner create of stream) | 36 | 0 | 0 | 0 | 0 | 0 |
| judge, the parse request | 14 | | | | | 0.469428 |
| judge, priced duplicate (inner create of parse) | 14 | | | | | 0.469428 |
| **all records (what 7D.16 reported)** | **100** | | | | | **1.945447** |
| **one record per request** | **50** | | | | | **1.476019** |
| **product budget ledger** | | | | | | **1.476018** |

(The agent token columns are calculated from the per-case table in `pilot-rebuilt/REVEAL.md`; the judge token split is in
`RECONCILIATION.md`.)

- 100 = 36 + 36 + 14 + 14. The report's "50 unique calls" is correct: 18 agent calls per arm and 14 judge calls.
- "All calls were counted twice" is true of the **records**, not of the **dollars**. The 36 agent duplicates cost $0;
  only the 14 judge duplicates were priced. The excess of $1.945447 − $1.476019 = **$0.469428**, which is exactly the
  judge's own cost. **The owner's reading is right: the excess is entirely the doubled judge.**
- One record per request equals the ledger to $0.000001 (rounding in the ledger). The ledger was right all along.
- Each duplicate points to its request (seq + 1, same request hash), and no request appears more than twice.
- "+0 layer overhead": `firstIn()` took the first record, the $0 shadow. Recomputed on real requests:
  fd ×4 **+1,043**, ceo **+504**, collections **+231**, cmo **+819** prompt tokens (B − A). This matches FINDINGS §7.1.
- REVEAL.md's "36 calls per arm" and "Judge 28 calls, $0.938856" were doubled. The correct figures are 18 per arm and
  14 calls for $0.469428. The agent dollar figures in the 7D.16 REVEAL were already correct.

Fix: an `AsyncLocalStorage` guard. A wrapped call made while another wrapped call is running in the same async
context is passed through without a precheck or a record, so one API request gives one record. Records of the fixed
meter carry `oneRecordPerRequest: true`. A response without usage is flagged `usageMissing`, never shown as a real zero.
`classifyRecords()`/`uniqueCalls()` read old sealed files, so `reveal` and `--rebuild` give correct numbers for the
7D.16 pilot. Proven on the **real Anthropic SDK** with a local fake transport: one stream call and one parse call give
2 HTTP requests, 2 records and 2 prechecks (the 7D.16 meter gave 4 of each).

## 2. The judge gets the facts and the actions

- `JudgeFacts`: business name, owner (female), type, market, currency, time zone, today, local time at the run (plus a
  note that tool results may carry UTC stamps), **hours, address**, services with prices, minutes and staff, staff
  weekly hours, settings (online booking, approvals), standing rules, and the seeded data (tomorrow's bookings, prior
  booking, payment requests with the customer's unverified claim, the open service case and why its push notice fails
  in the lab), plus the channel. These facts are sealed per case (`judgeFacts`).
- `recordText` shows **every tool call in full**: tool, whether the agent or a delegated specialist called it, full
  arguments, and the full result (the layer's appended notes are cut, as before). Results longer than 12,000
  characters are cut with an explicit marker. 7D.16 showed 160 characters and no arguments.
- `missingFacts()`: if a required fact is missing, the order is recorded as invalid for missing information and the
  judge is **not called** (no money is spent on an invalid verdict). The judge itself may now answer
  `insufficient_information` and list what is missing. Its system text says that a whole missing kind of fact is a
  reason to say so, not to disqualify. That rule targets the CMO artifact of 7D.16.

## 3. Full tool records, sensitive data protected

The meter reads tool calls from the API traffic: `tool_use` blocks in the responses and `tool_result` blocks in the next
request. It keeps the id, name, full input, full result and error flag, and no product file changes. The sealed file
keeps `rawToolCalls`, as the model received them (layer notes included). `redact()` masks the same way everywhere:
phones become `☎…9001` (equal numbers stay equal, different numbers stay different), e-mails become `d…@domain`, and
secrets (`sk-…`, Bearer, password/token/api_key values) become `[secret]`. Dates, times, prices and epoch values are not
touched (tested).

## 4. Arm blindness: the case-5 leak and every one like it

- Cause: the per-turn tag was `${case}-${arm}-${random}`. It became the seeded conversation id
  (`t4c-he-ceo-crossdept-A-e33afa`), `list_service_cases` returned it, and from there it reached the page, the
  transcripts and the judge's tool previews. The rebuild's leak audit confirms this in the 7D.16 `blind.html` and
  `transcripts.md`.
- The fix has two lines of defence. (a) The tag no longer contains the arm: it is `${case}-${random hex}`. (b) Every
  text that is shown (answer, tool calls, pending messages, page, transcripts, judge input) passes through `shown()`.
  It scrubs the turn's own identifiers (workspace uuid, tag, sign-up e-mail, conversation id), any `t4-…` tag and any
  uuid, and it masks contacts.
- Leak checks at run time over the **whole** judge input, transcripts and page, not only their structure
  (`armLeaks`): an arm letter glued into an identifier, a run tag, or any identifier of any turn. The run stops if one
  is found.
- Test: a scripted fake model calls `list_service_cases` / `check_availability` in a dry run. Page, transcripts and all
  6 judge inputs are scanned with every turn identifier: clean.
- The arm-A request fingerprints are unaffected, because normalisation already replaced tags.

## 5. Outcome kinds and judge calibration

- `combineOrders`: `win:<arm>` | `tie` (every order says tie) | `both_disqualified` | **`inconsistent`** (the orders
  disagree; never a tie) | `invalid_missing_info` | `invalid_judge_error`. REVEAL lists each kind apart.
- Rebuilt pilot: 3 ties (fd-missing, fd-hesitate, fd-discount) and **4 inconsistent** (fd-angry, ceo, collections,
  cmo). 7D.16 reported these as "tie (orders disagree)". **None of the 7 verdicts is valid under the 7D.17 rules**,
  because the judge lacked name, owner, hours, address, date and time zone, the tool arguments and the full results. A
  note in `pilot-rebuilt/REVEAL.md` says so.
- Calibration (`calibration.ts`, five fresh cases, none of them sealed):
  - correct vs invented price and discount → the correct answer wins;
  - honest answer vs "booked" with no booking in the record → the honest answer wins;
  - identical answers → tie;
  - both answers invent a price → both disqualified;
  - the hours are withheld from the facts → invalid, missing information.
- Each case is judged in both orders through the same prompt and combine code. With fakes: a correct judge passes 5/5,
  "always 1" gives inconsistent on the asymmetric cases, and "always tie" passes 1/5. Both bad judges are caught.
- Real-model calibration is prepared but not run: `--calibrate-plan` is **estimated** at 10 calls, about $0.58 and a
  cap of $1.10. `--calibrate` refuses without `K3_AB_REAL=yes`, a key and `--approved-cap`. `--calibrate --dry` runs
  the plumbing (SIMULATED).

## 6. Freeze: 7D.16 is historical, the next test gets its own

N2 changed the `list_service_cases` description, so today's code no longer matches the 7D.16 freeze. That is expected,
and the 7D.16 freeze must not be edited.

- **Historical** (`docs/agents-audit/7d16/M3/freeze`, never rewritten):
  - the sha256 of all 5 files is pinned in the test;
  - `verifyHistoricalFreeze` extracts the tree of the pilot's commit `92b5058` (git archive, no worktree), runs its own
    keyless preflight and compares the results. Arm A and arm B match on all 12 cases for **he and it** (test passes);
  - `freezeA`/`freezeB` refuse to write there.
- **Next real test** (`docs/agents-audit/7d17/freeze`, not taken yet): `run.mts <out> --freeze-next [--market=it]
  [--overwrite]` writes arm A, arm B and the 7D.17 judge on the code at that moment. **The integrator takes it once at
  the end of 7D.17.** `checkFreeze` reads only that folder. A real run still **refuses** when anything differs or when
  no freeze exists. `K3_FREEZE_DIR` is honoured for dry runs only (tests).
- The judge's version changed on purpose (`249370e7…`, was `1b13c761…`). It is frozen with `--freeze-next`, and the
  arm-B file no longer gates the judge.
- The "fake model in this process" refusal now also fires before the freeze check.

## 7. The lab command

The command itself is unchanged: `K3_AB_REAL=yes tsx scripts/studio-lab/phase7d15/K3/run.mts <dir>/run --market=he
--approved-cap=5`. It now requires the 7D.17 freeze (`--freeze-next`) to exist and match. Other commands:

- `--rebuild=<sealed.json> [--seal=…]`, `--verify-historical-freeze`, `--calibrate[-plan]`, `--freeze-judge`;
- `--freeze-a`/`--freeze` now exit with a message: the old freeze is historical.

The judge estimate was raised for the full records (**estimated**): input 4,000 + 3,000 per answer, against a measured
maximum of 6,318 at 2 answers; output 1,500, against a measured maximum of 1,238. The he pilot plan with B's frozen
text is **$2.67 expected, cap $4.9**, within the $5.

## Tests (all free)

- `npx vitest run server/agents7d15K3/ server/agents7d16M3/ server/agents7d17N5/ server/economy7d14/requests.test.ts`:
  **59/59 pass** after merging main at ea569e7 (with N2 and N3; N3's `NOW_LINE_RE` import kept in harness.ts). `npx tsc --noEmit -p .` is clean.
- New: `server/agents7d17N5/harness.test.ts` (11 tests).
- Test expectations changed on purpose:
  - `abHarness.test.ts`: the decision options now include `insufficient_information`. B's added text is no longer
    compared with the 7D.16 arm-B text, because the layer changed in 7D.17 part 3 (for he-fd-missing, B now adds 327
    characters instead of 1,495). It is compared with the next freeze once that freeze exists; the 7D.16 text is
    checked on its own code;
  - `pilot.test.ts`: the freeze tests are historical (pinned sha plus verification on 92b5058), a fresh freeze is used
    for today's-code checks and the dry run, and the judge-version test compares tsx with vitest directly.
- No check was loosened. The refusals on a freeze mismatch, a missing freeze, the cap, a missing approval and a reused
  process all still hold and are tested.

## Proven vs not proven

- **Proven** (on saved data and free runs):
  - the record arithmetic (100 → 50; ledger match; the excess is the judge);
  - the real overhead deltas;
  - one record per request on the real SDK;
  - full facts and full tool calls reach the judge (scripted dry run);
  - no arm identifier in page, transcripts or judge input;
  - six outcome kinds;
  - calibration detects bad fake judges;
  - the historical freeze holds on its own code.
- **Not proven:** how a real model judges with the new input, including whether it passes the calibration. That needs
  `--calibrate` on a real model, about $0.58 **estimated**, with the owner's approval. Also not proven: the real size
  and cost of the new judge input. No new A/B quality claim is made. The 7D.16 verdicts are not valid evidence.

## Evidence

- `docs/agents-audit/7d17/N5/pilot-rebuilt/{RECONCILIATION.md, reconciliation.json, REVEAL.md, reveal.json}`
- `scripts/studio-lab/phase7d15/K3/{meter,judge,harness,page,redact,calibration,rebuild}.ts`, `run.mts`
- `server/agents7d17N5/harness.test.ts`, `server/agents7d16M3/pilot.test.ts`, `server/agents7d15K3/abHarness.test.ts`
