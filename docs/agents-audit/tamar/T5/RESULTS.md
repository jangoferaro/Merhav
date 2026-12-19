# T5 results: readability gate (A) and hand-off interfaces (B)

**Base:** c48a7cc, local only. Nothing was pushed or deployed, and no paid call was made. Every model in this work is scripted or fake.

**Legend:** [M] measured, [O] observed, [E] estimated.

**This does not show that Tamar or Giada is ready.** A scripted model proves wiring, not quality.

## A. Readability gate (owner decision 1; product behaviour, no switch)

The method, thresholds and examples are in READABILITY.md.

### What changed

| Area | Before | After |
|---|---|---|
| Minimum for meaningful text | 22 px for post and portrait, 28 px for story; a **warning** | 28 px at 1080 for every format, scaled by the narrow side; a **block** |
| 32 px target | not checked | warning under 32 px |
| Size that is measured | CSS font size; layer, group and glyph `scale` ignored; text measured before `fit` | Effective size: every transform, zoom, the SVG matrix, after fitting, export resize. Feed CSS px stated |
| Letter body, weight | not checked | x-height or Hebrew letter height from the drawn font; hairline under 56 px blocks, light under 32 px warns |
| Contrast | block only under 0.7× the need, otherwise a warning | block under the need for meaningful text |
| Line spacing, density | not checked | warnings |
| Decorative exceptions | `lowContrast` relaxed contrast for any text without a digit; `data-role=art` exempt from everything | Exempt only if the text is not price, terms, brand or CTA (structured: declared `role`, logo, registered name, numbers). A refused mark gives a warning, and the text is checked in full |
| Text role | none | optional `role` on text layers (`headline message price terms brand cta contact decorative`); stated in `LAYER_HELP` |
| Autofix | raises text to 22 px | raises it to read at 32 px; 28 px if the 32 px pass is not kept; the rest is reported |
| Owner message when blocked | "יש בה בעיה טכנית" / "Ha un problema tecnico" | names the unreadable texts and says it stays a viewable draft, in native he and it wording |

### Proof

- **[M] `server/modules/design/tests/readability.test.ts` (11 tests, real Chromium):**
  - thresholds and scaling (1080, 540, 1920x1080, 2160);
  - 24 px blocks, 30 px warns, 34 px passes;
  - a group scaled 0.5 turns 40 px into 20 px, which blocks; a layer scaled 2 lets 16 px type pass;
  - `fit: box` is measured after fitting;
  - a 540 px canvas;
  - hairline and contrast blocks;
  - **marking the price decorative fails**, by role, by number, by brand name, for CTA and for terms;
  - a pale price under `lowContrast` still blocks on contrast, while a pale ornament does not;
  - roles are never guessed from words;
  - the owner's he and it lines;
  - the autofix reaches 32 px (and 28 px effective inside a scaled group).
- **[M] Fixtures, before/after on the same engine:** `fixtures/before-after.txt` and `fixtures/*.png`. Each fixture is one Chromium render, judged by the pre-T5 rule and by the T5 gate.
  - 7 fixtures: 5 at 1080, plus 540 and 2160.
  - 6 of 7 were "ready-eligible" before and are drafts now. The 7th (thin and pale) was already a draft for contrast and now also blocks for the hairline.
  - The autofix cleans 3 of the 5 1080 fixtures. The fit-box text and the hairline are left to the designer.
- **[M] Updated tests (behaviour changed on purpose):**
  - `server/autofixDoc.test.ts`: "raised to the 22px minimum" became "reads at 32px, the target".
  - `server/modules/design/tests/render.test.ts`: `font-size:22px` became `32px`.

### Studio dry regression

- **How it was run.** `run-dry.sh` changes into the main checkout (`/home/user/Merhav`), so it would test the other branch's code. It was run from a copy that changes into this worktree: `scratchpad/t5/run-dry-t5.sh`, output in `scratchpad/t5/dry5`. Running it from the copy also avoided overwriting other teams' `7d17/dry5`.
- **[M] Result.** All 14 lines are **byte-identical** to `docs/agents-audit/7d15/baseline/studio-dry/run.log`, so there are no changed lines to explain.
- **[M] Why nothing changed.** The scripted designer of the dry run draws one text, "ניסוי" or "prova", at 150 px, weight 400, in #f3d9a4/#f6e3b8 on #1c120c. No dry piece has text under 28 px, thin type or low contrast.
  - The gate did run: every round's stored findings were read from each run's `sim.db`, and there are zero findings in all 22 rounds (11 runs with a piece).
  - The 4 non-ready lines are unchanged and keep their old reasons: `requirement_unmet`, owner declined, and the scripted critic saying no.
- **Not refrozen** (the integrator does that).

## B. Hand-off interfaces (owner decision 5)

**Scope.** Only routing, delegate targets and hand-off text changed. The professional content of the CMO, social, creative and CEO roles was not rewritten, no tool was added or removed, and no limit changed.

| Blocker (T1 PEERS.md) | Fix | Where |
|---|---|---|
| The CMO sends ready posts only to Alon ("רק קריאייטיב וסטודיו יוצר אותם") | One routing sentence replaced in each market. Designed ads, posts, stories and carousels (also from the owner's photo) go to the designer; video and reels go to creative. Each piece goes to one maker. The owner's fix decisions and approved paid pictures go back to the maker | `upgrades/releases.ts` `RELEASES_T5_HANDOFF` (cmo v2) |
| Social says creative makes all pictures | One sentence per market: designed stills come from the designer, video from creative | same release (social v2) |
| `decide_piece` (fix) and `picture_spend` tell the CEO to use `ask_teammate`, which she lacks | The tool result names the real route, read from the team: "with delegate_task to <CMO>, asking that <designer or the piece's maker> does it", with the piece or request id and the owner's words | `studio/productionTools.ts` `handoffRoute` |
| Owner-facing tools make stills without the designer | `make_video_ad`: "or an ad" became "or a video ad", and still ads are routed to the designer. `make_instagram_carousel`: a single designed ad, post or story goes to the designer | `ownerTools.ts` (descriptions only) |
| Paid-picture approval exists only in the CEO chat | The **rule is kept**: approval is recorded only through `picture_spend`, only from the owner's words. The designer does not get an approval tool (the test checks this). Her spend-request result now tells her to give the owner the request id and to say the owner approves in the main chat, and that the approval comes back to her as a task. The CEO's result routes it to her | `design/visualTools.ts` (result text), `productionTools.ts` |

**New and existing businesses:**
- **New businesses** install the newest catalog version, so they get the cmo and social v2 at once.
- **Existing businesses** get the routing only when a person runs the rollout `RELEASE_T5_HANDOFF` (`t5-designer-handoff`). Nothing is scheduled. Owner edits are kept by the merge.
- The CEO tool texts and the designer's spend text are code, so they apply everywhere at once.

### Proof with a scripted model: `server/tamarT5/handoff.test.ts` (6 tests, he and it)

1. **A CMO request reaches the designer.**
   - The CMO's real assembled system prompt contains the new routing and not the old one.
   - The designer is in its `delegate_task` enum.
   - The chain is CEO → CMO → designer → CMO → CEO (asserted request by request). The designer receives the task, and her result text reaches the CEO's final answer.
2. **A CEO fix decision reaches the designer.**
   - The CEO has no `ask_teammate` (asserted).
   - `decide_piece` (fix) sets the piece to `needs_changes`, and its result names `delegate_task to <CMO>, asking that <designer> does it`.
   - Following it, the designer receives the piece id and the owner's reason verbatim, and her result returns to the CEO.
3. **A paid-picture approval reaches the designer.**
   - `picture_spend` approve changes the request to `approved` (the rule is unchanged).
   - The result routes it through the CMO to the designer, who receives the request id. She still has no `picture_spend` tool.

**What this does not prove [E]:** whether a real model follows the routing. That is model behaviour and needs a real run, which needs the owner's approval to pay.

## Request baselines: changed on purpose

Both request baselines were rewritten from the code: `docs/agents-audit/7d14/T3/requests-before.json` (`WRITE_BEFORE=1`) and `docs/agents-audit/7d15/baseline/agent-requests.json` (new `WRITE_BASELINE=1` in `server/guidance/turns.test.ts`).

[M] Exactly **14 keys changed in each file**, the same keys and the same new hashes. All other agents and channels are byte-identical.

Each changed key was diffed part by part against c48a7cc (a fake model, the real assembled request, in two worktrees):

| Key (he and it alike) | Part that changed | Characters | Why |
|---|---|---|---|
| ceo:web | tools `decide_piece` | 841→890 | hand-off to the maker via delegate_task |
| ceo:web | tools `picture_spend` | 481→563 | hand-off after a decision |
| ceo:web | tools `make_video_ad` | 785→945 | video only; still ads go to the designer |
| ceo:web | tools `make_instagram_carousel` | 561→690 | single designed pieces go to the designer |
| cmo:web, cmo:routine | system | he 5100→5358, it 5192→5450 | routing sentence (release cmo v2) |
| social:web, social:routine | system | he 3718→3772, it 3810→3864 | routing sentence (release social v2) |
| designer:web, designer:routine | tools `compose_layers` | 4237→4637 | `LAYER_HELP`: text `role` field and the readability rule (the designer must know the contract the gate enforces) |

**Unchanged:**
- messages in every request;
- creative (Alon and Luca) and every other agent;
- the CACHE_SPLIT test: the designer's requests are still not split.

**Outside these baselines:** `LAYER_HELP` is also part of the pipeline's produce and fix system, so those structured requests grow by the same 400 characters.

**Cost [E]:**
- No new model call and no new image.
- **Added input per request:**
  - designer: about +110 tokens per request that carries `compose_layers` or the pipeline produce/fix system;
  - CEO: about +120 tokens;
  - CMO: about +70 tokens;
  - social: about +15 tokens.
- **Price of the added input** (input $4/M, cache read $0.2/M):
  - uncached: about $0.0004 per designer request, so about $0.007 for a 17-step chat job at worst;
  - cached (the tool definitions are cached): about 20 times less.
- **Local work:** the gate adds only Chromium measurement, a few milliseconds per text.

## Tests run

- [M] `npx tsc --noEmit -p .`: clean.
- **[M] Full `npx vitest run`, first pass: 342 files, 2936 tests.** 8 tests failed, all expected:
  - the two request baselines (before they were rewritten);
  - two 7D.13 upgrade tests that hard-coded cmo and social at v1;
  - the T1 test that asserted the old blockers;
  - one readability test that ran while it was being edited.
- **Fixes:**
  - The baselines were rewritten as above.
  - The upgrade tests now count `RELEASE_T5_HANDOFF`. 7D.13-P still does not touch social.
  - The T1 test now asserts the fixed state; v1 keeps the old sentence as history.
- [M] Then the affected and related files: 39 files, 383 tests, all passing.
- [M] Final full `npx vitest run`: **342 files, 2936 tests, all passing.**

## Not done (by rule) and open

- No change to Alon's or Adi's professional content, nor to the CEO's or CMO's apart from the hand-off sentence and the tool texts. The role overlap in Alon's description ("posts, stories") stays.
- The rollout of `RELEASE_T5_HANDOFF` to existing businesses: a person decides.
- **Paid-picture approval from inside a direct owner↔designer chat** is not added. Giving the designer an approval tool for her own requests would weaken the approval rule, so the owner approves in the main chat and the approval is routed back.
- **Fitted text that ends under 28 px** is reported, not auto-fixed. Widening the box or shortening the copy is a design decision.
