# 7D.14-T5: owner and staff flows through the real UI (he / it, desktop and phones)

Everything here ran on this machine. The client was built in production mode (`vite build`, `NODE_ENV=production`) and served on localhost: `MARKET=he` on port 5711 and `MARKET=it` on port 5712. Each run used a fresh temp DB.

- **No keys:** no AI key was set, and outbound HTTP(S) went to a dead proxy.
- **Mocks:** the payment provider was a mock with a signed webhook.
- **Data:** dummy data only.
- **Nothing external:** no paid call, push, deploy or Railway change.
- **Base:** `de1694d`.

Every check below is a person's action in Chromium (Playwright) against the running server. Only two steps are not UI actions:
1. Marking the owner's e-mail verified in the DB, as the e-mail link would. Inviting staff needs this.
2. The payment provider's signed webhook, which is server to server.

Assertions sometimes read the app's own JSON from the same logged-in page, for example to count bookings after a double click.

## How to run it again

```
npx vite build
scripts/e2e7d14/run-all.sh <run-dir> docs/agents-audit/7d14/T5/shots      # he+it × desktop 1366 / iPhone 13 / Galaxy S8 (360 px)
npx tsx scripts/e2e7d14/matrix.mts docs/agents-audit/7d14/T5/shots        # the table below
```

- `start.sh` and `servers.sh` start and stop the two servers. The script kills each process group when it finishes.
- `flows.mts` holds the flows. It reads the real he/it dictionaries, so labels are never hard-coded.
- `lib.mts` holds the screen audit. It checks:
  - `dir` per market;
  - page overflow;
  - English words, placeholders and aria-labels;
  - raw i18n keys;
  - text cut off the screen;
  - text "squeezed to a word per line" in a narrow column.
- Every failed step saves a screenshot (`*-fail-N.png`).

## Result: flow × language × device (final run, after the fixes)

| flow | he-desktop | he-iphone13 | he-android-small | it-desktop | it-iphone13 | it-android-small |
|---|---|---|---|---|---|---|
| screens | pass 15/15 | pass 15/15 | pass 15/15 | pass 15/15 | pass 15/15 | pass 15/15 |
| signup | pass 5/5 | pass 5/5 | pass 5/5 | pass 5/5 | pass 5/5 | pass 5/5 |
| agents | pass 5/5 | pass 5/5 | pass 5/5 | pass 5/5 | pass 5/5 | pass 5/5 |
| calendar set-up | pass 6/6 | pass 6/6 | pass 6/6 | pass 6/6 | pass 6/6 | pass 6/6 |
| bookings | pass 6/6 | pass 6/6 | pass 6/6 | pass 6/6 | pass 6/6 | pass 6/6 |
| approvals | pass 3/3 | pass 3/3 | pass 3/3 | pass 3/3 | pass 3/3 | pass 3/3 |
| public booking | pass 2/2 | pass 2/2 | pass 2/2 | pass 2/2 | pass 2/2 | pass 2/2 |
| staff | pass 9/9 | pass 9/9 | pass 9/9 | pass 9/9 | pass 9/9 | pass 9/9 |
| payments | pass 6/6 | pass 6/6 | pass 6/6 | pass 6/6 | pass 6/6 | pass 6/6 |
| costs | pass 1/1 | – | – | pass 1/1 | – | – |
| errors | pass 2/2 | pass 2/2 | pass 2/2 | pass 2/2 | pass 2/2 | pass 2/2 |
| run | pass 1/1 | pass 1/1 | pass 1/1 | pass 1/1 | pass 1/1 | pass 1/1 |

**362 checks pass and none fail** (`proof/final-run-checks.txt`, `proof/final-run-summary.txt`).
- **Screens:** each run audits 15 screens: welcome, dashboard, calendar (empty, set-up, bookings), public booking ×2, payments (empty, full), agents, agent page, agent settings, plan, outbox, settings.
- **Cost report:** it is an admin screen, so it runs on desktop only.
- **Screenshots:** in `shots/`, at 1×, all under 300 KB. A few at 2× for the owner are in `shots/owner-2x/`.

What the 49 checks per run cover:
- **New business:** register form → welcome questions → a bad phone gets a message → the build fails (no AI key here) → "later" → dashboard. Then the 31-agent team is installed from the Office.
- **Set-up through the Calendar page:** online booking on; 2 staff; a room; a personal service for both staff; a 3-seat class that needs the room; a lodging unit.
- **Bookings:**
  - create one for a staff member;
  - a conflict is refused inside the form, in he/it;
  - a double click on save makes 1 booking;
  - move one to another day and time;
  - moving onto a taken time is refused in the form;
  - cancel, with a confirmation.
- **Approvals:**
  - the owner sets "bookings wait for me";
  - 2 visitors book on the public page, and both show as pending;
  - the owner invites 2 staff by link, and both join;
  - a new member has no approve permission;
  - the owner grants "booking requests" to one member with a checkbox, and it is still there after reload;
  - a member cannot change the approval rules;
  - the granted member approves from the calendar;
  - the non-granted member sees no approve button, and the API answers 403;
  - after the owner revokes the grant, the member's button is gone;
  - staff see no payments menu and no set-up forms;
  - the owner approves the rest.
- **Payments:**
  - empty state;
  - create a request with a double click → 1 request;
  - a hand payment with a double click → recorded once;
  - refund;
  - paying more than the open balance is refused inside the request's card;
  - pay the rest → paid;
  - an invalid amount gets a localized error;
  - a signed mock webhook gives "applied", a replay gives "duplicate", and the row shows paid;
  - ₪ / € throughout.
- **Agents:**
  - pause one agent from its page;
  - its tools show in he/it;
  - the list shows a "paused" badge;
  - the plan page lists it with "resume";
  - resume from its page.
- **Errors:**
  - a proxy 502 on save gives a localized "the server is not answering", and the typed text is kept;
  - offline gives a localized "no connection".
- **Run:** no 5xx and no page errors. One exception: the AI answer-check of the welcome questions is 500 here because there is no key. The page treats that as "no follow-up question" by design.

## Defects found in the browser and fixed

Each fix was first seen failing in a browser run on the old build. Evidence:
- `proof/rows-he-desktop-before.json`: the first run on `de1694d`, he desktop.
- `proof/phone-before-round2.txt`: Galaxy S8, he/it, before the layout and tool-label fixes.
- `proof/apiErrors-before.txt` / `-after.txt`: a unit test that fails on the old `api.ts` (2 of 4) and passes now.

| # | Where | Defect (before) | Now | Commit |
|---|---|---|---|---|
| 1 | Welcome questions | A WhatsApp number the server refused (e.g. "abc 123") did **nothing**. The error was set but never drawn on the question form. | The server's message is shown under the field (`role=alert`). | 84dea3f |
| 2 | Welcome, building the business | When building failed (AI outage, rate limit), the page offered only "retry". `/dashboard` sent the owner back to `/welcome`, so **the owner was trapped**. | "Later" is shown when the build failed as well. | 84dea3f |
| 3 | Every screen (`api()`) | Offline showed the browser's English "Failed to fetch". A proxy 502/503/504 showed "שגיאה 502". | Two new he/it sentences: no connection, and the server is not answering. Both say the typed text is still on screen. The server's own messages are unchanged. Test: `client/src/lib/apiErrors.test.ts`. | 84dea3f |
| 4 | Calendar | **No way to move a booking.** The API `POST /calendar/bookings/:id/move` existed, but the page had no button, so the owner cancelled and booked again. | A "Move" button on pending and confirmed bookings opens a form (day, time, staff). A taken time is refused inside the form. | 84dea3f |
| 5 | Calendar (staff) | The approve button was shown to **every** staff member. A member without a grant clicked it, the server refused (403), and **nothing was shown**: an unhandled rejection. | The button shows only to the owner or a member with a "bookings" grant (`/api/team/my-approvals`). Any refusal (permission, connection) is shown as a notice. Stays in the lodging card follow the same rule. | 84dea3f |
| 6 | Settings › "What happens on its own" (staff) | A member could change "bookings: approve → auto". The screen showed "auto" as if saved, the server kept "approve", and no error appeared. The owner's real setting was misrepresented. | The selects are read-only for staff, with the existing "owner only" note. A refused change goes back and shows the error. | 84dea3f |
| 7 | Payments | **A double click on "record payment" recorded the payment twice:** ₪100 became ₪200 paid. | The buttons wait for the answer, and each owner money entry carries an idempotency key that the server already dedupes on. A retry with the same content is the same attempt. New requests were already deduped by the server. | 84dea3f |
| 8 | Payments | A refused action, such as over-paying the balance, was shown only at the top of the page. On a phone that is off screen. | The error is shown inside the request's card, next to the button. | 84dea3f |
| 9 | Agent page | The owner **could not pause one agent**. `POST /agents/:id/pause` existed, but the only UI was the plan page's "paused" card, and that card appears only once something is already paused. | Pause and Resume on the agent page, owner only. A pause asks for confirmation and explains what stops. A "paused" badge and explanation are shown, including "paused by the plan". | 84dea3f |
| 10 | Admin | **The 7D.13-E cost report had no screen** (`/api/admin/costs`). | Admin › "Model cost per month": month picker; total, measured and estimated shown apart; tasks and the average per task; top 8 by business, agent, model and route. | 84dea3f |
| 11 | Agent settings (he/it) | Two tools showed English to he/it owners: "Approvals" and "Receipts and invoices", with English descriptions. This predates 7D.13. | he/it labels and descriptions. | (this commit) |
| 12 | Phones (360 px) | The new pause button was cut off at the screen edge (Italian). Agent names were squeezed to one word per line next to their badges. "Lezione di gruppo" and the visitors' names were squeezed in the calendar lists. | The header and badges wrap, and names get a minimum width. The audit now detects squeezed text. | (this commit) |

Changed files:
- `client/src/pages/`: `Welcome.tsx`, `Calendar.tsx`, `Payments.tsx`, `AgentView.tsx`, `Agents.tsx`, `Admin.tsx`.
- `client/src/components/`: `ApprovalsCard.tsx`, `BookingSetupCard.tsx`.
- `client/src/lib/api.ts`.
- `shared/i18n/{he,it}.ts`: new keys only.

Not touched: server code, runtime files (`llm.ts`, `env.ts`, budget), frozen studio files and default models. No studio regression is needed.

Tests and typecheck:
- `npx tsc --noEmit -p .` is clean.
- `npx vitest run server/i18n.test.ts server/style-it.test.ts client/src` passes: 7 files, 36 tests. The full suite was not run, by the rules.

Some before-run failures were harness bugs and are **not** counted as product defects:
- two identical "saved" texts (strict mode);
- a controlled checkbox read before the server answered;
- the CSS class used to find the error box;
- the same phone used for two customers. The server rightly treats the same phone, service and time as a retry of the same booking.

## Reachable now (capabilities built on 7D.13 → where the owner / staff find them)

| Capability | Owner | Staff | Proven here by |
|---|---|---|---|
| Staff, services (seats, room), rooms, lodging units, time off | Calendar › set-up cards | Read-only note, can add time off | set-up flow ×6 |
| Bookings: create / conflict / move / cancel | Calendar | Same, approve only with a grant | bookings flow ×6 |
| Public booking page (hourly) | link on Calendar | – | 2 visitor bookings per run |
| Stay form on the public page | – | – | **not repeated**: H2 covered it on 7D.13 (he/it, iPhone/desktop), and the page has not changed since |
| Approval grants (explicit, revocable, owner only) | Settings › Team › "Who approves" | sees own permission only | staff flow ×6 |
| Payments: request, partial, refund, over-pay refusal, webhook | Payments | hidden; API 403 (H) | payments flow ×6 |
| Agent pause / resume, plan limit | agent page, Agents badge, Plan card | – | agents flow ×6 |
| Cost report | Admin (platform) | – | desktop he/it |
| Continuity errors (7D.13-F) | server side; the owner sees them only as agent and channel failures | – | not a screen; F's tests |

The agents' own use of the booking, payment and stay tools can only be shown with a real model, which is paid and not run here. In the UI, the tools the owner can give an agent now all read in he/it.

## Found, not fixed (needs a decision or another track)

1. **Economics (tracks 2 and 3), measured here:** a model call that never reached the provider was settled at its **full estimate** in `budget_ledger`. Here the cause was a missing key ("Could not resolve authentication method"). The note reads "failed try", and the cost is $0.32 per call.
   - One failed onboarding took 3–4 such rows, about $1.29 per business. The admin cost report counts it as "estimated".
   - In production this would also eat a business's budget during an auth or config outage, which is item 13 of the brief: "no charge for a technical failure that code can fix".
   - The fix is in `economy/budget.ts` (a runtime file). Not changed here.
   - Evidence: the 2× admin screenshot and `budget_ledger` in any run DB.
2. **Owner-facing cost report:** E also made `GET /api/costs` for the owner. I put the screen only in Admin, because showing owners our model cost in $ is a pricing and positioning decision.
3. **Payments (C's rule, owner decision 3):** a refund does not reopen the balance. The card shows "refunded ₪50" while the balance stays ₪200, so an owner may expect ₪250. It works as decided, but the text could say so.
4. **Calendar:** a booking made from the owner's form with the same phone, service and time as an existing one returns that booking. The form closes as if it were new. This is rare and harmless, but silent.
5. **Owner can pause the team lead (Maya / Chiara):** allowed, with a confirmation. Should the CEO be pausable?
6. **The welcome answer-check returns 500 when the model is unavailable.** The page ignores it by design, but a 200 with "clear" would be cleaner in the logs.
7. **Headless browser:** Chromium in headless mode shows time inputs as AM/PM and date inputs as mm/dd/yyyy whatever the page language. This is a browser setting, not the app (as H2 noted). Real phones use their own locale.
