# 7D.17 N3: time zones (brief part 1 ג)

Scope: show times and do date arithmetic in the business's own time zone across the product. Israel uses
Asia/Jerusalem and Italy uses Europe/Rome. Storage stays UTC (epoch ms, ISO with Z) and was not changed.

The zone comes from the setting the product already has, the workspace market's `timeZone` (`shared/locale.ts`,
read through `workspaceLocale`). No new setting was added.

## What was wrong (evidence before the fix)
`server/time7d17.test.ts` was written first: 8 of its 15 tests failed on 4f3e541 (`tests-before-fix.log`). The other
7 tested the new helpers.
- **Agents were told the UTC date and no time zone.** `agents.ts` `todayLine` and `buildSystemPrompt` used
  `Today is ${new Date().toISOString().slice(0,10)}.`. Between 22:00 and 24:00 UTC (00:00–02:00 Israel winter,
  00:00–03:00 summer) an Israeli agent was told "yesterday". It got no weekday, no clock time and no zone.
  The business-brain prompt (`routes/brain.ts`) had the same problem.
- **Hand-off stamps were in raw UTC.** `serviceCases.ts` `handed_off_at` and `last_at` were ISO with Z. This is the
  pilot's "13:09 instead of 15:09".
- **A returning customer's booking was in UTC.** `memory.ts` customerContext showed "09:00 instead of 11:00".
- **`query_records` `created_at` was ISO with Z.** (`tools.ts`)
- **The CEO's customer cards used UTC days.** `customers.ts` `lastVisit`, `nextVisit` and `firstSeen`: a visit at
  00:30 Israel time showed as the day before.
- **The plan renewal day was the UTC date.** `ownerTools.ts` business_snapshot `planRenews` (for a workspace that
  joined at 00:30 local, it showed 18.12 instead of 19.12).
- **Invoices were dated by Israel's clock in every market.** `invoicing.ts`
- **The routine pre-check compared UTC days with stays' local check-in dates.** `economy/routinePrecheck.ts`, a
  default-off switch: it could skip a reminders run while a guest was checking in.
- **The owner's screens used the browser's or the server's zone.** `shared/i18n` `fmtDateTime` and
  `fmtShortDateTime` had no `timeZone`. `fmtDay` parsed a "YYYY-MM-DD" string as UTC midnight. Results, Addons and
  Invoicing cards and the BookingPage day labels did the same.
- **Daily series used rolling 24-hour windows labelled by UTC date** (`results.ts`, `dashboard.ts`). The admin
  signup chart used the server's `setHours` (`adminStats.ts`).

## What was fixed
- New `shared/time.ts`. It is pure and takes the zone explicitly, so it never reads the server's own TZ. It provides:
  - `nowLine`, `NOW_LINE_RE`
  - `localStamp`, `localDay`, `utcOffsetLabel`
  - `weekStartOf` (Israel Sunday, Italy Monday)
  - `lastLocalDays` (calendar days that are 23 or 25 hours long on DST days)
- New `server/modules/localTime.ts`: `zoneOf`, `wsStamp`, `wsDay`, `wsNowLine`, all keyed by workspace.
- Every site listed above now uses them. The agent-facing format is `YYYY-MM-DD HH:MM` local.
- Already correct and left as they were:
  - booking, availability and free slots
  - reminders text
  - `list_appointments`, waitlist, lodging, payments due dates
  - morning brief, alerts, nudges, interview hours, lead-callback hours and holidays
  - errands (personal assistant)
  - the Calendar page

## What changed in requests (bytes), and why
With the guidance layer off, every agent request is otherwise byte-identical to the baseline.
`server/economy7d14/requests.test.ts` and `server/guidance/turns.test.ts` pass, after merging N1 and N2. The tests now
normalise the new sentence exactly as they normalised the old one (`NOW_LINE_RE` → "Today is DATE."), so the
stored hashes were **not** regenerated. Tool definitions are unchanged.

1. **System prompt, every agent × every channel × he/it, and the brain route.** The closing sentence
   ` Today is 2026-12-18.` (20 characters plus a space) is replaced by (271 characters for he, 268 for it):
   `Today is Friday 2026-12-18, local time zone Asia/Jerusalem (UTC+02:00); the local time now is between 15:00 and 16:00. The week here starts on Sunday. Dates and times from your tools are local unless they end in Z (UTC): convert those to local time before you quote them.`
   With CACHE_SPLIT=1 the same sentence is the first line of the uncached tail, so the stable part is unchanged.
2. **customerContext** (the volatile part, only for a known customer on a customer channel): the `Booking:` time is
   local instead of UTC.
3. **Tool results, not tool definitions:**
   - `list_service_cases` `handed_off_at` and `last_at`
   - `query_records` `created_at`
   - `customers` dates
   - `business_snapshot` `planRenews`

   All are now `YYYY-MM-DD HH:MM` / `YYYY-MM-DD` local.

Cost and caching (calculated, not measured):
- The sentence adds about 250 characters (roughly 60–70 tokens) to every request.
- The clock is given to the hour on purpose. The sentence changes at most once an hour plus at local midnight. With
  CACHE_SPLIT off, a conversation's cached prefix is therefore rebuilt at most once per hour boundary instead of once
  a day.
- A minute-precise clock would have broken caching between turns. A cheaper alternative (date, weekday and zone
  only, with no hour) is a one-line change in `nowLine` if the owner prefers it.

## Shared and frozen files (flag)
- `server/modules/agents.ts` (shared, studio freeze "agent" group): 3 lines. The import, `todayLine(ws)` and the
  date sentence.
- `server/modules/tools.ts` (shared, studio freeze "tools" group): 1 line, `query_records` `created_at`.
- **Studio:** I recomputed the fingerprint. The designer's systemSha256 and toolsSha256 are unchanged in he and it.
  Only the file-hash groups "agent" and "tools" differ, as expected for edited files. Other tracks touch these too.
  **The integrator must refreeze (`freeze.json`) and re-run the studio regression.**
- `scripts/studio-lab/phase7d4ad/fingerprint.ts` and `scripts/studio-lab/phase7d15/K3/harness.ts`
  (`stableRequestHash`) now normalise the new sentence the same way they normalised the old one.
- **Known failure: `server/agents7d16M3/pilot.test.ts`, 2 tests (the same guard N2 reports).** The 7D.16 arm-A
  snapshot is "never overwritten". It now also differs on he-fd-angry and he-fd-change. That is caused only by the
  `memory.ts` booking-time fix. To confirm, I restored the old `memory.ts` and the test passed 14/14. I did not
  rewrite the frozen snapshot. A new freeze for the next real test is the integrator's decision.

## Tests
- `server/time7d17.test.ts`: 15/15 (`tests-after-fix.log`). Each check runs with the server's TZ set to UTC,
  America/New_York, Pacific/Kiritimati and Asia/Tokyo. It covers:
  - Israel and Italy, winter (+2/+1) and summer (+3/+2)
  - Israel's DST change on Friday 27.3.2026 and Sunday 25.10.2026, Italy's on 29.3 and 25.10.2026
  - crossing midnight, month and year ends
  - week start (Sunday or Monday, across month and year ends)
  - the agent's sentence in both markets
  - the screens' formatters
  - prompt, hand-off, returning customer, customer cards, renewal day, routine pre-check and invoice date
- Targeted regression, all passing:
  - memory, ownerTools, customers, results, adminStats, platform (dashboard), invoicing, routinePrecheck, i18n
  - booking, brief, appointmentsDst, precedence, F07/F09/F11/F21, silent matrix, authz matrix, taint suites
  - 7d12/7d13/7d14 agent suites, abHarness, creative7d7, makeDraft
  - the N1/N2/N7/N9/collections 7D.17 tests after the merge
  - requests baseline, guidance turns
- Under load, some suites need `--testTimeout=120000`. Their default 5 s limit timed out; no expectations were changed.
- `npx tsc --noEmit -p .`: clean (client included).

## Not done / not proven / needs a decision
- **The plan and billing month is computed in UTC** (`plans.ts` `monthsAfter`, `cardcom.ts`, `grow.ts`).
  - Example: a business that joins at 00:30 Israel time on 1 March (28.2 22:30 UTC) gets the next cycle boundary
    on 28.3 22:30 UTC, which is 29.3 01:30 local, not 1.4.
  - This sets when quotas reset and when charges are made. The owner's rule is "no change to pricing or
    subscription plans", so I left it unchanged. **Owner decision.** Only the displayed renewal day is local now.
- **Routines are fixed intervals** (`every_minutes`) with no time of day. The product has no time-of-day routine
  setting, and none was invented. A weekly routine drifts 1 hour across DST. "This week" and "this month" inside a
  routine now come from the agent's local date sentence.
- Internal day and month keys stay UTC (dedupe/idempotency keys only, not shown and not business days):
  - budget ledger day/month (`economy/budget.ts`, runtime freeze)
  - billing notice, owner notice and reviews idempotency keys
  - meter-alert month key
  - backup file names
  - admin cost month (`routes/core.ts` and `Admin.tsx`; provider billing is in UTC)
  - studio bench/radar
- The rolling "last 7 / 30 days" windows (brief, results totals, admin) stay rolling windows. That is the product's
  existing rule. The daily bars are now local calendar days, so the oldest bar starts at local midnight within the
  30-day window.
- Not proven: that a real model now uses local times correctly. This is simulation-free unit and request-level
  evidence only. No paid model was called.
