# 7D.13-B: professional booking system — results

Local only: no paid calls, keys, network, push, deploy or production. Base `b2ab6f9`.

## Before (evidence/before.json)

One calendar per business: a second customer at 10:00 was refused even with two staff; no staff, services,
rooms, seats, combined durations or time off; B&B stays were app records with no overlap guard.

## Built (additive; a business that sets nothing keeps its one calendar, unchanged code path)

| Area | What | Where |
|---|---|---|
| Staff | personal weekly hours, weekly breaks, time off, "owner's Google Calendar blocks" toggle | `server/modules/schedule.ts`, `server/scheduleSchema.ts` |
| Services | duration, buffer, price, who performs it, room needed, seats (class), waitlist policy, fixed session times | same |
| Combined visit | cut + colour = one booking, total length, one staff member who does every part | `planFor` |
| Overlap | per staff and per room, inside the IMMEDIATE transaction; DB unique guard `staff:<id>` / `seat:<id>`; old bookings (staff '') still block everyone | `booking.ts createBooking/moveBooking`, `assign` |
| Classes | seats up to capacity; full session never booked; nearest sessions + waitlist per policy; seat moves | `proSlots`, tools |
| Google | our own booking events are cut out of the owner's busy times, so one staff member's booking never blocks another | `ownerPrivateBusy` |
| Lodging | units (adults/children/guests, pets, notes), stays as night ranges; `stay_nights` PK = a night is never sold twice; change/extend re-takes every night or nothing; party must fit; alternatives only units that fit; early check-in hint; owner confirms a request → one guest notice bound to `stay:<id>@` | `server/modules/lodging.ts` |
| Template stays as records | `create_record`/`update_record` on a stays entity whose room is a unit: refused on a held night | `recordStayConflict`, `tools.ts` |
| Agent tools | `check_availability`, `book_appointment`, `reschedule_booking` (same id, one tx, outbox.ref withdrawal kept) take `staff`, `add_services`, `seats`; refused time → nearest alternatives (same staff first, then others); same request again → "Already booked"; stay tools `check_stay_availability`, `book_stay`, `find_stay`, `change_stay`, `cancel_stay` (customers: own stays only; no change/cancel by e-mail) | `booking.ts`, `lodging.ts`, `agents.ts`, `mcp.ts` |
| Owner | API `/api/calendar/setup|staff|services|rooms|timeoff|units|stays`, move a booking; set-up is owner-only, team can add time off and stays; Calendar page cards (he RTL, it), staff choice on new booking and on the public booking page | `routes/calendar.ts`, `BookingSetupCard.tsx`, `Calendar.tsx`, `BookingPage.tsx` |
| Erasure | `forgetCustomer` also removes stays (frees nights, withdraws `stay:` messages), class seats, waitlist log lines | `forget.ts` |

## Tests (vitest, real code, mocked providers)

- Full suite: 225 files, 1662 tests pass; `tsc --noEmit` clean.
- `server/booking7d13.test.ts` (he + it): acceptance flow 1 with two staff (10:00 / 10:15 same staff → alternatives incl. the other staff; move to 12:00 keeps staff and withdraws the reminder; failed move changes nothing; cancel twice), in-process concurrency (8 parallel → 1 per staff), combined service, class full → alternative + waitlist / no-waitlist policy, seat freed, time off, breaks, business day off, room constraint, legacy bookings, DST Italy 28.3.2027 and Israel 26.3.2027, Google busy vs staff, class seat move, retire guard, seat cap.
- `server/booking7d13.race.test.ts`: six separate Node processes on one DB file at one instant → exactly 1 booking for one staff member; "anyone" with two staff → exactly 2.
- `server/lodging7d13.test.ts` (he + it): one-night overlap refused (tool and DB), check-out day free, extension checks every night, party too big → only fitting units, pets per unit, early check-in, cancel frees nights + withdraws, 6 parallel → 1, own stays only, owner-confirmed request → one notice, records guard, right to erasure.
- `server/calendarSetup7d13.routes.test.ts`: owner/member permissions on the set-up API; public page staff choice.
- `server/flows7d12/f1-booking.test.ts`: `1c GAP` (it.fails) is now a passing test.
- Evidence: `evidence/*.json` (FLOWS_EVIDENCE=1), screenshots `ui-calendar-{he,it}-{setup,lodging,mobile}.png`.

## Remains / not done

- Agent prompts and hospitality templates still describe stays as records; the checked stay tools reach those roles only once the owner adds lodging units. Model behaviour (which tool it picks, wording) is not tested: needs a real model.
- No automatic day-before reminder or review request for `stays` (records-based routines unchanged).
- Room types that are not units ("double room") in old stay records are not checked: the business must set up units.
- DST fall-back ambiguous hour, rooms for combined visits per part, per-staff prices, deposits for stays: not built.

## Owner decisions

1. Default "the owner's Google Calendar blocks this staff member" is ON for every new staff member (safe, may hide employee hours): keep, or ON only for the first?
2. Staff names are shown on the public booking page when there are two or more: OK?
3. Customers may book up to 4 seats in a class at once; more goes to the team.
4. Agents with `write_data` (hospitality roles) get the stay tools once units exist, unless the owner denied `booking` for them.
