# 7D.16 M1: cost measurement fix (brief section 1)

> **STUDIO FREEZE: three fingerprinted files changed.** `server/llm.ts` and `server/modules/economy/budget.ts` are in
> the runtime group. `server/modules/visual/provider.ts` is in the visual group.
> `scripts/studio-lab/phase7d9/check-freeze.mts` reports "DOES NOT match", changed exactly these 3 files
> (`proof/freeze-check.json`).
> `phase7d15/K2/fp-snapshot.mts` compared base 4ff5603 with this branch: `designerPromptAndToolsSame: true`,
> `modelSame: true`.
> The changes are to accounting and error paths only. No prompt, tool, model or request parameter changed. **The
> integrator must re-run the studio regression and refreeze.**
> The picture fix is its own commit (`0629e8b`), so it can be held back without touching the rest.

- No paid call was made. The tests run the real Anthropic SDK 1.17 and the real OpenAI picture code against a fake
  `fetch`, with dummy keys.
- Every behaviour was written test-first:
  - `proof/red-before-fix.txt`: the new tests run against base 4ff5603, 28 of 29 fail.
  - `proof/tests.txt`: 127 tests pass in the economy, metering, studio-cost, visual and economics files, old and new.
- A wider run also passed: 470 tests in the design, flows, review, precedence, security, guidance and studio7d15
  files.
- `npx tsc --noEmit -p .` is clean.
- The default-off request byte-identity check passes: `server/economy7d14/requests.test.ts`.

Commits, all local: `aaac52c` (model calls), `0629e8b` (pictures), `96ebf06` (reports + admin reconciliation),
`bb02371` (service meter).

## 1. What was really wrong (investigated, not only the reported case)

7D.15 fixed one case only: "no credentials" settles at $0. The rule underneath was still "an `APIError` is released,
any other error is settled at its worst case". That rule is wrong in both directions.

| # | case | before | evidence |
|---|---|---|---|
| 1 | Over-counted: never sent, but not a credentials error. Cases: the SDK's own validation before fetch (e.g. "Streaming is required…"), our code failing while building the request, a picture edit whose inputs failed to prepare, a picture request that never connected. | worst case ($0.32 per agent call; the picture estimate) | red tests: "SDK's own validation", "our own code fails", picture "connection refused" |
| 2 | Under-counted: sent, but the outcome is unknown. Cases: `APIConnectionTimeoutError`; `APIConnectionError` from a reset after connecting; an `error` event inside a 200 stream (`new APIError(undefined, …)`, `core/streaming.js:55`). These are all `APIError` subclasses. | released at **$0**, though it may have been billed (T1B's open risk) | red tests: "connection reset", "timeout", "mid-stream error event" |
| 3 | A refused reservation still sent the request. `pdfToText` and the agent loop made the stream **before** `budgeted()`, and `messages.stream()` sends at once (`BetaMessageStream._run` calls the executor synchronously). After a refusal the request went out anyway, unmetered, with no usage row. | 1 request sent after the refusal | red test "a budget refusal never lets the request out": `fetchCalls` was 1. The agent loop is protected by `allowance()` in practice, but the order was the same. |
| 4 | Pictures: an HTTP error (5xx/429, kind `failed`) means nothing was generated. | booked at worst case | red test "HTTP 500" |
| 5 | Pictures: a picture with no usage is settled at its estimate. It could only be told apart from a measured one by "cost equals estimate". | heuristic | red test "with usage: measured" |
| 6 | Service meters (no reservation): a try that was sent and failed with an unknown outcome was not recorded at all. | missing | red tests in `serviceSend.test.ts` |
| 7 | A reservation closed after a crash was not labelled as "sent, state unknown". | unlabelled | red test "a reservation left open by a crash" |

## 2. What the SDK guarantees (read from `@anthropic-ai/sdk` 1.17 code, not assumed)

- Thrown **before fetch**:
  - `CredentialsError` (`client.js:410`);
  - "Streaming is required for operations that may take longer than 10 minutes" (`client.js:499`, `:972`).
- **The SDK retries** (`maxRetries` 2):
  - on connection errors, timeouts, 408/409/429/5xx;
  - **only the last attempt's error is thrown.** A final `ECONNREFUSED` can hide an earlier attempt that timed out.
- **A fetch that rejects** becomes:
  - `APIConnectionTimeoutError` when it looks like a timeout (`client.js:704`);
  - otherwise `APIConnectionError` with `cause` = the fetch error (`client.js:711`).
  - **`APIConnectionError` does not mean "not sent".** A reset after the request was written is the same class. Only
    connect-phase codes in the cause chain show that no connection existed: `ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`,
    `ENETUNREACH`, `EHOSTUNREACH`, `UND_ERR_CONNECT_TIMEOUT`, TLS certificate failures.
- **An HTTP error status** becomes `APIError` with that status.
- **An `error` event inside a 200 stream** becomes `APIError` with **no** status.

**How the fix knows.** The model client is now `new Anthropic({ fetch: probedFetch })`
(`server/modules/economy/sendState.ts`).

- `probedFetch` calls the same global fetch with the same arguments.
- It records each attempt in the async scope of the budgeted call: its status, or whether it failed before or after
  connecting.
- It sees every retry.
- **Nothing in a request changes.** The byte-identity test passes.

## 3. The six amounts, apart (ledger columns; additive, idempotent migration in `server/db.ts`)

| the owner's term | where | rule |
|---|---|---|
| שריון זמני (temporary reservation) | `state = 'reserved'`, `send_state = 'pending'` | `est_usd` is held while the call runs |
| עלות צפויה (expected cost) | `est_usd`, kept on every row | the worst case calculated before the call. No separate "likely" figure was invented. Section 7 explains why. |
| קריאה שלא נשלחה (not sent) | `send_state = 'not_sent'`, `state = 'released'`, $0 | either the client never started a request (the probe saw no attempt, but the client was taken), or every attempt failed before connecting |
| (rejected by the provider) | `send_state = 'rejected'`, released, $0 | every attempt that connected got a 4xx/5xx: nothing was generated |
| קריאה שנשלחה ומצבה אינו ידוע (sent, state unknown) | `send_state = 'unknown'`, `state = 'settled'` at `est_usd` | **conservative:** the caps count the worst case. `partial_usd` holds the usage seen before the break (a lower bound, from the stream's `currentMessage`). The note starts with "failed try (sent, state unknown)", so older readers still read it as an estimate. |
| עלות שנמדדה לפי נתוני השימוש (measured) | `measured_usd` (`send_state = 'completed'`) | priced from the response's usage (the fallback attempts included, as before) |
| עלות סופית מאומתת (final verified) | `verified_usd`, `verified_source` | **No such source exists today:** no per-call provider billing data is connected. The field is always empty. `recordVerified()` and `resolveUnknown(source: "provider_bill")` are ready for one. |

**Reconciliation of unknown calls:**

- `unknownCalls()` lists them.
- `resolveUnknown(id, {costUsd, source: usage | provider_bill | admin, by})` closes one. The row keeps
  `send_state = 'unknown'` as history and records `resolution`, `resolved_by` and `resolved_at`.
- Admin-only routes:
  - `GET /api/admin/costs/unknown`
  - `POST /api/admin/costs/unknown/:id/resolve`
  - Owners get 403 (test `unknownRoutes.test.ts`).
- The admin cost report (`costReport().sendStates`) shows all six amounts, apart, plus legacy rows.

**Unchanged on purpose (backward compatibility):**

- `state` keeps its three values.
- The caps' sum (`USED`) is unchanged.
- `settle()` and `release()` take optional extra arguments, so every old caller still works.
- Old rows have `send_state = ''` and are read exactly as before (`ledgerBreakdown().legacy`).
- `costBasis.ts` (the studio's cost basis) keeps its basis names; the 7D.13 test passes unchanged. Each line adds
  `sent`, and the result adds `bySend`. A ledger without the new columns is read as before.

Pictures (`provider.ts`):

- `ProviderError` carries `sent`.
- A fetch that never connected → `not_sent`; an HTTP error → `rejected`; a timeout or a 200 without a picture →
  `unknown`.
- The owner's spend request settles at the same amount as the ledger.
- Edit inputs are prepared before the request.

Service meter (`serviceMeter.ts`, `studio/imagegen.ts`):

- A sent-unknown failed try is now recorded at the estimate, with basis `estimated_service_unknown`.
- A try that never connected, or got an HTTP error, records nothing.

## 4. Tests (all no-cost)

`server/economy7d16/`:

- **`sendState.test.ts`** (real SDK, fake fetch). Cases:
  - connection refused on all 3 attempts;
  - SDK validation before fetch;
  - our code failing before fetch;
  - budget refusal lets no request out;
  - HTTP 529;
  - reset after connecting;
  - timeout;
  - mid-stream error event, with the partial usage;
  - network break after a 200;
  - reconciliation;
  - a measured success;
  - the agent loop end to end;
  - the verified field;
  - the six-way breakdown;
  - crash expiry;
  - the migration run twice on an old-schema file, with legacy reading.
- **`pictureSend.test.ts`** (real OpenAI picture code, fake fetch): refused, HTTP 500, timeout, a 200 without a
  picture, measured vs estimated, no key.
- **`sendReports.test.ts`**: `costReport` (admin), `ledgerBasis`, `costBasis`.
- **`unknownRoutes.test.ts`**: the admin reconciliation routes and the owner's 403.
- **`serviceSend.test.ts`**: the service meter's failed tries.

The 7D.15 test `server/economy7d15/budgetNoSend.test.ts` passes unchanged.

## 5. The $424/month busy-business estimate, re-checked

**What it is.** The $424.46 (7D.13 E, `docs/agents-audit/7d13/E/FORECAST.md`; explained in
`docs/agents-audit/7d14/T2/ECONOMICS.md`) is a **calculated model**, not ledger data. It multiplies:

- assumed monthly volumes;
- assumed or calculated unit sizes (tokens per action);
- the Opus 5.5 list price, with no cache.

`server/forecast7d13.test.ts` and `server/economics7d14T2.test.ts` still pass: the figure reproduces exactly.

**Did the bug touch any input? No.**

- **Volumes and unit sizes:** assumptions, and request sizes captured from a fake model (7D.14 T3). Neither reads
  `budget_ledger`.
- **Prices:** list prices.
- **The designed-ad line ($27.48 = 40 × $0.687, "measured"):**
  - It comes from 7D.3's runs under `server/evals/spendGuard.ts`, which writes usage-priced successes to its own file.
  - That was before the 7D.4 `budget_ledger` existed.
  - It never booked a failed call at its worst case.
- **Failures and retries:** the forecast leaves them out entirely ("retries and failures: not included", ECONOMICS.md
  §2). So the bug neither inflated nor deflated the $424.46. T2's corrected bridge ($393.55 → $253.87) is not ledger
  data either.

**How the bug would have distorted a measured ledger.** These are calculated sensitivities; no failure rate has ever
been measured:

- **Over-count (cases 1, 4; and before 7D.15, every "no credentials" call).**
  - A not-sent agent call was booked at about $0.32. The average call in E's busy month is
    $424.46 / 12,628 calls = $0.034, so one phantom call is about 9.5 real calls.
  - With 1% of E's 12,628 monthly calls not sent, a ledger-based month would show **+$40.41** that was never spent.
    That is +9.5% on $424.46, or +16% on T2's $253.87, all labelled "estimated".
  - The same phantom money also counts against the business-month and system-day caps. A configuration outage
    therefore also **stops service** (refusals) for businesses that spent nothing.
  - 7D.14 T5 measured this in one onboarding: 3–4 rows, about $1.29 (`docs/agents-audit/7d14/T5/RESULTS.md:159`).
- **Under-count (cases 2, 3).**
  - Timeouts, resets after connecting and broken streams were released at $0. At most, each could have been billed up
    to its real size, about $0.034 on average in E's mix.
  - So per 1% of calls, up to **−$4.24** a month would be missing. That figure is calculated, and the true amount is
    unknown.
  - A budget refusal around `pdfToText` sent a paid PDF read (up to about $1.28 worst case at 64,000 output tokens)
    with no ledger row and no usage row.
- **Net:** for monthly cost, over-counting dominates (about 10× per affected call). After this fix:
  - not-sent and rejected calls cost $0;
  - unknown calls are held at their worst case, but listed and resolvable;
  - so a measured month separates real spend (`measured`) from conservative holds (`sentUnknown.heldUsd`).

## 6. Before and after in one line each

- **Before:** "API error → $0, anything else → worst case". Both directions were wrong.
- **After:** what happened to the request decides:
  - not sent or rejected → released;
  - sent with an unknown outcome → held, labelled, with partial usage, until resolved;
  - completed → measured.

## 7. Limits and open points (honest)

- **Final verified cost:** no source exists today. The field is empty everywhere, as the owner's brief anticipated.
- **"Expected cost" is the worst-case estimate** (`est_usd`).
  - A "likely" estimate would need per-task measured averages. None are collected yet: the metering report after a
    real month would provide them.
  - So no number was invented.
  - The ratio measured / `est_usd` can be read from the ledger per task.
- **Pre-send work outside the SDK.** Our own code can fail before the request in two places:
  - **Inside a budgeted run that has already taken the client:** "not sent" (certain, because no fetch happened).
  - **Before the client is taken, or with a test double:** the error alone decides, and anything unclear stays
    "unknown" (conservative).
- **A response that completed, but whose tool input or structured output did not parse:**
  - It is held at its worst case as "unknown". Its usage existed but is not read.
  - This is T1B's "re-issued tool input" point: a further refinement, not done.
- **Speech and transcription** (`tts.ts`, `transcribe.ts`): their providers are internal to those modules. Only the
  studio picture generator's failed tries were added to the service meter. Speech and transcription still record
  successes only.
- **The fallback repricing credit** (T1B) is still not subtracted. That point is unchanged.
- **The admin UI** for the unknown list is API-only here. Another track owns the cost screens.

## Files

**New:**

- `server/modules/economy/sendState.ts`
- `server/economy7d16/sendState.test.ts`
- `server/economy7d16/pictureSend.test.ts`
- `server/economy7d16/sendReports.test.ts`
- `server/economy7d16/unknownRoutes.test.ts`
- `server/economy7d16/serviceSend.test.ts`

**Changed:**

- `server/llm.ts` (frozen, runtime group)
- `server/modules/economy/budget.ts` (frozen, runtime group)
- `server/modules/visual/provider.ts` (frozen, visual group)
- `server/db.ts`
- `server/modules/economy/costReport.ts`
- `server/modules/economy/serviceMeter.ts`
- `server/modules/studio/imagegen.ts`
- `server/modules/continuity/images.ts` (labels a retired-model refusal as not sent)
- `server/routes/core.ts` (2 admin routes appended at the end)
- `scripts/studio-lab/phase7d13/costBasis.ts`

**Evidence:** `docs/agents-audit/7d16/M1/proof/`.
