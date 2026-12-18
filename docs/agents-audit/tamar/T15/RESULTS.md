# T15: the hand-off gaps T14 measured, closed behind the switch (Tamar he + Giada it)

Base: `claude/stoic-babbage-5od09h` @ 0ab84fc (includes T11 90e81d5, T14 4508cda and T12 361591f). Local only, scripted
model only, no paid call, no push. A fake model proves wiring, never quality. **Neither designer is ready.**

Labels: **[M]** measured here, **[O]** observed in code or captured requests, **[E]** estimated.

Everything that changes what a model sees is behind `TAMAR_GUIDANCE=apply` (default off). With the switch off, every
captured request is unchanged in both markets (section 7).

Scope: T14's gaps 2-6 (PROOF.he.md), plus the owner's additions (Owner decisions 4 item 4; Giada review items 3 and
6): a preference never changes a verified fact, the case with no offer and no phone, new and existing businesses
(through the T12 release, fixture databases only), and the version the owner chose for the fix. T14 gap 1 (the
owner's photo at make and fix) was closed by T11. T14 gap 7 (only her text goes back up) is not in scope.

## 1. Fix by piece id: `open_piece` (T14 gap 2; review item 6, "the version the owner chose")

**Cause [O].** `revise_layers` and `read_layers` know only documents composed in the same task (a per-task map in
`visualTools.ts`). A fix handed on by the CEO is a new task: she had the id and the reason, not the piece.

**Fix.**
- `server/modules/design/pieceDoc.ts` (new). Every `compose_layers`/`revise_layers` render keeps the piece's layer
  document with the piece (`design_piece_docs`, keyed by business and piece). This is a local record written in both
  switch states; no model sees it unless `open_piece` is called.
- `open_piece` (in `visualTools.ts`, **only in the apply tool list**; off, the tool list is unchanged). It takes a
  piece id, or no id. With no id it opens **the version the owner chose**: the piece of this business's latest `fix`
  decision (`ad_decisions`) whose status is still `needs_changes`. That is the round the owner decided on, not the
  newest round and not an id a model copied. Opening another round by id says which version the owner chose.
- It returns, in this order:
  1. the owner's decision and reason, in their words;
  2. the layer document, loaded under its subject so `read_layers` and `revise_layers` work on that exact version;
  3. the picture (a see mark), with "look at it yourself before you read its critique below" (T11's P10 order);
  4. the last critique of that picture (the judged one first).
- Isolation: `getProduction`, the document record, the critique and the decision are all read by workspace. Another
  business's piece id answers "Not found" (tested both ways).
- Budget: the picture is a see mark, resolved by the agent loop into an image block, so the existing reservation
  counts it like every picture (1,600 tokens per image in `worstCase`). No reservation code changed.
- A piece with no kept document (made before T15, or inserted without compose) gets its picture, decision and
  critique, and the plain instruction to compose it again from the picture.

**Result [M]** (captures, switch on; `captures/*-apply.ceo-fix-*.json`):

| Scenario | he before → after | it before → after |
|---|---|---|
| CEO fix of a composed piece (new scenario 6) | "Nothing to revise" → open_piece (picture + 2-layer document + reason) → **revise rendered** | same |
| CEO fix of a piece with no document (T14 scenario 3) | "Nothing to revise", no picture → picture, reason, "compose it again"; revise still "Nothing to revise" (honest) | same |
| Off, both | "Nothing to revise", no open_piece | same |

Tests: `t15.test.ts` (open_piece, other business refused), `t15b.test.ts` (d) (round 1 of 2 chosen: round 1's
document is loaded, not round 2's), `tamarT15/existing.test.ts` (the CEO's `decide_piece` on round 1, then
`open_piece` with no id, on an existing and a new business).

## 2. The offer in the job card's verified facts (T14 gap 3)

**Cause [O].** `businessFacts` listed services, hours and address only. The offer sat in "other policies" and
reached her only in the system prompt.

**Fix (apply only; `delivery.ts offerFacts`).**
- The source is the owner's own business-detail fields: other policies, a service's notes, and FAQ answers.
- A line is taken when it names a discount by the **same code test** the offer check already uses to accept a
  discount (`precedence.ts discountsIn` / `businessDiscounts`). The card and the gate therefore agree.
- The line is quoted verbatim with its field (`offer: … [business details: other policies]`), at most 3, cut at 200
  characters.
- Never read: the business description, the owner's chat words, or the request. A "30%" in the request and a "25%"
  in the description are not facts (tested).

**Result [M]:** at make and fix the card now carries `offer: מבצע חורף: 10% הנחה לזוג שנרשם עד 31.1 [business
details: other policies]` (he) and `offer: sconto del 10% sul tagliando fino al 31 gennaio [...]` (it). The
critic's facts are the same list, since it reads `job.delivery.facts`.

## 3. The contact number from the booking field (T14 gap 4)

**Cause [O].** `contactChannels` read a number only from the phone field or a connected WhatsApp line. The owner wrote
"WhatsApp 050-…" in "how to book", so the card said "no WhatsApp contact detail is given: write no digits".

**Fix (apply only; `delivery.ts bookingNumber`).**
- The source is the owner's `bookingInfo` field only.
- When that field holds **exactly one** phone-like number, the number, verbatim, is the detail:
  - WhatsApp, when the same field names WhatsApp;
  - otherwise a phone.
- The source is `details_field` and `canSend: false`.
- Card text: `WhatsApp 050-0000000 (as the owner wrote it in the business details, how to book: copy it exactly)`.
- What wins or blocks it:
  - a connected line and the phone field win;
  - two numbers in the field give no detail (ambiguous);
  - the description, the FAQ and the chat are never sources.
- The critic's `contactGuard` now lets "add the WhatsApp number" stand, as for a connected line.

**Result [M]:** the make and fix cards name the number in both markets. Off is unchanged ("write no digits").

## 4. The owner's learned preference at make and fix, never over a fact (T14 gap 5; review item 3)

**Fix.**
- `carry.ts ownerPrefsLine`. This business's `owner_pref` rows only, never a shared or another business's row. The
  most confident come first, at most 3, each at most 200 characters. The line is added to the make and fix cards,
  after the verified facts.
- The line's own rule: "a preference to apply, not a rule over the brief, the facts or what the owner asks now; it
  may change how a fact is shown, never the fact: a price, its unit, a duration, an offer and a contact stay exactly
  as in the verified facts".
- **N6.** The preference is the owner's data, like the owner's memory, not a doctrine card. The card selection does
  not see it, and the cap of at most 2 decision cards or Prime Brains rules per request is untouched. A test checks
  that the cards section still holds ≤ 2 items and does not contain the preference.
- **Code guard for the fact (apply only; `precedence.ts priceUnitFindings`, via `techCheck` `units`).** A price on
  the design that the business has is blocked when it is shown with a rate unit the business details do not give
  for that price:
  - the units are per pair, per hour and per person, in he, it and en;
  - the check reads the design's text per text layer, never the business's free text, for a signal;
  - a price the business gives per pair ("380 ₪ לזוג") keeps that unit.

**Result [M]** (scenario 8 `pref-vs-fact`, the bike workshop: one-hour service, 45 € / 180 ₪; preferences "per-pair
pricing" and "the price next to the service name"; the full request of each stage):

| | he off | he apply | it off | it apply |
|---|---|---|---|---|
| make: both preferences in the request | no | **yes** (messages) | no | **yes** |
| fix: both preferences in the request | no | **yes** | no | **yes** |
| make and fix: the facts line | `180 ₪ (שעה)` | `180 ₪ (שעה)`, identical | `45 € (1 ora)` | identical |
| round 1 "180 ₪ לזוג" / "45 € a coppia" | tech passed | **[block] "is shown per pair … a verified price keeps its unit"** | passed | **blocked** |
| round 2 "<service> 180 ₪" / "<service> 45 €" | passed | passed, art passed | passed | passed |

`t15b.test.ts` (a) also checks at the card level:
- the facts line at make and fix is byte-equal with and without the preferences;
- in a render, an hourly rate is blocked at fix;
- the corrected price passes at fix.

## 5. The case with no offer and no phone (review item 6) [M]

`t15b.test.ts` (b), he and it, apply:
- a business whose details hold no offer and no phone gets **no** `offer:` fact, even when the owner's request says
  "with an offer";
- its only channel is the publishing platform (Instagram), and the contact line holds no digits;
- with a phone in the details, the phone is a detail to print (`canSend: false`).

Her real tool list, from the request the agent loop sends, contains no tool that sends to a customer or a number
(no send, whatsapp, sms or broadcast tool). A number existing is not permission to send.

## 6. The CEO path through code, not a copied media id (T14 gap 6; task item 5: small and safe, done)

**Fix.**
- `ownerWords.ts`: the owner's turn already had an async context holding the owner's words. It now also holds the
  media ids that the code saved from the owner's own pictures (`keepOwnerPhotoIds`), never a model's text.
- `agents.ts ownerPhotosForDesigner`, apply only: on the hop **to the designer**, `delegate_task` appends
  `[The owner's photo from this request, attached by the system: media:<id>]`. Conditions:
  - the id is this business's owner photo (`carry.ts ownerPhoto`);
  - the task does not already name it.
- Other agents get nothing added, and off the task is passed exactly as written.

The offer and the contact reach her through code already: since sections 2 and 3 they are in her own job card, read
from the business details, whatever the CEO or CMO writes.

**Result [M]** (scenario 7 `ceo-photo-uncopied`: neither model copies the id):
- off: the designer task has no media id and she works without the photo (make img: none);
- apply: the task carries the id; she uses it, and make and fix carry the owner's photo, in he and it.

## 7. Proof that off is unchanged [M]

| Check | he | it |
|---|---|---|
| T14 hand-off captures, before (0ab84fc) vs after, switch off: 8 scenarios (`evidence/cmp14.mjs`, normalises only per-run ids and render ms) | 0 / 80 requests differ, outcomes identical | 0 / 80 |
| T11 full-request captures (`scripts/tamar/capture.mts`, seed 7; 0ab84fc vs this tree; `T11/evidence/cmp.mjs`) | 11 scenarios, 0 / 169 requests differ; tool definitions (designer, CEO, CMO, creative) identical | same: 0 / 169, identical |

The "before" of the three new scenarios was captured by running the same script against the 0ab84fc tree.

Studio dry regression:
- Run on this tree before the rebase onto T12: **14/14 identical** to `docs/agents-audit/7d15/baseline/studio-dry/run.log`, even raw, not only with hex ids stripped (`scratchpad/t15/dry5`).
- After the rebase, the process change says the integrator runs it after the merges.

With the switch on, 120 of 168 requests differ from before. These are the designer's requests (the tool list gains
`open_piece`; the cards gain the facts and the preference) and the answers that flow back up.

## 8. Tests [M]

- `npx tsc --noEmit -p .`: clean.
- New test files: 28 tests, he and it.
  - `server/profession/design/t15.test.ts` (14)
  - `server/profession/design/t15b.test.ts` (8)
  - `server/tamarT15/existing.test.ts` (6)
- After the rebase onto T12: **26 files, 264 tests pass**. The new files are included.
  - `economy7d14/requests.test.ts` (the request baselines, he and it)
  - `tamarT1`, `tamarT5`, `tamarT12` (the T12 upgrade simulation, unchanged)
  - `tamarT15`
  - `server/profession`
  - `adStages`
  - `modules/design/tests`
  - `contactChannels`, `visual`, `precedence`
- Not run here, per the process change: the full suite. The integrator runs it.

**Existing businesses (`tamarT15/existing.test.ts`), fixture database only, no real upgrade.**
- The business is set up as T12's customised one: a 7D.2-era designer, renamed, with the owner's line and rule, whose
  text still says `render_design`.
- Before the release, her request names `render_design`. After `RELEASE_T12_DESIGNER_TRACK` and the owner's "keep
  both", she keeps the owner's line and rule, and nothing she is sent names the retired tool. So no call to it can be
  asked for: tools, system text and messages are all checked.
- Then, on the existing business and on a new one (real sign-up path), all of these reach her:
  - the offer;
  - the booking number;
  - the preference;
  - the photo, by code;
  - `open_piece` on the version the owner chose.

## 9. Cost [E] (switch on only; off costs nothing)

- `open_piece`: one picture, about 1,000-1,400 input tokens (1,600 reserved). That is about $0.005-0.006 to write at
  $4/M, then about $0.0003 a later cached read. It is used only on a fix of an earlier piece.
- Card text at make and fix:
  - offer: about +90 characters;
  - booking detail: about +40 characters;
  - preference line: about +300 characters with one preference, about +500 with three.
  - Together this is about +150 tokens per card, about $0.001 per job.
- Photo by code: about +80 characters on the hand-off. The picture itself is T11's, already counted.
- No new model call.

## 10. Files

**Product:**
- `server/modules/design/pieceDoc.ts` (new);
- `visualTools.ts` (record, `open_piece`);
- `delivery.ts` (offer, booking number);
- `precedence.ts` + `techCheck.ts` + `tools.ts` (price-unit guard);
- `carry.ts` + `chat.ts` (preference);
- `ownerWords.ts` + `agents.ts` (photo by code).

**Tests:** `server/profession/design/t15.test.ts`, `t15b.test.ts`, `server/tamarT15/existing.test.ts`.

**Capture:** `scripts/tamar/t14-handoff.mts`.
- Scenario 3: the designer opens the piece when `open_piece` exists. Off, its script is unchanged.
- New scenarios: 6 `ceo-fix-composed-piece`, 7 `ceo-photo-uncopied`, 8 `pref-vs-fact`.
- Optional `marks` on a record, only for scenario 8.

**Evidence:**
- `captures/` (32 files);
- `evidence/cmp14.mjs`;
- `evidence/an15.cjs`;
- `evidence/stages-{before,after}.jsonl`;
- `evidence/capture-cmp.txt`.

Open decisions:
- An offer without a discount percentage (e.g. "1+1") is not recognised as an offer. A structured offer field in the
  business details would be the clean source. That is an owner decision.
- Gap 7 (what goes back up is only her text) is unchanged.
