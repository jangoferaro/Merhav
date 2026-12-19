# T18 · Task 1: can an ad be "ready" when the critic says it is not publishable? (G149-G155)

Base `0ab84fc` (claude/stoic-babbage-5od09h). Tags: [M] measured, [O] observed in code, [E] estimated. Scripted model
only. No paid call, no push, no switch turned on anywhere. Nothing here says Tamar or Giada is ready.

## Finding: a real defect [M]

**Yes. The same version could be delivered as ready while the critic says it cannot be published as it is.**

- The critic's judge answers `verdict` and `ad.publishable` in one call, about one picture. The two can disagree.
- `commercialGate` moved a "ready" verdict back only on three commercial answers. It never read `ad.publishable`.
- `versionsOf` and `judgeSelection` (`delivery.ts`) mark a version ready on the verdict alone, when there is no
  comparison.
- In a comparison, the fix's own `ad.publishable` (same call, same version) was ignored too.
- The Giada capture showed exactly this. G151 `Verdict: ready_for_owner` and G152 `Publishable as it is: no` are the
  same critique of the same picture, the fix after `revise_layers`. `finish_ad_job` then returned
  `Job …: piece … ready for the owner, file 1080x1350 checked` (G155). Reproduced at base: `evidence/apply-diff.txt`
  (base side) and `evidence/failfirst-base-0ab84fc.txt`.
- The test that fails first: the same job, piece, file and critique id, in he and it, finish says "ready for the owner"
  at base (2/2 fail). It passes after the change (`evidence/failfirst-after.txt`).

## Three states, kept apart (product state)

| State | What proves it | What the owner can do |
|---|---|---|
| Shown as a draft | the job delivered `not_ready` (any version made) | view, ask for a fix, reject (apply); off: as before |
| Ready for the owner to approve | `ready`: technically clean, the critic's verdict ready, **and (apply) not "not publishable"**, and in a comparison publishable and meeting the brief | view, approve, reject, ask for a fix |
| Approved for publishing | only the owner's own decision (`decide_piece` / `approve`) | view, send to own WhatsApp, export |

`jobStatusMessage` now returns `state` and `actions` with the text (additive fields).

## The fix (behind `TAMAR_GUIDANCE=apply`)

It changes what the model reads: the critique text, the `finish_ad_job` result and the render's result. So it is behind
the existing switch. Off is byte-identical (below).

- `blindCritic.ts`
  - `publishableGate`: `ready_for_owner` with `ad.publishable === false` becomes `fix_first`. The reason is kept in
    `intentGap`.
  - `effectiveJudgement(ws, j)` applies it only with apply. It is used at the critique, in the smart-critic policy and
    when stored rounds are read (`versionsOf`), so a round stored earlier is read the same way.
- `delivery.ts`
  - `Version.unpublishable`.
  - `judgeSelection` and `chooseVersion` name the reason: "the critic answered that it cannot be published as it is".
- `tools.ts` (`autoCritique`, apply only, G149/G150)
  - The render's result no longer says "Then run critique_design on picture X" after the system already ran it.
  - The critique carries its id, round and picture: `CRITIQUE dc_… (round N, picture M)`.
  - A second request for the same picture was already free (the stored critique comes back, 0 calls). Measured again:
    0 calls.
- `ownerMessage.ts`
  - Apply: a draft is not offered for approval ("…not ready to be approved for publishing").
  - Apply: the reason line in the owner's language: it "Secondo il revisore, così com’è non si può pubblicare."; he
    "לפי המבקר, במצבה הנוכחי אי אפשר לפרסם אותה."
  - A delivered version that was not publishable is not read as ready.

## Simulation, both markets [M]

Source: `server/modules/design/tests/t18readiness.test.ts` (9 tests) and `evidence/readiness.jsonl`. Each line names
the job, piece, file and critique id.

| Case (scripted critic) | Market | Switch | Selected file | Delivered | Owner state | Actions | Critic calls / asked again |
|---|---|---|---|---|---|---|---|
| ready + not publishable (defect) | he, it | apply | the one piece, 1080x1350 | `not_ready`, after "Not finished as ready: the critic answered…" and `left` | draft + reason line | view, ask_fix, reject | 2 / 0 |
| fix_first (a fine draft) | he, it | apply | same | `not_ready` | draft | view, ask_fix, reject | 2 / 0 |
| ready + publishable | he, it | apply | same | `ready` | ready_for_approval, then approved_for_publish after the owner approves | approve… / send, export | 2 / 0 |
| defect | he, it | off | same | **`ready` (unchanged old behaviour)** | ready_for_approval | approve… | 2 / 0 |

Real chat path, apply (`evidence/apply-diff.txt`): the capture's second critique (take_fix; ready_for_owner;
publishable no) now ends `Not finished as ready: the fix (critic: take_fix; …); the critic answered that it cannot be
published as it is` in he and it. At base apply it was "ready for the owner".

## Switch off: unchanged [M]

- Captures base vs T18, he and it, 7 scenarios (chat direct, via CEO, stages off, price follow-up, pipeline off,
  economy, cap 0.60): **0 requests differ, all tool definitions identical** (`evidence/identity-off.txt`).
- `server/economy7d14/requests.test.ts` passes.
- Studio dry regression (`scratchpad/t18/run-dry-t18.sh`, output `scratchpad/t18/dry5`): **14/14 lines identical** to
  `docs/agents-audit/7d15/baseline/studio-dry/run.log` (`evidence/dry5.log`). Run before the coordinator's process change.
- With apply, one dry business (01 free) went `ready True` to `not_ready False`.
  - Why: the scripted critic's filler answers `ad.publishable: false` while it marks the fix publishable in the
    comparison.
  - The new rule now treats that self-contradiction as not ready. It is a readiness change, legitimate under apply.

## Giada review: owner messages applied (G263-G281, `ownerMessage.ts`)

Not behind the switch: these are owner texts, not model requests (they enter a later request only as the chat's own
history after a budget stop, as T9's Italian fixes did).

| Id | Applied | Hebrew equivalent | Not taken, and why |
|---|---|---|---|
| G263 none | yes | - | - |
| G265 draft | yes | - | - |
| G266 blocked | yes | - | - |
| G267 / G281 unreadable | yes: one formula, «…», "a e b", non-breaking space before € | yes (one formula) | - |
| G268 not critiqued | yes | - | - |
| G269 fixes | yes; the line still never shows for 0 | - | - |
| G271 budget | yes | yes, no promise | "saved" is now a separate line, only when a piece exists (read from records) |
| G272 error | partly: "Non è stato possibile completare un passaggio. Il lavoro si è interrotto." | yes | "Non sono riuscita" is gendered: kept impersonal (T9 reason: the owner may rename her). "Puoi chiedermi di riprendere" not added: after a closed job, resuming is not verified |
| G275 none ready | yes ("selezionata", not "la migliore") | yes | - |
| G276 kept original | yes | yes | - |
| G277 took fix | yes, and now only when the outcome is take_fix (not when the fix was shown for another reason) | yes | - |
| G278 idea fails | yes | yes | - |
| G279 next steps (infinitives) | yes | - | - |
| G280 next line | yes ("Ti consiglio di …"); still omitted when empty | - | - |
| G282 (`pipeline.ts`, AI picture unmet) | not applied | - | outside the readiness message file; left to T16 with the rest of the review |

`scripts/tamar/cert/blind.ts` `STATUS_PHRASES`: the new phrases were added. The old ones are kept, so leak checks still
catch both.

## G155 (dollars) [O]

The `$` breakdown is in `finish_ad_job`'s tool result, which only the model reads. The code-written owner message never
carries it (T9). The model's free final answer is not checked by code. That needs a real-model run (blind test).

## Tests and checks run

- `npx tsc --noEmit -p .`: clean.
- vitest, the touched files: `t18readiness` (new, 9), `readability`, `pipeline7d8`, `pipeline7d10`,
  `profession/design/markets`, `creative7d7`, `postfix`, `adStages`, `economy7d14/requests`, `tamarCertDry`. All pass.
  Wording assertions were updated in `readability`, `pipeline7d8`, `pipeline7d10` and `markets`.
- The full suite was not run (coordinator's process change: the integrator runs it).

## Left open

- The rule is off by default. Promoting it to every business is an owner decision. It only removes a false "ready".
- Whether the critic really contradicts itself this way with a real model is not measured (scripted filler did it).
- Boundaries: card wiring, `shared/locale.ts` and the hand-off code were not edited.
