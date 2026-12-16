# 7D.13 track C – the businesses' money (local, mock provider only)

No network, no real keys, no paid calls, no push/deploy. Our own subscription billing is untouched.

## What was built

| Piece | Where |
|---|---|
| Ledger: payment requests (one customer, one currency, integer minor units, link to booking/quote/invoice/record, idempotency key), entries (payment, refund, credit, write-off), statuses (requested, sent, partially_paid, paid, overpaid, credited, refunded, written_off, cancelled, disputed, failed), per-request history | `server/modules/payments.ts` (tables `biz_pay_*`, created on first use) |
| Provider events (webhook-shaped, mock): signature check, idempotent by event id, cross-business refused, out of order (refund before payment waits; stale failure after success ignored; older dispute event ignored), other currency refused | `payments.ts` `ingestEvent`, `POST /api/pay-hooks/mock` (exists only with `BIZ_PAY_MOCK_SECRET`) |
| Payment link once per request (same idempotency key on retry; concurrent calls make one) | `ensurePaymentLink`, `MockPayProvider` |
| Reminders tied to the request: amount = balance when written, rewritten when it changes, checked again at send (`channels.ts`, 5 lines), withdrawn when balance 0 / cancelled / written off / disputed / linked booking cancelled; none while a customer's "I paid" waits for the owner; one waiting and at most one sent per week | `prepareReminder`, `refreshReminders`, `reminderAtSend` |
| Agent tools: `get_payment_balance`, `list_open_balances`, `payments_summary` (read_data); `create_payment_request`, `note_payment_claim`, `create_payment_link` (write_data); `send_payment_reminder` (messaging); owner-only `record_payment`, `refund_payment`, `credit_payment`, `write_off_payment`, `cancel_payment_request`, `set_payment_dispute`, `dismiss_payment_claim` (owner's own conversation with the team lead, like `issue_receipt`); customer chat: `customer_says_paid` (WhatsApp-verified number only, notes a claim, marks nothing) | `server/modules/paymentTools.ts`, hooked in `tools.ts` |
| Owner API (owner only; staff 403, API key 401/403) and screen (he RTL / it) | `server/routes/payments.ts`, `client/src/pages/Payments.tsx`, nav item |
| Morning brief: "N customers say they paid, not checked" | `brief.ts` (3 lines) |
| Right to erasure: identity and free text cleared, amounts/dates/statuses kept, waiting reminders and link withdrawn | `forgetPaymentCustomer`, called from `forget.ts` |

## Tests (all pass)

- `server/flows7d12/f3-payment.test.ts`: the two `it.fails` gaps are ordinary tests now (3b he+it: 500, pay 200, event twice → 300; mixed currency refused. 3c: reminder withdrawn on full payment. 3d: failed tax document → no second charge/document/link. 3e: exact states requested → failed → sent → partially_paid → paid → refunded).
- `server/payments/payments.test.ts` (28): amounts, currency mismatch, refund/credit/write-off limits, cancel, idempotent owner entry, out-of-order events, disputes, cross-business events and tools, overpayment, link once (concurrent + timeout retry), deposit → reminder shows balance only (he-freelancer), rewrite/withdraw, stale amount blocked at send, cancelled booking, "Ho pagato ieri" (it-lessons), "acconto" (it-professional), customer WhatsApp claim, permissions (team / owner / customer / API key / analyst), period summary with sources and what is missing, `send_message` refusing amounts to a customer with a request, morning-brief line for unchecked claims, stuck link retry, money on a cancelled request flagged.
- `server/payments/separation.test.ts` (4): code never names the other side's tables; no shared keys; a full lifecycle leaves subscription/plan rows identical; a Grow webhook leaves the ledger identical.
- `server/payments/routes.test.ts` (4): owner vs staff vs anonymous, webhook signature/replay/other business, hook absent without secret, right to erasure.
- Changed existing test: `server/security.test.ts` customer tool list now includes `customer_says_paid` (adds a note-only tool; nothing removed).

Full run (`npx vitest run`, CPU shared with two other agents): 1663/1664; the one failure is `server/upgrades/tests/concurrency.test.ts` (two child processes) timing out at 60 s under load; it passes alone (2/2, 5 s). `npx tsc --noEmit -p .` clean; `vite build` OK.

Evidence: `evidence/before/` (7D.12 files; the old f3 file run against the new code: its 3b `it.fails` turns red = gap closed), `evidence/after/` (f3 run, JSON per case), `evidence/*.json` (payments tests).

## What remains

- No real provider (Grow/Cardcom/Stripe for businesses): only the mock. A real one needs per-business accounts and a signed webhook.
- The template apps' "payments" tables are not migrated into the ledger; the summary says how many such records are not included.
- `send_message` refuses an amount (₪/€/ש"ח/euro...) only for a person who has a payment request; amounts written in words are not caught.
- Payment tools are not in `SAFE_AFTER_OUTSIDE` (agents.ts): after outside text even the read tools wait for the owner (safe, maybe too strict).
- The outbox page's manual "sent" (owner opens WhatsApp himself) does not pass the send-time check.
- The nav item shows to staff too; the page then says "forbidden".

## Owner decisions

1. Which real provider for the businesses' links, and whether it is offered in Israel and Italy alike.
2. How long anonymised accounting rows are kept (legal; not set in code).
3. Refund rule chosen here: a refund closes that part of the request (it is not chased again). Confirm.
4. Whether a customer's WhatsApp "I paid" should pause reminders (current) or only flag them.
5. Release the screen to everyone or behind a flag first.
