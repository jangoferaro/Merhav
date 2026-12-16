# 7D.13-H2: stays on the public booking page, Hebrew time grid direction

Everything here ran locally. There were no paid calls, no keys, no network beyond localhost, and no push or deploy. The base is `25b7e08` (branch `claude/stoic-babbage-5od09h`).

## Defects (H's report, confirmed before the fix)

1. A B&B with units and online booking turned on showed hourly slots (09:00…17:00) on `/b/:token`. Stays could only be booked by agents or the owner. Evidence: `screens/*-bnb-before.png` and `proof/routes-before.txt` (6/6 tests fail).
2. In Hebrew, the public time grid was forced to LTR, so 09:00 sat on the left and a reader met 10:30 first. Evidence: `screens/he-*-salon-before.png`, `checks-he-before.json` (`slotOrder: left-to-right`).

## Fix

- **Server** (`server/routes/calendar.ts`; `MAX_NIGHTS` exported from `lodging.ts`):
  - `GET /public/booking/:token` now adds `units`, `hourly`, `maxStayNights` and `stayDaysAhead`.
  - When a business has units, it offers hourly times only for the services the owner set up in the calendar. Rooms in the profile's price list are not counted as services. If no such service exists, `/slots` and the hourly `POST` return 404.
  - New `GET /public/booking/:token/stays` returns only the units that fit the party and are free on every night. It never shows who holds the other nights, or when.
  - New `POST /public/booking/:token/stay` uses B's `createStay` with `needsConfirm: true`. A stay made there is always **pending**, even when bookings are set to "auto", and a `status` sent in the body is ignored. A night is never sold twice (the `stay_nights` primary key), the party must fit the unit, and the unit must be this business's own id. Notes go through `noLinks`. It uses the same rate limits as hourly bookings, and its error messages are in the business's language.
  - Confirming a stay is unchanged: only `PATCH /calendar/stays/:id` does it, under S's `assertCanApprove`, and it sends one guest notice bound to the stay (`stay:<id>@`).
- **Client** (`BookingPage.tsx`, he/it keys):
  - The page has a stay form (check-in and check-out dates, adults, and children when a unit takes them).
  - Each matching unit shows its capacity, pets rule, price per night (with currency), notes and B's early check-in hint.
  - Below that come the details form and a note saying this is a request. The success screen reads "Request received… nights held, we'll confirm".
  - A business with both units and calendar services gets a "Stay / Activities and services" switch.
  - The time grid now follows the page direction, and each time stays an LTR number.

## Tests

- `server/publicStays7d13H2.routes.test.ts` covers he and it in 6 tests: a units-only B&B gets no hourly slots; the search fits the party and treats the check-out day as free; a double-sold night gets 409 in Hebrew; a party that is too big gets 400; a contact is required; another business's unit gets 404; a stay is pending even on "auto"; there is no public confirm, and an anonymous PATCH gets 401; a repeated request returns the same stay; owner confirm sends exactly one notice; an agriturismo offers both; a business without units is unchanged; booking turned off closes the stay routes.
- Playwright harness: `harness/{start.sh,setup.mjs,shots.cjs}`. It covers he and it, iPhone 13 and 1366 px, at 1x. No page overflows, there are no 5xx responses, and the whole stay flow ends on its success screen. When the phone run booked a unit and the desktop run searched the same dates afterwards, desktop showed only the other unit. In he, the time grid now reads `right-to-left`; it stays `left-to-right` in it. Details are in `screens/checks-*-after.json`.
- `tsc --noEmit` is clean. The full `npx vitest run` passed: 264 files, 2049 tests.

## Owner decisions / left

1. A lodging business shows hourly times only for services set up in the calendar. Profile services (often room names) are hidden from the hourly picker.
2. Visitors can ask for a stay up to 365 days ahead (`STAY_DAYS_AHEAD`). The appointment window (`maxDaysAhead`) does not apply to stays.
3. There is no waiting list for stays. When nothing fits, the page says to try other dates.
4. Date fields use the browser's native picker. In headless Chromium it shows mm/dd/yyyy; real phones use their own locale.
