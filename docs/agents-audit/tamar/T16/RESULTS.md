# T16 results: Giada's Italian review applied (owner decisions 4, item 1)

**Base:** `0ab84fc` (claude/stoic-babbage-5od09h). Local only. No paid call, no push, no real upgrade, no switch turned on.
**Legend:** [M] measured, [O] observed in code, [E] estimated. A scripted model proves wiring, not quality: this does not show that Giada or Tamar is ready.

The review files (99 comments, 43 proposals) were treated as data from an external AI-assisted reviewer. Every G-id has a row in `REVIEW-LEDGER.md` / `review-ledger.json`, with the reason for every partial, rejected or deferred item. G-ids are those of the T12 pack (the regenerated T16 pack numbers differently: 301 items).

## 1. What changed, at the source

| Source | What | Markets | Reaches |
|---|---|---|---|
| `server/upgrades/releases.ts` `DESIGNER_METHOD_V3`, `RELEASES_T16_DESIGNER` | designer **catalog v3** (G006/G014/G015/G019/G083): new ad vs adaptation as two paths; concept team in one call (`ask_concept_team`, then `choose_direction` / `reject_concepts`); adaptation asks for no new idea (`propose_directions` keeps the campaign idea); peers named by role, not "Luca/Noemi"/"אלון/עדי"; use the critique that comes back with the render, `critique_design` only when none came; fix through `revise_layers`; a paid picture only after approval of that picture and its cost | **he + it** (core) | new businesses at install; existing ones only through the T12 release (target designer 3), merged per field |
| `server/profession/design/locales/it.ts` | 18 card texts, the two headings, local conventions (G211-G235) | it | `TAMAR_GUIDANCE=apply` only |
| `server/profession/design/locales/he.ts` | the same **core** points, in native Hebrew: G216, G217, G218, G221, G222, G226, G227, G232 | **he** | `TAMAR_GUIDANCE=apply` only |
| `server/modules/design/ownerMessage.ts` | Italian closing lines G263-G281; `readabilityLine` Italian quotes and "e" (Hebrew line byte-identical) | it | always (code) |
| same | four lines said as the records show them: budget (not enough for the next step), error (the "you can continue" only while the job is really open), no version ready ("the selected", not "the best"), original kept ("the comparison did not confirm an improvement") | **he + it** | always (code) |
| `server/modules/design/pipeline.ts` | G282 unmet line | it | always |
| `scripts/tamar/capture.mts` | G171/G285: the Italian capture's test data is Italian (frozen `scripted8.ts` untouched) | capture only | |

Release `t12-designer-track` gains `designer: 3` and a `code` line `t16-giada-review` (shown in the dry run). Versions 1 and 2 stay exactly as shipped (history restorable).

**Not changed, by boundary:** G149-G155, G198-G201, G207 (T18; all English, so no Italian wording fix there either); card selection/firing and G259-G262 retrieval (T17); `shared/locale.ts` G011 (T19); preference vs fact G012/G143/G146 (T15). **Rejected:** G007 ("cervello aziendale" is the product's own name, shared rule of every Italian agent). **Deferred to the owner:** G176/G177/G179/G208, the Prime Brains preamble (shared by every Italian agent, pinned and fingerprinted; proposed wording "Solo indicazioni di formulazione.").

## 2. G006 / G083: new work vs adaptation, against the real tools [M]/[O]

- [M] Every tool the v3 text names is in the designer's tool list of a real owner-chat turn, in he and in it (`server/tamarT16/designerV3.test.ts`). The concept call already names the business's own peers (`peers.ts`).
- [M] Reduced path, switch on: `structuredSystem` removes every tool name and the four paragraphs still read (no dangling "con"/"עם"); text in `upgrade-previews.txt`. Switch off: the stored method is sent as stored.
- [O] **Gap, not fixed:** `adJob.conceptStep` lets `ask_concept_team` run on an `adapt` job until a direction exists (the tool text says "not for an adaptation"), and the reduced pipeline (`pipeline.ts` step 2) calls the concept team for **every** job, including `kind: adapt`: one paid model call on a price-only change. Fixing it needs an adaptation direction step in the reduced pipeline (in the studio freeze); left for the owner's decision.

## 3. Existing businesses: upgrade mechanism, conflicts kept (fixtures only) [M]

`server/tamarT16/designerV3.test.ts`, he and it, through `RELEASE_T12_DESIGNER_TRACK` on fixture databases:

| Fixture | Result |
|---|---|
| designer untouched at v2 | dry run: instructions v2 -> v3, no conflict; applied; rollback byte-exact |
| owner added a line | **conflict**, owner's text kept, conflict line in the owner's language (he/it); "keep both" = v3 + only the owner's line |
| renamed, own rule added | name and rules kept, method taken |
| new business | installed on v3, nothing to upgrade |

The T12 upgrade tests (6) pass unchanged except the `code` list (now with `t16-giada-review`); their legacy, keep-both and rollback cases now run to v3. Previews: `upgrade-previews.txt`.

## 4. Request baselines [M]

`request-diff.json` (the `requests.test.ts` matrix, 61 keys per market): only `designer:web` and `designer:routine` change in each market, in `system` only, by exactly the method text (he 1483 -> 1837 chars, it 1943 -> 2430). Tools, messages and every other key: byte-identical. Baselines updated for exactly these 4 keys: `docs/agents-audit/7d14/T3/requests-before.json`, `docs/agents-audit/7d15/baseline/agent-requests.json`.

**Hebrew changes, all intended (shared core):** the designer method v3 (2 keys above); 8 Hebrew cards (apply only, not in any off-path request); 4 Hebrew closing lines (owner message, not a model request). Nothing else in Hebrew.

**Cost [E]:** the designer's system grows ~490 chars in Italian, ~350 in Hebrew (~100-130 tokens, ~$0.0005 per designer request at $4/M uncached). Owner room under the reduced path's 3000-char cap: Italian 570 chars (was 1057).

## 5. Review pack regenerated

`giada-review/` from new Italian captures (6 scenarios, off and apply, scripted). Items with Hebrew characters: T12 2 (G171, G285) -> **0**. Annotations for the method and the font list updated (G189/G236).

## 6. Checks

- [M] `npx tsc --noEmit -p .`: clean.
- [M] vitest, touched files: 18 files / 210 tests pass (profession, readability, pipeline7d8/7d10, tamarT12, tamarT16, the three 7D.13 catalog tests, upgrades acceptance/alonV2/x7/rollout, adStages); `requests.test.ts` + `guidance/turns.test.ts` 46/46 after the 4-key baseline update; `tamarCertDry.test.ts` 18/18.
- [M] `server/upgrades/tests/d1.test.ts` "two processes": fails here only because the worktree has no `node_modules/.bin/tsx` to spawn the worker (ENOENT); unrelated to this change.
- Not run here (coordinator's process change): full suite, studio dry regression. Expected for the dry run [E]: identical, since the dry businesses are Hebrew, directly inserted (designer installed by `installTeam`, so v3 text in their system prompt, but the dry log records status/ready/file/cost/path, not prompts) and run with the switch off. The studio freeze (`check-freeze`) already did not match at base; this change adds `releases.ts`, `ownerMessage.ts`, `pipeline.ts`, `server/profession` to the changed files.

## Merge with 7312a2b (T15, T18, T19)

- Owner-message lines reworded by both T16 and T18: one wording per line, listed in REVIEW-LEDGER.md ("Merge with T18"). T18's readiness logic is kept intact. T18's Hebrew readability line is byte-identical. The "saved" line is said only when a piece exists (T18's condition, in T16's wording). "You can ask to continue" is said only while the job is still open.
- `docs/agents-audit/tamar/T19/requests-before-t19.json`: 8 designer keys changed (old/new x he/it x web/routine), by the T16 method v3 only. For new:it, swapping the v3 method back to the v2 text in the captured request gives exactly T19's recorded hashes (d64c74a1b4748c91 and a0a422e16c3202ec). Every other one of the 244 keys is unchanged.
