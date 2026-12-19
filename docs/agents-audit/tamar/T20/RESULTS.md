# T20 · "Not publishable" blocks "ready" in both modes (owner decisions 5, item 3)

Base `1d22f4d` (claude/stoic-babbage-5od09h). Tags: [M] measured, [O] observed in code, [E] estimated. Scripted
model only: no paid call, no push, no switch turned on for any business. Nothing here says Tamar or Giada is ready. A
fake model proves wiring, not quality.

## What changed

The owner approved fixing, locally, the defect where an ad could be shown as ready although the critic ruled it not
publishable, also with `TAMAR_GUIDANCE` off. T18's rule now applies in every mode, so it holds in both arms of the
blind test (off and apply).

| Where | Before (T18) | T20 |
|---|---|---|
| `blindCritic.ts` `effectiveJudgement` | the publishable gate under apply only | the gate in every mode. `ready_for_owner` together with `ad.publishable: false` reads as `fix_first`, with `NOT_PUBLISHABLE_NOTE` kept. This one function serves the stored critique, the smart-critic policy and `versionsOf`. |
| `delivery.ts` (`versionsOf`, `judgeSelection`, `chooseVersion`) | went through the gate, so apply only | the same code, now in every mode. A round stored before the rule, or by off mode before T20, is read the same way (existing businesses: a read-time rule, no data rewritten). |
| `finish_ad_job` result (`adTools.ts`, unchanged code) | "ready for the owner" in off mode | "Not finished as ready: … the critic answered that it cannot be published as it is" in both modes |
| `ownerMessage.ts` actions and line | apply: a draft offers view, ask_fix, reject. Off: approve was offered to a draft | every mode: approval is offered **only for a ready version**. A draft, and a not-ready piece the owner rejected or sent back, gets view, ask_fix, reject, plus the line "nothing was sent … not ready to be approved for publishing" |
| `ownerMessage.ts` approved state | only `decide_piece` (job status) reached it | `approve_piece` (the piece's own status `approved`/`exported`/`sent`/`published`) reaches it too. Both are owner-only tools: permission is checked at run time, and they never run in a routine (`agents.ts` OWNER_DECISIONS, APPROVAL_TOOLS) |
| `tools.ts` `autoCritique` wording | apply only | **still apply only** (decision below; only the comment changed) |

### Decision: the no-repeat-critique and critique-id improvements stay behind apply

They are not part of the readiness fix, so they were not moved.

- **No repeat critique.** This is already unconditional in code. `critiquePolicy` returns the stored critique of the
  same picture with 0 calls in every mode. Measured again: `askedAgain: 0` in he/it × off/apply (`evidence/readiness.jsonl`).
- **What stays apply-only** is wording in the render result:
  - dropping "Then run critique_design on picture X";
  - the label `CRITIQUE dc_… (round N, picture M)`.
- Neither decides "ready". The gate does that, and `finish_ad_job` refuses the contradicting case in both modes even
  with the old wording.
- Moving the wording would rewrite **every** auto-critiqued render result in the off arm, including the ordinary
  cases where the critic does not contradict itself. That widens the control arm's change beyond what the owner approved.
- It stays a candidate for the blind test's apply arm, or for a separate owner decision.

## Tests: he and it, off and apply [M]

`server/modules/design/tests/t18readiness.test.ts` now has 25 tests, 6 per market × mode plus the gate test. All pass
(`evidence/t18readiness-after.txt`). Each statement is tied to one job, piece, file and critique id
(`evidence/readiness.jsonl`).

| Case (scripted critic) | Path | he off | he apply | it off | it apply |
|---|---|---|---|---|---|
| defect: ready_for_owner + publishable no | chat (`finish_ad_job`) | `not_ready`, draft, view/ask_fix/reject, reason line | same | same | same |
| defect | reduced (pipeline's verdict read + code close) | verdict `fix_first`, `not_ready`, draft | same | same | same |
| fine draft: fix_first | chat and reduced | draft; after ask_fix → `fix_asked`, after reject → `rejected`, never approve | same | same | same |
| ready + publishable | chat and reduced | `ready`, ready_for_approval, view/approve/reject/ask_fix; the piece stays `in_review` (nothing approved by finishing) | same | same | same |
| owner approves | `decide_piece` or `approve_piece` | approved_for_publish, view/send/export | same | same | same |
| critic calls / asked again | — | 2 / 0 | 2 / 0 | 2 / 0 | 2 / 0 |

Only the render wording differs by mode (asserted: off keeps "Then run critique_design" and the unlabelled CRITIQUE
header; apply has the id).

**Fail-first with the switch off.** The same test file was run on a copy of base `1d22f4d`
(`evidence/failfirst-base-1d22f4d.txt`): 15 failed, 10 passed.

- Every off case of the defect fails at base, in he and it. For example, finish says "Job …: piece … ready for the
  owner" and the reduced path's verdict is `ready_for_owner`.
- Two apply cases also fail at base:
  - a draft the owner sent back (`fix_asked`) was offered approve;
  - `approve_piece` did not reach approved for publishing.
- After T20 all 25 pass.

## Actions really available to the owner [O, M]

| State | Offered in the owner message (he / it, chat and reduced path, both modes) | Tools that can change it |
|---|---|---|
| draft (also `fix_asked` / `rejected` when not ready) | view, ask_fix, reject. "לא נשלח כלום. אפשר לראות אותה, לבקש תיקון או לדחות אותה. היא עוד לא מוכנה לאישור לפרסום." / "Non è stato inviato nulla. Puoi vedere l’annuncio, chiedere una correzione o rifiutarlo. Non è ancora pronto da approvare per la pubblicazione." | chat: `decide_piece` (fix / reject), `approve_piece` |
| ready for approval | view, approve, reject, ask_fix | chat: `approve_piece`, `decide_piece` |
| approved for publishing | view, send, export | reached only by `approve_piece` / `decide_piece approve`. Those tools are given only to the top agent (no parent) in the owner's own chat (`ownerFacing && byOwner`, `agents.ts`), are permission-checked when they run, and are removed in routines. The designer has neither (her captured tool list) |

- **Reduced path** (`pipeline.ts`): no owner tool runs. The job is closed by code as ready or not_ready, and the piece
  stays `in_review`. Nothing is approved without the owner.
- **Left as is** (an owner decision, not changed here):
  - The owner can still approve a draft by asking for it explicitly in chat. `approve_piece` accepts any `in_review`
    piece. This is the owner's own approval, so it is allowed by the rule, but it is not offered.
  - `list_pieces` shows `in_review` for both drafts and ready pieces, so the CEO model cannot tell them apart from that
    tool alone. Changing it changes owner-chat requests.
- The line for the approved state still reads "nothing was sent; you can approve…". The closing message is written at
  the close of a job, before any approval, so no product path reaches that line today.

## Request changes in off mode, both markets [M]

Method: `scripts/tamar/capture.mts`, all 11 scenarios, `CAPTURE_SEED=7`, he and it, base copy vs T20.

- Noise floor: base vs a second base capture differs in 0 of 356 keys.
- Hash baselines: `evidence/requests-off-before-t20.json` and `evidence/requests-off-t20.json`.
- Diff by key: `evidence/request-keys-off.txt`.
- Every changed span: `evidence/request-diff-off.txt`.
- Scripts: `evidence/reqdiff.mjs` and `evidence/reqhash.mjs`.

| | Keys | Changed |
|---|---|---|
| off, he + it | 356 (requests + tool lists) | **74**. 282 identical. All tool lists identical |
| apply, he + it | 356 | **0** |
| `server/economy7d14/requests.test.ts` (7D.14 stored baseline, first turn of every agent) | 61 per market | 0, passes, file unchanged |
| `server/tamarT19/heLanguageRule.test.ts` (244 first-turn hashes) | 244 | 0, passes |

The 74 keys are the same in he and it (37 each). They are only in the chat scenarios, at the requests after the
second critique (the fix, where the scripted critic answers ready + publishable no).

| Scenario (he and it) | Keys | How |
|---|---|---|
| chat-owner-direct, chat-stages-off, chat-guidance-apply | #16-#18 | #16: the critique text, `Verdict: ready_for_owner` → `Verdict: fix_first` with the note appended to the gap line. #17-#18: the same, and the `finish_ad_job` result "Job …: piece … ready for the owner …" → "Not finished as ready: the fix (critic: take_fix; before 5/10, after 6/10); the critic answered that it cannot be published as it is; no version is proven ready. Fix it if you still can, or deliver it as a draft…". `maxTokens` 16000 → 6000 at #17-#18 (the job stays open in the fix phase, so the output budget keeps money for it). #18's follow-up turn now carries the open job's card |
| chat-ceo-delegated | #19-#22 | #19-#20 as above. #21 (CMO) and #22 (CEO): only `maxTokens` 16000 → 6000 and the stage label (`open` → `fix/fixes`), because the designer's job is still open |
| chat-price-profile, chat-price-said | #16-#28 (12 keys) | as above for turn 1. Turn 2 (the price follow-up) then runs inside the still-open first job (stage `fix/fixes` instead of `open`/`make`), so its requests, the critic's brief (#26) and the pictures follow from that |
| pipeline-off, -economy, -cap-060, -cap-045, -guidance-apply | none | requests identical. The outcome changes (below) |

**Why turn 2 moves.** The scripted model does not answer "Not finished as ready" by calling `finish_ad_job` again
with `left`. It never reacts. So turn 1's job stays open and the follow-up attaches to it. A real model is told to
deliver it as a draft. This is a scripted-walk consequence, and it is the same thing any not-ready job did before T20.

**Reduced path, owner message and status** (capture notes, off):

- pipeline-off, -economy and -guidance-apply in he and it go from `status ready` + "מוכנה לאישורך" / "pronto per la tua
  approvazione" to `status not_ready`, followed by:
  - the draft line;
  - the critic's reason ("לפי המבקר, במצבה הנוכחי אי אפשר לפרסם אותה." / "Secondo il revisore, così com’è non si può
    pubblicare.");
  - the next step;
  - the no-approval line.
- pipeline-cap-060 (already a draft at base) only loses "אפשר לאשר" / "Puoi approvare". At base, the off arm offered
  approval of a draft.
- The cost is identical in every scenario.

**Owner text in later requests.** The owner message enters a model request only as chat history after a budget stop
(the budget closer). There, a draft's last line now reads as above in off mode too.

## Not run here (the integrator runs them)

- **Studio dry regression** (`docs/agents-audit/7d15/baseline/studio-dry/run.log`), not run, as instructed. [E]
  - Expected to change in off mode, the same way pipeline-off did above.
  - With `--approve`, the scripted critic prefers the fix in the comparison, while its filler answers
    `ad.publishable: false`. T18 saw exactly this with apply (01 free: ready True → not_ready False).
  - So the `ready True` lines (01/03/04/05 free and ai, 02 ai-owner-yes: up to 9 of 14) are expected to become
    `not_ready False`, with the same cost and pictures. The 5 lines already not ready should stay the same.
  - To keep "ready is reachable" provable in the dry run: let the scripted critic answer `ad.publishable: true` on the
    fix it calls publishable (`scripts/studio-lab/phase7d8/scripted8.ts`, `--approve`). This is a fixture change, not
    made here.
- The full suite was not run.

## Checks run

- `npx tsc --noEmit -p .`: clean.
- vitest:
  - `t18readiness` (25);
  - `economy7d14/requests` (3);
  - `tamarT19/heLanguageRule` (4);
  - the files that import the touched modules: acceptance, visualTools, readability, pipeline7d8, pipeline7d10,
    markets, adStages, contactChannels, creative7d7, criticSplit, delivery, adJob, critic, render, t15, t15b,
    studioGuidance, tamarT1/reach, tamarT15/existing.
- 34 files, all pass. No test outside `t18readiness` needed a change.

## Files

- `server/modules/design/blindCritic.ts`: the gate in every mode.
- `server/modules/design/delivery.ts`: comments only (it already read through the gate).
- `server/modules/design/ownerMessage.ts`: approval offered only for a ready version; the approved state also reached
  by `approve_piece`.
- `server/modules/design/tools.ts`: comment only (the wording decision).
- `server/modules/design/tests/t18readiness.test.ts`: both modes, the reduced path, fail-first.
- `docs/agents-audit/tamar/T20/`: this file, SUMMARY.he.md, evidence/.

Boundaries kept: no change to cards, recall, the pipeline concept step, techCheck, readability, hand-off code or
`scripts/tamar/cert`.
