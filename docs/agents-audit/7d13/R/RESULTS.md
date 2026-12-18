# 7D.13-R: independent correctness review of tonight's work

Scope: `git diff b2ab6f9..HEAD -- server client shared` (booking/lodging, payments ledger, approval
authority, releases, plan agent limit, metering, continuity, UI), plus the merged public stays page (H2).
Every fix below was first shown by a failing test (real code, mock providers, he1 + it1), then fixed
in general and re-run with one more case. Tests: `server/review7d13R/*.test.ts`.

## Confirmed and fixed

| # | Severity | Bug | Fix | Commit |
|---|----------|-----|-----|--------|
| 1 | high | A stay with a date that is not on the calendar ("2027-06-31") was booked: `nightsOf` walked from it by date arithmetic (-> 07-02) and skipped the night of 07-01, which could then be **sold twice** (agent tool, owner, public page). | `nightsOf` counts no nights for an impossible date (refused everywhere); the tools say why. | 94ac0f6 |
| 2 | high | Opt-out not recorded: a lead the team wrote to as `052-...` / `333 ...` who replied "הסר"/"STOP" from `+972...`/`+39...` was not matched (outbox keeps the number as written), so **marketing kept going to them**. | `recordMarketingOptOut` also matches the outbox's WhatsApp recipients by normalised phone. | 1279332 |
| 3 | medium | **Message after cancel**: a withdrawn stay confirmation/reminder/review request, reopened (or marked sent by hand) after the stay was cancelled or moved, went out: `assertStillSendable` knew bookings only. | Same check for `stay:<id>@<check_in>` refs. | eecc792 |
| 4 | medium | **Two payment reminders** from two calls at once (double click, agent + owner): an `await import` sat between the "one already waits" check and the insert, and the check read `biz_pay_reminders`, written only after queueing. Both could be approved and sent. | Import first; check the outbox itself by ref prefix. | 856023c |
| 5 | medium | **Two review requests** for one stay from two calls at once (await on the review link after the "prepared" check). | Outbox dedupe key = the stay message ref (unique index). | 2350234 |
| 6 | medium | Payments "this month" (owner screen) and `payments_summary` dates cut at **UTC** midnight: a payment at 01:00 Israel/Italy time on the 1st counted in the previous month; on the month's first night the screen showed the old month. | `monthRange` / `localDayStart` in the business's zone (DST-safe). | e05a645 |
| 7 | low | `list_appointments` lost appointments from 23:00 local on the 25-hour day the clocks go back (end = midnight + 24 h). | End = next local midnight. | 6066754 |

## Unconfirmed suspicions (not fixed)

- `chooseActiveAgents` sets agents the owner paused (and did not keep) to `paused='plan'`, so an upgrade
  resumes them, against "owner-paused stay paused until the owner resumes them".
- Payment `due_at` is stored as UTC midnight of the due date; "overdue" starts at 02:00/03:00 local **on**
  the due day, not after it. The auto idempotency key of `createRequest` uses the UTC day too.
- `renderReminder` says "thank you for the payment already received" when the balance dropped only by a
  credit note or write-off (no payment).
- `decideOutboxItem(..., "sent")` on a payment reminder skips `reminderAtSend`/`reminderSent` (stale amount
  can be marked sent by hand; `sent_at` not updated).
- `setDispute` on another business's request id writes a log row under the caller's workspace before
  `settle` throws not_found (no data changes elsewhere).
- Payments page shows an empty page (no spinner) while loading.
