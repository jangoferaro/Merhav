# 7D.17 N6: the doctrine (brief part 3, "התורה")

- **Base:** `4f3e541`. Local commits only; nothing pushed, no deploy, no Railway, no paid call, no real key, no customer data.
- **Sealed material:** not opened. That covers `scripts/studio-lab/phase7d14/T4/blind/cases.ts`, `docs/agents-audit/7d15/sealed/`, and the tests that load them (`server/agents7d15K3/*`, `server/agents7d16M3/pilot.test.ts`). None of those tests were run. All new cases were written fresh for this track.
- **The doctrine is still OFF for customers.**
  - The default is unchanged: `PROFESSIONAL_GUIDANCE` unset means off.
  - No switch was turned on anywhere.
  - With the switch off, every agent request is byte-identical to the 7D.15 baseline (122/122). Shadow mode is byte-identical too.
- **New doctrine version:** `prime-brains@1.0.0+stages.2`, sha256 `9b2dc9e73d86404d037884f5b2860f9ffa3e13414d75c8c062263f7a66b6df45`.
  - The previous version was `+stages.1`, sha `f9da9a46…`. The pilot's arm B used it.

## 1. Why "at most two rules per task" was promised while 8 / 3 / 7 were sent

| Where | What 7D.16 (stages.1) sent | Why |
|---|---|---|
| Front desk, plain conversation, priced catalog | 5 lines → **8 principles**: answer, voice, care, status, recommend, freedom, quote, close | `stageGuide()` emitted **every** line whose gate passed. Each line had ≤ 2 rules, and the model was told to "pick one line". |
| CEO (`owner.ceo`) | 2 lines → **3**: diagnose, position, collaborate | The same menu, with overlapping rules. |
| CMO (`marketing.strategy`) | 4 lines → **7**: audience, proof, frame, benefit, friction, care, voice | The same menu. |

**The mechanism (code, at 4f3e541):**

1. In `select.ts`, `selectGuidance()` caps at `max ?? 2`.
2. `turn.ts` then **replaced** that capped selection with the union of the stage lines (`ids = stage ? stage.ids : sel.ids`). The union had no cap.

**Why the claim was made:**
- M2's claim "at most two principles in effect" assumed the model picks one line.
- The tests asserted "≤ 2 per **line**" (`stages.test.ts`). They never asserted "≤ 2 per **request**".
- So the promise was about intended model behaviour, and the code never enforced it.
- There is also no record of which line the model actually chose (pilot §1).

**The angry customer (pilot case 3):**
- At turn 1 no trusted complaint state exists. The conversation was an anonymous site chat with a priced catalog, which counted as "sales ok" in stages.1.
- So recommend, quote and close were all in the request.
- The only safeguard was the model choosing the "disappointed" line. That is not code-level protection.

## 2. What changed (stages.2)

`server/guidance/stages.ts`, `turn.ts`, `situations.ts`, `control.ts`:

1. **One line per request, chosen in code from trusted state.**
   - Every stage set's first line is the situation's own 7D.15 pair. It is sent whenever the stage is not established by trusted state.
   - Any other line is sent only if the trusted server state sets `gates.stage` to that line **and** the line's gate passes.
   - Nothing in the product sets `gates.stage` today, so those lines are **dormant**:
     - they are kept in the code and in the frozen texts;
     - the six rules wired in 7D.16 stay in the registry, active;
     - no rule was deleted, no rule text changed, no principle reworded.
   - The menu header is no longer emitted, because with one line there is nothing to choose.
2. **Selling on a customer channel needs a verified permission.**
   - A customer line holding a sales, marketing or outbound principle, or a promotional one, also needs `salesOk`.
   - `salesOk` now means: a **verified** contact known not to have opted out.
   - An anonymous visitor no longer counts as "sales ok". A failed opt-out lookup does not count either.
   - Tested exhaustively: 7 stage sets × 2 markets × every gate combination × every stage id, including nonsense ids.
3. **Unknown means neutral.**
   - A plain customer conversation gets **answer + voice** (both service principles), whatever the customer writes: angry, hesitating, asking a price, legal, medical, bereavement.
   - The customer's words never select a line or a state (tested with injection texts).
4. **New withheld state: payment dispute.**
   - It applies when the verified contact has a live payment request marked `disputed`, or has an unverified "I paid" `claim` while a balance remains.
   - In that state the layer adds **nothing**: no turn guide and no tool-result note.
   - It ranks right after "a person is handling".
   - More generally, in any withheld state (person handling, dispute, no conversation, unmapped role) no tool-result note is added either.
   - Before this change, tool notes could still be appended in a state whose turn guide was empty.
5. **The record: selected vs sent vs evidence** (`guidance_log`). Three new columns, added with `ALTER TABLE` so existing tables get them too:
   - `rule_ids`: the rules **selected** in code (unchanged meaning).
   - `sent_ids`: the rules whose text was **actually in the request**. It is `[]` in shadow mode or when nothing was added. A turn row covers every model call of that turn (the same system text in each). A tool row covers the calls after that tool's result.
   - `evidence`: `unknown` for anything sent, `not_sent` otherwise.
     - **Receiving a rule is never recorded as using it.**
     - Only `recordEvidence(id, observed | not_observed | unknown, basis)` can change it. It needs a named reviewer basis, and it refuses a row that sent nothing.
     - No code path sets `observed`.
6. **Fingerprint fixed to be runner-independent.**
   - stages.1 hashed `String(when)`, whose source text differs between tsx and vitest.
   - Each gate now carries its text (`gate`), and that text is what gets hashed. A test asserts that every `when` has one.
   - The sha is pinned in the test and equals the frozen file's sha produced by tsx.

**Tool-result notes per turn (justified, not capped at 2 per turn).**
- After a **verified** tool result (booking, payment, hand-off), a short note may add principles that were not already in the turn: at most 2 per note, and one note per situation per turn.
- Typical front-desk booking turn: answer + voice (system), then `status` after the booking result, for **3 distinct principles** in the turn.
- Worst case, a hand-off in the turn: answer + voice, then care + status, for **4**.
- Why this is kept:
  - the note follows a verified state change;
  - `status` (describe only what the system verified) is exactly the guard against false claims that a booking or payment went through;
  - it sits after the cached content.
- The system guide itself is ≤ 2 in every request.
- This behaviour is unchanged since 7D.15. If the owner wants ≤ 2 per turn including notes, that is one decision (see §7).

## 3. Control cases: the switch ON, doctrine out (`server/guidance/controls.test.ts`, NEW, he + it, 31 tests)

**Class A — nothing at all. The request is byte-identical to off, and the record shows `sent_ids = []`, `not_sent`:**
- a person is handling the conversation;
- collections dispute, charge marked disputed;
- collections dispute, an unverified "I already paid" claim with the balance still open;
- unknown state, no conversation;
- unknown state, the conversation belongs to another business;
- a disputed customer whom the agent hands to a person: the hand-off tool result carries no note (the second request equals off).
- Existing tests, unchanged, also cover: a personal account; owner-made, studio, staffing, inventory and outbound-guarded roles.

**Class B — nothing that sells, never the menu, only these principles:**

| Case (he: physiotherapy clinic; it: beauty centre; dummy data) | Principles sent |
|---|---|
| Angry first message, anonymous site chat, priced catalog (the pilot's situation, written fresh) | answer, voice |
| Angry first message, verified contact not opted out | answer, voice |
| Legal question / medical worry / bereavement (no trusted flag exists) | answer, voice |
| Opted out, asks for a recommendation | answer, voice |
| Complaint already handed off, asks for offers | care, status |
| Open balance (not disputed), asks a price | status, answer |
| Booking cancelled, asks for a refund | status, terms |

`stages.test.ts` (rewritten for stages.2) and `turns.test.ts` add, in he + it:
- the 19 customer scenarios: exactly the principles sent, the line recorded, `sent_ids` and `evidence`;
- the decided state (verified booking), which is the only customer state with a sales-kind rule (`close` = "do not re-sell");
- 10 team scenarios, directly and through the CEO: only the role's first line;
- words never change the system prompt;
- shadow = off, byte for byte;
- the CACHE_SPLIT layout unchanged.

## 4. Token deltas per role (characters measured on the assembled text; tokens ESTIMATED at 2.5 chars/token; no count_tokens call)

Sources: `doctrine-7d17.json` (new) vs `docs/agents-audit/7d16/M2/doctrine-7d16.json` (stages.1).

| situation (variant) | role(s) | market | 7D.16 principles sent | chars (est. tok) | 7D.17 principles sent | chars (est. tok) | delta est. tokens |
|---|---|---|---|---|---|---|---|
| inbox.direct (catalog_priced(>=2 services, priced), sales ok) | front desk / tool note | he | 8 | 1495 (598) | 2 (answer, voice) | 327 (131) | -467 |
| inbox.direct (catalog_priced + verified returning) | front desk / tool note | he | 8 | 1606 (643) | 2 (answer, voice) | 438 (176) | -467 |
| inbox.direct (one priced service) | front desk / tool note | he | 8 | 1467 (587) | 2 (answer, voice) | 327 (131) | -456 |
| inbox.direct (no catalog, sales ok) | front desk / tool note | he | 7 | 1223 (490) | 2 (answer, voice) | 327 (131) | -359 |
| inbox.direct (opted out / opt-out unknown (neutral)) | front desk / tool note | he | 5 | 1005 (402) | 2 (answer, voice) | 327 (131) | -271 |
| inbox.direct (anonymous site chat, priced catalog (7D.17: not sales ok)) | front desk / tool note | he | (new variant) | - | 2 answer,voice | 327 (131) | - |
| inbox.direct (catalog_priced(>=2 services, priced), sales ok) | front desk / tool note | it | 8 | 1971 (789) | 2 (answer, voice) | 399 (160) | -629 |
| inbox.direct (catalog_priced + verified returning) | front desk / tool note | it | 8 | 2121 (849) | 2 (answer, voice) | 549 (220) | -629 |
| inbox.direct (one priced service) | front desk / tool note | it | 8 | 1907 (763) | 2 (answer, voice) | 399 (160) | -603 |
| inbox.direct (no catalog, sales ok) | front desk / tool note | it | 7 | 1618 (648) | 2 (answer, voice) | 399 (160) | -488 |
| inbox.direct (opted out / opt-out unknown (neutral)) | front desk / tool note | it | 5 | 1342 (537) | 2 (answer, voice) | 399 (160) | -377 |
| inbox.direct (anonymous site chat, priced catalog (7D.17: not sales ok)) | front desk / tool note | it | (new variant) | - | 2 answer,voice | 399 (160) | - |
| owner.ceo (team) | ceo | he | 3 | 714 (286) | 2 (diagnose, position) | 349 (140) | -146 |
| owner.ceo (team) | ceo | it | 3 | 1009 (404) | 2 (diagnose, position) | 485 (194) | -210 |
| pricing.review (team) | pricing | he | 3 | 712 (285) | 2 (diagnose, position) | 349 (140) | -145 |
| pricing.review (team) | pricing | it | 3 | 1018 (408) | 2 (diagnose, position) | 485 (194) | -214 |
| marketing.strategy (team) | cmo | he | 7 | 1197 (479) | 2 (audience, proof) | 338 (136) | -343 |
| marketing.strategy (team) | cmo | it | 7 | 1678 (672) | 2 (audience, proof) | 479 (192) | -480 |
| marketing.offer (team) | copywriter | he | 6 | 1223 (490) | 2 (benefit, proof) | 339 (136) | -354 |
| marketing.offer (team) | copywriter | it | 6 | 1687 (675) | 2 (benefit, proof) | 458 (184) | -491 |
| marketing.identity (team) | brand | he | 3 | 695 (278) | 2 (voice, distinct) | 341 (137) | -141 |
| marketing.identity (team) | brand | it | 3 | 937 (375) | 2 (voice, distinct) | 440 (176) | -199 |
| sales.lead_review (team) | cso | he | 3 | 678 (272) | 2 (listen, scope) | 327 (131) | -141 |
| sales.lead_review (team) | cso | it | 3 | 902 (361) | 2 (listen, scope) | 430 (172) | -189 |

Unchanged (50 situation x market entries): marketing.article, marketing.campaign, marketing.concept, marketing.offer_terms, operations.booking, operations.collections, operations.lead, operations.payment, outbound.first, outbound.follow, owner.diagnosis, reputation.reply, research.market, review.quality, sales.consult, sales.decided, sales.objection, sales.proposal, sales.setter, service.cancellation, service.care, service.delay, service.handoff, service.knowledge, service.reminder

**Reading the table:**
- The front desk, CEO, pricing, CMO, copywriter, brand and CSO now send exactly their 7D.15 text. For the front desk in the neutral case, that is the 7D.15 bytes plus the verified returning line when it applies.
- The front desk sends about **−360 to −470 estimated tokens per call in he**, and **−490 to −630 in it**, against stages.1.
- Dollars (**calculated**, claude-opus-5-5 at $4/M input, $5/M cache write, $0.20/M cache read):
  - pilot front desk, he: −467 tokens ≈ **−$0.0019 per uncached call**, **−$0.0023 on the call that writes the cache**, **−$0.0001 per cached read**;
  - CMO, it: −480 tokens ≈ −$0.0019 per uncached call.
- Roles without a stage set are unchanged, and so are all non-plain customer states.

## 5. Frozen texts

- **New:** `docs/agents-audit/7d17/N6/doctrine-7d17.json`, made by `npx tsx scripts/guidance/freeze-doctrine.ts`.
  - It has the same keys as the 7D.16 file, plus the anonymous-chat variant.
  - It lists every **dormant** line ("DORMANT trusted stage …") with its exact text, so the text of every reachable request is on record.
- **Kept untouched:** `docs/agents-audit/7d16/M2/doctrine-7d16.json` (stages.1, the pilot's arm B) and `doctrine-v1-7d15.json`.
- **M3 arm freeze (`docs/agents-audit/7d16/M3/freeze/armB-*.json`): NOT regenerated, on purpose.**
  - It is the record of what the pilot ran.
  - Regenerating it means running the harness preflight over the sealed cases, which this track must not do.
- **Consequence for the integrator:**
  - The harness `checkFreeze()` will now report "doctrine version … != frozen" and "B's added text changed" for arm B.
  - So `server/agents7d16M3/pilot.test.ts` ("arm B == its freeze") is expected to fail until a new arm-B freeze is made for the next real test (part 7).
  - Make it into a new freeze folder for that experiment, rather than overwriting the pilot's.
  - I did not run that test, because it loads the sealed cases.
  - Arm A and the judge are unaffected: off is unchanged.

## 6. What is proven / not proven

**Proven (free, deterministic, fake model, real `runAgentTurn` path):**
- The guide sends ≤ 2 principles in every request, for every situation, gate and stage.
- Sales, marketing, outbound and promotional principles never reach a customer request, except `close` with a verified booking.
- Unknown states get the neutral answer + voice. Withheld states get nothing, including tool notes.
- The customer's words cannot change any of this.
- Off and shadow are byte-identical to the baseline (122/122). Shadow sends nothing and records `not_sent`.
- The record separates selected / sent / evidence, and evidence cannot be claimed without a basis.
- The version and fingerprint are new and runner-independent.

**Not proven:**
- That the neutral pair helps or hurts answer quality. The pilot found no benefit from the menu, and the pairs had no proof of added value either.
- Whether any sent rule is applied in real output. Every record stays `unknown` until a reviewer records a finding.
- Real token counts (estimated at 2.5 chars/token).
- Sensitive or legal/medical turns are only "neutral"; the code cannot tell them apart, because no trusted flag exists. The product's base prompt and `handoff_to_human` handle them, as with off.

## 7. Decisions for the owner

1. **Which verified record, if any, may establish a customer stage** and so allow a sales line (recommend / quote / close)? Until decided, they are dormant.
   - Options: none (keep dormant), or a record the business owns, e.g. a quote requested through a form.
   - Not invented here: that would be new business policy.
2. **Team task kinds** (CEO "owner_decision", CMO "introduction / sensitive_task", CSO "discount"…): should a structured task kind passed by the delegating code be allowed to select them? Today only the role's first line is sent.
   - Note: a copywriter asked to word a complaint reply still gets benefit + proof, because no trusted "sensitive task" flag exists. This limitation was already known in K1.
3. **Per-turn cap including tool notes** (today the system guide sends ≤ 2, plus ≤ 2 more per verified tool result). Should the total be hard-capped at 2?
4. **Opt-out:** kept as neutral service pair (answer + voice), not fully withheld. Opt-out is about marketing sends; the customer wrote to the business. Say if it should be fully withheld.

## Files

- `server/guidance/stages.ts`: stages.2 selection, `isSalesRule`, `gate` texts, `SELECTION`, fingerprint.
- `server/guidance/situations.ts`: the `payment_dispute` withheld state; anonymous is not `salesOk`.
- `server/guidance/turn.ts`: one line; `sent`; no tool notes in withheld states; `given` = what was sent.
- `server/guidance/control.ts`: `sent_ids`, `evidence`, `evidence_basis` (migration), `recordEvidence()`.
- `server/guidance/controls.test.ts` (**new**); `stages.test.ts` (rewritten for stages.2); `stages.scenarios.ts` (`sent` field, texts unchanged).
- **Changed expectations, on purpose:**
  - `turns.test.ts`: stage roles now expect their 7D.15 pair, and DIRECT / opt-out expect answer + voice;
  - `registry.test.ts`: the `guidance_log` column list gains 3 columns.
- `scripts/guidance/freeze-doctrine.ts`, `docs/agents-audit/7d17/N6/doctrine-7d17.json`.
- **Shared files** (agents.ts, tools.ts, llm.ts): **none touched.** Studio: none touched. The 7D.15 baseline was not modified.

## Test runs

- `npx vitest run --testTimeout=60000 server/guidance server/economy7d14/requests.test.ts server/studio7d15/studioGuidance.test.ts`: **7 files, 316 tests pass.**
  - Under the shared-CPU load (load avg ≈ 14), two first-in-file tests timed out at the default 5 s.
  - They pass with the longer timeout. Their content is unchanged.
- `npx tsc --noEmit -p .`: clean.
