# 7D.12 agents acceptance: findings (team-wide scope)

Local only. No paid calls, no real sends, nothing pushed or deployed. Evidence rows: `matrix.json` (156 rows: 62 role x market, 62 historical 7A needs_capability x market, 32 industry-template cases), built by `build_matrix.py` from `catalog.json` (`scripts/agents7d12-catalog.ts`) and the measured run-time reach `reach.json` (`server/agents7d12/reach.test.ts`, `REACH_OUT=...`). Dashboard tab: "קבלת סוכנים (7D.12)". Before/after test output: `proof/`.

Levels: code-proof = a test on the real code; simulation = scripted model + mocked providers; real-model / real-provider = not run here.

## Team count
- Catalog: 31 per market (`shared/team/he.ts`, `it.ts`), identical keys and tools in both markets. Measured: 31 rows installed per market, every one reachable.
- Promised: "30 סוכנים" / "30 assistenti" (`client/src/pages/Landing.tsx:347`, `LandingIt.tsx:214`, `shared/i18n/he.ts:1775`, `it.ts:1774`). The designer (7D.2) made it 31; a new business with an industry template has 30 + 2 (or + 3 for hospitality) = 32/33, which the welcome screen shows (`server/modules/onboarding.ts:167`). Renames do not change the count; a custom agent is counted once and is not a catalog member (`server/agents7d12/templates.test.ts`). **Decision needed: the number in the promise.** Not changed silently.
- Plans: Starter = 8 agents, Free = 2 (`shared/plans.ts`), only enforced on creation; a business that ends its trial on Starter keeps 31 working agents. **Decision needed.**

## Fixed (failing test first, general fix, re-run + a second case with other data)
| # | Severity / class | Defect | Fix | Test |
|---|---|---|---|---|
| 1 | high / action without approval | The CEO's weekly routine (no human in the chat, prompt "what waits for approval") had `decide_pending_message`: one model step sent customer messages nobody approved. | Owner-decision tools (`OWNER_DECISIONS`) are removed from routine runs (`server/modules/agents.ts`). Owner chat unchanged. | `routineApproval.test.ts` (he 1 msg, it 2 msgs; owner path still works) |
| 2 | high / action without approval (consent) | A marketing message was queued and sent after the person answered "הסרה"/STOP or withdrew form consent: no check at queue or send. | `outbox.purpose`; `marketingOptedOut()` checked at queue and again in `sendOutboxItem` (`server/channels.ts`, `server/approvals.ts`); email/retention messages are marketing whatever the model says; service answers not blocked. | `consent.test.ts` |
| 3 | medium / false data | `query_records` with a filter returned at most 50 rows and a `total` of ALL records: 60 converted of 120 looked like 50 or 50/120. | Returns `matching` and `truncated` (`server/modules/tools.ts`). | `recordCounts.test.ts` |
| 4 | medium / duplicate action (cost) | `write_blog_post` wrote a new paid article (and cover) on every call: routine + retry + owner made duplicates. | Same topic within 7 days (and concurrent calls) returns the existing draft (`server/modules/blog.ts`, `posts.topic`). | `blogOnce.test.ts` |

## Proven in code (no change needed)
- Every agent gets the tools of its own permission keys on the CEO -> head -> specialist path, identical to the owner's direct chat (no "only reachable through Maya" gap left for specialists); profile, owner preferences and shared rules reach every agent; no marker of the other business in any prompt (`reach.test.ts`, 62 agents).
- 17 historical peer_handoff cases: no permission added. Design/copy/brand/social use `ask_teammate`; the rest go through the manager, within MAX_DELEGATIONS = 6, and the specialist's system-recorded actions reach the CEO (`handoffViaManager.test.ts`).
- 14 templates, new and upgraded business: one front desk (the industry receptionist), old chat links still resolve, template agents under the service head and reachable, customer-safe tools only, routines off (`templates.test.ts`).
- F01-F27: all 30 files / 78 tests still pass on this code (`proof/F01-F27-recheck.txt`).
- Learning from feedback: owner preferences and design learnings are per business; one owner's reaction can't become a general rule (`server/modules/design/learnings.ts:55-70`).

## Open gaps, ranked
1. **high / action without approval (decision):** an MCP API key (`server/mcp.ts:54`) and staff chats reach the CEO's `decide_pending_message`. Staff matches the outbox UI; an external automation approving customer messages is a product call.
2. **high / duplicate action (reported to the flows agent):** the reminders agent's routine queues its own reminders while the system already sends day-before reminders (`server/modules/booking.ts:207-235`); her drafts and the followup/quote drafts are not linked to the booking/lead, so a move, cancel, reply or rejected quote does not withdraw them.
3. **high / product capability:** bookings have no staff, resource, unit or class capacity (`bookings` table); combined services have no combined duration. Affects frontdesk/setter and 10 template cases (two staff, group lessons, full classes, B&B units).
4. **medium / duplicate action:** B&B and agriturismo stays are app records with no overlap guard (`create_record`); only the owner's approval stops a double confirmation.
5. **medium / promise wording (decision):** HE reputation "review requests from satisfied customers" (review gating) vs IT "to customers"; kb "keeps the brain updated" but can only propose; quality "checks marketing consent" with no data access (now enforced in code); social cannot schedule.
6. **medium / missing data:** service head and retention cannot read hand-offs, open complaints or conversations through `query_records`; reminders has no knowledge tool (prep instructions in documents unreachable). Granting `knowledge` via a catalog release is a decision, not done.
7. **low:** CEO weekly brief asks all four heads; with heads delegating, MAX_DELEGATIONS = 6 cuts the last department (visible "Not done", not silent).
8. Opt-in (not only opt-out) for marketing is not enforced: legal decision, Italy first.

## Cost per task
Measured only for the designer (Tamar): about $0.51 per first reviewed ad, $0.65 with a fix, $0.83 with a re-review (`docs/agents-audit/7d9/RESULTS.md:144-146`). Every other role: unknown (no measured run).

## Needs a real model or a real provider (not run; proposed caps)
- Role-table outcomes that depend on what the model writes (analyst 2/10 = 20%, pricing 80 = 40%, suppliers 1 free unit, ads sums to budget, closer/no invented discount, hr/no invented salary, quality finds both defects, kb shows the contradiction, the 18 template cases marked needs-real-model): fixtures are the matrix rows. Proposal: one run per case per market on the main model, cap $6 total.
- Real providers (Twilio WhatsApp, Resend, Google Business reviews, Morning/iCount): only in a separate test environment, after approval.
