# T2: the design profession core, judgement, vision and continuity (Tamar + Giada), behind one switch

Local only, scripted model only. Nothing here shows that Tamar or Giada design well: a fake model proves wiring,
never quality. Neither designer is ready.

Labels: **[M]** measured here, **[O]** observed in captured requests or code, **[E]** estimated.

## 1. What changed

**Architecture (owner directive of 2026-12-18): one profession, two local versions.**

| Layer | Where | What is in it |
|---|---|---|
| Generic pattern | `server/profession/core.ts` | Types for a core card, a locale layer and a local card; `checkProfession()` (the drift guard); `render()`. Knows nothing about design. A later profession reuses it as is. |
| 1. Design core (defined once) | `server/profession/design/core.ts` | Card ids, stage, signal, priority, refs, judgement pairs, dormant reasons, the signal table with each verified source. No user-facing wording (a test fails if a Hebrew letter appears in it). |
| Shared logic | `server/profession/design/{select,signals,judgment,measure,school,advise,pipelineHooks,chat,recall,log,mode}.ts` | Selection and the N6 cap, structured signals, judgement pairs, the style-word test, biggest weakness, fix/restart/stop, verdict clamp, the four image measurements, code-chosen school units, the self-look, the full critique, recall records, both paths' hooks. Used by both markets. |
| 2. Locale layers | `server/profession/design/locales/he.ts`, `locales/it.ts`, registry `locale.ts` | Native wording of every live core card; headings; the market's fonts; local conventions (he: RTL, bidi of numbers and Latin names, no true italic, ₪, niqqud; it: LTR, decimal comma, sentence case, accented capitals, typographic apostrophe, length of Italian copy); local signals and cards (he only: `mixed_script`); market retrieval (he: Hebrew stems + Hebrew handbook). |
| 3. Business | never in these files | Signals are computed per workspace from that workspace's own records; every new table (`design_guidance_log`, `design_recall`) is keyed by workspace (and job). |

The Italian wording is written for an Italian art director, not translated: e.g. the owner-photo card names
"il dehors, il banco, la sala" as places that sell; the typography card treats italic as a legitimate voice in
Italian (the Hebrew card says Hebrew has no true italic); price cards carry the decimal comma convention.

**Product files touched (all behind the switch; off returns before reading anything):**
`server/modules/design/pipeline.ts` (plan/produce/fix hooks, post-render measurements, visual-check gate, owner
sentence), `adStages.ts` (job card extras), `tools.ts` (recall options, chat notes), `glossary.ts` / `school.ts` /
`library.ts` (optional token options; no option = unchanged), `server/llm.ts` (a see-mark in a restart card becomes
a picture; a card without one is sent as before), `server/studio7d15/studioGuidance.ts` (optional `maxRules` so Prime
Brains shares N6's cap). `server/tamarT1/reach.test.ts` updated for the photo decoupling (documented in the test).
`scripts/tamar/capture.mts`: `CAPTURE_LOCALE=it` (a synthetic Italian bicycle workshop) and `CAPTURE_SEED`.

Not touched: techCheck and every threshold (T5 owns the 28 px gate), budget, caps, permissions, peers' and CEO/CMO
definitions, prices, plans.

## 2. The switch, and the default

`TAMAR_GUIDANCE=off|shadow|apply` (name kept; it now covers both designers). Default **off**.
`TAMAR_GUIDANCE_LOCALES=he` narrows to markets for a staged trial. `TAMAR_GUIDANCE_SCHOOL=off` removes the school
units (ablation). A market whose layer drifts from the core stays off.

**Decision: continuity (2) and vision (3) stay behind the switch, not default-on.** Reasons: the added cost is
estimated, not measured with a real model; the extra pictures change the budget reservation per call (protections
hold, but the margin per job shrinks); and the legacy requests baseline would have to be re-recorded. Turning them on
by default is one env change once the owner has seen real work.

## 3. Off is byte-identical (both markets, both paths) [M]

- `server/economy7d14/requests.test.ts` (he + it baselines), guidance tests, `studioGuidance.test.ts`,
  `pipeline7d8.test.ts`, `studio7d12.test.ts` (the studio dry regression), T1's `reach.test.ts`: pass.
- Full suite: **340 files, 2936 tests pass**. `npx tsc --noEmit -p .`: clean.
- Seeded capture, code before T2 (HEAD 188b0fd) vs after, switch off, owner chat + reduced path + economy path:
  **he 0 / 19 + 0 / 8 + 0 / 8 requests differ; it 0 / 19 + 0 / 8 + 0 / 8 differ**; designer tool definitions identical.
  (One real side effect was found this way and removed: a run key that consumed `Math.random()` shifted the team's
  shuffle with the switch off.)
- `design.test.ts`: unset, `off`, an unknown value and `shadow` give identical plan/produce prompts, systems and
  schemas, in Hebrew and Italian; shadow records ids only.
- The studio freeze fingerprint changes (pipeline, tools, glossary, school, library, adStages, llm are frozen files).
  Not refrozen here. Recommend adding `server/profession/` to `FROZEN` when refreezing.

## 4. Before / after, per stage, both markets, both paths

Captured with the scripted model (`CAPTURE_SEED=7`), switch off vs `apply`. Characters and pictures are **[M]**;
dollars are **[E]** worst case with no cache at Opus input $4/M, Hebrew 2.5 and Italian 3.5 characters a token,
1,750 tokens a picture; output adds about 300-600 tokens in produce and fix (+$0.01 a job) **[E]**.

### Owner chat (the real path: owner -> designer)

| Stage | Knowledge available | Retrieved (code, no model) | Reached the designer: before -> after | Pictures | Earlier decisions kept | Added cost [E] he / it | Proven / needs a real model |
|---|---|---|---|---|---|---|---|
| open: start_ad_job | 23 live core cards (+1 Hebrew local), school (~900 KB with refs and handbook), refs, handbook | brief card(s) by signal (no_photo or new_work) + 2 school units | tool result only -> + card + 2 units (he +1,040 / it +1,231 chars) | owner photo (unchanged) | brief saved in the job | +$0.014 / +$0.012 for the open stage (9 calls) | wiring proven; whether she uses it: model |
| open: ask_concept_team | same | choose card(s), code style-word test on the saved concepts | + card, test result, the overrule rule (he +1,337 / it +1,576) | unchanged | concepts saved | (in the line above) | proven |
| open: recall_design_knowledge | school, refs, handbook | he: Hebrew stems + handbook search; both: sketch-era words read literally; record of what came back, logged with size | + handbook section when it matches (he) | - | recall kept per business/job | ~0 | "טביעת אצבע על ספל" now finds M042 [M] |
| make (job card) | as above + what recall returned | compose cards (<= 2), 2 units not already recalled, digest of recall (<= 6 x 220 chars) | before: brief, photo reading, chosen concept + why, method + why, ref ids -> + cards, units, digest, local conventions, fonts (he +4,312 / it +5,190) | owner photo (request) | concept + why, method + why (already), now also what she recalled | +$0.007 / +$0.006 | proven |
| fix (job card) | + last critique, her render | revise cards from the critique's structure and the measured render | before: verdict, gap, top fixes, NO render -> + **her render**, the full critique ordered by the biggest weakness, measurements, revise cards, self-look, overrule rule, digest (he +4,553 / it +4,666 per call) | **+1: her own render** (owner photo already there) | all of the above | +$0.029 / +$0.025 (2 calls) | picture delivered and counted in the loop's image reservation [O]; judging it: model |
| after fix | new render | the loop's critique tool (unchanged) | she sees the new render through the existing see-mark | unchanged | - | 0 | existing behaviour |

### Reduced path (pipeline) and the economy settings

| Stage | Retrieved | Reached: before -> after | Pictures (pipeline / economy) | Decisions kept | Added cost [E] he / it | Proven / model |
|---|---|---|---|---|---|---|
| plan | brief card + 2 units; system without the loop's tool names + "code runs the tools" | + he 1,041 / it 1,222 chars | owner photo / **+1 (owner photo; CONCEPT_PHOTO=0 no longer blinds her)** | - | +$0.002 (+$0.009 economy) | proven |
| produce | choose + compose cards (<= 2, shared cap with Prime Brains), 2 units, decisions so far with reasons, code style-word test, local conventions, fonts; schema + `idea_test`, `reading_order`, `overrule` | + he 3,587 / it 4,390 | owner photo / **+1** | concept + reason, method + reason | +$0.006 (+$0.013) | proven; she filling the fields: model |
| after compose | free measurements of the render (feed text size vs 22 and 28 px, focal contrast, blur order, text cover) | recorded as a step | - | - | 0 | measured on fixtures [M] |
| fix | revise cards, full critique ordered, measurements, self-look schema (`seen_first`, `offer_as_read`, weakness level/where/cause, one variable, fix/restart/stop, verdict, owner sentence), overrule | + he 3,584 / it 3,622 | her render / **+1** | all, with reasons | +$0.006 (+$0.013) | proven; the look itself: model |
| after fix | code decision clamps hers (action never stronger than code's, verdict never stronger than the critic's); new render measured; no visual check on the final version = requirement unmet = not ready (the job's existing rule); her one-sentence note added to the owner message when not ready | recorded | - | - | 0 | proven on scripted rounds |

Per job, worst case: chat **+$0.068 he / +$0.058 it**; pipeline **+$0.013 / +$0.011**; economy **+$0.035 / +$0.032**
(three pictures restored) [E]. No extra model call anywhere. Budget, cap and reservation code untouched; every
added picture goes through the existing image counting.

## 5. One professional improvement, traced from the core to both designers [M]

Change made (temporarily, then reverted): in `core.ts`, `design.compose.owner_photo` priority 50 -> 15 ("with the
owner's photo, keeping the product as photographed comes before price presentation"). One line, one file.
Seeded owner-chat capture, switch on, make stage (the job card):

| | Hebrew (Tamar) | Italian (Giada) |
|---|---|---|
| before | photo_weak + price_fact: "המדידה מצאה חולשה בצילום…", "מחיר הוא עובדה ולא קישוט…" | photo_weak + price_fact: "La misurazione ha trovato un punto debole…", "Il prezzo è un fatto, non un ornamento…" |
| after | owner_photo + price_fact: "שמרי את המוצר כפי שצולם…", "מחיר הוא עובדה…" | owner_photo + price_fact: "Il prodotto resta com'è stato fotografato…", "Il prezzo è un fatto…" |

The same choice in both markets because selection reads only the core; each market says it in its own words. A
test checks the general case: for 40 signal combinations x 4 stage groups x 2 caps, both markets select the same
core card ids.

**What stays local:** the wording of every card and heading; fonts (Hebrew-capable families vs the Latin set);
reading direction and bidi; currency and number conventions; italic; headline case and accented capitals; copy
length; the Hebrew-only `mixed_script` signal and card; Hebrew stems and the Hebrew handbook search. **What is
shared:** ids, signals and their sources, priorities, pairs, the cap, the school units (English), the judgement
procedure, the measurements, the full-critique order, the self-look, the visual-check rule.

## 6. Judgement (owner items 4 and 5)

- Principle or its opposite: each card carries its pair's condition (T3's 15 pairs, `judgment.ts` PAIRS).
- One idea: the style-word test runs in code on the saved concepts and its result is given; she writes `idea_test`.
- Independent judgement: she may overrule a teammate's concept or copy, or a principle given to her, only with a
  professional reason **and** a worthy alternative (`overrule` field in produce and fix, `reject_concepts` in chat).
  Recorded in the job's steps. Alon's and Adi's definitions are unchanged.
- Self-look before the critic's verdict, single biggest weakness (material first), one variable, fix / restart / stop,
  "not good enough". Code computes its own decision and clamps hers; her verdict can never beat the critic's.
- Not built: a separate pre-critic look in a new model call (would be a new call site; owner decision).

## 7. Vision (owner item 3)

She now sees: the owner's photo in plan/produce even with `CONCEPT_PHOTO=0` (economy); her render plus the full
critique before every fix in both paths (chat: new; pipeline: already the render, now the full critique); after a
fix, the new render's measurements (pipeline) or the new render itself (chat, existing see-mark). A final version
without a render, a critique and the code measurements is not ready. **Not built:** a designer's own look at the
post-fix render in the pipeline (needs one more vision call, about $0.03-0.05 [E]); today the critic's comparison
and the free measurements stand in.

## 8. Continuity (owner item 2)

At every stage: relevant knowledge (cards + 2 school units chosen by stage and signal, recall digest), verified
facts (delivery facts, already in every request), earlier decisions with reasons (job card; pipeline produce/fix).
Never the 900 KB: at most 2 cards, 2 units, 6 digest lines. Every selection and every recall is logged with ids,
sources and size (`design_guidance_log`: workspace, locale, path, stage, mode, signals, card ids, sent ids, sources,
units, reason, Prime Brains share, chars, evidence = unknown when sent).

## 9. Chat findings a-f, gaps G1/G2/G6/G7

a carried (digest) · b done (render + full critique) · c done (units per stage) · d done for Hebrew (stems,
handbook); Italian has no stems and no Italian handbook to search · e decoupled for the designer only, defaults
unchanged · f **not changed**: the CEO's tools tell her to use `ask_teammate`, which the CEO lacks; peer hand-off
is blocked there; T5 owns the hand-off interfaces · G1 done · G2 done (loop tool names removed from the reduced path's
system under apply) · G6 sketch-era glossary words read literally in her recall under apply, both languages (the
glossary itself unchanged for everyone else) · G7 done (fix-specific cards and the full critique).

## 10. Thresholds

Not changed. The measurements report both the format check (22 px post/portrait, 28 px story/reel) and 28 px.
The owner approved 28 px as binding; T5 owns that change.

## 11. Not proven

That either designer reads, weighs or applies any card; quality of any ad; real token counts and cost; whether the
Italian wording reads as native to an Italian art director (needs an Italian professional's review); whether the
Italian local conventions match how Italians read feeds (written from professional practice, not from data);
behaviour with Prime Brains on and a real model.

## 12. Decisions needed

1. Default-on for vision and continuity after the blind test (section 2).
2. A designer's own look at the post-fix render in the reduced path: one more vision call per fix.
3. An Italian reviewer for `locales/it.ts`.
4. Refreeze including `server/profession/`.
5. CEO -> designer hand-off (finding f) with T5.

## 13. Evidence and acceptance

- `evidence/` (`scripts/tamar/T2-evidence.mts`): two repo fixture businesses (bakery, he; pizzeria, it), a source and
  a guided **scripted** layer document each, same engine, 1080x1080, plus code measurements. **Wiring and engine
  demonstration, not the designers' work.** The measurements are honest: the Hebrew guided version still fails the
  blur order (the dark band outweighs the offer).
- Acceptance tests, one per market: `ACCEPTANCE.md`.
- Card table: `CARDS.md`. Hebrew summary: `SUMMARY.he.md`.
