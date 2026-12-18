# T17: the 23 decision cards (G210-G232), Tamar (he) and Giada (it)

Labels: **[M]** measured here, **[O]** observed in code, **[E]** estimate.
A scripted model proves wiring only. It says nothing about design quality and does not mean Tamar or Giada is ready.

## How it was measured [M]

- **Harness:** `scripts/tamar/t17-cards.mts`. It runs one market per process.
  - Each run uses a fresh temporary DB, a seeded `Math.random`, a fake picture provider and no network.
  - The path is the product's real owner-chat path: `runAgentTurn` drives the owner and then the designer, on the web channel.
  - The designer is scripted through the real tools: `start_ad_job`, `use_photo`/`assess_photo`, `ask_concept_team`, `choose_direction`, `choose_method`, `compose_layers`, and in the fix round `revise_layers` followed by a second owner turn.
  - Every request passes through the product's own agent loop, including the stage restarts, the chat notes and the job card.
- **State:** each scenario is set up through product state only.
  - Data sources used: the business details screen (`saveProfile`), real photos measured by `inspectPhoto`, `presetDelivery`, `updateVisualLanguage`, earlier critique rounds, a prior delivered job (for adaptations), the concept team's own output, and techCheck findings on the rendered layers.
  - No signal is read from a business name or from free text.
  - Both markets use the same bicycle workshop with equivalent local data:
    - he: a ₪180 service plus two extras, and a new price of ₪195;
    - it: a €45 "Tagliando completo bici" plus two extras, and a new price of €49.
- **Capture:** the FINAL designer request at the card's stage. Detection searches the flattened request for each locale's exact card text.
  - Results are reported for the newest message, with position, and for the whole request.
  - Each run also searches for the *other* market's text and reads the `design_guidance_log` row.
- **Variants:** for each card, pos = the reviewer's positive scenario under `TAMAR_GUIDANCE=apply`; neg = the negative scenario under apply; off = the positive scenario with the switch unset.
- **Usage:** `npx tsx scripts/tamar/t17-cards.mts --market=he|it --out=DIR [--only=G210,..] [--variants=pos,neg,off]`
- **Evidence:** `evidence/results-he.json` and `evidence/results-it.json` hold all 73 runs per market. `evidence/requests/` holds sample final requests.

## Result [M]

| G | card | stage / final request | he pos | he neg | he off | it pos | it neg | it off | pos signals (log) | neg signals (log) | sent with it (pos) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| G210 | design.brief.no_photo | brief / after start_ad_job | SENT #1 | absent | absent | SENT #1 | absent | absent | no_photo,new_work | new_work | new_work |
| G211 | design.brief.new_work | brief / after start_ad_job | SENT #1 | absent | absent | SENT #1 | absent | absent | new_work | (none) | - |
| G212 | design.choose.similar_routes | choose / after ask_concept_team | SENT #1 | absent | absent | SENT #1 | absent | absent | similar_routes,new_work | new_work | new_work |
| G213 | design.choose.no_photo | choose / after ask_concept_team | SENT #1 | absent | absent | SENT #1 | absent | absent | no_photo,new_work | new_work | new_work |
| G214 | design.choose.new_work | choose / after ask_concept_team | SENT #1 | absent | absent | SENT #1 | absent | absent | new_work | (none) | - |
| G215 | design.compose.price_only | make / first make request | SENT #1 | absent | absent | SENT #1 | absent | absent | price_only,owner_photo,price_fact,first_piece | owner_photo,price_fact,first_piece | owner_photo |
| G216 | design.compose.photo_weak | make | SENT #1 | absent | absent | SENT #1 | absent | absent | owner_photo,photo_weak,first_piece,new_work | owner_photo,first_piece,new_work | first_piece |
| G217 | design.compose.many_prices | make | SENT #1 | absent | absent | SENT #1 | absent | absent | owner_photo,many_prices,price_fact,first_piece,new_work | owner_photo,price_fact,first_piece,new_work | price_fact |
| G218 | design.compose.price_fact | make | SENT #1 | absent | absent | SENT #1 | absent | absent | owner_photo,price_fact,first_piece,new_work | owner_photo,first_piece,new_work | owner_photo |
| G219 | design.compose.no_photo | make | SENT #1 | absent | absent | SENT #1 | absent | absent | no_photo,first_piece,new_work | owner_photo,first_piece,new_work | first_piece |
| G220 | design.compose.owner_photo | make | SENT #1 | absent | absent | SENT #1 | absent | absent | owner_photo,first_piece,new_work | no_photo,first_piece,new_work | first_piece |
| G221 | design.compose.vertical_format | make | SENT #2 | absent | absent | SENT #2 | absent | absent | owner_photo,vertical_format,first_piece,new_work | owner_photo,first_piece,new_work | owner_photo |
| G222 | design.compose.first_piece | make | SENT #2 | absent | absent | SENT #2 | absent | absent | owner_photo,first_piece,new_work | owner_photo,series,new_work | owner_photo |
| G223 | design.compose.series | make | SENT #2 | absent | absent | SENT #2 | absent | absent | owner_photo,series,new_work | owner_photo,first_piece,new_work | owner_photo |
| G224 | design.compose.brand_language | make | SENT #2 | absent | absent | SENT #2 | absent | absent | owner_photo,first_piece,brand_language,new_work | owner_photo,first_piece,new_work | owner_photo |
| G225 | design.compose.new_work | make | **absent** | absent | absent | **absent** | absent | absent | owner_photo,first_piece,new_work | price_only,owner_photo,price_fact,first_piece | owner_photo,first_piece |
| G226 | design.revise.material | fix / second owner turn | SENT #1 | absent | absent | SENT #1 | absent | absent | material,tech_block | compare | tech_block |
| G227 | design.revise.tech_block | fix / second owner turn | SENT #1 | absent | absent | SENT #1 | absent | absent | tech_block,typography | compare | - (typography deduped) |
| G228 | design.revise.restates | fix / after compose + critique | SENT #1 | absent | absent | SENT #1 | absent | absent | restates | (none) | - |
| G229 | design.revise.not_owned | fix | SENT #1 | absent | absent | SENT #1 | absent | absent | not_owned | (none) | - |
| G230 | design.revise.no_stop | fix | SENT #1 | absent | absent | SENT #1 | absent | absent | no_stop | (none) | - |
| G231 | design.revise.typography | fix / second owner turn | SENT #1 | absent | absent | SENT #1 | absent | absent | typography,compare | compare | compare |
| G232 | design.revise.compare | fix / second owner turn | SENT #1 | absent | absent | SENT #1 | absent | absent | compare | (none) | - |

- **Positives:** 22 of 23 reach the model in both markets. G225 is the exception, covered in its own section below. [M]
- **Negatives and off:** 0 of 46 negatives carry their card, and 0 of 46 off runs carry any card. [M]
- **Language:** every card in a request is in that market's own language. In all 146 runs, no request carries the other market's card text. [M]
- **Errors and targets:** no run raised an error, and every run produced a final request at its stage. [M]
- **Exclusion reasons:**
  - Where a card's signal was present but the card was not sent, the reason is the N6 cap of 2, or a card whose sources were already used (G227/G231: `tech_block` and `typography` both cite C006 M044).
  - This is never a missing translation: both locales carry all 23 texts. [M]

### Cap of two, with signals competing [M]

| run | verified signals | sent (he = it) |
|---|---|---|
| compete-brief | no_photo,new_work | no_photo, new_work |
| compete-choose | similar_routes,no_photo,new_work | similar_routes, no_photo |
| compete-make | price_only,owner_photo,photo_weak,many_prices,price_fact,vertical_format,series,brand_language | price_only, photo_weak |
| compete-fix | material,tech_block | material, tech_block |

Never more than 2. The order is the same in both markets because the selector lives in the shared core.

## What was wrong, and the fixes (structured state only; each test failed first) [M]

Fail-first output is in `evidence/failfirst.txt`. Tests: `server/tamarT17/wiring.test.ts` (6) and `server/tamarT17/chatNotes.test.ts` (2).

| # | defect (base 0ab84fc) | effect | fix |
|---|---|---|---|
| 1 | `new_work` was added to **every** request by the selector (`select.ts`, `school.ts`). | G211/G214/G225 fired on adaptations (a price change), so their negatives failed. | `new_work` is now the job's kind (`ad_jobs.kind`). It is passed by `briefSignals` / `produceSignals` / the chat `open:choose` filter. The pipeline's plan step does not know the kind yet, so it counts as new (source text in `core.ts SIGNALS`). |
| 2 | `brand_language` had priority 70. | Never sendable: compose always carries a photo card (45/50) and a history card (60/65), and the cap is 2. | Priority changed to 58. Prices and a weak photo still win. It ranks above the generic history reminder only when the owner stored a visual language. |
| 3 | `photoWeakFrom` looked for `color_cast` / `cast`, but `inspectPhoto` names the check `colour`. | A colour-cast photo never produced `photo_weak` (part of G216). | Added the check's real name. |
| 4 | In chat, the choose note was attached only when the team's concepts were offered. | G212's moment (the product refused concepts that are one idea in different styles) was exactly when nothing was attached, so the card could not reach the model in chat. | The note is also attached when the job records the team call as failed (`teamCallFailed`, from the job's own concept event). |
| 5 | Italian style words were matched only in the masculine singular (`elegante`, `moderno`). | Italian similar-routes detection was weaker than Hebrew. | Added the plural and feminine forms and the common style words in `judgment.ts`, Hebrew masculine plurals, and Italian function words. |

Card wording was not changed. T16 owns the Italian card text.

## G225 `design.compose.new_work`: structurally dominated (not fixed, owner decision) [M]/[E]

- **Cause:** on a new job, compose always has a photo card (owner_photo 50 or no_photo 45) and a history card (first_piece 60 or series 65). At priority 85, new_work is third, so it never fits under the cap of 2. This is true in both markets. [M]
- **Why not reordered:** any static priority below 60 removes first_piece or series from every new job. G222/G223 would then stop firing. [E]
- **What still reaches her:** its principle (R29, write the reading order first) reaches the make request through recall. The school unit `visual_hierarchy/Write the reading order first` is returned for price/hierarchy queries (RECALL.md row 1). [O]
- **Options for the owner** (no change made):
  1. Accept: new_work is the brief/choose card (G211/G214 fire), and compose keeps photo plus history.
  2. Merge new_work's line into first_piece's text. That is a T16 wording change.
  3. Raise the compose cap to 3. This changes N6 and needs the owner's approval.

## Not covered here

- The pipeline path (`pipelineHooks.ts`) uses the same signal functions. The kind change applies there through `produceSignals`. It was exercised by the existing pipeline tests (`postfix.test.ts`), not by this harness. [O]
- Readiness and critique order are T18's.
