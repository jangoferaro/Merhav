# T12 results: the designer track for existing businesses, and the Hebrew grammar rule in Giada's prompt (I-10)

**Base:** `7fdeb1c` (claude/stoic-babbage-5od09h). Local only: nothing pushed or deployed, no paid call, no live business touched. Every model here is scripted or fake. Fixture databases only.

**Legend:** [M] measured, [O] observed, [E] estimated.

**This does not show that Tamar or Giada is ready.** A scripted model proves wiring, not quality.

## 1. The upgrade mechanism (owner decisions 3, item 1)

The existing 7C/7D.1 machinery was extended. No parallel system was built: the same catalog versions, three-way merge, platform migrations, `agent_upgrades` records, staged rollout with its cross-process lease (`rollout_leases`), and rollback.

### One release: `RELEASE_T12_DESIGNER_TRACK` (`t12-designer-track`, `server/upgrades/releases.ts`)

| Part | What it does | How it is stored |
|---|---|---|
| cmo v2, social v2 | T5 hand-off routing (reuses `RELEASE_T5_HANDOFF`'s targets) | catalog versions, merged per field |
| **designer v2 (new)** | Profession-core wiring. The catalog kept one version 1 for the designer while her instructions changed three times (7D.2 → 7D.4 part 6). A designer installed in between still says `render_design` (a tool that no longer exists), has no ad job (`start_ad_job … finish_ad_job`, where the stage cards and the readability gate attach), and is never told to look at her render. v2 is the method text the core is wired to (the market file's own text, native per market). No tool added or removed. | catalog version |
| designer added where missing | reuses `DESIGNER_RELEASE`'s `add`; `studio` waits for the owner's yes | engine add |
| **Italy: language rule v2 (new)** | I-10 fix (section 3) | platform migration `core-text:languageRule@2`, Italy only |
| `code` list (informational) | What arrives with the code for every business of the market: T5 CEO tool routes, T5 readability gate, T9 Italian fixes. Shown in the dry run; nothing to apply | none |

### New and changed parts

- **`server/upgrades/coreTexts.ts` (new): versioned runtime core texts, per business.** Texts written into every prompt at run time used to change for every business the moment code was deployed, with no preview, no staging and no per-business rollback.
  - Now each such text has versions, and a business records its version in `workspaces.core_texts` (JSON; `'{}'` = version 1).
  - A **new** business starts on the newest version of its market (`initCoreTexts`, called at sign-up in `auth.ts`).
  - An **existing** business moves only through a release. Each version above 1 is a platform migration, limited to the version's markets, recorded, and undone by rollback.
  - The approach is generic: a future profession's core text uses the same path.
- **`server/upgrades/preview.ts` (new): the full dry run.** For each agent it lists:
  - each field that would change, with before and after;
  - each field kept as the owner has it;
  - each conflict;
  - grants waiting for the owner, and tools removed;
  - adds;
  - each migration row with the exact value it would write;
  - the `code` list.

  It also gives the conflict lines **in the business's language** (`he` or `it`). It changes nothing: savepoints are rolled back, and the test compares every row before and after.
- **`server/upgrades/pastTexts.ts` (new):** the three designer instruction texts shipped before versioning, per market, copied verbatim from git (`c4366bf`, `03facaa`, `1d8cd69`). They are used only as proof that a field was *not* edited by the owner:
  - in `legacyBase` (merge), an agent still holding one of them takes the new text;
  - in "keep both" (`decisions.ts`), their lines are not mistaken for the owner's.

  They are never used for identification and never sent to a model.
- **`migrations.ts`:**
  - `Migration.markets` (`pendingMigrations` filters by the business's market);
  - `Change.table` may be `workspaces`;
  - the core-text migrations.
- **`engine.ts`, three fixes found by the simulation [M]:**
  1. An agent added by a release that also targets its kind is added **at the target version**. Before, it was added at v1, so a second run "upgraded" it: not idempotent.
  2. Rollback restores `agent_base.updated_at` from the record. Before, it wrote `now()`: not byte-identical. Older records without the time still get `now()`.
  3. `legacyBase` takes the past texts.
- **`decisions.ts` "keep both":** the platform's lines also come from past texts and from the agent's recorded base before the upgrade. Before, keeping both on a 7D.2-era designer would have appended the whole old 7D.2 paragraph as if it were the owner's.

### Kept unchanged

- The lease: another holder blocks the stage, which reports `busy` and touches nothing (tested).
- Production still refuses to apply without `AGENT_UPGRADES=manual`.
- Nothing is scheduled.
- Merge rules:
  - the owner's edits win;
  - a field both sides changed is a conflict;
  - a removed permission is never re-added;
  - sensitive tools wait for the owner.

## 2. Simulation proof, he and it (`server/tamarT12/upgrade.test.ts`, 6 tests) [M]

### The fixture businesses

Each market has the following businesses, all in one fixture database:

- **custom:** existing, customised:
  - a renamed designer (נגה / Sofia) on the 7D.2 text, with the owner's own line and her own rule;
  - the CMO's instructions edited;
  - `knowledge` taken away from social;
  - the CEO's greeting;
  - a memory, a design learning and the visual language;
  - a staff approval grant, and a granted `studio`;
  - a routine switched on at its own schedule;
  - business description and profile.
- **plain:** existing, untouched, pre-T5 routing, no designer (from before 7D.2).
- **new:** created through the real `createUserWithWorkspace` sign-up, then `installTeam`.
- **other:** a bystander that no stage selects.

Evidence:
- `evidence/previews.txt`: the dry run per business;
- `evidence/simulation.json`: request hashes before and after, rollback, and the changed keys;
- `language-rule-diff.json`;
- `evidence/capture-compare.json`.

| Check | custom (he / it) | plain (he / it) | new (he / it) |
|---|---|---|---|
| Dry run | cmo: **conflict** (instructions); designer: **conflict** (instructions), name and rules kept; social: instructions change, `knowledge` kept out; it: language migration | cmo, social: instructions change; designer: add, `studio` waits; it: language migration | "nothing stored would change" |
| Dry run changes nothing | every row, audit tables included, identical | same | same |
| Owner lines | he: "גל: שיניתם בעצמכם את הנחיות העבודה… הנוסח שלכם נשאר ולא נדרס…"; it: "Giulia: avevi modificato le istruzioni di lavoro… non viene sovrascritto…" | none | none |
| Applied (rollout, group stage) | applied | applied | `nothing` |
| After | renamed designer, her text plus her line, her rule, the CMO's edited text: **all kept**. Conflicts open and on the owner's decisions list in he or it. Social takes the routing; `knowledge` stays out. Memories, learnings, visual language, approval grants, agent grants, routines, members and users: rows identical. Business row: identical except `core_texts` (it only) | routing in; designer added at v2; `studio` waiting | no row moved |
| Requests changed (of 31) | he: 1 (social). it: 31 (every agent loses the Hebrew clause; social changes) | he: 6. cmo and social; the CEO gains exactly one line (the new designer in her team list); copywriter, creative and brand gain only her name in `ask_teammate` (peer). it: 30 (the same, plus the clause) | 0 |
| Re-run (a second rollout, and the same run id) | 0 applied; rows and counts (agents, routines, grants, conflicts, records) unchanged; `already_applied` | same | `nothing_to_do` |
| Rollback | every business row identical (agents, `agent_base` with its time, routines, grants, `platform_migrations`, workspace…). Every captured request has the same hash as before | same; the added designer is removed with her waiting grant | nothing to roll back (see note) |
| Bystander | every row (audit included) and every request identical at every step | | |

- **Audit tables** (`agent_upgrades`, `agent_conflicts` set to `void`, `activity`, `rollout_items`) keep the history on purpose. They are listed in `simulation.json`.
- **Note on "new" [O].** The engine writes `platform_migrations` rows for migrations it checked that had nothing to do, so they are not checked again. This is the existing 7D.1 behaviour. No business data moves.
- **Also tested:**
  - **Keep both.** The owner's "keep both" on the designer conflict gives the v2 method plus *only* the owner's line, not the old 7D.2 paragraph (he and it).
  - **A designer from before versioning**, still on a shipped 7D.4 text, is adopted and takes v2. With one owner line added, she is left untouched.
  - **The language migration** exists only for Italy. A new Italian business starts on `languageRule:2`, a new Hebrew one on `1`.

**Updated tests (behaviour changed on purpose):** the three 7D.13 catalog tests (designer now v2, section 5), and `server/upgrades/tests/d1.test.ts` ("an old business… the prompt is byte for byte the same"). In Italy the migration now also removes the Hebrew clause; the test asserts exactly that difference and nothing else.

## 3. I-10: the Hebrew grammar rule in Giada's package

**[M] It reaches her.** In a real capture (`CAPTURE_LOCALE=it`, a business on version 1, which is every existing business), "When writing Hebrew: … (ספרו, תכתבו, תגיעו) … ספר/י" is in the system prompt of:
- 14 of 19 owner-chat requests;
- 18 of 23 delegated requests;
- with the switch both off and on.

The reduced and economy paths (structured calls) do not carry it.

The clause is irrelevant to her: the Italian clause beside it already covers how she writes Italian. It costs 275 characters per request, and it puts Hebrew words in an Italian prompt.

**The structural fix:**
- `shared/locale.ts` holds one grammar clause per language (`GRAMMAR_CLAUSES`).
- `answerLanguageRule(locale, "all" | "market")`:
  - `"all"` is version 1, byte-identical to before (every clause, in `LOCALE_CODES` order);
  - `"market"` is version 2: only the market's own clause.
- The version comes from the business (`coreTexts.ts`) in both call sites: every agent prompt (`agents.ts`) and the business brain (`routes/brain.ts`).
- v2 is declared for `it` only. Hebrew stays on v1.

**How existing Italian businesses get it:** through the same release, as a recorded, reversible platform migration (`core-text:languageRule@2`). New Italian businesses start on it at sign-up. Deploying the code changes nothing for an existing business until a person runs the rollout.

### Which Italian requests change (the documented baseline diff)

`server/tamarT12/languageRule.test.ts` uses the same matrix as `requests.test.ts`: every agent and channel. The file is `language-rule-diff.json`.

| Market | Keys | Changed | What |
|---|---|---|---|
| it | 61 | **61** | `system` only, exactly the 275-character Hebrew clause removed (once in each); tools and messages byte-identical |
| he | 61 | **0** | byte-identical (sha of the whole request) |

**The stored baselines are not rewritten.** `docs/agents-audit/7d14/T3/requests-before.json` and `7d15/baseline/agent-requests.json` are built from directly inserted businesses (version 1, which is what every existing business is), so they still pass unchanged. A new Italian business, or one the release moved, differs from them exactly as in the table above.

**On the real capture path [M]** (`evidence/capture-compare.json`): Italian before vs after, 6 scenarios, off and apply.
- The clause is in 0 requests after.
- After normalising ids and timings, no request differs beyond the clause.
- Hebrew (owner chat and reduced path) is identical.

The brain prompt (`brain.ts`) gets the same change: [O] read in code; it is not in the captured matrix.

**Not changed, reported:** Hebrew prompts still carry the Italian clause (the mirror of I-10: 178 characters, harmless). Moving Hebrew too would be one entry (`markets: ["he","it"]`) through the same release, and it would change all 61 Hebrew keys. That is left for the owner to decide, because T12 had to keep Hebrew identical.

## 4. Giada's review pack, regenerated

`npx tsx scripts/tamar/giada-review.mts --captures=<T12 Italian capture>/after --out=docs/agents-audit/tamar/T12/giada-review` (T9's annotations copied).
- `capture.mts` now starts the business on the newest core texts, as sign-up does. `CAPTURE_CORE_TEXTS=existing` keeps v1.
- T9's pack stays as the before state.

| | T9 | T12 |
|---|---|---|
| Items | 296 | 296 |
| Items with a hard Hebrew marker | 3 (G011, G171, G285) | **2** (G171, G285: the scripted model's own placeholder "ניסוי" and its critic sentence, capture data, not product text) |
| "When writing Hebrew" | 1 (G011) | **0**. G011 now reads "… answer in Italian. When writing Italian: …" |

## 5. Checks

- [M] `npx tsc --noEmit -p .`: clean.
- [M] vitest, relevant files, all passing:
  - `server/upgrades` (all 7 files);
  - `server/tamarT12` (2 files, 8 tests);
  - `server/tamarT5`, `server/tamarT1`;
  - `server/profession`;
  - `server/decisions7d14`, `server/decisions.test.ts`, `server/decisions.routes.test.ts`;
  - `server/economy7d14/requests.test.ts` and `server/guidance/turns.test.ts` (both baselines unchanged).
- [M] **Full `npx vitest run`: 347 files, 3023 tests.** First pass: 4 failed.
  - **Three were expected.** `server/agents7d13/{upgrade,ledgerUpgrade,promisesPUpgrade}.test.ts` asserted `latestVersion("designer") === 1`. They now assert 2, with a note that T12 moved it, not their releases.
  - **One was a load flake.** `server/tamarCertDry.test.ts` (an HTML-page check, 70 s under full load) failed once. It is unrelated to this change, and it passes on its own.
  - **Re-run:** `server/agents7d13` + `tamarCertDry`, 14 files and 167 tests, all passing.
- [M] Studio dry regression: a copy of T9's script pointed at this worktree (`scratchpad/t12/run-dry-t12.sh`), output in `scratchpad/t12/dry5`. **All 14 lines are byte-identical** to `docs/agents-audit/7d15/baseline/studio-dry/run.log`, so there are no changed lines to explain. [O] Why: the dry businesses are Hebrew and inserted directly (language rule v1), and no release runs in the dry path.

## 6. How one improvement reaches both markets, and what stays local or per business

- **A professional improvement to the designer's stored role:**
  - It becomes one catalog version (e.g. designer v2) with native text per market.
  - New businesses install it.
  - Existing businesses get it through one release, in both markets, merged per field.
- **A runtime core text:**
  - It becomes a version in `coreTexts.ts`.
  - New businesses start on it.
  - Existing businesses get it through the same release, only in the markets the version names.
- **Code:** it reaches every business at deploy. It is listed in the dry run's `code` list.
- **Local:**
  - the per-market text;
  - which markets a core-text version covers;
  - the conflict wording in he or it.
- **Per business, never overwritten:**
  - names, the owner's instructions and rules, and removed permissions;
  - memories, learnings and the visual language;
  - approval grants and agent grants;
  - routines (on/off, schedule) and business settings.

## 7. Cost [E]

- No model call, no image, no new retrieval.
- **Italy:** every agent request is 275 characters (about 70-80 input tokens) shorter. At $4/M uncached, that is about $0.0003 less per request.
- **Hebrew:** no change.
- **The upgrade itself:** local database work only.

## 8. Not done (by rule) and open

- No rollout to any live business. The release exists. A person starts it, and production still needs `AGENT_UPGRADES=manual`.
- No change to any other agent's professional content. The CEO's team list and the peers' `ask_teammate` choices gain the designer only where she is added, as they would at install.
- The Italian clause in Hebrew prompts: see section 3.
- Not proven: whether a real model follows the routing or the method. That needs a paid run, which is not approved.
