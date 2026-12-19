# T19: the Italian clause in Hebrew requests: prepared, not released

**Base:** `0ab84fc` (claude/stoic-babbage-5od09h). Local only. Nothing was pushed, deployed or rolled out. No paid call was made. Every model is the fake capture model, and the databases are fixtures.

**Legend:** [M] measured, [O] observed in code, [E] estimated.

**Owner decision (owner decisions 4, item 5):** remove the Italian clause from Hebrew requests where it is irrelevant. Prepare the change apart from the freeze, keep support for an Israeli owner who explicitly asks for Italian output, and show the impact before anything broad is applied.

**State after T19:** the change exists as version 3 of the language rule, for Hebrew only. It is **not released**. No business has it, and a new business does not get it. This document is the impact report the owner asked to see first.

## 1. What was built

### Language rule v3 (Hebrew only, unreleased)

The rule lives in `server/upgrades/coreTexts.ts`, `CORE_TEXTS.languageRule`.

| Version | Markets | What the prompt gets | State |
|---|---|---|---|
| 1 | he, it | the Hebrew and Italian clauses, always | every Hebrew business today, and every new Hebrew business |
| 2 | it | the Italian clause only | T12; new Italian businesses, and existing ones through the T12 release |
| **3** | **he** | **the Hebrew clause only, plus the clause of an explicit output language** | **unreleased** (`unreleased: { release: "t19-he-language-rule" }`) |

- **Text:** `shared/locale.ts` `answerLanguageRule(l, "market", also)` gives the market's clause, then the clauses of the languages in `also`, in `LOCALE_CODES` order.
  - For a Hebrew business with an Italian target, the sentence is byte-identical to version 1 [M].
- **One function for every call site:** `languageRuleFor(ws, locale)` in `coreTexts.ts`. It is used by both:
  - every agent prompt (`server/modules/agents.ts`);
  - the business brain (`server/routes/brain.ts`).
- **Versions 1 and 2 are unchanged.** They give exactly what they gave before, and they read nothing new. Only version 3 reads the open job's language: one indexed query, and only for a business on v3.

### The gate: a release that is not released yet, not an off switch

I chose an unreleased version that only its own release can carry. I did not use an environment switch. The reasons:

1. **The migration mechanism carries more than its own release.** A T12 core-text version is a platform migration. Every release runs every migration a business has not had yet (7D.1).
   - Without a gate, a Hebrew v3 would ride the next unrelated release, for example `t12-designer-track`.
   - `Migration.onlyIn` (in `migrations.ts`) closes this. `pendingMigrations(ws, releaseId)` lists the v3 migration only for `t19-he-language-rule` [M].
2. **An environment switch would apply to the whole market at once.** It is process-wide. Turning it on would change every Hebrew business together, existing and new.
   - There would be no per-business record, no dry run and no per-business rollback.
   - The release path gives all three, and it was already reviewed in T12.
3. **New businesses.** `latestCoreText` skips unreleased versions, so sign-up (`initCoreTexts`) still writes `languageRule: 1` for Hebrew [M].
   - Approving v3 for new businesses means deleting `unreleased`. That is a code change that is reviewed and deployed.
   - Runtime configuration cannot turn it on.
4. **The binding rule "new behaviour only behind a switch that is off by default" is met.** By default, v3 reaches no business, and every request is byte-identical (section 4).

### The release: `RELEASE_T19_HE_LANGUAGE_RULE` (`server/upgrades/releases.ts`)

- **`id`:** `t19-he-language-rule`.
- **`targets`:** `{}`. No agent field changes.
- **The one stored change:** `workspaces.core_texts` goes from `{}` to `{"languageRule":3}` for a Hebrew business.
  - It is shown by the dry run.
  - It is recorded in `agent_upgrades`.
  - It is undone by rollback.
- **It does nothing to an Italian business.** The migration's `markets` is `["he"]`.
- **Like every release, it also runs any platform migration the business has not had yet.** These are 7D.1's `shared-rules-runtime`, `legacy-names` and `routines-adopt`.
  - In the fixtures they changed no request.
  - For a real business, the dry run lists them before anything runs.
- **`code` list:** `t19-output-language-arg`. This is the `start_ad_job` argument in section 2, shown in the dry run.
- **Engine plumbing (no behaviour change for existing releases):** `planUpgrade`, `applyUpgrade`, `previewUpgrade` and the rollout's `concerns` now pass `release.id` to `pendingMigrations`.

## 2. "Output in Italian": the structured signals

**What exists today [O]:**

| Signal | Where | Is it an explicit output-language request? |
|---|---|---|
| `workspaces.locale` | business | No. It is the market (the default answer language). |
| `ad_jobs.delivery.language` (`DeliverySpec.language`: he, it or en, plus `direction`) | `server/modules/design/delivery.ts`, stored on the job | **The right field, but nothing could set it.** Before T19 it was always derived from `workspaces.locale`. No tool argument or screen could change it. |
| text layer `lang` (he, it or en) in a layer document | `server/modules/visual/layers.ts` | No. The model writes it per layer, while composing and after the prompt is built. It records what the model wrote, not what the owner asked for. |
| `site_translations.lang` | the website | No. It is the site's translation, not an agent's output. |
| `social_posts` | posts | **No language field.** |
| the economy pipeline (`design/pipeline.ts`) | structured calls | No language input ("the business's language"). These calls do not carry the language rule. |

**The minimal signal added:** an optional `language` argument (he, it or en) on `start_ad_job`.
- It is written to the job's existing `delivery.language` field, with `direction` set to match.
- **It is offered only to a business on v3.** For every other business the tool schema is byte-identical [M].
- The model sets it only when the owner explicitly asked for the ad in another language: "Only if the owner explicitly asked for the ad in another language: that language."
- A value equal to the market's language is ignored.

**How the signal is used:**
- **In the same turn:** the `start_ad_job` result adds "The owner asked for this ad in Italian: write its words in Italian." plus the Italian clause.
- **In later turns, delegated requests and the brain:** `explicitOutputLanguages(ws)` reads the open job's `delivery.language`, and the clause comes back in `system` for every agent of that business while the job is open.
- **Never guessed:**
  - Free text such as "תכיני לי מודעה באיטלקית" with no job language does not add the clause [M].
  - The business's name is never read.

**Not covered (proposal, not built):**
- A post or caption written outside an ad job has no structured language today. The minimal addition would be the same optional `language` on the tool that starts that work, stored on its record.
- Until then, such a request on v3 gets the Hebrew clause only. The model still answers in whatever language the owner writes in or asks for, but without the Italian style clause.
- On v1 (today) the clause is always present.

## 3. Impact [M unless marked]

Evidence file: `he-language-rule-diff.json`, written by `server/tamarT19/heLanguageRule.test.ts` with `T19_EVIDENCE=1`. It uses the same matrix as `server/economy7d14/requests.test.ts`: every agent and channel.

### Scenario 1: a normal Hebrew request (61 keys)

| | Value |
|---|---|
| Hebrew keys | 61 |
| Changed | **61**, each in `system` by exactly the removal of the 178-character Italian clause, once. The Hebrew clause stays. |
| `messages` | byte-identical in all 61 |
| `tools` | byte-identical in 59. The 2 designer keys (`he:designer:web`, `he:designer:routine`) gain only the optional `start_ad_job.language` argument (+151 characters each). Nothing else in the tools differs. |
| Net per request | −178 characters; for the designer −27 |
| Total over the 61 keys | −10,858 characters in `system`, +302 in tools: **−10,556 characters** |

The per-key sizes and hashes before and after are in `he-language-rule-diff.json` → `keys`.

### Scenario 2: a Hebrew request for an Italian output

| Step | Result |
|---|---|
| Free text "תכיני לי מודעה באיטלקית לאינסטגרם", with no job language | the clause is **not** added (never guessed) |
| `start_ad_job` with `language: "he"` (the market) | ignored; the clause is not added |
| `start_ad_job` with `language: "it"` | the job's delivery is `it (ltr)`. The tool result carries the Italian instruction and clause. |
| The next requests of `designer`, `ceo`, `copywriter` and `creative` (web) | `system` is **byte-identical to version 1** (the Italian clause is back in the same place) |
| The job closed | the clause leaves again |

### Scenario 3: a normal Italian request

- 61 of 61 Italian keys are byte-identical before and after the release runs on an Italian business. The release has no migration for Italy.
- The Italian rule is still version 2 (T12).

### Characters, tokens and cost [E]

| | Per request | Notes |
|---|---|---|
| Characters saved | 178 (designer: 27) | [M] |
| Tokens saved | **~45** (range 41 to 87) | The clause is English with a few Italian words. 45 assumes ~4 characters a token. 87 is the upper bound with the repo's 2.05 characters a token, which was calibrated on Hebrew-heavy prompts (7D.5). Not measured: a token count needs the API, and no API call was made. |
| Uncached input (Opus 5.5, $4/M) | ~$0.00018 | |

**A month, for one "busy" Hebrew business** (E's 12,628 model calls a month, `docs/agents-audit/7d14/T2/ECONOMICS.md`). This is an upper bound on calls: the reduced and economy paths do not carry the rule.

| Cache assumption | Tokens a month | Saved a month |
|---|---|---|
| no cache, $4/M | 0.57M (to 1.10M) | **$2.27** (to $4.39) |
| the product's cache, 50% of calls within 5 minutes (write $5/M, read $0.20/M; as in ECONOMICS) | 0.57M | **~$1.48** (to $2.86) |
| every call a cache read, $0.20/M | 0.57M | $0.11 (to $0.22) |

- **For 100 busy Hebrew businesses:** about $150 a month in the middle case (range $11 to $439).
- **One-time cost:** each business's cached prompt prefix changes once when it moves, which means one cache write per agent.
- **The main gain is not money.** Hebrew prompts stop carrying an Italian style instruction they never use. This is the mirror of I-10.

## 4. The freeze and the baselines are untouched while the release is off [M]

| Check | Result |
|---|---|
| **All 244 requests**: 61 keys × he/it × an existing business (v1) and a new one (`initCoreTexts`) | **244 of 244 hashes identical** to the code before T19. They were captured at `0ab84fc` before any edit (`requests-before-t19.json`) and checked by the T19 test. |
| `server/economy7d14/requests.test.ts` (7D.14 stored baseline) | passes, file unchanged |
| `server/guidance/turns.test.ts` | passes |
| `server/tamarT12/languageRule.test.ts` (T12's Italian diff, Hebrew byte-identical for new businesses) | passes, file unchanged |
| `start_ad_job` schema with the release off | no `language` property (asserted in he and it) |
| New Hebrew business (`createUserWithWorkspace`) | `core_texts = {"languageRule":1}`; v3 is not pending for any release other than T19, including `t12-designer-track` |
| Studio dry regression: a copy of T9's script pointed at this worktree, output in `scratchpad/t19/dry5` | **14 of 14 lines byte-identical** to `docs/agents-audit/7d15/baseline/studio-dry/run.log` (see section 6) |

## 5. Rollback

- **One business, or a rollout:** `rollbackRollout(id)`, or `rollbackUpgrade(ws, runId)`.
  - It restores `workspaces.core_texts` to exactly what it was.
  - It removes the `platform_migrations` row, so the business can be moved again later.
  - Tested: the workspace, agents and routines rows are identical to before, and all 61 request hashes are back.
- **Re-run before rollback:** nothing to do (`applied: 0`).
- **The code:** reverting the commit is also safe for a business already on v3. `coreTextVersion` falls back to 1 for a version the code does not know, so its prompts become version 1 again, with no data step.
  - An ad job started with `language: "it"` keeps `it` on its own record. That is job data, and it is harmless on v1, which always carries the clause.
- **Approving for new businesses** is deleting `unreleased`. Undoing it is putting the field back. Businesses already moved stay on v3 until rolled back.

## 6. Checks

- [M] `npx tsc --noEmit -p .`: clean.
- [M] T19 test (`server/tamarT19/heLanguageRule.test.ts`): 4 tests pass.
- [M] Relevant files pass:
  - `server/economy7d14/requests.test.ts`;
  - `server/upgrades/*`;
  - `server/tamarT12/*`;
  - `server/tamarT19/*`;
  - `server/guidance/turns.test.ts`;
  - `server/agents7d13/*`.

  Total: 24 files, 275 tests.
- [M] Full `npx vitest run`: **350 files, 3043 tests, all passing.**
- **One test line was updated.** In `server/tamarT12/upgrade.test.ts`, the assertion "a new business has every platform migration of its market recorded" now leaves out migrations with `onlyIn`. That is the point of the gate: the T12 release does not carry T19's version. T12's behaviour is unchanged.
- [M] Studio dry regression (`scratchpad/t19/run-dry-t19.sh`, output in `scratchpad/t19/dry5`): 14 of 14 lines identical to the 7D.15 baseline (`diff` empty).

## 7. Not done, and open

- **Not released and not rolled out.** No switch was turned on for any business. The owner decides after reading this.
- **The suggested order of approval:**
  1. dry run (`previewUpgrade`) on a few real Hebrew businesses;
  2. a rollout stage for a named group (production needs `AGENT_UPGRADES=manual`);
  3. delete `unreleased` for new businesses.
- **Not proven:** that a real model writes better or worse Hebrew without the Italian clause, or follows the Italian clause when the target is set. That needs a paid run, which is not approved.
- **An Italian ad in a Hebrew business** (delivery `it`, `ltr`) has not been checked end to end: fonts, the layer help's Hebrew conventions, the critic and the readability gate. Today (v1) there is no structured way to ask for it at all: the job says `he (rtl)`.
- **Posts and captions outside an ad job** have no structured output language (section 2).
