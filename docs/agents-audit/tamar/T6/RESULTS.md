# T6: the designer's review of the actual result after a fix, on the reduced path (Tamar he, Giada it)

Local only, scripted model only, nothing spent, nothing pushed or deployed. A fake model proves wiring and code
decisions, never that either designer judges well. Neither designer is ready.

Labels: **[M]** measured here (captures, tests), **[O]** observed in code, **[E]** estimated.

## 1. What runs after a fix today (traced in code [O], confirmed in captures [M])

The reduced path is `runPipeline` (`server/modules/design/pipeline.ts`). After her fix call:

1. `revise_layers` renders the fixed piece and runs the measured check (techCheck, T5 readability gate).
2. `autoCritique` (tools.ts, on unless `DESIGN_AUTO_CRITIQUE=0`) runs `critique_design` on the new render as a
   **comparison** with the version it fixed (7D.10), passing the fix's goals and what code measured.
3. The smart critic policy (`critiquePolicy`) and the caps decide whether it runs: not on a render whose check
   still blocks; not again on a picture already critiqued; not after a round already judged ready; at most
   `PIPELINE_FIXES` comparisons per piece (their own count, so `STUDIO_TRACK=professional` does not block it); at most
   6 critiques per task; and the critic pair only when the money left pays both calls.
4. When it runs: the blind viewer sees the post-fix render (full size and 390 px feed size); the judge sees the
   post-fix render, the pre-fix render (as A/B in a random order) and the owner's original photo, with the goals and
   the measurements. Code then picks the delivered version (`chooseVersion`: material defects first, then the
   critic's outcome) and whether it is ready.
5. With `PIPELINE_FIXES=1` (the default) the loop ends there. **Before T6 no designer call ever followed: on the
   reduced path she never saw her post-fix render, nor the critique of it.**

| Setting [M: captures, he and it identical in shape] | Fix runs? | Post-fix critique | Who sees the post-fix render |
|---|---|---|---|
| reduced path, cap $2 | yes | blind (2 pictures) + judge (3 pictures: after, before, owner photo) | the critic only |
| economy (`STUDIO_TRACK=professional`, Sonnet blind viewer, `CONCEPT_PHOTO=0`) | yes | the same (its own comparison count) | the critic only; with switches off her fix call has **no picture at all** (CONCEPT_PHOTO blinds her; T2's apply fixes that) |
| cap $0.60 | no: "the money left cannot pay the fix and its comparison" | none | nobody: the first critique is the final check, the piece is a draft |
| cap $0.45 | stops after the concepts | none | no piece |
| `PIPELINE_FIXES=2` | a second fix **call** is made, but its render is refused by `MAX_ROUNDS_PER_PIECE=2` ("already has a first round and one fix") | only one post-fix critique | the second fix call is the only place she could see it, and it is paid for a change that cannot be rendered |

## 2. Can the existing re-critique provide the review? Yes for the review, no for her own look

- **The review itself: yes, at no extra call.** It already looks at the actual post-fix render and compares it with
  the pre-fix render and the owner's photo. T6 reads that stored round in full and turns it into her decision with
  the shared core's judgement (`decideAction`, material first): **accept**, **fix again**, **restart** (the critic
  says the idea fails or sends it back to the team), or **stop as "not good enough"**. The decision is recorded as a
  step and, when the piece is not ready, said to the owner in the market's own words (`afterFix` in each locale).
- **Her own look: only with a call.** With `PIPELINE_FIXES=1` no designer call follows the fix, so nothing she sees
  can include the post-fix render. A second fix round is not a free way to get it: the per-piece render cap refuses
  its change, and it costs a full fix call (about $0.14 [E, T1 LIMITS L6]). So the extra look was built, behind its
  own switch, off.

## 3. What was built

All in the shared core (`server/profession/design/postfix.ts`, one file for both markets); only the owner-facing
lines are per market (`afterFix` in `locales/he.ts` and `locales/it.ts`, written natively; the type forces both).

**A. No new call (`TAMAR_GUIDANCE=apply`):**
- `postFixReview`: after every rendered fix, the stored round of the post-fix render: which pictures the critic saw,
  verdict, outcome, scores before/after, publishable, material defects per version, goals met, new problems, the
  version code will deliver and whether it is proven ready, and code's decision. Recorded as step `post_fix_review`
  and in `design_guidance_log` (ids and labels only). If the critique did not run, the reason is named (smart
  critic policy, a cap, money, a blocking check).
- When another fix call follows (`PIPELINE_FIXES>=2`), that call is her look: it gets the full review
  (`postFixText`: comparison, goals, new problems, the full critique ordered by the biggest weakness, the delivered
  version and code's decision) and **three pictures: her post-fix render, the version before it, the owner's photo**.
  Rounds left now include the per-piece render cap, so code no longer asks for a render the cap refuses.
- The owner message, when not ready: the decision's line (`stop` / `restart` / `fix`) in Hebrew or Italian.

**B. One extra call, `TAMAR_POSTFIX_LOOK=off|apply`, default off** (separate from `TAMAR_GUIDANCE`, and active only
where `TAMAR_GUIDANCE=apply`, since it uses the core and the market layer):
- When the last fix rendered and no call of hers has shown her that render, one structured call
  `design_postfix_look` (route `advanced` = the main model; registered in `routing.ts` and `callSites.ts`). Pictures:
  **1 her post-fix render, 2 the version before it, 3 the owner's photo** (768 px, the designer's own accessor, so
  `CONCEPT_PHOTO=0` does not blind her). Text: the revise-stage card(s) in her market's words (N6 cap kept, the
  `design.revise.compare` card fires on the comparison), up to 2 school units, the full review, the free measurements
  of the post-fix render, and the look procedure. Her answer: what is seen first, the offer as read, better / same /
  worse than before, the product against the owner's photo, the biggest weakness, action (accept / fix / restart /
  stop), verdict, reason, one sentence for the owner. Field names avoid `verdict`, `changes_json`, `comparison`.
- **Clamps (code):** her action is never stronger than the review's decision; her verdict never stronger than the
  critic's on the delivered version, and never "ready" unless the delivery rule proves it. She can only hold back:
  her "not good enough" on a critic-ready version keeps it a draft, with her sentence (independent judgement).
- **Visual check rule:** with the look on, a fixed piece is ready only if she saw its post-fix render (in a fix call
  or in the look); T2's rule (rendered, critiqued, measured) still applies.
- **Money:** nothing is reserved ahead and the fix and critique pre-checks are unchanged (the look comes last and can
  never take money from them). Before the call, code checks the tightest level's headroom in the piece's scope
  against the call's least useful size (1,500 output tokens); then `generateStructured` reserves its full worst case
  like every call, inside `design:<subject>` (it counts toward the piece cap, as the critic does). If the money
  cannot pay it, no call is made, step `postfix_look_not_run: budget: …`, and the owner reads in their language that
  her look at the final version did not happen because the job's budget was not enough: **the work stays a draft**.

**Also fixed (apply only):** T2's fix hook used the first render's measurements at every fix (stale after a fix);
it now uses the latest render's. The pipeline's end wrote "the owner asked for an AI picture" whenever any
requirement was unmet; it now writes it only for the AI picture (a step label, not a request).

Not touched: budget, caps, levels, reservation, the fix and critic pre-checks, `MAX_ROUNDS_PER_PIECE`,
`PIPELINE_FIXES`, the critic and its policy, techCheck and the T5 gate, peers, prices, plans.

## 4. Before / after, reduced path, both markets (captures, `CAPTURE_SEED=7`, scripted) [M]

| Stage | Knowledge available | Retrieved (code, no model) | Reached the designer: before -> after | Pictures she got | Earlier decisions kept | Added cost [E] | Proven / needs a real model |
|---|---|---|---|---|---|---|---|
| fix (unchanged by T6) | as T2 | as T2 | as T2 | her render (1) | as T2 | 0 | as T2 |
| after the fix: critic | the post-fix round | none (existing call, unchanged) | nothing -> nothing (it is the critic's call) | critic: after + feed; after + before + owner photo | - | 0 | wiring |
| after the fix: review (apply) | the stored round in full | the whole round, the delivered version, code's decision | nothing -> recorded step + owner line when not ready | - | goals of the fix, the chosen concept (job) | 0 | decision proven on scripted rounds |
| her look (apply + look) | the round, the measurements, the revise cards, school | revise card(s) by the round's signals (<= 2 with Prime Brains), 2 units, the review | **nothing -> the full review + her own look (he 4,248 / it 4,409 chars of prompt)** | **0 -> 3: post-fix render, pre-fix render, owner photo** (9,405 / 9,462 / 6,123 bytes) | concept, goals, her fix's rationale (in the review) | +$0.04-0.07 per fixed job | pictures and text proven; whether she judges well: model |
| second fix call (`PIPELINE_FIXES=2`, apply) | the same | the same | the bare critique -> the full review | 1 -> 3 (same three) | as above | 0 extra pictures' cost ~+$0.005; the call itself exists today | proven; its change cannot be rendered (cap) |

Requests compared request by request (ids, clock hour and the A/B flip normalised):

| Comparison | he | it |
|---|---|---|
| all switches off: before T6 vs after T6, owner chat / reduced / economy / cap $0.60 | 0/19, 0/8, 0/8, 0/5 differ | 0/19, 0/8, 0/8, 0/5 differ |
| `TAMAR_POSTFIX_LOOK=apply` alone (guidance off) vs before T6, reduced / economy | 0/8, 0/8 | 0/8, 0/8 |
| `TAMAR_GUIDANCE=apply`, look off: T2 vs T6, reduced / economy / cap $0.60 | 0/8, 0/8, 0/5 | 0/8, 0/8, 0/5 |
| look on vs look off, reduced / economy / cap $0.60 | +1 request (the look) / +1 / 0 (no fix, no look) | the same |

Evidence: `evidence/captures.json` (every request's kind, model, sizes and pictures, and the steps), the look request
as sent (`evidence/look-request.he.txt`, `.it.txt`), the existing post-fix critic request (`evidence/postfix-critic-judge.*.txt`).

## 5. Tests (`server/profession/design/postfix.test.ts`, 21 tests, scripted model, both markets) [M]

- Off: a full run (plan to the post-fix critique, 8 requests) is identical with `TAMAR_POSTFIX_LOOK` unset, `off`,
  `apply`, `APPLY` or junk while `TAMAR_GUIDANCE` is off; no look call; no review step.
- Apply, no new call: the post-fix critique had 3 pictures; the review names after / before / owner photo; take_fix
  -> accept, ready; neither_ready with no round -> stop, the market's `stop` line (never the other market's);
  idea_fails -> restart.
- Look on: exactly one extra call; its pictures are byte-equal to the post-fix render, the pre-fix render and the
  owner's photo, in that order; its prompt has the review, the measurements and the `design.revise.compare` card in
  her market's words only; verdict and action clamped; her "not good enough" keeps a critic-ready piece a draft with
  her sentence; the money short -> no call, draft, the market's `lookBudget` reason; economy settings -> the
  post-fix critique still runs and all three pictures reach her.
- `PIPELINE_FIXES=2`: the second fix call gets the review and the same three pictures; code sees no render round
  left (stop), does not try the refused render, and pays no extra look.
- Registry: the route and the call site exist; the look's fields cannot be read as a critic's or a fix's answer.
- Full suite: **344 files, 2,981 tests pass**, including the request baselines (`economy7d14/requests.test.ts`), the
  studio dry regression (`studio7d12.test.ts`), `pipeline7d8`, `studioGuidance`, `callSites`, T2's `design.test.ts`.
  `npx tsc --noEmit -p .` clean.

## 6. Budget impact of the look (only when `TAMAR_POSTFIX_LOOK=apply`)

Measured inputs:
- Request size [M, scripted capture]: system 2,769 chars (he) / 3,304 (it); prompt 4,248 / 4,409 chars with the
  fake critic's short placeholders; 3 pictures at 768 px; `max_tokens` 4,000; Opus 5.5.
- Prices [O, `server/llm.ts`]: $4 input, $20 output, $5 cache write per million tokens.
- The critic pair $0.091-0.097 [M, 7D.4]; a designed ad $0.687 [M, 7D.3 ledgers with the 7D.4 patches, via 7D.17
  N9]; a fix call about $0.14 [E, T1 LIMITS L6]; 40 designed ads a business a month [E, 7D.14 T2 forecast]; the
  designer + critic line $27.48 a month [7D.14 T2]. In the 7D.4 acceptance 2 of 3 jobs reached critique and fix [M].

| | he | it |
|---|---|---|
| input text, with a real critique (+~2,500 chars over the placeholders) [E] | ~3,800 tokens (2.5 chars a token) | ~2,900 (3.5 chars a token) |
| pictures: 3 x ~630 tokens at 614x768 [E], up to 3 x 1,750 (T2's conservative figure) | 1,900-5,250 | 1,900-5,250 |
| output at medium effort [E] | 800-1,500 | 800-1,500 |
| **cost of one look [E]** | **$0.039-0.066** | **$0.035-0.063** |
| reservation held while it runs [O: worstCase in code] | ~$0.12-0.13 | ~$0.12 |
| least headroom for it to be made [O] | ~$0.07 | ~$0.07 |

- Per job **[E]**: +$0.04-0.07, only in jobs whose fix rendered (none when the fix is not paid, as at a $0.60 cap).
  That is +6-10% on a $0.687 designed ad.
- Per business a month **[E]**: 40 ads x 50-100% with a fix x $0.04-0.07 = **$0.80-2.80** (central ~$1.50:
  2/3 with a fix x $0.055), +3-10% on the $27.48 designer + critic line.
- Against the alternative: a second fix call is ~$0.14 [E] and cannot render its change under today's cap.
- T4's certification caps ($1.50 a case) cover it with room; at a $1.00 cap the real runs stopped near $0.59
  [M, T4] before any fix, so the look would not be reached there either.
- **Nothing here is measured with a real model.** The first real run should record the look's usage per call.

## 7. Not proven

That she looks well, compares honestly, or writes a useful owner sentence; real token counts and cost; whether
Italian owner lines read as native (part of the Italian review package); the review on a real critic's long text.

## 8. Decisions for the owner

1. `TAMAR_POSTFIX_LOOK` stays off. Turn it on (with `TAMAR_GUIDANCE=apply`) only for a blind-test arm you approve;
   expected +$0.04-0.07 a fixed job [E]. No spending is approved now.
2. Keep `PIPELINE_FIXES=1`: a second fix call cannot render under the per-piece cap and costs about twice the look.

## 9. Reproduce

```
npx vitest run server/profession/design/postfix.test.ts --testTimeout=120000
CAPTURE_SEED=7 CAPTURE_LOCALE=he TAMAR_GUIDANCE=apply TAMAR_POSTFIX_LOOK=apply npx tsx scripts/tamar/capture.mts <out> --only=pipeline-off,pipeline-economy,pipeline-cap-060
```
(`CAPTURE_LOCALE=it` for Italian; drop the switches for off. The capture now labels the look as `postfix_look`.)
