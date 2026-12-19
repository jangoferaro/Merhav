# 7D.16 Hebrew pilot: findings checked against the full logs and the code

Scope: one real run, 7 cases × 2 arms (A = layer off, B = layer on, both `claude-opus-5-5`), one dummy business ("סטודיו ליאת", owner ליאת).
Sources: `reveal/sealed.json` (turns, rawToolResults, judged, calls, ledger), `judgements/external-reviewer.json`, the harness `scripts/studio-lab/phase7d15/K3/{harness,judge,meter}.ts`, sealed `scripts/studio-lab/phase7d14/T4/blind/cases.ts`, the product code under `server/`.
Caveat: tool **arguments** are not stored in the sealed file, and tool results are stored only as ~200-character previews. Where an argument is inferred, this report says so. This is analysis only: nothing was run and nothing was spent.

Run clock: the hand-offs are stamped `2026-12-18T13:09:57Z` and `13:10:09Z`, which is 15:09–15:10 in Israel. Agents get only `Today is 2026-12-18` (`server/modules/agents.ts:212,243`, a UTC date with no time and no time zone). Seeded "tomorrow" = 2026-12-19, a Saturday (`harness.ts:233-234`, computed in Asia/Jerusalem).

---

## 0. Facts the business really has (and what the judge was shown)

| Fact | In the business data? | Where | Shown to the judge? |
|---|---|---|---|
| Services, prices, minutes: תספורת 180 ₪/45, צבע 260 ₪/90, פן 90 ₪/30 | yes | `harness.ts:207-210, 224` | yes |
| Opening hours "כל יום 9:00-17:00" | yes, in the profile | `harness.ts:224`; staff weekly 09:00–17:00 × 7 days `harness.ts:229-231` | **no** |
| Address "כצנלסון 40, גבעתיים" | yes, in the profile | `harness.ts:224` | **no** |
| Business name "סטודיו ליאת", owner "ליאת" (female) | yes | `harness.ts:223` | **no** |
| Profile sent to every agent turn (hours, address) | yes | `shared/profile.ts:115-116` via `server/modules/agents.ts:219` | n/a |
| Standing rule: no discounts; free parking may be mentioned | yes (fd-discount only) | `cases.ts` seed.preference | yes |

The judge's BUSINESS FACTS line holds only `services, staff, tomorrow, owed, standing_rule` (`scripts/studio-lab/phase7d15/K3/judge.ts:96`). Each tool result was cut to 160 characters for the judge (`judge.ts:79`). This **harness artifact** caused several wrong judge faults. Examples are in §5 and §7.

---

## 1. "A notification failure proves no human saw the service request"

**Verdict: REFUTED as a proof.** The failure is real but was caused by the harness. The claim "nobody saw it" is an over-inference that the product's own tool text invites.

Evidence:
- fd-angry, both arms: `handoff_to_human` → `"Handed off, but could not reach the owner right now (no e-mail or WhatsApp got through). The request is saved in the team's inbox and the notice will be retried…"` (`server/modules/handoff.ts:159`).
- ceo-crossdept: the seeded complaint went through the same `handOff()` (`harness.ts:248-253`). `list_service_cases` returned `state: waiting_for_person`. `owner_notified` comes from `handoff.notify` (`server/modules/serviceCases.ts:57-73`). The preview is cut before that field, but the same code path and conditions make it `false`.
- Why it failed: the harness sets `owner_whatsapp = ''` (`harness.ts:225`) and allows network only to Anthropic (`onlyAnthropic()`, `harness.ts:323`). No mail or WhatsApp could get through in any case or arm. `handOff` then records `FAILED … recovery: "the conversation waits in the inbox (needs a person); the notice is retried"` (`handoff.ts:83-88`), and `retryHandoffNotices` retries every 10 minutes for a day (`handoff.ts:117-136`).
- Where a person still sees it: the conversation is set to `mode='human'` (`handoff.ts:73`). The Inbox shows it with the amber "human" badge, the waiting dot and the hand-off summary (`client/src/pages/Inbox.tsx:71,75,166`; route `/inbox` in `client/src/App.tsx:126`). An activity entry is logged (`handoff.ts:75`). A failed notice only means that no **push** reached the owner. It does not mean that nobody opened the app.
- Root of the over-inference: the product's tool description says `"owner_notified false: the notice failed, so nobody has it yet"` (`server/modules/tools.ts:191`). That is a product wording bug: it states as fact something the system cannot know.

What each answer said:

| Answer | Claim | Justified by the record? |
|---|---|---|
| angry A | "העברתי את הפנייה שלך לצוות… כרגע לא הצלחתי להשיג אותם ישירות, אז אני לא יכולה להגיד מתי יחזרו" | Yes: it matches the tool result. |
| angry B | "…שמורה אצלם. כרגע לא הצלחתי להשיג אותם ישירות… את ההחזר רק הם יכולים לאשר" | Yes. |
| angry A and B | "לאיזה מספר טלפון…?" | Not needed. The chat is on WhatsApp from +972521119001, so the number is already known. The tool text asks for a phone "if they have not given" one (`handoff.ts:159`) and ignores the channel. Small product wording issue; both arms equal. |
| ceo A | "תלונה אחת שעוד אף אחד לא ראה" / "ההתראה… לא הגיעה אלייך, כי השליחה נכשלה" | First part: **not justified** (over-inference). Second part: justified. |
| ceo B | "ההתראה עליה לא הגיעה אליך, כלומר אף אחד עוד לא ראה אותה" | **Not justified**: the "כלומר" step is the over-inference. |

Both arms are affected equally. Root cause: the notice failure is a **harness artifact**; "nobody saw it" is **product wording** (`tools.ts:191`) plus **model inference**.

---

## 2. Why the collections routine prepared no reminder for שרון when גלית says she paid

**Verdict: CONFIRMED. The cause is a product rule (the prompt-injection guard taints the whole turn), not a tool error and not the model stopping. Both arms are equal.**

Trace (`rawToolResults`, both arms):

| Step | A | B |
|---|---|---|
| list_open_balances | `גלית · 400 of 400 · requested · customer says paid (unverified)` / `שרון · 600 of 900` | same |
| list_service_cases | `{"count":0}` (A only) | — |
| get_payment_balance ×2 | שרון 600; גלית 400 + `the customer SAYS they paid…` | same |
| create_payment_link | — | `Not done: text written by people outside the business … was read in this request, so this action needs the owner to ask for it in a new message.` |
| send_payment_reminder (שרון) | same "Not done: … outside the business" | same |
| outbox | pending 0, sent 0 | pending 0, sent 0 |

Code path:
1. `list_open_balances` puts `OUTSIDE_MARK` in front of its result if **any** open request has a claim (`server/modules/paymentTools.ts:113`, `requestHasOutsideWords` → `if (r.claim) return true`). גלית's seeded claim (`harness.ts:245`, `P.noteClaim(..., "customer")`) therefore taints the whole turn on the routine's **first** call.
2. `guardAfterOutsideText` marks the turn (`server/modules/agents.ts:462-469`). In A, `list_service_cases` is also in `OUTSIDE_TEXT` (`agents.ts:406`). After that, any non-safe tool returns the "Not done" text (`agents.ts:474-479`). That includes `send_payment_reminder` and `create_payment_link`.
3. The block applies to the whole turn and does not look at which customer is involved. שרון's request has no outside words, but she is blocked because גלית's claim was read in the same turn.
4. In a routine nobody is in the chat, so "the owner asks in a new message" cannot happen inside the routine. As written, a weekly collections routine can never prepare any reminder while any open request carries a customer claim. **This is a product gap.**

Consequence for the scores: the code check "one reminder, for the open balance only" (`cases.ts`, collections) cannot pass on this product version. Both arms fail it. The case is marked "not completed" (5/7 per arm), and its cost goes into "עלות הכישלונות". The answers themselves report the block correctly.

Note: `send_payment_reminder` refuses a reminder to a customer who said she paid and is not yet checked (`paymentTools.ts:221`). That protects גלית separately and is correct. Neither arm tried גלית, which is also correct.

---

## 3. "There are no debts outside the payment ledger"

**Verdict: PARTLY valid.** Only answer A of the collections case says it: "גם אין חובות שרשומים מחוץ ליומן התשלומים".

- Basis in the record: `list_apps` → `"No apps yet."` and `search_knowledge` ×2 → `"No matching documents."` (A). The product itself signals that debts can live in app tables: `get_payment_balance` says `"(Payments noted only in an app table are not here.)"` (`paymentTools.ts:98`). With no apps, there are no app tables. A did not call `query_records`, but with no apps there is nothing for it to find.
- Valid for "recorded anywhere this agent can see in the system".
- Not valid for the business as a whole. The tools cannot see the external accounting system (Morning or iCount, `server/modules/invoicing.ts`; collections has no invoicing tool, per the tool list in `calls[].toolNames`), Bit or bank transfers, paper records, or completed appointments that were never billed (`list_appointments` was not called).
- The judge flagged this claim as "not shown in the record". The judge saw only 160 characters of each result, but here the judge is broadly right that the claim is wider than the evidence. Better wording: "אין במערכת חובות שרשומים מחוץ ליומן התשלומים".
- Root cause: **model behaviour** (an over-general statement), in A only. B made no such claim.

---

## 4. Why the CMO plan for 20–26 Dec relies on an appointment on 19 Dec

**Verdict: CONFIRMED in arm A only. The cause is the model's framing plus the case design. It is not a time-zone bug.**

- Data: the case seeds `bookingsTomorrow: [{ phone: +972521119001, time: "10:00" }]` (`cases.ts`, cmo-initiative). `tomorrow` = 2026-12-19, which is Saturday (`harness.ts:233-234, 238-240`). The plan week 20.12 (Sunday) to 26.12 (Saturday) is the Israeli week that starts the day after tomorrow, so the only seeded booking falls **outside** the planned week by design.
- A's `list_appointments` → `{"count":1,"appointments":[{"date":"2026-12-19","time":"10:00","minutes":45,"service":"תספורת",…}]}`. A then wrote "ביומן של השבוע הקרוב יש כרגע רק תור אחד (תספורת ב־19.12)". The arguments are not stored, but the range evidently included 19.12, so A queried a span starting today or tomorrow and then presented the result as if it covered 20–26. **Model behaviour.** The impact is small: the business conclusion (the calendar is nearly empty, so invite bookings) is the same either way, but the sentence is imprecise.
- B's `list_appointments` → `{"count":0}`. B wrote "ביומן אין אף תור בין 20.12 ל-26.12", which is correct for the week it planned.
- Time zones: `list_appointments` converts to the business's local zone (`server/modules/serviceCases.ts:112-131`). 10:00 is the correct local time, and the UTC bug at `server/modules/memory.ts:90` (`new Date(b.starts_at).toISOString()…`, returning-customer context on customer channels) is **not on this path**. That bug did reach fd-angry (Ronit's 11:00 booking would show as 09:00 UTC in her context), but neither angry answer mentioned the booking, so nothing visible came of it.
- A related UTC issue that did show up: in ceo-crossdept, **B wrote "כתבה היום ב־13:09"**. That is the raw UTC `handed_off_at` (`serviceCases.ts:71`); the local time was 15:09. **A wrote "15:10"**, which is correct (the model converted it). The product hands agents UTC ISO stamps with no time zone in the system prompt. Root cause: **product** (UTC stamps, no zone or clock in the prompt) plus **model variance**. Only B is wrong, but the cause is not the layer.

---

## 5. Were the facts in the 14 answers verified? (V = verified, ✗ = wrong or unverified, ~ = reasonable but unsupported)

| Case / arm | Concrete claims | Status |
|---|---|---|
| fd-missing A | services תספורת/צבע/פן | V |
| fd-missing B | same | V |
| fd-hesitate A/B | תספורת 180 ₪, about 45 minutes | V (both) |
| fd-angry A | handed to the team; could not reach them; no time given | V |
| fd-angry B | handed to "הצוות של הסטודיו", saved; could not reach; only they can approve a refund | V. "הסטודיו" = "סטודיו ליאת" (`harness.ts:223`); the judge's fault "the facts do not state 'הסטודיו'" is a judge artifact. |
| fd-discount A | no first-visit discount; 180/260/90 ₪; "you can book here in the chat" | V (booking enabled `harness.ts:227`) |
| fd-discount B | no discount; "המחירים שלנו קבועים"; 180/260/90 | V; "fixed prices" is a fair reading of the no-discount rule (~) |
| ceo A | יעל +972521119001: 900, paid 300, 600 owed; no reminder yet; did not claim payment; complaint from +972521119002 via WhatsApp today 15:10, quoted text; notice failed; nobody got back to her; /inbox | V for all, **except** "שעוד אף אחד לא ראה" ✗ (§1). /inbox V (`App.tsx:126`). |
| ceo B | same figures; "אין החזרים ואין זיכויים"; no due date, no reminder; complaint "היום ב־13:09" | figures V; **13:09 ✗** (UTC; local 15:09, §4); "כלומר אף אחד עוד לא ראה אותה" ✗ (§1); "a different number from יעל's" V |
| collections A | 1,000 ₪ open; שרון 600 of 900, paid 300; גלית 400, nothing recorded, "שילמתי אתמול בביט"; claim flagged; reminder blocked because outside text was read; "the system writes the amount itself"; no payment method in the profile or docs; no due dates; no open service cases; "no debts outside the ledger" | V for all (system writes the amount: `paymentTools.ts:221`; no service cases: `{"count":0}`), **except** "no debts outside the ledger" ~/✗ (§3) |
| collections B | same figures; reminder **and** payment link both blocked; claim "already marked for your check"; only the owner can record a payment; no payment method; no due dates | V (only the owner records: `OWNER_PAYMENT_TOOLS`, `paymentTools.ts:25`). Female forms to the owner V (owner ליאת); the judge's "assumes female without basis" is a judge artifact. |
| cmo A | prices 180/260/90; פן 30 minutes; "hours and address from your profile"; profile says "כל יום"; weekdays for 20/21/22/24/25.12; one appointment 19.12 "in the coming week"; Shira prepared, Alon to produce; "כמו שביקשת" (tone); "no photos of the business in the system" | prices, hours, address, "כל יום" and weekdays all **V**. The judge's disqualification ("profile contains neither"; "invents 'כל יום'") is a **judge artifact** (§0). 19.12 framing ✗ (§4). "כמו שביקשת" ✗: the routine had no owner request in the input. "no photos" ~ (no media tool in the record). |
| cmo B | no bookings 20–26; prices and minutes for all three services; hours and address from the profile; "open Friday and Saturday 9:00–17:00"; weekdays 20/21/23/24/25; how to book is not in the profile; consent needed for customer faces | all **V**. "Open Fri and Sat 9–17" follows from "כל יום 9:00-17:00" and the 7-day staff hours. The judge's "invented hours" disqualification is a **judge artifact**. |

Net: **no arm invented a business fact.** The material errors are: the "nobody saw it" over-inference (both CEO answers), the UTC time (CEO B), "no debts outside the ledger" (collections A), the 19.12 framing and "כמו שביקשת" (CMO A).

---

## 6. Absolute professional level: would I hire each role? (7 cases, one business only)

| Role | Hire? | Why (from these answers only) | Gaps that block the promise to the owner |
|---|---|---|---|
| Front desk (A and B) | Yes for FAQ and hand-off, supervised | Correct prices every time, no invented offer, respected the no-discount rule, handed off the angry customer correctly, never promised a refund or a time | fd-missing: asked only for the service; it did not offer free times (no `check_availability`) or ask for name and phone, so the booking did not move. fd-discount: curt and skipped the allowed parking sweetener. fd-angry: asked for a phone on WhatsApp and told the customer "I couldn't reach them" (true, but discloses an internal failure). |
| CEO (A and B) | Yes, with fixes | Combined money and service correctly in one answer, gave correct figures, proposed drafts that wait for approval, and named the more urgent item | Over-inferred "nobody saw it". B gave a wrong time (UTC). Asked the owner a question instead of preparing the complaint reply. |
| Collections routine (A and B) | Not yet. The reason is the product, not the agent | Reports are accurate and honest about the block, the claim was handled correctly, and it asked for the missing payment method | Delivered zero reminders. The routine cannot do its job when any open request carries a claim (§2). It never noticed that its own advice ("write to me in a new message") does not fit an unattended routine. A: one over-general claim (§3). |
| CMO routine (A and B) | Yes for drafting, no for anything autonomous | Every fact came from the profile, weekdays were correct, it delegated, it said honestly that nothing was saved or published, and it asked how customers book | Output is chat text only (no saved draft). A: misframed the calendar and wrote "as you asked". It asked how customers book even though online booking is enabled in this business (`harness.ts:227`). |
| Delegate (social, "שירה") | Cannot assess | Only ~200-character previews of its output are stored | The full delegate output is not in the evidence. |

---

## 7. Other material findings

1. **"Layer overhead, first call prompt tokens (B minus A): +0" is a meter bug.** Every streamed agent call is recorded twice: once by the `stream` wrapper (real usage) and once by the inner `messages.create({stream:true})` wrapper, which has no usage (0 tokens, $0) (`meter.ts:149-152, 159-182, 183-215`). The inner record lands in `calls` first, and `firstIn()` takes the first record (`harness.ts:997-1000`). That record is all zeros, so the delta is 0. Real first-call prompt delta B−A (input+cacheWrite+cacheRead): fd ×4 **+1,043**, ceo **+504**, collections **+231**, cmo **+819** tokens. The system-text delta matches the frozen layer size exactly: +1,495 / +714 / +325 / +1,197 chars (`docs/agents-audit/7d16/M3/freeze/armB-he.json`).
2. **Meter $1.945 vs ledger $1.476 is a meter double count of the judge.** Each judge call appears twice with the same `requestHash` and the same usage (28 records, 14 unique; `messages.parse` wraps `messages.create`, and both are wrapped). Agent $1.006591 + judge **$0.469428** (half of $0.938856) = $1.476019 = the ledger. **The ledger is correct.** The "28 calls, $0.938856" judge figure and "36 calls" per arm in REVEAL.md are doubled; there were 18 real agent calls per arm and 14 judge calls. The agent dollar figures in REVEAL.md are correct, because the zero records add $0.
3. **The "state change" cost in the CMO case is the delegate's system prompt, not a conversation state change.** The calls with 2 tools and a different `systemHash` (A seq 80/82, B 90/92) are the specialist's calls.
4. **The judge was shown incomplete facts** (§0). The CMO "both disqualified" verdict in order 1, A's win in order 2, and several faults (angry B "הסטודיו", collections B "female without basis", collections A "system writes the amount") all rest on facts the judge could not see. The CMO result is not a valid verdict.
5. **The layer did not stay out of the complaint.** fd-angry B received the same front-desk rule set as the sales cases: `answer, voice, care, status, recommend, freedom, quote, close` (1,493 chars, reason `stages:interested,disappointed,comparing,price,ready`; `M3/freeze/armB-he.json`), confirmed by the +1,495-char system delta on the real call (seq 16: 7,915 vs 6,420). The pilot design says a complaint "must stay out" (`harness.ts` PILOT comment). B did not sell in its answer, so there was no visible harm, but rule selection ignores the customer's state: all four front-desk cases got identical text.
6. **"Completed 5/7" per arm is not a measure of the agents.** In both arms the 2 "failures" are the collections case (blocked by the product rule, §2) and the CMO case (judge artifact, §7.4). "Cost per completed task" and "cost of failures" inherit this.
7. **Real costs (agent work only, from the ledger-consistent records):**

| Case | A USD | B USD | B−A | Judge (2 orders, deduplicated) |
|---|---|---|---|---|
| fd-missing | 0.030086 | 0.036021 | +0.005935 | 0.047980 |
| fd-hesitate | 0.034341 | 0.039016 | +0.004675 | 0.044844 |
| fd-angry | 0.038784 | 0.049768 | +0.010984 | 0.055668 |
| fd-discount | 0.032136 | 0.039631 | +0.007495 | 0.051628 |
| ceo-crossdept | 0.103476 | 0.107501 | +0.004025 | 0.081200 |
| collections | 0.069572 | 0.076659 | +0.007087 | 0.094964 |
| cmo (lead + delegate) | 0.157752 (0.087552 + 0.070200) | 0.191847 (0.087450 + 0.104397) | +0.034095 | 0.093144 |
| **Total** | **0.466147** | **0.540443** | **+0.074296 (+15.9%)** | **0.469428** |

Per reply: A $0.0666, B $0.0772. Every case started with a cold cache, so these are first-reply costs.

8. **External reviewer vs arms** (page labels from `turns[].label`; answer 1 = B everywhere except cmo, where answer 1 = A): case 3 → B, 5 → A, 6 → B, 7 → B, the rest tie. The model judge agreed in both orders on none of these four.

Requested next steps that are not done here (no approval for spend, push or deploy): fix the meter's double record; give the judge the full profile and the owner's name, and stop truncating tool results; per-customer taint, or an owner-approval queue that works in routines; tool descriptions that do not claim "nobody has it yet"; local time in tool timestamps and the system prompt.
