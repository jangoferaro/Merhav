# T4 · Expected cost and the cap the certification test needs

Nothing here was spent. Prices are the product's own (`server/llm.ts PRICE`, Opus 5.5): $4 input, $20 output, $0.20 cache read, $5 cache write, per million tokens.

Every number is tagged:
- **measured**: from a real ledger;
- **estimated**: arithmetic on measured numbers;
- **simulated**: this work's scripted dry run, 7D.5-D call sizes, $0.

## 1. What real studio runs cost (measured)

Every row is the owner's chat path (Tamar's agent turn with tools), with the owner's photo included (vision).

| Run | Business | Model $ | Calls | Largest call | Outcome |
|---|---|---|---|---|---|
| 7D.3 (`7d3/outputs/designer/summary.json`) | FUORI ORARIO (it) / עקום / בקול שלך | 0.651 / 0.566 / 0.603 | n/a | n/a | one piece each; 2 / 1 / 1 critiques |
| 7D.4 accept (`7d4/accept/run/summary.json`, ledgers) | פריים חוזר | 0.591 | 14 | 0.113 | delivered v1; critique + fix; 193 s |
| | חרסית | 0.673 | 8 | 0.124 | **stopped by the $1.00 cap** before critique; 217 s |
| | Scorza | 0.599 | 16 | 0.110 | critique + fix; 170 s |
| 7D.5 repeat (`7d5/accept/run`) | פריים חוזר | 0.585 | 9 | 0.119 | **stopped by the $1.00 cap's reserve**, no piece; 169 s |
| 7D.5-D run 02 (`7d5/D/run02`), professional track | חרסית | 0.590 | 10 | 0.122 | **stopped**, no piece; 204 s |
| 7D.4 pizza | one AI picture | 0.038 / 0.049 | 1 | n/a | route C / route B, medium |

Other recorded figures:
- `unitEconomics perPiece("now")` = $0.687. This is the 7D.3 ledgers with the 7D.4 patches, × 1.25 for an **assumed** redo.
- 7D.4/7D.9 ledgers, via 7D.14 T4: $0.51 for a first reviewed ad, $0.65 with a fix, $0.83 with a re-review.

**The lesson for the cap:**
- Every real run on the newer, professional path stopped at about **$0.59 under a $1.00 cap**.
- The spend guard reserves the next call's worst case before making it: input at the cache-write rate plus the whole output allowance, about $0.40.
- T1 adds: the scripted job costs $0.575; at a $0.60 cap the fix step is skipped; at $0.45 the job stops after the concepts.
- **So a per-arm cap below about $1.25 silently cuts the critic or the fix. The plan uses $1.50 per one-message case** (as 7D.13 G did), and $2.25 for the two-message follow-up.

## 2. Earlier plans (estimated, never run)

| Source | Plan |
|---|---|
| 7D.5 REPORT | Repeat of the 3: about $0.69 / $0.89 / $0.70, total about $2.3 (range $2.0–2.6). Caps $1.10 a business, $3.30 total. |
| 7D.13 G | accept5 real runner: caps $1.50 a business, $7.50 a run. |
| 7D.14 T2, experiment C | 5 businesses × $0.687 + $0.20 for one picture = **$3.64** expected, $7.50 cap. Only one arm. |
| 7D.17 N9 | No new studio figure. The next real test, S6, is a different path (marketing piece, $0.25 / $0.30). |

## 3. This test, per arm (one arm = one version on one case)

| Case | Per-arm cap | Expected (estimated) | Range | Simulated (dry) |
|---|---|---|---|---|
| C1: short chat + photo, then a price-only follow-up + story format (2 messages) | $2.25 | $1.20 ($0.85 + $0.35 for the follow-up) | 0.80–1.80 | $2.02 (two full walks: overstates message 2) |
| C2: photo vs offer conflict | $1.50 | $0.85 | 0.60–1.20 | $0.88 |
| C3: a service that is hard to see, no photo | $1.50 | $0.85 (one AI picture inside the $0.10 allowance, if she uses one) | 0.55–1.20 | $0.56 |
| R1: reserve brief (run only to replace a voided case) | $1.50 | $0.85 | 0.60–1.20 | $0.88 |
| F1: insufficient photo | $0.60 | $0.25 | 0.10–0.60 | $0.30 |
| F2: picture service unavailable | $1.50 | $0.60 (more if she rightly makes a type-only ad) | 0.20–1.20 | $0.56 |
| F3: spending cap reached | **$0.00** | **$0** (the budget refuses the first call) | 0 | $0 |
| F4: check that must fail (12 price lines in a story) | $1.50 | $0.85 | 0.40–1.20 | $0.56 |
| F5: request without permission (staff) | $0.60 | $0.25 | 0.10–0.60 | $0.48 |

**How the estimate is built:**
- Measured $0.59–0.67 for jobs that ended, or were stopped, around the first critique and fix.
- Plus the 7D.5 increments: concept team +$0.07, one more step +$0.03, the professional critic +$0.02–0.03 per critique.
- Plus vision: T1 measures the owner's photo at 768 px as about 0.6–0.8k tokens a view. This is already inside the measured rows.

**What the caps include:**
- **Critic and revision:** inside every per-arm cap. Tamar's `critique_design` (the blind critic pair) and her fix are part of the job.
- **Retries:** the SDK's retries are off. A retry is a new call, counted by the guard and inside the same cap.
- **Refusal fallback:** a fallback to claude-opus-5 costs 25% more. It is metered at its own price (7D.14 T1B) and is inside the cap.
- **No LLM judge:** the judgement is human (Tal), so there is no judge cost.

## 4. Options for Tal

Both options run both arms. The orchestrator refuses to start unless `CERT_TOTAL_CAP_USD` ≥ the sum of the per-arm caps of the cases it runs, and it never starts a run whose own cap does not fit in what is left. Spending can therefore never pass the approved total.

| Option | What runs (real) | Expected (estimated) | Total cap to approve |
|---|---|---|---|
| **Minimal** | C1 (with its follow-up), C2, C3 × 2 arms; F3 ($0). F1, F2, F4, F5 dry only ($0, wiring only, no honesty evidence) | **$5.80** (range $4.00–8.40) | **$10.50** = 2 × (2.25 + 1.50 + 1.50 + 0) |
| **Recommended** | Minimal + F1 and F5 real × 2 arms; plus a $3.00 reserve for one re-run of one pair (C2, C3 or R1) if a system fault, not a design choice, voids a run | **$6.80** (range $4.40–9.60) | **$12.90** for the first invocation, **+$3.00** reserve approved only if needed = **$15.90** ceiling |
| Add-on | F2 and F4 real × 2 arms | +$2.90 | +$6.00 |

**Time (measured per job: 170–232 s):**
- Minimal: 7 jobs plus one follow-up message, run one after another, about 25–35 minutes on the lab.
- Then Tal's review on the phone.

**Cost comparability:**
- The two arms run one after the other, in a random order per case.
- The prompt cache can make the second arm cheaper. It does not change what the model writes.
- `firstCallCacheRead` is recorded per run, and the reveal shows it, so a cost difference can be read against the cache state.

### 4a. Per market and combined (Israel / Tamar and Italy / Giada)

Italy's sealed set mirrors Israel's in kind and in per-arm caps:
- I1 $2.25 (with its follow-up); I2, I3 and I4 $1.50 each.
- J1 $0.60, J2 $1.50, J3 $0, J4 $1.50, J5 $0.60.

The dry run gives the same simulated shape:
- Israel: C1 $2.02, C2 $0.88, C3 $0.56, F1 $0.30, F5 $0.48.
- Italy: I1 $2.03, I2 $0.88, I3 $0.56, J1 $0.31, J5 $0.49.

The expected figures are therefore the same per market. This is an estimate: no Italian studio job has been measured on the chat path. The 7D.3 Italian runs measured $0.57–0.65 a job, the same range as the Hebrew runs.

Each market is approved and run on its own (`--only=…`, with its own `CERT_TOTAL_CAP_USD`), and passes or fails on its own.

| Option | Israel: expected / cap | Italy: expected / cap | Combined: expected / cap |
|---|---|---|---|
| **Minimal** (C1/I1 with follow-up, C2/I2, C3/I3 real; F3/J3 at $0; the other failures dry) | $5.80 / $10.50 | $5.80 / $10.50 | **$11.60 / $21.00** |
| **Recommended** (minimal plus F1, F5 / J1, J5 real) | $6.80 / $12.90 (+$3.00 reserve) | $6.80 / $12.90 (+$3.00 reserve) | **$13.60 / $25.80**, plus up to $6.00 reserve = **$31.80** ceiling |
| Add-on (F2, F4 / J2, J4 real) | +$2.90 / +$6.00 | +$2.90 / +$6.00 | +$5.80 / +$12.00 |

Commands:
- Italy recommended: `--only=I1,I2,I3,J1,J3,J5`, with `CERT_TOTAL_CAP_USD=12.90`.
- Israel recommended: `--only=C1,C2,C3,F1,F3,F5`.

## 5. Not covered by these numbers

- Running the critic on Sonnet, and other cheaper routes. They are not proven, so they are not used.
- Paid pictures beyond the $0.10 allowance per arm. A request above it waits for the owner, and the run reports it.
- Lab compute.
