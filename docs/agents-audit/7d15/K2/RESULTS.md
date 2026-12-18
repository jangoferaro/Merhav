# 7D.15 K2: professional guidance in the studio (Tamar, Alon, Adi; the critic separately)

Brief step 4 ה. Local work only: no push, no Railway, no provider call, no key, no customer data. The sealed blind
cases were not opened, read or grepped. The five frozen studio briefs were used only as the input of the existing
dry regression (scripted model, fake picture service), as before.

## FROZEN FILES CHANGED (behind default-off switches)

Three files of the studio freeze changed. With the switches off (the default), every request they build is
byte-identical to before:

| File | Change | Off behaviour |
|---|---|---|
| `server/modules/design/pipeline.ts` | `studioAdvice(...)` appended to the plan, produce and fix prompts | returns `""`, removed by `filter(Boolean)` |
| `server/modules/design/concepts.ts` | `studioAdvice(...)` appended to the concept team's prompt (Alon + Adi) | same |
| `server/modules/design/blindCritic.ts` | the blind viewer's and the judge's prompts, behind **STUDIO_CRITIC_GUIDANCE only** | same |

Evidence:
- `check-freeze` (scripts/studio-lab/phase7d9/check-freeze.mts, run into scratch only): before this track the freeze
  already did not match (`server/modules/agents.ts`, `server/llm.ts`, changed by 7D.14, not by K2). After: the same two
  plus the three files above (`freeze-check.json`). `fingerprint.ts` was never run with a path; freeze.json is untouched.
- `fingerprint-compare.json`: the designer as the model sees it (system prompt and tools, he and it) and the model
  settings are **the same** before and after; only the three files' hashes changed.
- Dry regression, switches off: **14/14 identical** to `docs/agents-audit/7d12/studio/dry5/*.json` in status, ready,
  cost, pictures, file, model calls, stop reason, AI path and step sequence (`dry5-off-compare.txt`; runner
  `scripts/studio-lab/phase7d15/K2/dry5.sh`, comparer `compare-dry5.py`, output in the scratch folder
  `/tmp/claude-0/s/753500139127/scratchpad/7d15/K2/dry5-off`). One note: the step sequence is compared with
  repeated `choose_direction` steps counted once. The concepts are shown in a random order (directions.ts), so the
  scripted designer's choice is corrected by name in about 2 runs of 3; the 7D.12 reference and the 7D.15 baseline
  dry run show the same variation. It costs nothing (a tool, not a model call).
- The integrator should include `server/studio7d15/` in the next refreeze.

## Design

`server/studio7d15/studioGuidance.ts` (the studio's layer), `policy.ts` (thin adapter to the package, see below),
`principles.ts` (records for the knowledge system), tests in `studioGuidance.test.ts` (17).

- **Local choice, no model call.** At each stage code picks one package route from the stage and the job's known
  state, then at most two rules from it (`PROFESSIONAL_GUIDANCE_MAX_RULES=1|2`, default 2).
- **Cache.** The advice is appended at the END of the stage's user prompt. The system prompt is never touched. (The
  studio's structured calls carry no cache breakpoint today, `generateStructured` in llm.ts; so nothing is invalidated
  either way, and if a breakpoint is added later on the system, the advice stays after it.)
- **Switches** (server side; nothing a customer, a model or a free string says can set them):
  `PROFESSIONAL_GUIDANCE=off|shadow|apply` (K1's system switch, default off), `PROFESSIONAL_GUIDANCE_STUDIO`
  (studio-only override, for a trial while the system switch stays off), `PROFESSIONAL_GUIDANCE_STAGES` (per stage =
  per agent: plan/produce/fix = Tamar, concepts = Alon + Adi), `PROFESSIONAL_GUIDANCE_WORKSPACES` (per business),
  `PROFESSIONAL_GUIDANCE_STUDIO_ROUTES` (another creative route for a stage, validated: never sales, service, money,
  and the blind viewer only `review.blind`), `PROFESSIONAL_GUIDANCE_STUDIO_QUESTIONS=off` (ablation of the nine
  questions), and **`STUDIO_CRITIC_GUIDANCE` for the critic, which the system switch never turns on**.
  `setStudioModeResolver` lets the integrator route the creative stages through K1's per-business / per-agent /
  per-task registry; it cannot turn the critic on (tested).
- **Shadow** computes and records the selection (stage, route, ids, version, sizes; no prompt or customer content) in
  a bounded in-memory trace; prompts unchanged (tested through the real pipeline).
- **Guards.** The package's own guards are kept (port of select.mjs, checked equal on all 40 routes x 3 locales x
  5 modes x 6 guard states). Studio inputs: `policyChecked=true` (the stage runs inside an owner-requested ad job),
  `blocked=false`, `salesSuppressed=false` (the piece is the owner's own marketing material, not a message to a
  customer; publishing stays behind the owner's approval). A missing package = no advice, even in apply.

## 1. Where each principle went

| Stage (agent) | Package route | Rules (default) | Nine questions | Switch |
|---|---|---|---|---|
| plan: the brief and the question to the team (Tamar) | marketing.offer | benefit, proof | no (no work yet) | system / studio |
| concepts: insight, idea, copy's role (Alon + Adi, one call; also when Tamar's own loop calls the tool, directly or after the CEO hands her the job) | marketing.concept | audience, scene | yes (new ads) | system / studio |
| produce: art direction, method, layer document (Tamar), with the owner's photo | studio.art | presentation, layout | yes (new ads) | system / studio |
| produce, no photo (a made picture: illustration, AI, type) | studio.demo | visual, proof | yes (new ads) | system / studio |
| produce, adaptation (price, size, text) | studio.art | presentation, layout | **no** (keeps the campaign idea) | system / studio |
| fix after the critique (Tamar) | review.visual | layout, presentation | no (keeps the idea unless the critic says it fails) | system / studio |
| critic, blind viewer | review.blind | review (alone, no preamble) | no | **STUDIO_CRITIC_GUIDANCE only** |
| critic, judge | review.commercial | distinct, proof | yes | **STUDIO_CRITIC_GUIDANCE only** |

The questions (owner's words, verbatim in Hebrew; Italian is our translation, to be checked by a native speaker) come
with the owner's line on artistic freedom, verbatim, and one line of ours: they are for judgement, not a template or a
mandatory list, and a "no" is an honest answer: never invent a fact, number, testimonial or proof to make it "yes".
No creative solution, art direction, look, palette, layout or wording is written anywhere (7D.12 rule).

Mapped for K1's agent-loop selector, not wired here (`AGENT_LOOP_SUGGESTION` in principles.ts): designer in her chat
loop (studio.art / studio.demo by photo), creative planning a reel or film (studio.storyboard), copywriter (marketing.headline).

## 2. Expected behaviour changes (hypotheses, not shown by any run)

- Brief: fewer unsupported "unique" and "desire" claims; "unknown" where no fact supports one (the proof rule says
  reduce the claim without evidence). The existing prompt already asks for "unknown", so the change may be small.
- Concepts: insights that start from a situation the audience recognises, and ideas shown as a moment rather than
  stated; more concepts that can be told apart from a competitor's without the logo (question 6).
- Production with a photo: more attention to the phone-size reading path and to not altering the product; without a
  photo, a made picture is less likely to be presented as the real product.
- Adaptations and fixes: no pull toward re-concepting.
- Risk to watch: sameness (every ad a "scene" with a hand and the product). The freedom line is in every creative
  stage, and the frozen critic already measures it (`tooSimilar`, and code-measured similarity to earlier pieces).

## 3. Before and after: SIMULATION (written by hand, not a model output, not evidence of quality)

Dummy business (a neighbourhood bakery, invented). What really changes is the prompt; the "after" columns are what we
expect a model might do, nothing more.

| Stage | Before (simulation) | After (simulation) |
|---|---|---|
| plan, field `unique` | "the best bread in the city" | "unknown" (no fact given), or a verified detail such as the baking hour if it is in the facts |
| concepts | three concepts, two of them a generic product hero with the headline as the idea | Alon notes for each concept which question it does not answer yet (e.g. "a competitor could run this one"), and one concept is replaced |
| produce, no photo | an AI loaf presented like a photo of the shop's bread | the same picture marked as an illustration in the rationale, no "our bread" claim on it |
| adaptation (new price) | unchanged | unchanged (no questions: the campaign idea stays) |
| critic | unchanged | unchanged (frozen in both arms) |

The actual advice text for each stage, he and it, is produced by `selectForStage` and its size is in
`cost-calculated.json`.

## 4. Critical review: adapted, deferred, rejected

- **Overlap.** The nine questions overlap the package rules (Q2 audience, Q3 scene/benefit, Q4 proof, Q5 visual,
  Q6 distinct, Q1/Q9 peak) and the existing studio prompts (concepts.ts already demands ideas that add to the facts
  and verified facts only; the critic already asks stopsScroll, emotionOrDesire, ideaOwnedByBusiness,
  wantsToContact). Adapted: two rules per stage plus the questions only where a work is made; the marginal effect may
  be small and must be shown by the blind comparison.
- **Tension.** `peak` (open on a surprising moment) vs Q9 (interesting without the effects) and `scene` vs "no
  repeated templates": kept, read as judgement; the freedom line travels with them.
- **Truth.** Q4 "is there credible proof?" could push invention in a small business with no proof: guarded in our
  line ("a 'no' is honest; never invent"), and the package preamble (facts, permissions first) precedes every rule.
- **Adapted:** produce chooses studio.demo instead of studio.art when there is no photo (the `visual` rule: an
  illustration is not shown as proof) — a local choice from the job's state.
- **Adapted:** no questions in adaptations and fixes (they would pull toward a new concept against the job's contract).
- **Separated:** the critic (review.blind, review.commercial, and the questions as criteria) is a separate switch and a
  separate experiment (package README §6).
- **Deferred:** studio.storyboard (reels/films are planned in Alon's agent loop, not in this pipeline: mapped for K1);
  marketing.sensitive (needs a trusted "sensitive subject" state; no classifier call allowed); marketing.headline for
  Adi (a validated per-stage override for a test, not the default).
- **Rejected for the studio:** every sales, outbound, service, operations and owner route (the override refuses them).
- **Markets.** Rules and questions go in the business's language. Layout positions follow the design and the language
  (rtl/ltr), never a fixed place. Nothing about Italy may be concluded from a Hebrew test (package README).

## 5. Added cost (CALCULATED, not measured)

`cost-calculated.json`, from `scripts/studio-lab/phase7d15/K2/measure.mts`: characters / 2.5 per token (the product's
safe-side rule, Hebrew-heavy; it over-states Italian), list input price of the routed model (claude-opus-5-5, $4/M).

| | Hebrew | Italian |
|---|---|---|
| plan | 149 tok, $0.0006 | 203 tok, $0.0008 |
| concepts | 349 tok, $0.0014 | 461 tok, $0.0018 |
| produce | 358 tok, $0.0014 | 478 tok, $0.0019 |
| fix (when it runs) | 151 tok, $0.0006 | 209 tok, $0.0008 |
| **one new ad with one fix** | **~1,007 tok, ~$0.0040** | **~1,351 tok, ~$0.0054** |
| critic, only if its own switch is on (per critique pair) | 404 tok, $0.0016 | 537 tok, $0.0021 |

Against the dry run's calculated $0.575 per ad (7D.12/7D.13), the input side is under 1%. Not measured: a change in
OUTPUT length (output is 5x the input price; +5% output on ~16k output tokens per ad would be ~$0.016, four times the
input addition). No model call is added; no cache is invalidated (advice after the system; the studio's structured
calls carry no breakpoint today).

## 6. Tested, and what still needs proof

Tested (scripted model, no money):
- `server/studio7d15/studioGuidance.test.ts`, 17 pass: the port equals the package selector everywhere; off (unset,
  "off", unknown values) and shadow are byte-identical through the real pipeline (plan, concepts, produce; system
  and prompt); apply in **Hebrew and Italian** appends exactly the stage's advice at the end and nothing else (plan
  and concepts compared byte for byte with the off prompt; produce by suffix, since its concepts are shuffled); the
  right rules per stage; the nine questions verbatim, only in concepts and production; no photo → visual+proof;
  adaptation → no questions; fix → review.visual, no questions; per-stage, per-business, one-rule and studio-only
  switches; route override refuses sales/money/blind changes; K1's resolver cannot reach the critic; the critic is
  byte-identical with the system switch on and changes only under STUDIO_CRITIC_GUIDANCE; Tamar's own agent-loop path
  (the `ask_concept_team` tool, which is what she calls when the owner or the CEO gives her the job) carries the same
  advice; the principle records are complete; the nine questions are read from the frozen critic's own fields
  (`nineFromCritique`), unmeasured ones never guessed (Q5 for stills, Q9, credible proof).
- Existing studio tests unchanged and green, run together with the new file: pipeline7d8, concepts, creative7d7,
  studio7d13, server/modules/design/tests (8 files), economy7d14/requests (the agents' request hashes of the 7D.15
  baseline): 14 files, 115 tests pass (17 of them new). Package tests: 133 pass. `tsc` clean.
- Dry regression off 14/14 identical. With `PROFESSIONAL_GUIDANCE=apply` also 14/14 the same outcomes
  (`dry5-apply.txt`, `dry5-apply-compare.txt`). The scripted model ignores the advice and its token sizes are fixed,
  so this shows only that every path (owner yes/no/no answer, AI failure, free instead, critic no) still ends the
  same way with the layer on. It is not a measurement of cost or quality.

Not proven:
- That any of this makes better ads. Only a blind real-model comparison can say (K3's harness; arms A and B differ
  only in this layer, the critic frozen in both).
- The CEO's full delegation chain through a real chat turn (tested to the tool the designer's loop calls, not the
  CEO's model turn).
- Output-length and latency effects (need real calls).
- The Italian questions' wording (needs a native reader).
- Shadow records are in memory only; writing them to the existing usage/trace table is for the integrator with K1.

## 7. Minimum recommended cap for a real studio experiment (CALCULATED)

Separate from the model-switch experiment, and separate from the critic experiment.
- **Pilot, guidance A vs B:** the five frozen briefs x 2 arms = 10 ads at ~$0.61 worst ad path (dry-run calculated)
  + a blind pairwise viewing of 5 pairs (~$0.06 each) ≈ **$6.4; hard cap $8**. Same model, same briefs, same tools,
  same critic. Transcripts shown to the owner before scores and costs.
- **Critic experiment (only after the pilot):** re-judge the same 10 renders with STUDIO_CRITIC_GUIDANCE off and on
  (~$0.093 per pair) ≈ $1.9; **hard cap $3**.
- Expansion (30 ads per arm, ~$37–40, cap $45) only if the pilot shows a consistent difference.

## Adapter for the integrator (K1's shared selector)

`server/studio7d15/policy.ts` is a faithful port of the package's `select.mjs` reading the package's `policy.json`
as received. The studio depends only on its `selectGuidance`, `POLICY_VERSION` and the rule texts. To use K1's
registry: replace the body of `policy.ts` with calls to K1's selector (same input/output shape as select.mjs), and,
for per-business / per-agent / per-task modes, call `setStudioModeResolver(...)` at startup. The critic stays on its
own switch either way.

## Files

- Code: `server/studio7d15/{studioGuidance,policy,principles}.ts`, test `server/studio7d15/studioGuidance.test.ts`.
- Frozen files touched (behind default-off switches): `server/modules/design/{pipeline,concepts,blindCritic}.ts`.
- Scripts: `scripts/studio-lab/phase7d15/K2/{dry5.sh,compare-dry5.py,measure.mts,fp-snapshot.mts}`.
- Evidence here: `cost-calculated.json`, `dry5-off-compare.txt`, `dry5-apply.txt`, `freeze-check.json`,
  `fingerprint-compare.json`.
