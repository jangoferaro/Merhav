# 7D.13-H: QA of tonight's merged work (local only)

Base `02f3a13` (booking B, payments C, agents D, adapters F). Everything ran on this machine: temp data
dirs, production build (`vite build` + `NODE_ENV=production`), `MARKET=he` and `MARKET=it` servers,
no keys, outbound HTTP(S) sent to a dead proxy (studio radar / mail fail safely, logged), mock payment
provider. No push, no deploy. Numbers: `results.json`; screens: `screens/` (PNG 1x, all < 300 KB);
the scripts that produced them: `harness/` (paths point at the session's scratch dir).

## Result

| Check | Result |
|---|---|
| 1. New business install (he + it: salon 2 staff, B&B 2 units, freelancer) via register → team install → template picker → calendar set-up → payments | **pass**: 31-agent team every time (+2/3 template agents), staff/services/units saved, public page lists staff, payments in ₪ / €, no server errors. Onboarding "finish" without an AI key fails cleanly (status `failed`, no 500). |
| 2. Upgrade of a DB made by `b2ab6f9` (he + it: team, template, 5 bookings, 3 records, owner edits: renamed agent, added instruction line, tool removed) | **pass**: no table lost or shrunk, 7 new tables; same session cookie still works; old single-calendar bookings block both staff, "anyone" and the owner; two staff can now share a new slot; release `7d13-agents`: 9 agents to v2, rename + owner line + removed tool kept (owner's instructions conflict recorded), rollback restores the agents byte for byte, re-apply OK, 3rd run `nothing_to_do`. **Code rollback**: old build on the new DB starts, books, and still refuses a slot held by a new per-staff booking. |
| 3. Screens (Calendar set-up, lodging, Payments, team/office, public booking; member view) he RTL / it, iPhone 13 + 1366 px | **pass after fixes** (below). Automated checks per screen: `dir`, page overflow, clipped/off-screen text, English words, focus ring on every Tab stop (57/58/26/53 stops: all visible), 5xx/page errors: none left. |
| 4. Load (HTTP) | **pass**: 50 parallel public bookings, same staff + slot → 1×200, 49×409 (p95 341 ms he / 360 ms it); "anyone" with 2 staff → 2 wins; single calendar → 1; owner API → 1; 30 stays same nights → 1; class of 3 seats, 12 parallel → 3; two server processes on one DB, 60 requests → 1. Webhook: same event ×50 → 1 applied + 49 duplicate (all 200, p95 41 ms); 20 event ids for one payment → 1 applied; bad signature → 401; refund before its payment → parked, then applied. No 500s. |
| 5. Crash recovery: SIGKILL the server at 300/650/1000 ms into a stream of bookings + stays + payment events, restart, provider replays events | **pass**: `integrity_check` ok, 0 overlapping bookings, every stay holds exactly its nights, 0 orphan nights, every applied event has one ledger entry and no entry lacks one, replays answered `duplicate`/`applied` once, outbox empty (no half-sent rows). |
| Full suite after fixes | 241 files, 1785 tests pass; `tsc --noEmit` clean. |

## Defects fixed (test first where testable)

| Commit | Defect |
|---|---|
| 82e0bca | Payments screen showed English to he/it owners: refusals ("The balance is…"), "not included" lines, history actions/states, " by the owner". Owner API now translates by code (`payErr.*`), summary adds `missing_codes`, screen maps history. Test `server/payments/ownerScreenLocale7d13.test.ts`. |
| 5c095d7 | Stays listed as `2026-12-26 → 2026-12-28 · 2+0`; now `26–28 בדצמ׳ · 2 מבוגרים`. Room/service/unit name fields were all labelled "Name". Test `client/src/lib/dates.test.ts`. |
| 6cd3bef | Payment amount field said "(ILS)" instead of ₪. |
| 6d64850 | Calendar on a phone was 9 px wider than the screen (URL card set the grid column's min width): every card's edge was cut. "45 Minuti" → "45 min"; Italian form labels aligned. |
| 02400b0 | A refused stay told the owner "this time is taken, choose another time" / "invalid input"; now nights taken / party too big. Test `server/lodgingOwnerErrors7d13.test.ts`. |
| 4fe1ec6 | Staff hours editor forced LTR in Hebrew (day on the left, dangling dashes on a phone); phone glued to the staff name in the bookings list (`דנה+9725…`). |
| cdbf119 | A team member saw the Payments menu item (page: bare "forbidden") and set-up controls the server refuses. `/me` adds `isOwner`; item hidden, controls hidden with the existing owner-only note. Test `server/meOwnerFlag7d13.test.ts`. |
| 010c570 | Booking page and the owner's new-booking form started on UTC's date: from midnight to 02:00/03:00 in Israel, "today" was yesterday. Test in `dates.test.ts`. |
| e3ab6ba | Dialogs (`Modal`: new booking, etc.) had no `role="dialog"`/`aria-modal`/label. |
| a05d861 | A bare price ("120") reached customers without currency; now "120 ₪" / "35,50 €". Test `client/src/lib/money.test.ts`. |

## Left (not fixed, by size or owner)

- Team installed from the Office, then a template from the picker → two widget front desks (onboarding avoids it; the picker path doesn't). Pre-existing; the upgrade engine's front-desk handling knows the case.
- A B&B with units that turns online booking on still gets hourly appointment slots on the public page; stays are booked by agents/owner only.
- Report-only CSP logs `script-src eval` on every page (also in `b2ab6f9`): something in the client bundle evaluates a string.
- Public time grid is LTR inside RTL (a Hebrew reader meets 09:45 before 09:00 in each row): pre-existing choice, worth a design decision.
- Provider payments beyond the balance are accepted and the request shows "overpaid" (flagged for the owner); a refund after full payment leaves status "paid" with balance 0 (C's rule, owner decision 3).
- Booking success text doesn't name the staff member; "Powered by" footer in Italian.
- Production needs `PUBLIC_URL`; without it invites return 500 and verification mails are not built (config, not code).
- History rows written before 82e0bca keep " by the owner" (local data only; the ledger is not deployed).
