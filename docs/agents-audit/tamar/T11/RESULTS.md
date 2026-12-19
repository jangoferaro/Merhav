# T11: the owner-chat gaps T10 measured, closed behind the switch (Tamar he + Giada it)

Base: `claude/stoic-babbage-5od09h` @ 7fdeb1c. Local only, scripted model only, no paid call, no push.
A fake model proves wiring, never quality. **Neither designer is ready.**

Labels: **[M]** measured here, **[O]** observed in code or captured requests, **[E]** estimated.

Everything below is behind `TAMAR_GUIDANCE=apply` (default off). With the switch off, every request is unchanged in
both markets ([M], section 6).

## 1. The owner's source photo on the path through the CEO

**Cause [O].** When the job moves to make and to fix, the agent loop restarts the conversation from the request
plus the job card. In a direct chat the request holds the owner's photo. On the path owner → CEO → CMO → designer,
the request is the CMO's text, so she lost the photo at make. At fix she saw only her own render.

**Fix.**
- `server/profession/design/carry.ts`, `ownerPhoto(ws, mediaId)`. The job's photo counts as the owner's only when all of these hold:
  - its media row belongs to this workspace (the query is keyed by workspace);
  - it is an image upload;
  - `meta.from = "owner"` (the mark that `keepOwnerPhotos` and `runPipeline` set);
  - it is not generated.
  Another business's photo, a generated picture or a render returns nothing.
- `chat.ts` `chatCard`:
  - make: a line and a see mark for that photo;
  - fix: the render first, then the source photo, with "compare your render with it".
- `server/llm.ts`:
  - The card's see marks are resolved through `pictureMemory`. A file already in the messages the card joins (the owner's photo in a direct chat) is not sent again.
  - A turn that **starts** inside make or fix now resolves marks too. Before, a raw mark would have gone to the model. This was unreachable with the switch off: an off card has no marks.
- Budget: every added picture is an image block in the messages, so the existing reservation counts it (1,600 tokens per image, `worstCase`). Nothing in the reservation changed.

**Result [M]** (capture, seed 7, switch on; images in her first request of each stage):

| Path, market | make before → after | fix before → after |
|---|---|---|
| through the CEO, he | 0 → **1** (the owner's photo) | 1 (render) → **2** (render + source) |
| through the CEO, it | 0 → **1** | 1 → **2** |
| direct, he / it | 1 → 1 (not sent twice) | 2 → 2 (not sent twice) |
| direct, 2nd turn with no photo (chat-price-*), he / it | 2 → **3** (the source, from the card) | 3 → **4** |

`carry.test.ts` covers both markets:
- the photo is refused when it is another business's, generated or a render;
- an off card is `""`.

## 2. Brand visual language at make

**Cause [O].** `brand_visual_language get` is a tool result in the open stage. The restart at make dropped it. The
`brand_language` card only said that a language exists.

**Fix.** `brandDigest(ws)` adds a digest to the make card:
- the stored visual language (the agreed or proposal status, the rules, then colour, type, logo, composition, photography, materiality and voice, then rejected items and constraints);
- the brand kit (palette, fonts, the owner's logo).

How it is built:
- Each field is cut short and the whole is capped at 900 characters.
- No model is called. The fields are read as stored.
- It reads only this workspace's `brand_visual_language` and `brand_kit`.

**Result [M].**
- Capture marker `MARKER-VL` now reaches make, in both markets and on both paths.
- Make text grows by +900 characters (he 6,739 → 7,639; it 7,936 → 8,836). This includes the line in section 4.
- The test checks:
  - the digest holds this business's rule, materiality and palette;
  - it holds nothing from another business;
  - it stays ≤ 900 characters even with every field at its maximum.

## 3. The price-only card

**Cause, measured [M]:**
- The signal source works. `priceOnly` diffs this adapt job's verified facts against the previous job's, so it reads the business details only.
- With the old code and the switch on, the new `chat-price-profile` scenario already fired the card at make.
- T10 never saw it for two reasons:
  1. The capture's follow-up turn did not start an adapt job: the scripted designer only replied.
  2. The new price existed only in the owner's chat words ("change only the price to 400 ₪"). The business details still said 380, so no verified signal could exist.

**Fix:**
- Signal source unchanged. A guess from the owner's words is not allowed. The designer has no tool that writes the business details, and `update_business_info` (CEO, owner-facing) extracts with a model from free text.
- Two new capture scenarios walk the real follow-up on the chat path. Turn 2 is an adapt job on the same photo: `propose_directions` (one direction, as the product requires for adapt), `choose_direction`, `choose_method`, render, finish.
  - `chat-price-profile`: between the turns the owner changes the price in the business details (`saveProfile`, the business-details screen). **Card fires at make, he and it [M].**
  - `chat-price-said`: the price is only in the owner's words. **Card stays dormant, he and it [M].**
- `carry.test.ts`, per market:
  - fires on an adapt job after a price-only change in the business details;
  - dormant when the price is only in the request text;
  - not on a new job.

**What stays dormant, and the structured source proposed for it** (owner decision; not built):
- In a chat follow-up, the new price reaches the card only once it is in the business details. The verified facts of the ad (what she may print) come from the same details, so today an ad from "change only the price to 400" would still carry 380.
- Proposal: when the owner asks for a price change in the chat, the owner's own structured edit is the source: the business-details screen, or an owner-confirmed service-price form. A model's reading of the message is not a source. Then the adapt job starts.
- Also observed [O]: an adapt job still needs `propose_directions` and `choose_direction` before `choose_method` (`adJob.ts chooseMethod`). This is product behaviour and was left unchanged.

## 4. "Look at your render yourself, then ask for critique" (P10)

**Reality [O].**
- `autoCritique` runs the critic in the same tool step as the render.
- The stage then switches to fix, and the conversation restarts. She never reads the compose result that holds the critique.
- Her next request is the fix card.

**Options:**
- **(a) A blind self-look before the critic.** Hold the critique back, ask for her look, then show the critique. This needs one more main-model call per round. The 7D.7 `autoCritique` note measured that call at about $0.03–0.05. Rejected: the brief forbids an extra call.
- **(b) Same request, real order, chosen:**
  - **Make card:** a line states the real procedure. She does not call `critique_design`. The critic judges every render once it passes the measured check, and the fixing stage opens with her render first, then the measurements, her own look, and only then the critique.
  - **Fix card, reordered:** render → source photo → measurements → "Your own look, before you read the critique below" → the full critique → overrule rule → digest.
  - Before, the critique came straight after the render.
  - The instruction in her standing system text is unchanged: the switch is off by default and a system change would alter the off requests. The make-card line overrides it under apply.

**Why (b) is the more professional of the two at zero cost.**
- An art director looks at the proof, then reads the notes. One request can order this. It cannot hide the notes.
- (b) says so honestly instead of claiming a blind look.
- Whether she really forms her own view first needs a real model (the blind test).

**Result [M].**
- `LOOK<CRIT` holds in every fix request with the switch on: he and it, direct and through the CEO.
- The test checks the order by text position.
- Fix text +221 characters.

## 5. Before / after per stage (designer's first request of each stage, switch on) [M]

The scripted model makes no design judgement. Source: `evidence/stages.json` (from `evidence/stages.mjs`).

| Scenario | Market | Stage | Before: img / chars | After: img / chars | Added after T11 |
|---|---|---|---|---|---|
| direct | he | make | 1 / 6,739 | 1 / 7,639 | source line, brand digest, real order |
| direct | he | fix | 2 / 7,394 | 2 / 7,615 | source line, look before critique |
| through CEO | he | make | **0** / 6,598 | **1** / 7,610 | owner photo, brand digest, real order |
| through CEO | he | fix | **1** / 7,253 | **2** / 7,586 | + source photo, look before critique |
| direct | it | make | 1 / 7,936 | 1 / 8,836 | as he |
| direct | it | fix | 2 / 7,565 | 2 / 7,786 | as he |
| through CEO | it | make | **0** / 7,769 | **1** / 8,781 | as he |
| through CEO | it | fix | **1** / 7,398 | **2** / 7,731 | as he |
| price follow-up, details changed | he / it | turn-2 make | 2, price_only ✓ | 3, price_only ✓ | source photo (none in turn 2's request), brand digest |
| price follow-up, words only | he / it | turn-2 make | 2, no price_only | 3, no price_only | as above; dormant by design |

With the switch off, every row is unchanged (section 6).

**One shared improvement, both markets.**
- `carry.ts` has no market wording. Both designers get the same photo rule, the same digest builder and the same order.
- What stays local is the card wording (e.g. the Hebrew and Italian `price_only` text) and the fonts and conventions that were already there.

## 6. Proof that off is unchanged [M]

**Capture.** Seeded, before (7fdeb1c) vs after (this tree), switch off, compared after normalising only per-run random ids and render milliseconds (`evidence/cmp.mjs`):

| | he | it |
|---|---|---|
| chat-owner-direct | 0 / 19 differ | 0 / 19 |
| chat-ceo-delegated | 0 / 23 | 0 / 23 |
| chat-stages-off | 0 / 19 | 0 / 19 |
| chat-guidance-apply | 0 / 19 | 0 / 19 |
| chat-price-profile (new) | 0 / 29 | 0 / 29 |
| chat-price-said (new) | 0 / 29 | 0 / 29 |
| pipeline-off / economy / guidance-apply / cap-060 / cap-045 | 0 / 8, 0 / 8, 0 / 8, 0 / 5, 0 / 2 | same |
| tool definitions (designer, CEO, CMO, creative) | identical | identical |

The two new scenarios were captured for "before" by running the T11 capture script against the 7fdeb1c tree.

**Tests.** 20 files, 220 tests pass:
- `server/economy7d14/requests.test.ts` (request baselines he + it);
- the reach tests `server/tamarT1/reach.test.ts` and `server/tamarT5/handoff.test.ts`;
- the whole of `server/profession` (with the new `carry.test.ts`, 12 tests);
- `server/adStages.test.ts`, `server/pipeline7d8.test.ts`, `server/studio7d12.test.ts`;
- `server/modules/design/tests`;
- `server/studio7d15`.

`npx tsc --noEmit -p .` is clean. The studio dry regression and full-suite results are in section 9.

## 7. Cost [E]

Switch on only; the switch-off cost is zero.

**Per image.**
- About 1,000–1,400 input tokens (see.ts). The reservation counts 1,600.
- Opus 5.5 list prices: input $4/M, cache write $5/M, cache read $0.20/M.

**Through the CEO: +1 picture in the make conversation and +1 in the fix conversation.**
- Expected (cached): about $0.007 per picture to write, then about $0.0003 per later request.
- That makes about **$0.014 per job**.
- Worst case reserved (no cache, three requests): 3 × 1,600 × $4/M = **$0.019**.

**Text.**
- About +360 tokens at make and +90 at fix, which is about **$0.002 per job**.

**Direct chat.**
- Text only (the photo is not sent twice): about $0.002 per job.
- A follow-up turn without a photo: like the CEO path, about $0.014.

No new model call. The cost of one extra call per round was avoided in section 4.

## 8. Out of scope: decisions for the owner (unchanged)

1. **Logo and carousel ownership** (P2, P3). The logo is made at set-up by a separate call, and carousels by a template engine. Decide whether they are hers. If not, correct her description in both languages.
2. **Media-quota counting** (P9). Her renders are not counted and not blocked by the plan's image quota.
3. **I-10 shared language rule.** A Hebrew grammar sentence from the shared language rule reaches every Italian agent, Giada included. A fix touches all Italian agents. This needs the owner's go-ahead (Owner decisions 3, item 5 asks to fix it if irrelevant). Handled outside T11.
4. **The reduced path serving owners.** `runPipeline` is called only from scripts. Decide whether customers should get it.
5. **(new, from §3) A structured price-change source in the chat.** Today a price said only in the chat never reaches the ad's verified facts or the price-only card.

## 9. Studio dry regression and full suite [M]

**Studio dry regression.**
- How it was run: T9's script, copied to `scratchpad/t11/run-dry-t11.sh`. The copy changes into this worktree and writes to `scratchpad/t11/dry5`.
- Result: all 14 lines are **byte-identical** to `docs/agents-audit/7d15/baseline/studio-dry/run.log`.
- Why nothing changed [O]: the dry run uses the reduced path, and T11 changed only the chat path and the switch-on cards.

**Full suite.** `npx vitest run`: **346 files, 3,027 tests pass.**

**Type check.** `npx tsc --noEmit -p .` is clean.

**The studio freeze fingerprint** (`scripts/studio-lab/phase7d4ad/freeze.json`) was not refrozen. The integrator does that.

## 10. Files

**Product.**
- `server/profession/design/carry.ts` (new): owner photo, brand digest, the real-order line.
- `server/profession/design/chat.ts`: the make and fix cards.
- `server/llm.ts`: card pictures are resolved and not sent twice; the same applies when a turn starts inside make or fix.

**Test.** `server/profession/design/carry.test.ts` (new, 12 tests, both markets).

**Capture.** `scripts/tamar/capture.mts`: the scenarios `chat-price-profile` and `chat-price-said`. The existing scenarios are unchanged.

**Capability table.**
- `docs/agents-audit/tamar/T10/evidence/data.mjs`: a T11 overlay adds stage and blocked to every row and patches the fixed rows.
- `build.mjs`: the owner's 7 columns.
- `analyse.mjs`: new probes; the hard-coded path is now relative.
- Regenerated: `CAPABILITIES.he.md`, `CAPABILITIES.html`, `capabilities.json`.

**Evidence.** `docs/agents-audit/tamar/T11/evidence/`:
- `stages.json` and `stages.mjs` (per-stage before/after);
- `cmp.mjs` (the off comparison).
