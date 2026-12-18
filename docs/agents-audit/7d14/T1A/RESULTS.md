# 7D.14-T1A: independent review of the night's booking, authority and plan-limit work

This review was done adversarially, as a fresh reviewer.

The scope came from the 7D.13 reports B, D2, H2, R, R2 (booking and lodging), A and S (authority and opt-out) and P (plan limits). The review also covered how these pieces interact.

**Conditions.** Everything ran locally. There were no paid calls, no keys, no network beyond localhost, no push and no deploy, and only dummy data was used.

**Base.** The worktree was first created on an old commit (`c68a5e4`, from August). It was reset to the phase HEAD `de1694d` before any work began. All commits below sit on top of `de1694d`.

**Levels.** Every finding below is **code-proof**: a test on the real code, with mocked providers and a scripted model. Nothing here comes from a real model.

**Method.** For each finding I wrote the test first and saw it fail. The failing run is saved as `evidence/*-before.txt`. Then I made a general fix and saved the passing run as `evidence/*-after.txt`. Tests are in `server/review7d14T1A/`.

## Findings (all fixed)

### 1. HIGH: existing businesses lost agents and customer channels on the first start after the upgrade

This went against the owner's rule: "אין להשבית אוטומטית סוכנים קיימים או לשנות את השירות לעסקים קיימים ללא החלטה מפורשת".

**Scenario.** 7D.13-P enforces the agent allowance on *active* agents before every turn and in the nightly check. Production (`d6903c8`) checked the allowance only when an agent was created. So a production business over its allowance would have agents paused on its first turn after the deploy. Two examples:
- 31 agents from the trial, now on Starter: 23 agents paused.
- Trial ended with nothing bought (Free): 29 agents paused.

The same applies to customer channels. On Free, P now hands customer WhatsApp and e-mail to the owner with no AI answer. In production those were answered.

**Fix.** The fix is in a migration:
- `server/db.ts` (upgradeTables, about line 659): a database from before 7D.13-P has no `agents.paused` column, which is how production databases are told apart. Their workspaces get two new columns: `agents_plan_hold = 1` and `channels_plan_hold = 1`.
- `server/modules/agentLimit.ts`: `enforceAgentLimit` pauses nothing while `agents_plan_hold` is set. `agentLimitState` adds `hold` and `wouldPause` (a preview of who the plan would pause). The hold ends only through the owner's explicit choice of active agents (`chooseActiveAgents`).
- `server/modules/agents.ts` (about line 595): the Free-plan channel cut does not apply while `channels_plan_hold` is set.

Businesses created after the upgrade keep P's rules unchanged.

**UI.** `client/src/pages/Plan.tsx`, with i18n keys `plan.hold.*` in he and it. The plan page now shows a card: "all agents keep working; if you apply the plan, N would be paused", with the "choose who is active" button. This was checked through the real UI with Playwright:
- he and it, iPhone 13 and 1366 px.
- The card shows, the page does not overflow, and there are no page errors.
- Screenshots: `screens/plan-hold-{he,it}-*.png`. Harness: `screens/{start.sh,seed.mts,shot.cjs}`.

**Test.** `existingBusinesses.test.ts` (6 tests). It builds the production schema with dummy data in a database file: the 7D.13 columns and tables are dropped, then the file is reopened, so the real migration runs. It covers:
- he Starter: 31 agents stay active after a turn and the nightly run, and their instructions are unchanged.
- it Free: 31 agents stay active, and the owner's choice then applies the allowance.
- A new business still gets 8.
- Existing it Free still has its e-mail answered, while a new Free business does not.

### 2. HIGH (security): approval grants survived the account take-back

This went against "רק הבעלים רשאי להעניק הרשאה".

**Scenario.** `emailVerify.takeBack` runs when the real owner of an address proves it. It removes everyone the earlier registrant let in, but it left their `approval_grants` active. When the real owner invited the same person again, the grant made by the earlier registrant was live again. That person could approve messages and bookings although the real owner never granted anything. The same was true for the second take-back path (leaving businesses one was let into).

**Fix.** `server/modules/emailVerify.ts` (`revokeGrants`, used on both paths): the grants are revoked and an audit line is written for each.

**Test.** `grantsSurviveRemoval.test.ts` (he1 and it1, both paths).

### 3. MEDIUM: an inactive booking could be made active again on top of another booking

**Scenario.** `PATCH /calendar/bookings/:id {status:"confirmed"}` works on a cancelled, no-show or completed booking. It is reachable through REST, by staff or by an API key; the screen offers it only for requests. It reactivated the booking without checking the calendar.

If the time had been given to someone else, two customers held the same staff member. A partial overlap is not caught by the database's same-start guard. A class could also go over its capacity. Stays already refuse this ("re-book instead"); bookings did not.

**Fix.** `server/modules/booking.ts` (`setBookingStatus`, plus a new `stillFree`): the status goes back to active only if the time is still free. The check runs inside an IMMEDIATE transaction, the same way a move is checked:
- for a staff booking: `assign` for its staff member, room and seats;
- for the one-calendar case: `busyBetween`.

If the time is taken, the answer is 409. A no-show marked by mistake can still be undone while the time is free.

**Test.** `bookingReactivate.test.ts` (one calendar, staff, class; he and it).

### 4. LOW: a reactivated booking got no day-before reminder

**Scenario.** Cancelling withdraws the reminder, but `reminder_at` stayed set, so no reminder was prepared again.

**Fix.** Reactivating clears `reminder_at`. The outbox dedupe key (`reminder:<id>@<start>`) still keeps it to one reminder. If the old reminder was already sent, no second one is made.

**Test.** `bookingReactivate.test.ts`, block "the reminder…".

### 5. MEDIUM: the public booking page let an anonymous visitor take up to 50 places in a class

**Scenario.** The customer's agent refuses more than 4 places at once (B's decision 3), but `POST /public/booking/:token` took up to 50. One anonymous request could fill a whole class.

**Fix.** A shared constant, `MAX_CUSTOMER_SEATS = 4`, is now used by both entry points (`booking.ts` and `routes/calendar.ts`).

**Test.** `publicSeats.routes.test.ts`: real HTTP, he and it. 10 places get 400 and nothing is booked; 2 places get 200.

## Owner rule "existing staff get no automatic approval right": verified

- No migration, default or invite writes to `approval_grants`. The only insert is `grantApproval`, which requires the caller to be the owner. Invites carry only a role: `member` by default, and `owner` only from the primary owner.
- The upgrade test in `existingBusinesses.test.ts` covers this. On a database upgraded from the production schema, there are no grant rows. An existing staff member may approve none of the 7 kinds, and the owner may approve all of them (he1 and it1).
- In the UI, there is one checkbox per staff member and kind, none checked by default (`TeamSection.tsx`).
- Revoking: from the team screen (audited), when a member is removed (`team.ts`), and now on account take-back (finding 2).

## Checked and found sound (no change)

- **Identity.** `requireAuth` runs every REST request as its caller.
  - An API key is never the owner (`isOwnerUser` needs a session).
  - MCP runs as `api_key`. A routine runs as `routine`, and customer channels run as `customer`.
  - The owner's meeting (`/meeting`) and the owner line (`PUT /owner-line`) can be set up only by the owner. The line also needs the WhatsApp code.
  - `PUT /approvals` is owner-only.
- **Approval checks.** Every approval tool (`APPROVAL_TOOLS`) is checked against the live actor when it runs. Delegations inherit the actor. Outbox, social publish, broadcasts and the review reply each check their own approval on their own route.
- **Pending booking or stay confirmation.** This is done only in the route, under `assertCanApprove(..., "bookings")`. No agent or MCP tool confirms.
- **Messages queued by an API key** are held whatever the rule says (S). With the `auto` rule, a staff chat can still send a new message; this is by the owner's own `auto` rule, not an approval.
- **Overlap and concurrency.** All writes to bookings and stays run inside IMMEDIATE transactions, with database guards: `bookings_one_active_start_res` for bookings and the `stay_nights` primary key for stays. I did not re-run H's proofs (50-way load, kill -9 recovery, webhook ×50): nothing in this review touched those paths.
- **Plan limits.** Paused agents get no turn at any depth, are not offered for delegation and run no routine. Resume is refused when there is no room. "Choose" is owner-only.

## Not fixed: needs an owner decision, or not verified

1. **Moving a confirmed booking skips the "bookings: approve" rule.** A customer can move an already confirmed booking through `reschedule_booking`. It stays confirmed at the new time, which the owner never approved; it becomes pending only when Google is stale. Should a customer's move need confirmation when bookings are set to "approve"?
2. **How long the hold lasts** (finding 1):
   - The agent hold ends with the owner's "choose who is active".
   - The channel hold (Free customer WhatsApp and e-mail) has no UI to end it; buying Starter makes it irrelevant.
   - A downgrade after the deploy does not end the agent hold.

   The owner should decide all three. Track 6's preview can read `wouldPause` from `/api/agents-limit`.
3. **Leftover grants on re-joining.** As extra protection, joining a business (invite accept) could also revoke any leftover grants for that user. Not done: every removal path now revokes, so this would be redundant.
4. **API keys can still book, confirmed, over REST or MCP** (S, open). An API key can also make a cancelled booking active again (now only into a free time).
5. **Model behaviour** (does the model pick `seats` or `staff`, and what does it say when refused) was not tested; that needs a real model.

## Files changed

- `server/db.ts`: a migration. The integrator should note this.
- `server/modules/agentLimit.ts`.
- `server/modules/agents.ts`: one condition at turn entry.
- `server/modules/booking.ts`.
- `server/routes/calendar.ts`.
- `server/modules/emailVerify.ts`.
- `client/src/pages/Plan.tsx`.
- `shared/i18n/{he,it}.ts`.

No runtime files listed in RULES (llm, env, economy/budget, outputBudget, spendGuard) and no studio files were touched.

## Runs

- `npx tsc --noEmit -p .` is clean.
- Targeted vitest run: 56 files, 727 tests, all passed. The run covered this track's tests plus the related tests from the night (plans7d13, approvals7d13, security7d13S, review7d13R, review7d13R2, lodging, publicStays H2, calendarSetup, agents7d13, upgrades/tests including d1, regression-authz, forget, ownerline, booking race). I did not run the full suite, as RULES asks.
