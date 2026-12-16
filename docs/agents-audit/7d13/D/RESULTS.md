# 7D.13-D: professional upgrade of the agent team (he / it)

Local only. No paid calls, network, push or deploy. Base `aa2109d`. Rows: `matrix.json` (94 rows: 31 roles x 2 markets + 32 industry template agents), built by `build_matrix.py` from a dump of the catalog's newest content.

Levels: **code-proof** = a test on the real code; **simulation** = scripted model (fakeSdk) + mocked provider; **needs-real-model** = not shown here. No result below claims real-model quality.

## What changed

| Commit | What |
|---|---|
| 750d231 | Release `7d13-agents` (catalog v2 for 9 kinds, both markets, reversible, only read-only grants). New read-only tools under `read_data`, never in customer chats: `list_service_cases`, `check_marketing_consent`. Promise texts: 31 agents; no "satisfied customers" (he landing). |
| e619e18 | Template agents are installed at their newest catalog version (before: v1 text recorded as the newest version, so any template release would have looked like an owner edit). |
| 4210699 | `list_appointments` (read-only, local dates, `reminder_prepared`, `review_asked`): reminders, reputation, analyst, marketing could not see the calendar they promise to work from. |
| f7c8fec | Cross-department flows (simulation) and the routine-drafts decision on record. |
| b925d0e | Promise texts: team screen names Maya (female CEO); landing illustration "operations: week's appointments summary". |

Each fix: failing test first (`proof/promises-before.txt`, `proof/templateInstall-before.txt`, `proof/appointments-before.txt`), then the general fix, then a second case with other data (he and it businesses, different data). After: `proof/agents7d13-after.txt`.

Existing businesses get the upgrade only through `RELEASE_7D13` (`server/upgrades/releases.ts`): the engine keeps renames, personal instructions and tools the owner took away; nothing switches a routine on; rollback restores the snapshot exactly (`server/agents7d13/upgrade.test.ts`, he legacy + it versioned). Nothing is rolled out: a person starts it.

## 31 agents x he/it

Same state in both markets unless noted.

| Agent | State | Note | Level |
|---|---|---|---|
| ceo | ok as is | gets cases + appointments via read_data; MCP/staff approval: track A | code-proof, simulation |
| cmo | ok as is | sees booked slots now | code-proof |
| copywriter | ok as is | release slot is a test fixture (demo v2) | needs-real-model |
| social | ok as is | "plans" is true; cannot schedule | needs-real-model |
| creative | ok as is | v2 from 7D.1 | code-proof |
| seo | ok as is | "updates for Google" are drafts | needs-real-model |
| ads | ok as is | plans only, said so | needs-real-model |
| email | **upgraded** | consent check before a campaign | code-proof, simulation |
| reputation | **upgraded + promise changed** | he: "from satisfied customers" removed (gating); works from appointments, skips asked/cancelled/open cases | code-proof, simulation |
| brand | ok as is | | needs-real-model |
| designer | ok as is (frozen) | not touched; has no read_data, so no new tool reaches it | code-proof |
| cso | ok as is | | needs-real-model |
| qualifier | ok as is | | needs-real-model |
| setter | waits for track B | staff/rooms | code-proof (7D.12) |
| proposals | ok as is | | needs-real-model |
| followup | decision | routine drafts refused after reading records (7B guard); lead reply withdrawal: track A | code-proof |
| closer | ok as is | | needs-real-model |
| retention | **upgraded** | no invitation over an open complaint or without consent | code-proof, simulation |
| cxo | **upgraded** | report from real cases (closed unanswered, notice not delivered) | code-proof, simulation |
| frontdesk | ok as is | new tools never in customer chats | code-proof |
| reminders | **upgraded** | +knowledge, appointments, skips system-reminded; duplicates: track A | code-proof, simulation |
| care | **upgraded** | never claims a person got a case whose notice failed | code-proof |
| kb | **upgraded + promise changed** | "keeps updated" -> "finds and proposes" | code-proof |
| coo | waits for track C | payments ledger | - |
| collections | **upgraded** | +knowledge (payment method), balance only; ledger: track C | code-proof |
| analyst | ok as is | now reads bookings/cancellations | code-proof |
| pricing | ok as is | | needs-real-model |
| suppliers | ok as is | | needs-real-model |
| research | ok as is | | needs-real-model |
| hr | ok as is | | needs-real-model |
| quality | **upgraded** | promised consent check: +read_data, `check_marketing_consent` | code-proof |

Promise texts changed: landing he/it and team screen "30" -> "31" (a template business has 30 + its 2-3 industry agents); he landing review line; he `aiteam.text`; reputation (he) and kb (he, it) descriptions; quality description (now true).

## Industry template roles (32)

All: install path fixed (newest version, `templateInstall.test.ts`); with read_data they now also reach appointments, cases and consent (owner side only). Receptionists and bookings roles (12): **waits for track B** (capacity, staff, units, combined duration, overlap). Payments/renewals roles (6): **waits for track C**. Reminders/reviews, concierge and trades roles (14): ok as is (review requests only for records marked as visited); reminder routines duplicating the system's: track A. Template cases themselves: needs-real-model.

## Cross-department (simulation, `crossDept.test.ts`, he + it)

- owner -> CEO -> service head: closed-without-answer and failed-notice cases reach the owner's answer.
- owner -> CEO -> sales -> retention: complaint and no-consent left out; in the request that read the complaint nothing is queued; after the owner's "go" one draft; opt-out refused by the system.
- lead -> booking -> cancel -> reminder -> review request: one reminder, one review request, none for the cancelled booking, no agent adds a second.

## Owner decisions

1. Routine drafts (`routineDrafts.test.ts`): follow-up, collections, reminders routines read records and then can never queue a draft (7B outside-text guard). Keep (routines only report), or let `send_message` queue a draft that always waits for approval after outside text.
2. Opt-in for marketing (esp. Italy): agents can now see "no consent recorded"; the send path blocks only opt-outs.
3. Reputation reading Google review drafts (today only the CEO in the owner's chat).
4. kb: an approval queue for its proposals (today the owner edits the brain or asks Maya).
5. System review requests (`reviews.ts`) are not checked against opt-out or open complaints: reported to track A.
6. Releases for copywriter/social/frontdesk/seo and the CEO routine are blocked by test fixtures that use "version 2" as demo: move the fixtures to "next version" before the next release of those kinds.

## Needs a real model (proposed, not run)

The role rows marked needs-real-model and the cross-department flows above, one run per case per market on the main model; cap $6 total, as in 7D.12.

Full suite after the changes: 228 files, 1668 tests passed (`npx vitest run --maxWorkers=2 --minWorkers=1`); `tsc --noEmit` clean. Matrix: `npx tsx dump-catalog.ts > catalog.json && python3 build_matrix.py catalog.json > matrix.json`.
