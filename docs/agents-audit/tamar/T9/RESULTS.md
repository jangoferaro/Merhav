# T9 results: Giada's localisation defects (T7), fixed in structure

**Base:** `4548a1e` (claude/stoic-babbage-5od09h). Local only: nothing pushed or deployed, no paid call. Every model in this work is scripted or fake.

**Legend:** [M] measured, [O] observed, [E] estimated.

**This does not show that Tamar or Giada is ready.** A scripted model proves wiring, not quality.

The T7 defects (`docs/agents-audit/tamar/T7/giada-review/ISSUES.md`) were fixed in code and structure. No reviewer-pending Italian card was reworded.

## What changed, by defect

| T7 | Severity | Fix (structure) | Where |
|---|---|---|---|
| I-1 Hebrew knowledge reaches Giada | high | A **market scope** in the generic profession core: knowledge carries structured tags (`markets`, `variants`); each locale layer declares its `markers`; retrieval keeps only what reaches the market and reads each piece in that market's version; `auditKnowledge()` guards the whole knowledge base in both directions | `server/profession/core.ts` (generic); school units (`school/*.json`, zod schema in `modules/design/school.ts`); references (`modules/design/refs/markets.json`; intake gets an optional `markets`); handbook (`HANDBOOK_SCOPE` in `profession/design/heb.ts`); filters in `recallSchool`, `schoolUnits`, `recallRefs`, `retrieveRefs` (concept team), the recall digest (`chat.ts`) |
| I-2 "Alon and Adi" | high | Names come from the business's installed agents (first name, owner renames included), else the market's catalogue person. The choose-stage note keys on the job's concept record (`teamConceptsOnTable`), not on the result's text | `modules/design/peers.ts` (new); `adTools.ts`, `adJob.ts` (conceptStep), `concepts.ts` (fallback), `pipeline.ts` (plan prompt, designer fallback name); `profession/design/chat.ts` |
| I-3 Italian font list | medium | Each family gets Latin metadata (`latin.group`, `latin.first`, a Latin note where `note` mentions Hebrew). Italian order: Latin-first families by use, then the Hebrew-first families. Every family is still offered | `modules/design/fonts.ts`, `locales/it.ts` |
| I-4 Shared texts assume Hebrew | medium | Per-market variants: `compose_layers` and `render_still` descriptions, the layer help (`layerHelp(locale)`), the toolbox (`market` overrides), school units (variants, below) | `visualTools.ts`, `tools.ts`, `toolbox.ts`, `pipeline.ts` (produce and fix use `layerHelp`) |
| I-5 "Mi sono fermato" | medium | Impersonal Italian: "Il lavoro si è fermato perché…". Code cannot know the speaker's gender: the product's own rule is to agree with the name's gender, and the name may be renamed, with no structured gender field. Hebrew "עצרתי" has no gender and is unchanged | `ownerMessage.ts` |
| I-6 "$0.58" to the owner | medium | **Removed in both markets.** This is the owner's closing chat message, so the line broke the 7D.16-M4 decision that dollar AI costs are shown to the platform admin only. No other owner surface shows $ (M4's sweep). The cost is still returned as `costUsd` for the record. No price changed | `ownerMessage.ts` |

Not changed (low severity or outside scope): I-7 to I-15. I-10, the Hebrew grammar rule in the shared `answerLanguageRule`, stays: it is in every agent's prompt in both markets. `pipeline.ts:449` "Tamar chose…" is an internal note in the fix path (T6's area).

## 1. The market scope (generic, for every profession)

`server/profession/core.ts`:

- **`MarketScope`**:
  - `markets` absent: shared by every market.
  - `markets: ["he"]`: reaches only that market.
  - Every market named: reviewed and shared on purpose (e.g. Bodoni, Olivetti, the Milan Metro: the origin is a fact, the lesson transfers).
  - `variants: [{span, he?, it?}]`: a span that belongs to some markets only. A named market gets its own text; a market not named gets the span removed. The rest of the unit is written once and shared.
- **Markers, per locale layer**:
  - `hard` markers may never cross to another market, tagged or not. he: the Hebrew script, ₪, +972, `dir=rtl`, `lang=he`. it: €.
  - `soft` markers may cross only in knowledge reviewed as shared. he: Israel, Hebrew, RTL, bidi, niqqud, Israeli cities. it: Italy, Italian, euro.
- **`auditKnowledge()`** reads every piece in every market's version and fails on any leak, on an unknown market, or on a variant whose span is not in the text.

**The tags [M]** (all hand-decided, one by one):
- **School:** 666 retrievable units in total.
  - The `hebrew_typography` domain is `he` (24 units).
  - 16 more units are `he`, 4 are `it`, and 3 are reviewed as shared.
  - 52 shared units carry 71 variant spans.
- **References:** 9 `he`, 6 reviewed as shared (Italian brands with transferable principles), 14 with variants. Ten 6C units had "Hebrew headline/wordmark/VO" in their "in our engine" note.
- **Handbook:** `he` (it is written in Hebrew).
- **Exercises** are not retrieved, so they are not tagged.

**Defects found by the audit beyond T7's list [M]:**
- Giada's `compose_layers` description, in every request, carried `"420 ₪"`.
- Ten reference notes told her to write a "Hebrew headline".
- "Detached niqqud" and "Grain fighting type" (niqqud).

## 2. Proof

### Tests

**New: `server/profession/design/markets.test.ts` (23 tests, scripted model).**

*The generic core:*
- tags, variants and the audit;
- an untagged local piece fails;
- a hard marker fails even in reviewed-shared knowledge;
- a missing span fails.

*The real knowledge base passes the audit in both directions:*
- **Removing one tag fails it**, so the guard is live.
- **T7's queries:** Italian recall of "officina biciclette tagliando prezzo", "gerarchia prezzo offerta tipografia", "leggibilità testo piccolo contrasto feed" and "hebrew bidi price rtl numbers" returns no `hebrew_typography` unit, no "Broken price bidi", and no hard Hebrew marker.
- **Hebrew recall keeps all of that knowledge.**
- **Italian-only knowledge** ("Numbers and Italian conventions", "Foreign number format") reaches Giada, not Tamar.
- **Truly shared knowledge** ("Price and offer hierarchy") reaches both: Tamar with ₪ and no €, Giada with "49,90 €" and no ₪, and the same shared words.
- **Code-chosen units:** `mixed_script` can never bring a Hebrew-type unit to Giada. The 28px size unit reaches her without its Hebrew clause, and reaches Tamar with it.
- **References:** Hebrew-type references stay with Tamar. With Giada, no reference text carries Hebrew, and the concept team's retrieval applies the same filter.

*On the real owner-chat path with the switch on:*
- **Giada:** her `recall_design_knowledge` result has nothing Hebrew. Her make card drops a pre-fix record holding `dir=rtl`/₪ (defence in depth).
- **Tamar:** her recall still returns her bidi knowledge.

*Team names:*
- **Descriptions:** Giada's tools say "Ask Luca (creative lead) and Noemi (copywriter)", and Tamar's say "אלון … עדי".
- **Rename:** an owner who renames the creative to Marco sees "Marco".
- **No team installed:** an Italian business gets the catalogue names Luca and Noemi.

*Choose-stage note:*
- **In both markets, with the switch on:** the note (overrule rule and style-word test) follows a real `ask_concept_team` call through `buildTools` and a scripted concept team. The result says "Concepts from Luca and Noemi saved" or "Concepts from אלון and עדי saved". **This test fails if the note silently switches off.**
- **The state check is structured:** no concepts on the table, or a rejected set, gives no note.
- **Switch off:** no note.

*Fonts, tool texts, owner message:*
- **Fonts:** Hebrew is byte-identical. In Italian, Inter comes before Heebo, "Bona Nova (Polish-tradition serif)" is whole, there is no "(Hebrew)", and every family appears exactly once.
- **`layerHelp`:** the he version is identical; the it version has no Hebrew marker. The toolbox is localized.
- **Closing message:** impersonal in Italian. No "$", "0.58" or "0,58" in either market's owner text, and `costUsd` is returned.

**Existing tests updated on purpose:**
- `modules/design/tests/adJob.test.ts`: the result now names the business's team, "Concepts from אלון and עדי saved".
- `pipeline7d8.test.ts`:
  - the owner text has no $ cost, and `costUsd` is a number;
  - the impersonal Italian stop line.

### Request baselines (switches off), changed on purpose

Both baselines were rewritten from the code:
- `docs/agents-audit/7d14/T3/requests-before.json` (`WRITE_BEFORE=1`);
- `docs/agents-audit/7d15/baseline/agent-requests.json` (`WRITE_BASELINE=1`).

**[M] Exactly 4 keys changed in each file** (the same 4): `he:designer:web`, `he:designer:routine`, `it:designer:web`, `it:designer:routine`. The other 118 keys are byte-identical.

Each changed key was diffed part by part against `4548a1e`: the same fake model and the real assembled request, with the base from `git archive`. Full list: `requests-diff.txt`.

| Key | Part | Characters | Why |
|---|---|---|---|
| he:designer:* | tools `start_ad_job`, `ask_concept_team`, `reject_concepts` | equal (1701, 1415, 667) | **only** "Alon"→"אלון" and "Adi"→"עדי": the business's installed team (I-2) |
| it:designer:* | the same three tools | 1701→1703, 1415→1419, 667→669 | "Alon"→"Luca", "Adi"→"Noemi" (I-2) |
| it:designer:* | tools `render_still` | 2584→2655 | Latin font list, and "reading order of price and time ranges" in place of "Hebrew RTL" (I-3, I-4) |
| it:designer:* | tools `compose_layers` | 4681→4667 | "price and time ranges read in order" in place of "Hebrew direction and bidi"; layer help without "420 ₪" and "(Hebrew, wght)" (I-4) |

**Unchanged:**
- system and messages of every key;
- every non-designer agent;
- every Hebrew part except the two names.

**[M] Captured structured requests (the reduced path, outside these baselines).** `scripts/tamar/capture.mts` was run with switches off, `pipeline-off`, `pipeline-economy` and `chat-owner-direct`, base vs T9, in both markets.

- **Hebrew.** After normalising ids, the only differences are:
  - the two names;
  - the removed line "עלות העבודה עד עכשיו: $0.58." in the closing message;
  - render timings (in ms), which differ run to run.
- **Italian, in addition:**
  - Luca and Noemi;
  - the layer help in produce and fix;
  - the two tool texts.

### Studio dry regression

- **How it was run.** T5's script was copied to `scratchpad/t9/run-dry-t9.sh`, changing into this worktree and writing to `scratchpad/t9/dry5`.
- **[M] Result.** All 14 lines are **byte-identical** to `docs/agents-audit/7d15/baseline/studio-dry/run.log`. There are no changed lines to explain.
- **[O] Why:**
  - The dry businesses are Hebrew.
  - The result lines hold status, readiness, file, cost, pictures and path. None of these depends on the team's names in the tool texts, or on the dropped cost sentence.
  - The scripted costs are unchanged.

### Giada's review pack, regenerated

- **How.** `scripts/tamar/giada-review.mts` was run on a fresh Italian capture (off and apply) into `docs/agents-audit/tamar/T9/giada-review/`. It holds 296 items, with T7's annotations copied.
- **Script change.** The script now asks for the Italian market where the product does (`schoolUnits(..., "it")`, `recallRefs(..., {market: "it"})`).
- **T7's pack** stays as the before-state.

[M] Counts in the pack, T7 → T9:

| Check | T7 | T9 |
|---|---|---|
| Items with a hard Hebrew marker (script, ₪, +972, dir=rtl, lang=he) | 15 | 3 |
| "Alon" / "Adi" named | 8 | 0 |
| "Tipografia ebraica" / bidi-isolation unit | 4 | 0 |
| "Broken price bidi" | 2 | 0 |
| "(Hebrew)" font marks / cut note "with)" | 1 / 2 | 0 / 0 |
| "Mi sono fermato" | 2 | 0 |
| "Costo del lavoro" ($) | 3 | 0 |
| "Hebrew direction" / "Hebrew RTL" / "Hebrew display faces" | 3 | 0 |

**The 3 items left:**
- **G011:** the shared language rule (I-10, not changed).
- **G171 and G285:** the scripted test model's own Hebrew placeholder "ניסוי" and its critic sentence. These are capture data, not product text.

### Commands

- [M] `npx tsc --noEmit -p .`: clean.
- [M] The relevant files all pass. They are 22 files and 256 tests:
  - `server/profession/` (design + markets);
  - `server/modules/design/` (incl. `tests/`);
  - `server/tamarT1/reach.test.ts`;
  - `server/tamarT5`;
  - `server/studio7d15`;
  - `pipeline7d8`, `concepts`, `refRetrieval`, `studioStatus`, `upgrades/tests/alonV2`, `tamarCertDry`;
  - both baseline tests.
- [M] Full `npx vitest run` (before merging T6/T8): 344 files, 2983 tests, all passed.

## How one improvement reaches both markets, and what stays local

**Add one shared principle to a school unit.**
- It is written once, in `school/*.json`, untagged.
- `recallSchool` and `schoolUnits` give it to Tamar and to Giada on both paths. The audit checks that it carries no market's markers.

**If the improvement has a local half,** that half goes in a `variants` span for its market. The audit fails if it is left untagged.

**What stays local:**
- the locale's markers;
- its variant spans;
- its font order;
- its tool-text variants (`layerHelp`, `toolbox.market`);
- its owner wording;
- its team names, which are the business's own.

**What stays per business:** the names of its agents, its recall record (keyed by business and job), its data.

**For another profession:** `MarketScope`, `localizeText`, `marketLeaks` and `auditKnowledge` take no design types. A later profession tags its knowledge and gets the same guard.

## Cost [E]

- No new model call, no image, no retrieval call.
- **Italian requests are slightly shorter:**
  - `compose_layers`: −14 characters;
  - recall results: Hebrew units removed.
- **`render_still` grows by 71 characters**, about 18 tokens, roughly $0.00007 per uncached request.
- **Hebrew requests:** the same length.

## Not done (by rule) and open

- No change to Alon's, Luca's or any other agent's definition. The concept team's retrieval only applies the same market filter.
- The low-severity T7 items (I-7 to I-15) and the reviewer-pending Italian card wording are left to the external review.
- **Tagging is a professional judgement.** It was made unit by unit; the reviewer may move a unit between shared and local. The audit enforces consistency, not taste.
- Paid-picture spend requests still show the owner a $ estimate ("Up to $X"). That is the existing approval flow, outside 7D.16-M4's internal-cost rule, and it was not touched.

## After merging T6 and T8 (`1b220e0`)

- **One conflict, in `pipeline.ts` (the fix call).** Both sides were kept:
  - T6's extra pictures (`images: [pic, ...more]`, `MAX_ROUNDS_PER_PIECE`);
  - T9's `layerHelp(locale)`.
  
  T6's worst-case estimate still counts `LAYER_HELP.length`. The Hebrew text is the longer one, so the estimate stays conservative for Italian.
- **T6's Italian owner lines (`afterFix` in `locales/it.ts`).**
  - **Currency:** none. The `$` amounts in `postfix.ts` go only to the job's internal notes (`postfix_look_not_run`), not to the owner.
  - **Gender:** none in the first person. The role is "la designer", which is the product's existing Italian convention (`upgrades/releases.ts`: "vanno alla designer senior") and matches the Hebrew "המעצבת". Left as written; noted for the external Italian review.
- **[M] After the merge:**
  - `npx tsc --noEmit -p .` is clean.
  - 20 files and 255 tests pass: profession (incl. `postfix`, `markets`), `modules/design`, `tamarCertDry`, `tamarT1/reach`, `tamarT5`, `studio7d15`, `pipeline7d8`, `concepts`, and both request baselines (`requests`, `turns`, unchanged by the merge).
