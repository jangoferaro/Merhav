# 7D.14 T1B: second review of metering, continuity and migrations; upgrade from production

All work was local, on dummy data only. There were no paid calls and no keys. Outbound HTTP(S) went to a dead proxy. Nothing was pushed or deployed, and Railway was not touched.

- **Base:** `de1694d`.
- **Production:** `d6903c8`, which is `origin/claude/stoic-babbage-5od09h`.

Labels used below:
- **code-proof:** a test runs the real code.
- **measured:** a script ran and its output is quoted.

## 1. Production is not b2ab6f9: H's upgrade proof did not cover it

- `d6903c8` is an ancestor of `b2ab6f9`, 145 commits behind it.
- `server/db.ts` differs by 205 lines between them.
- Production has none of these yet:
  - `budget_ledger`, the upgrade tables, `agent_base`, `approval_*`, the metering columns, `agents.paused` or `outbox.dedupe_key`.
  - The production server also still runs the old agent renames on every start.

H's proof started from a `b2ab6f9` database with a thin fixture, so it did not prove the upgrade the live sites will take.

## 2. Upgrade from production, with dummy data

### How the fixture was built

**Builder** (`server/upgrade7d14T1B/build-prod-fixture.sh` + `seedProd.mts`):
- It checks out `d6903c8` as a detached worktree with its own `node_modules` link.
- The production code builds each database **through its own HTTP API**:
  - register, then invite and accept the staff (each with their own sign-in);
  - install the team and a template;
  - set the calendar;
  - make bookings and cancel one;
  - make owner edits to agents (one renamed, one with an added instruction line, one with messaging and e-mail taken away);
  - switch a routine off and add the owner's own routine;
  - create an app with records.
- It writes by SQL only the rows that production fills from live providers or the model:
  - past appointments (one no-show, one with a review);
  - conversations, one of them handed to a person;
  - one waiting and one sent message;
  - activity, usage rows and memories;
  - one opted-out contact and one do-not-call number;
  - subscriptions and plans.

**Businesses, in each market (he, it):**

| Business | Agents | Staff | Plan |
|---|---|---|---|
| salon | full team, 32 agents | co-owner + member | Starter (allowance 8) |
| studio | 2 | member | Pro |
| trial | team, 30 agents | none | on trial |
| free | 4 (including 2 the owner made) | none | Free after the trial (allowance 2) |

**Fixtures:**
- The databases are committed gzipped (65 KB each): `fixtures/prod-d6903c8-{he,it}.db.gz`, plus a manifest each.
- The test therefore runs without a production checkout. To rebuild them: `server/upgrade7d14T1B/build-prod-fixture.sh <dir>`.

### Test: `server/upgrade7d14T1B/prodUpgrade.test.ts`

20 tests, he + it, code-proof. It checks:
- The fixture really has the production schema and content.
- **Every row of every production table is kept**, with the same values in the same order.
- **Opening the database twice is a no-op**: schema and every row are the same.
- On existing rows, the new columns are empty:
  - no agent paused;
  - no approval grant;
  - usage rows are not given an agent or cost they never had;
  - `records.updated_by`, `outbox.dedupe_key` and `outbox.purpose` are empty.
- **Staff get no approval right:**
  - `canApprove` is false for each member, for all 7 kinds.
  - The co-owner (role `owner` in production) keeps the owner's rights.
- No agent is paused by what runs after the upgrade: the nightly `dueEntitlements`, the check before a turn (`agentActive`), and the plan page.
- Through the real routes (`createApp`), signed in with the dummy passwords:
  - `/api/agents-limit` shows nobody paused;
  - agents and routines are the same, and the `enabled` flag of each routine is kept;
  - the calendar settings are kept (45 minutes, 10-minute buffer, reminders, wait list);
  - `/api/activity` returns the old history.
- A waiting message: the staff member gets **403** and the message stays waiting; the owner can decide it.
- Appointments: every old one is listed, and a kept appointment still blocks its time (a second booking at the same time is refused).
- `/api/costs` on the old usage rows:
  - the owner sees only their own business;
  - the cost is priced from tokens and marked estimated (old model id);
  - a staff member gets 403.

### Bug found: the upgrade paused existing agents

Proof before the fix: `evidence/upgrade-before-fix.txt`.

7D.13-P counts the plan's allowance against active agents and enforces it before every turn and every night. A production business that installed the team on its trial and then bought Starter had all 32 agents working in production. **On its first turn after the upgrade, 24 of them would be paused.** The same happened to the Free business (4 agents, allowance 2), and in Free a customer's WhatsApp or e-mail goes to the owner instead of the AI.

This breaks the owner's rule: "אין להשבית אוטומטית סוכנים קיימים או לשנות את השירות לעסקים קיימים ללא החלטה מפורשת".

**Fix** (commit `0ade144`; test `server/upgrade7d14T1B/legacyService.test.ts`, 6 tests, he + it, failing first in `evidence/legacyService-before-fix.txt`):
- **The new column.** `db.ts` adds `workspaces.legacy_agents`. It is set once, only for businesses found in a database from before 7D.13-P, to the number of agents each one had then.
  - The marker is "agents has no `paused` column yet", so it is computed before that column is added.
  - It is safe to re-run after a crash between the two steps.
  - New businesses get NULL and keep the 7D.13-P rules unchanged. The existing P tests pass.
- **`agentLimit.ts`:**
  - The plan pauses an agent only above `max(plan allowance, legacy_agents)`.
  - Adding agents still needs room in the plan, as in production.
  - The owner can still pause and resume an agent and choose who is active.
  - `agentLimitState` also returns `keptAtUpgrade`.
- **The explicit decision** is `applyCurrentPlanRules(ws, by)`. It clears the mark, logs the change in he/it, and from then on P's rules apply to that business.
- **`agents.ts`:** a legacy Free business keeps AI answers on WhatsApp and e-mail, as production gave it.

### Rollback (measured)

Scripts: `evidence/rollback/up.mts` and `evidence/rollback/rollback.mts`.

1. The new code upgraded a copy of the he fixture.
2. The **production code** then opened that database. For each of the 4 businesses it:
   - signed in (200);
   - listed agents (32 / 2 / 30 / 4);
   - read the calendar (200);
   - booked a new slot (200);
   - was refused the same slot again (409);
   - read the outbox (200).
3. `integrity_check` returned ok.
4. Upgrading the database again gave the same `legacy_agents` values.

**Limit:** under the old code, `paused` is ignored. During a rollback, agents paused under the new rules (only in businesses made since) would work again.

## 3. Second review of 7D.13 E (metering)

### Bug 1: a refusal fallback was mis-metered and under-settled

Proof before the fix: `evidence/metering-before-fix.txt`.

- `llm.ts` sends `fallbacks: "default"` on Opus 5.5.
- According to the API documentation (the bundled claude-api reference, refusal section), `usage.iterations` is the per-attempt record. The top-level usage covers only the attempt that produced the message. The declined attempt is billed at its own model's price, and the fallback at the fallback model's price.
- The usage row and the budget settle read the top level at the requested model's price. So:
  - the declined attempt was lost;
  - the fallback was priced as Opus 5.5 and labelled "measured".

**Fix** (commit `56fb1c0`; test `server/metering7d14T1B.test.ts`):
- When a `fallback_message` iteration is present, there is one usage row per billed attempt, each with its own model, tokens and cost.
- The budget settles the sum of both attempts.
- Without a fallback, behaviour is exactly as before: one row from the top level, which already sums server tool-loop iterations. A test checks this.
- `claude-opus-5` and `claude-opus-4-8` are added to the price table at $5 / $25 (cache read $0.50, cache write $6.25). Source: the bundled model table dated 2026-11-03, not checked live. They are only billed when the API falls back to them.

### Bug 2: pictures made outside an agent turn were not charged to the business

- `generateImage` meters through the scope, so a picture made from the owner's studio screen (`createImageFromScratch`) or in a word film was written to `_unattributed`.
- **Fix:** both callers wrap the call in `withMeter({ workspaceId })`.

### Checked and found sound

- **Settled LLM calls are not counted twice.** The ledger skips a settled `llm` row and the usage row counts it.
- **Failed tries and crashed reservations** count at worst case, labelled estimated.
- **API errors** are released, not charged.
- **Promise-chain queues** (`render.ts`, `clips.ts`, `sam.ts`, `cutout.ts`) take the caller's scope at each `.then`. No scope leaks across businesses was found.
- **`/api/costs` is owner-only and filtered by business,** for both usage and ledger. `/api/admin/costs` is admin-only. The 403 for staff is proven in the upgrade test.

### Remaining risks (not fixed)

- **Streams that break mid-way:**
  - A stream that fails with an API error after output was streamed is released at $0. Whether the provider bills a partial stream is unverified.
  - When an unparseable tool input is re-issued, the first, complete attempt counts only as a worst-case estimate.
- **Old usage rows:** rows from before 7D.13 with old model ids are priced at Opus 5.5 and labelled estimated. That price is too low for older, pricier models.
- **Fallback credit:** the repricing credit (`usage.fallback_credit`) is not subtracted, so the cost of a fallback is slightly over.

## 4. Continuity (7D.13 F), reviewed

- The date guard starts at 00:00 UTC.
- A successor that is itself retired is never used.
- Under vitest the clock is pinned only when `VITEST` is set.
- **One gap:** the guard matches the exact model string, so a dated or aliased model id set in `OPENAI_*_MODEL` would not be caught. Nothing changed.

## 5. Other 7D.13 migrations, reviewed

All of them only add tables, columns and indexes:
- scheduleSchema: staff, services, units, stays;
- the `biz_pay_*` tables;
- `action_results`, `approval_*`, `marketing_optouts`, `records.updated_by`;
- the metering columns and `budget_ledger.agent_id`.

Specific points:
- **`outbox_dedupe` and `bookings_one_active_start_res`:** both are partial unique indexes. Old rows have empty keys or `resource = ''`.
  - If production already holds two active bookings with the same start, the booking index is not created. A warning is logged and the server still starts.
- **The old renames are removed from start-up.** They now run only through the upgrade engine, which is off in production unless `AGENT_UPGRADES=manual`.
- **`records.updated_by = ''`** on old rows is treated as a trusted edit (`TRUSTED_EDIT`), the same as before 7D.13. Who edited old records in production is not known.
- **Something to watch at deploy:** the server can run a paid eval at boot, but only if `EVAL_PRECEDENCE_RUN=once` is set (cap $0.50). It is not set by default.

## Files changed, and what the integrator must re-run

| File | Change |
|---|---|
| `server/db.ts` | the `legacy_agents` migration |
| `server/modules/agentLimit.ts` | the legacy pause limit, `keepsProductionService`, `applyCurrentPlanRules` |
| `server/modules/agents.ts` | the `offPlan` check (frozen "agent" group) |
| `server/llm.ts` | per-attempt metering and settle on a fallback; two price rows (frozen "runtime" group) |
| `server/modules/economy/costReport.ts` | the same two price rows |
| `server/modules/studio/index.ts`, `server/modules/studio/wordFilm.ts` | the metering scope |
| `shared/i18n/he.ts`, `shared/i18n/it.ts` | `plan.rulesApplied` |

- **Studio regression needed.** `agents.ts` and `llm.ts` are in the 7D.12 fingerprint, so the integrator must re-run the studio regression and refreeze. Their behaviour changes only for legacy businesses (the `offPlan` check) and for responses that carry a fallback iteration.
- **Tests run:**
  - `npx tsc --noEmit -p .` is clean.
  - 24 targeted files pass (242 tests): economy, budget\*, outputBudget, loopSavings, studio\*, wordFilm, imagegen, continuity, metering, callSites, approvals7d13, plans7d13, and the new files.
  - The full suite was not run.

## Owner decisions left

1. **When legacy businesses switch to the current plan rules.** Over-allowance businesses (in the fixture: Starter with 32 agents, Free with 4) keep every agent, and Free keeps WhatsApp and e-mail answers, until `applyCurrentPlanRules` is called for that business. There is no screen or route for this yet; it is a function for the integrator or admin.
2. **What the plan page shows them.** The "active agents" bar can read, for example, 32 / 8, as it did in production. The "paused agents" card does not appear for them.
