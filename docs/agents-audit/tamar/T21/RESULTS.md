# T21: G225 fold, proof/competitors recall, Giada's whole handbook items, G083 (owner decisions 5, item 4)

Base: `1d22f4d` (claude/stoic-babbage-5od09h). Local only, no paid call, no push.
Labels: **[M]** measured here, **[O]** observed in code, **[E]** estimate.
A scripted model proves wiring only. Nothing here says Tamar or Giada is ready.

## 1. G225 `design.compose.new_work`: folded, under its own condition [M]

**Choice.** The card is folded into the compose **history card**: `first_piece` or `series`.
- Every new job's compose request carries exactly one of them. T17 measured that it is sent in all G210-G232 new-job runs, except when a stored brand language outranks it.
- The line is about where the offer, the name and the action sit in the reading order. That is the history card's subject: where the name sits, and what stays fixed across a series.
- If no history card is sent (brand language at 58 beats `first_piece` at 60 under the cap), the line goes on the last compose card that was sent. In G224 pos, that is `brand_language`.

**How it works.**
- **Core.** A generic `foldInto` field was added to `CoreCard` (`server/profession/core.ts`), and `checkProfession` checks it: the host must exist, have the same stage, and be live and not itself folded. The design card carries `foldInto: [first_piece, series]` (`server/profession/design/core.ts`).
- **Selector** (`select.ts`):
  - A folded card is never selected on its own and takes no room under the cap.
  - Its wording is appended to its host **only when its own signal holds** (`new_work` = the job's recorded kind is new).
  - It is skipped if its principle is already in the request (the Prime Brains rule, or sources already used).
- **N6 is unchanged.** At most 2 cards. `sent` stays ≤ 2, and the log records the fold in `reason` ("folded X into Y") and in `sources`.
- **Wording.** The reviewed Hebrew and Italian texts of G225 are kept as they were (T16 reviewed the Italian). Only where they are sent changed.

**Real owner-chat path, T17 harness (`scripts/tamar/t17-cards.mts`), all 23 cards × pos/neg/off, both markets.** Evidence is in `evidence/results-{he,it}.json` and `evidence/full-{he,it}.txt`.

| | he | it |
|---|---|---|
| positives carrying their card (in the newest message) | **23/23** (was 22) | **23/23** (was 22) |
| G225 pos (new job, owner photo, first piece) | SENT, on `first_piece` | SENT, on `first_piece` |
| G225 neg (price-only adaptation) | absent | absent |
| G225 off | absent | absent |
| negatives carrying their card | 0/23 | 0/23 |
| off runs carrying any card | 0/23 | 0/23 |
| other market's text in any request | 0/73 | 0/73 |
| most cards sent in one request | 2 | 2 |
| errors / runs without a target request | 0 / 0 | 0 / 0 |

Unit proof is in `server/tamarT21/fold.test.ts` (10 tests): the host text is exactly host + " " + G225 text; with no `new_work` the host is sent alone; the cap still holds at remaining=1; the fallback host works; the drift check refuses a bad fold.

## 2. "Proof" and "competitors" recall [M]

**Cause.** The shared glossary has no Hebrew or Italian word for these needs, so Tamar got 0 school units. Giada's 4 and 6 units came from incidental matches (colour and logo units for "competitors").

**Fix** (`server/profession/design/recall.ts` `NEED_TERMS`):
- One parallel table. Each Hebrew word and each Italian word maps to the **same** English terms:
  - proof → proof, testimonial(s), credibility, claim;
  - competitors → competitor(s), distinctive(ness), positioning, lookalike.
- It lives on the recall path (`TAMAR_GUIDANCE=apply` only), not in `glossary.ts`. The glossary also feeds the concept team's reference search with the switch off, and that request must stay byte-identical.

Before and after, using the T17 script (`scripts/tamar/t17-recall.mts`, the real `recall_design_knowledge`). Counts are school units / references.

| need | he before | he after | it before | it after | same domains in both (after) |
|---|---|---|---|---|---|
| proof instead of superlatives | 0/0 | **6/3** | 4/1 | **6/3** | visual_psychology "Ethical persuasion" + claim-integrity check; refs identical (Mars, #TRUMPFACTS, The Ordinary) |
| standing apart from competitors | 0/0 | **6/3** | 6/0 | **6/3** | the first 3 are identical: "Positioning before visuals", "Distinctive brand assets", logo "Cliché or lookalike"; refs identical |
| no product photo: how to show proof | 6/3 | 6/3 | 6/3 | 6/3 | one unit swapped in both markets (+"AI-still hygiene for people", a testimonial unit) |

- The other 11 needs are unchanged in both markets.
- The handbook lists are unchanged.
- Test: `server/tamarT21/recall.test.ts`.

## 3. Giada's handbook items arrive whole (T23's finding) [M]

**Cause.** Recall cut every workbook item at 360 characters in both markets. No Hebrew item is that long (the maximum is 306). Italian runs about 1.5× longer: 164 of 260 items were longer, so the pitfall or the example was cut.

**Fix: cut by field, Italian only** (`ita.ts`).
- The item text Giada is shown leaves out the family and the name, because they are already in the title. Every other field is kept whole: question, steps, output, example, action, pitfall, fix.
- `SHOWN_MAX = 600` is only a guard. The longest item shown is 454.
- `heb.ts` is untouched, so Tamar's output is byte-identical (her items never reached the cut).

Results:
- **0 of 260** Italian items lose any field. All 200 pitfalls arrive in full. Tests: `recall.test.ts`, "no Italian item loses its pitfall…".
- **Token delta per recall** (the 14 T17 needs in Italian, 14 recalls with a handbook hit, 36 items):
  - 1,018 → 989 characters per recall, which is **−29 characters (about −8 tokens)**;
  - the content is complete, because the repeated family and name are dropped.
  - Hebrew: 0 change.
- **Coverage** (reported, not fixed): a query of the item's own name returns the item first for **Italian 253/260** and **Hebrew 258/260**.
  - The misses have short names whose words are mostly stop words or a single word, below the rule of 2 distinct stems. Examples: it C003 «Prova», C006 «Leggibilità», M001 «Dopo la visione»; he C003 «הוכחה», C006 «קריאות».

**Left as it is, by design:** the chat make/fix card's *digest* of what recall returned cuts every item at 220 characters, in both markets ("the full text is one recall away"). Italian items exceed that more often. This is a compact reminder that is the same for both markets, so it was not changed.

## 4. G083: a price-only change never calls the concept team [M]

**Rule.** The rule uses structured state only. `adJob.conceptStep`:
- For `kind = adapt` **and** `signals.priceOnly` (a code diff of the previous job's verified facts: same names and count, only a price differs) **and** a direction chosen in that previous job, it returns `askTeam: false`.
- `carryDirection` saves that chosen direction as this job's single direction and links it. There is **no model call**.

**On each path.**
- **Reduced path** (`pipeline.ts` step 2):
  - `carryDirection` runs before the team.
  - When it succeeds, the team is not asked. Her produce prompt shows the carried direction ("A price-only change of the previous ad: the team was not asked…") and asks her to keep it.
  - A rejection cannot send it back to the team. `choose_direction` uses index 0 and the carried name.
- **Chat path** (`ask_concept_team` in `adTools.ts`): it is refused with the reason, and the carried direction is put on the table (`Not asked: a price-only change… 0. <name>: <idea>`). She then uses `choose_direction`. Asking again calls nothing and does not save a second direction.

**Kept as before.**
- A new job always asks the team.
- An adaptation that changes more than a price (for example a service renamed) still asks the team.
- A price-only change whose previous job never chose a direction also asks the team. There is nothing to carry, and refusing would end the job with no piece.

**Measured.** Scripted model, `server/tamarT21/g083.test.ts` (10 tests), he and it × switch off and apply:

| run | model calls (features) |
|---|---|
| new business, new job | design_plan, **design_concepts**, design_produce |
| existing business, price-only change of that job | design_plan, design_produce |
| existing business, adaptation with a renamed service | design_plan, **design_concepts**, design_produce |
| chat: `ask_concept_team` on a new job | 1 call (design_concepts) |
| chat: `ask_concept_team` on a price-only change (twice) | 0 calls |

- **One model call fewer per price-only job**, on both paths and in both markets. Every other call and step is the same, and the chosen direction's name is the previous job's.
- In this scripted run the critic does not fire, so the steps run up to compose.
- **Cost saved per price-only job:** **about $0.115**, the design_concepts call in the only real measured run (7D.6 run 02: $0.1151, 5,043 output tokens, Opus 5.5). [E, anchored on that measured call]
- In chat, her own turn around the refused tool call remains.

**Mode decision: both modes (on and off).**
- The owner said "fix G083".
- The fix enforces a rule already shipped in catalog v3 and in the tool's own text ("Not for an adaptation"), and it removes a paid call.
- Keeping it behind the switch would leave customers paying for a call the product's own instructions forbid.

**What changes with the switch off, exactly:**
- Only on a job with `kind = adapt`, facts that differ from the previous job only in a price, and a direction chosen in that previous job:
  - (a) the pipeline sends no design_concepts request;
  - (b) the pipeline's produce prompt carries the carried-direction block and the "keep this direction" line, instead of "The team's concepts" and the choose-or-reject line;
  - (c) in chat, `ask_concept_team` returns the refusal with the carried direction, instead of calling the team.
- Every other request is byte-identical. `server/economy7d14/requests.test.ts` (61 keys per market) passes unchanged, and `postfix.test.ts`'s off-identity runs pass.

## FREEZE-DIFF [M]

`npx tsx scripts/studio-lab/phase7d4ad/fingerprint.ts scripts/studio-lab/phase7d4ad/freeze.json`

- **sha256:** `c50d3888fdb0714a…` → `a9d75dc9520ce7ba…`. Only the **tools** group changed (63 files): `bda2cc36…` → `826c86c0…`. The agent, visual, knowledge and designer groups are unchanged.
- **Changed files (9):**
  - `server/modules/design/adJob.ts`
  - `server/modules/design/adTools.ts`
  - `server/modules/design/pipeline.ts`
  - `server/profession/core.ts`
  - `server/profession/design/advise.ts`
  - `server/profession/design/core.ts`
  - `server/profession/design/ita.ts`
  - `server/profession/design/recall.ts`
  - `server/profession/design/select.ts`
- **Changed request keys: none.** The baseline matrix (`requests.test.ts`, 61 keys × 2 markets) does not change.
- Requests that change outside that matrix:
  - apply: the compose card text of new jobs (G225 appended to the history card); recall results for proof, competitors and Italian handbook items;
  - both modes: requests of price-only adaptations only (§4).
- Not changed: locale wording (`locales/he.ts`, `locales/it.ts`), `heb.ts`, `glossary.ts`, and every T20/T22/T24 file.

## Checks [M]

- `npx tsc --noEmit -p .`: clean.
- Vitest: 16 files, **187 passed**. The files were:
  - `server/economy7d14/requests.test.ts`
  - `server/tamarT17/*` (wiring, chatNotes, recall)
  - `server/tamarT21/*` (fold, recall, g083)
  - `server/profession/design/*.test.ts`
  - `server/pipeline7d8.test.ts`, `server/adStages.test.ts`, `server/studio7d15/studioGuidance.test.ts`
- Full suite and studio dry run not run, as instructed.

## Gaps left

- **G225 can still miss.** No compose card at all is sent in two cases: Prime Brains apply sends its own rule and the cards' room is 1 but taken by a stronger card that cites R29, or the fold's own principle is already sent. In those cases the line is skipped by design (no principle twice). [O]
- **Some recall needs only partly overlap across the markets.** For proof, Hebrew's 6 units include ad_design "Benefit, not feature" and Italian's do not. Lexical scoring weighs the other words of each query. [M]
- **Not checked by a native reader.** The new Italian and Hebrew trigger words were chosen by this agent, not by a native professional. [E]
- **G083 still calls the team in two cases:** a price-only change with no earlier chosen direction, and any non-price adaptation. Those stay owner decisions. [O]
