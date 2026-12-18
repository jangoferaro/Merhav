# 7D.13-R2: the R review's open suspicions, then the client changes of tonight

Each suspicion got a test first (real code, he1 + it1). All six were real: each test failed, then the
code was fixed in general and a second case was added. Tests: `server/review7d13R2/*.test.ts`,
`client/src/pages/paymentsLoading.test.ts`.

| # | Suspicion | Verdict | Fix | Commit |
|---|-----------|---------|-----|--------|
| 1 | An agent the owner paused comes back on an upgrade after the owner picks who stays active | **real**: `chooseActiveAgents` turned it into `paused='plan'` | Agents left out of the choice keep `owner` if the owner had paused them (keeping one is still the owner's explicit choice) | 5e807e5 |
| 2 | Overdue from 02:00/03:00 local on the due day | **real**: `due_at` was UTC midnight and overdue was `due_at < now` | Overdue = the business's local date is after the due date (DST-safe; old UTC-midnight rows read the same). New due dates are stored at the local day start, impossible dates refused, the agent sees "due … (overdue)". The auto "same request, same day" key uses the local day | c6730b3 |
| 3 | Reminder thanks for a payment after a credit note only | **real** | Thanks only when money was received and kept (`paid - refunded > 0`), not for credit/write-off | aa5f9b3 |
| 4 | "Sent by hand" skips the balance check | **real** | `decideOutboxItem(...,"sent")` runs `reminderAtSend` (paid/cancelled: refused and withdrawn; stale amount: rewritten and held), then `reminderSent` (request `sent_at`, history) | 9d09c8a |
| 5 | `setDispute` on another business's id leaves a log row | **real** | Checked first, in one transaction; `log()` also writes only for a request of that business (covers every action) | 66bc8f7 |
| 6 | Payments page blank while loading | **real** | Spinner while loading, error if loading failed; the shared `Spinner` is `role=status` with a he/it label | f360feb |

## Client review (`git diff b2ab6f9..HEAD -- client`)

Fixed (b8c56eb, 22fb4f6):
- Calendar set-up (staff, rooms, services, time off, staff hours): when the server refused, the form was
  still cleared, so the owner's typing was lost. Now it clears only on success (Playwright: refused add keeps "דנה"/"Marco", error shown).
- Plan page "choose who works": if the agent list failed to load, nothing happened (unhandled rejection). Now it shows the error.
- Payments: inputs and the action picker had only placeholders (no accessible name); the chosen request is now `aria-pressed`;
  the history showed the server's English explanations ("handed to the provider…", block reasons) in a he/it screen; now hidden (amounts, contacts, links and people's own words kept; unit test).
- Booking page: service/staff/time choice buttons now say which is chosen (`aria-pressed`).

Checked, fine: TeamSection grants (labelled checkboxes, keys for every kind), Outbox approver gate, Modal dialog roles,
stay dates/prices helpers, RTL time grid. Not changed (pre-existing, not tonight's): Outbox shows "empty" before its list loads.

Full run: `npx vitest run` 282 files, 2157 tests passed.

Playwright (1x, he RTL / it): `harness/check.cjs`, results `check-results.json`, screens `*.jpg` (no page errors).
