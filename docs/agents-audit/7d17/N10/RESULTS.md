# 7D.17-N10: the owner's payments decision (we never process end-customer money)

Source: owner's binding decision, 7D.17 (§1–§7). Both markets (he1 ILS, it1 EUR). Local only, mock provider only,
no model calls, no push, no deploy, prices/plans untouched.

## What was true before (audit finding)
The business's ledger (payments.ts, 7D.13-C) was already separate from OUR subscription billing (grow/cardcom/
Stripe tables; separation.test.ts) and already refused "I paid" as a payment. But the online part violated the
decision:
- `bizPayProvider()` was ONE provider for the whole process (env `BIZ_PAY_PROVIDER=mock` or a test setter). Any
  business got a payment link from it, `account: ws` was just our workspace id. A real adapter plugged in there
  would have been the platform's merchant account collecting every business's customers' money.
- `create_payment_link` was offered to every agent with write_data whether or not anything was connected; the
  agents could not tell what the business really had.
- Reminders printed any stored `checkout_url` (also after a provider was gone).
- The webhook used one platform-wide secret; event ids were global (two businesses at the same provider could
  collide and one be dropped as a "duplicate").
- Bug: the link asked the provider for the FULL amount even after a deposit / partial payment (proved: test fails on
  the old line with 100000 vs 70000).

## Audit table (place → behaviour before → change / left)
| Place | Before | Now |
|---|---|---|
| server/modules/payments.ts provider | process-wide provider, link for any business | **changed**: links only through the business's OWN active connection (`payConnections.linkTarget`), `account` = the business's account at the provider; amount = current balance; old link not re-offered when its provider is no longer the connected one |
| server/modules/payConnections.ts (new) | — | **added**: the one uniform connection layer: adapter registry (existing mock only), capabilities `links, requests, updates, balances, partial, reconcile, documents, deposits` = adapter ∩ owner-granted ∩ active ∩ available; one active connection per business; one business per provider account; disconnect keeps history, wipes the secret; refuses our billing providers (grow/meshulam/cardcom/stripe), our merchant ids (GROW_*, CARDCOM_*, STRIPE_ACCOUNT_ID), card-like data, unknown providers (no new integrations); per-connection HMAC webhook verification |
| server/routes/payments.ts | `provider: Boolean(global)`; mock hook with global secret | **changed**: `provider` = this business can make links; `collection` = capabilities; owner-only `POST/PUT/DELETE /api/payments/connection`; new `/api/pay-hooks/c/:conn` (own secret, own account, active only, event ids namespaced per connection); legacy `/api/pay-hooks/mock` applies only for a business with an active mock connection that allows updates |
| paymentTools.ts `create_payment_link` | offered to every write agent | **changed**: offered only when the business's own provider can make links; description names the business's own account and whether deposits are enabled |
| paymentTools.ts read/write results | no capability info | **changed**: every money tool result starts with a `[Collection: …]` line: exactly what this business has, what is NOT available, "never invent a link/IBAN/online option" when none |
| paymentTools.ts `describeRequest` | balance + claim | **changed**: `evidence:` line: provider-verified · owner-confirmed by hand · customer's claim UNVERIFIED → OPEN DEBT / PARTIALLY PAID / PAID / DISPUTED / …; `P.evidenceOf()` |
| send_message (tools.ts → `paymentDetailsCheck`) | any URL/IBAN could be written | **changed** (every role that writes: proposals, hospitality deposits, collections, follow-ups): a payment link or IBAN that is not in the profile, the knowledge docs or a live link of the business's own provider is refused |
| renderReminder / refreshReminders / reminderAtSend | printed any stored link | **changed**: link only if still live; waiting reminders with a dead link are rewritten (still wait for the owner); checked again at send; `refreshAllReminders` on disconnect |
| client/src/pages/Payments.tsx (settings of collection) | link button if any provider | **changed**: card "collection from customers": none / own account connected (money goes straight to you) / unavailable / disconnected, granted capabilities, documents via Morning/iCount; connect only where an adapter exists (none in production), disconnect; link button only with capability |
| Subscription billing (grow.ts, cardcom.ts, routes/billing.ts, Plan.tsx, LegalHe/It) | ours | **left unchanged** (decision §1) |
| invoicing.ts (Morning / iCount, business's own account) | documents for the business | **left**; shown as `documents_via` in capabilities |
| customer_says_paid / note_payment_claim / owner-only record_* | claim never pays | **left** (already right); re-proved in acceptance §7 |
| Booking / deposits | no deposit charging in code; profile `depositPolicy` text | **left**; deposits through a provider only with the `deposits` capability (separate request linked to the booking, then its link); otherwise owner records it |
| Quotes (proposal role "payment terms") | instruction text | **left**; the send guard now refuses invented links/IBAN in any message |
| Routines (collections weekly) | ledger tools | **left**; capability line in its first tool result; no link tool without provider |
| Reports (payments_summary, brief) | provider vs owner already apart | capability line added; **left** otherwise |
| Onboarding (profile interview "how do customers pay") | owner-written methods | **left** (this is the allowed "owner-configured method") |
| Templates he/it-hospitality ("[IBAN o link di pagamento]") | owner placeholder | **left** (placeholder for the owner; the send guard refuses an IBAN/link not set) |
| Landing.tsx / LandingIt.tsx / productFacts.ts | no claim that we process payments (grepped) | **left**, nothing to fix |
| Prices / plans / costs | — | **unchanged**. No transaction fee or processing cost of ours exists; nothing to recompute |
| Role catalogue texts (shared/team) | "payment way from the business info" | **left** (consistent with decision; restricting payment tools per role = pending owner decision, N7) |

## Shared files touched
- `server/modules/tools.ts`: 3 lines (import + `paymentDetailsCheck` call next to `moneyMessageCheck` in send_message).
- `server/modules/paymentTools.ts` (shared with N1): merged with N1 (cd2437c). N1's per-request outside refusal is
  kept on the link tool (attached only when the tool exists).
- `server/acceptance7d17/harness.ts` + `s4-collections.test.ts` (N8): `payProvider: true` now connects the business's
  own mock account; the two `[expected-fail N10]` tests are flipped to `it()`.
- Baselines: `docs/agents-audit/7d14/T3/requests-before.json` and `docs/agents-audit/7d15/baseline/agent-requests.json`
  regenerated on the merged code (main ea569e7 + N10). **Exactly 16 keys changed**: collections, followup, qualifier,
  suppliers × he/it × web/routine. Reason: those agents no longer get `create_payment_link` when no provider is
  connected (the baseline business has none). Proven that this is the only byte change: with the tool forced back
  (old description, same position) all 46 baseline tests pass on the new code.

## Existing tests whose expectations changed on purpose
- payments.test "no provider connected": the tool is no longer offered (was: offered, then refused); the ledger call
  is refused with "not available right now".
- N1 collectionsIsolation7d17 out(11)/out(12) and N8 s4 no-provider: `Unknown tool` instead of a refusal.
- Test setups in payments/*, flows7d12/f3, agents7d14/acceptance, payments/routes: they now connect each business's
  own mock account (`server/payments/testConnect.ts`), because registering an adapter connects nobody.
No test was loosened or skipped.

## Acceptance (server/payments/providerCapabilities7d17.test.ts, 19 tests, he and it, code-proof, fake/no model)
1 connected provider: link tool, link on the business's own account for the balance; per-connection webhook: wrong
secret 401, other business's secret 401, other account 422, applied once, replay duplicate, same event id at another
business applied (no collision), cross-business event rejected; provider-verified vs owner amounts.
2 without provider: no link tool, ledger refuses a link, capability line, manual record → owner-confirmed, reminder
without any URL; invented paypal link / IBAN refused in a message, the owner's profile link allowed.
3 provider unavailable: no tool, old link not shown or sent; back when available.
4 disconnected: history kept, waiting reminder rewritten without the link and still pending, hook to the old
connection 410, reconnect = new connection.
5 partial capabilities: updates-only adapter (no link tool, "NOT available" list, partial detected); owner granted
less than the adapter (no links; deposits not enabled text).
6 our billing account: grow/cardcom/stripe/meshulam, our GROW_USER_ID, card-like account, unknown provider (no new
integration), one account in two businesses: all refused; no card columns.
7 never paid on a customer's word: customer_says_paid → claim, balance unchanged, OPEN DEBT; no record_payment outside
the owner's conversation; after reading her claim a link for HER request is refused, another customer's is made;
only a provider event clears it.
Also N8 s4 (49/49 in server/acceptance7d17) and 181 tests across payments, flows, ledger, acceptance 7d14, baselines.
Wider run before the last merge: 51 files / 743 tests passed. `tsc --noEmit` clean.

## Not proven / left open
- The front desk's DIRECT chat reply (not send_message) is not filtered for invented links/IBAN; its prompt holds only
  the owner's profile link. An output filter would touch agents.ts's reply path (shared): left for the integrator/owner.
- No real provider adapter exists (by decision). Grow/Cardcom as a business's OWN account would be a new integration:
  needs the owner's decision.
- A link created for a balance is not re-issued after a later partial payment (provider links are fixed amounts); the
  reminder always states the current balance.
- Role-level restriction of payment tools: owner decision pending (N7).
