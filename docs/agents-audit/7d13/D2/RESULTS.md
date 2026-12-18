# 7D.13-D2: booking roles wired to the booking system (he / it)

Local only. No paid calls, keys, network, push or deploy. Base `c3f2a88` (branch `claude/stoic-babbage-5od09h`).

Levels: **code-proof** = a test on the real code (real installer, tools, calendar, outbox, upgrade engine; the model is scripted with `fakeSdk`); **needs-real-model** = which tool and words a real model picks, not shown here.

## What changed

| Area | Change | Where |
|---|---|---|
| Services knowledge | In pro mode the booking tools list the calendar's services (length, who does them, class seats and session times, max 40). A name the calendar does not have is refused with the real list. Before: silently booked as a generic slot (any staff, no room, no seats) | `server/modules/booking.ts` |
| Stays for the team | `list_stays` (read_data, owner side only): arrivals / departures, party, status, `reminder_prepared`, `review_asked` | `server/modules/lodging.ts`, `tools.ts` |
| Stay messages | `prepare_stay_message` (messaging, owner side only): pre-arrival reminder or review request to the stay's own contact. Ref `stay:<id>@<check_in>#reminder/#review`: once per stay and dates, always held for the owner, withdrawn by the existing `stay:<id>@` withdrawal on change and on cancellation. After `list_stays` (guest text) only the fixed text is allowed; added `details` wait for the owner's next message | same, `agents.ts` (taint rules) |
| Record stays | A stay written as an app record on a unit named like its room now holds its nights for `book_stay`, the public page and changes (other direction of B's `recordStayConflict`) | `lodging.ts` |
| Release | `RELEASE_7D13_BOOKING` (`7d13-booking-agents`), appended after `RELEASE_7D13`: 17 kinds to v2. Instruction lines only, no permission added or removed. Owner edits and removed permissions kept (merge), rollback exact | `server/upgrades/releases.ts` |

A business with no staff, services or units: no new field, no new tool, free-text services still book on the single calendar (tested).

## Role x market

| Role | he / it | Gap (proven before the fix) | Fix | Test | Level |
|---|---|---|---|---|---|
| setter | he, it | could not know the calendar's services; a guessed name was booked as a generic 30-min slot | services in tools + refusal; v2 text: staff, add_services, seats, join_waitlist | `bookingRoles.test.ts` (services, refusal, staff + combined + class full + waitlist, no-staff business) | code-proof; tool choice needs-real-model |
| he-beauty.0, he-lessons.0, he-fitness.0, he-freelancer.0 | he | shown generic free times for a guessed name; no text about staff/combined/seats | same + v2 text | `bookingRoles.test.ts` (each template its own data: services, guessed name, class seats, full class, staff choice) | code-proof; needs-real-model |
| it-beauty.0, it-lessons.0, it-fitness.0, it-professional.0 | it | same | same | same | code-proof; needs-real-model |
| reservations he-bnb.1, he-farmstay.1 | he | stays booked with `book_stay`/public page invisible (records only); a reminder via `send_message` survives cancellation; v1 text writes stays as records (hold no night) | `list_stays`, `prepare_stay_message`, record-stay guard, v2 text (book_stay, list_stays, prepare_stay_message) | `stayRoles.test.ts` (arrivals, reminder once/held/withdrawn on move and cancel, fixed text after guest text, daily routine nothing twice, record stay holds nights, no-units business, customer never gets them) | code-proof |
| reservations it-bnb.1, it-agriturismo.1 | it | same | same | same, other data | code-proof |
| reviews he-bnb.2, he-farmstay.2 / it-bnb.2, it-agriturismo.2 (lodging reputation) | he, it | promise "every guest after departure": departures from `book_stay` invisible | `list_stays` (by check_out), `prepare_stay_message` kind review: once, only after check-out, never for a cancelled stay, review link from profile; v2 text | `stayRoles.test.ts` | code-proof |
| team frontdesk | he, it | same services gap | general tool fix only (its release is blocked by the demo v2 fixture, see 7D.13-D) | `bookingRoles.test.ts` | code-proof |
| upgrade | he legacy + he-bnb; it versioned + it-fitness | - | renamed setter and own line kept (instructions = conflict for a person), `messaging` taken away stays away (`prepare_stay_message` not offered), removed `booking` stays away, no routine switched on, rollback exact | `bookingUpgrade.test.ts`; `upgrade.test.ts` adjusted: the setter is installed at v2 like creative | code-proof |

Automatic stay reminders/review requests: the promise is the reservations/reviews roles' ("prepares, the owner approves"), so it is wired through those roles, not a new scheduler job. The team reminders agent promises appointments only (no change). Proof files: `proof/*-before.txt` (failures on the base).

## Tests

`server/agents7d13/{bookingRoles,stayRoles,bookingUpgrade}.test.ts`: 79 tests, he + it. `tsc --noEmit` clean. Full suite: 243 files, 1877 tests passed (`npx vitest run`). `upgrades/tests/d1.test.ts` needs `node_modules/.bin/tsx` in the worktree (spawns workers): it timed out with ENOENT until a local symlink to the main checkout's `.bin` was added (untracked), then 14/14 passed.

## Remains

- Real-model runs (does it pass `add_services` instead of two bookings, `staff`, `seats`; book_stay vs record): proposed, not run.
- Owners who edited a role's instructions keep their text: the v2 line is a conflict for a person on the decisions screen.
- Template routine texts still say "stays" records (routine versions are not in the release mechanism yet); the role text says to use `list_stays` when units exist.
- Room types that are not units are still not checked (B).
- Team reputation/reminders in a lodging business get the stay tools (read_data/messaging) but no text about stays.

## Owner decisions

1. Stay messages always wait for approval even when the owner set reminders to "auto" (the roles promise it). Keep?
2. The concierge may still `book_stay` directly while its rules say only the owner confirms (B decision 4): set bookings approval to "approve" for lodging, or let it book.
3. A guessed service name is refused for everyone (customers and team) once the calendar has services.
