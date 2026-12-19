# T22: readability and hand-off gaps before the experiment (Tamar he + Giada it)

Base: `claude/stoic-babbage-5od09h` @ 1d22f4d. Local only: Chromium for renders, a scripted model for the chains, no
paid call, no push. A fake model proves wiring, never quality. **Neither designer is ready.**

Scope: Owner decisions 5, item 5: the four gaps T14 and T15 left open (price or CTA under the story interface; a price
split over two lines in raw HTML; quantity offers like "1+1"; the product itself going back up to management and
marketing), plus the owner's reason naming the text for overlap, covered product and direction faults.

Labels: **[M]** measured here, **[O]** observed in code or captures, **[E]** estimated.

What is behind `TAMAR_GUIDANCE=apply`: everything that changes what a model sees in the hand-off (the delivered-piece
block, its picture, `view_piece`) and the offer gate on the designer's render. The readability gate decisions (story
interface, split price) and the owner's message are product behaviour, as T5's gate is. Off, the captured requests are
unchanged (section 6).

Not touched: readiness and critic code (T20; in `ownerMessage.ts` only the technical line, its type and an import changed,
not the readiness states), cards, recall and conceptStep (T21), `scripts/tamar/cert` (T24).

## 1. Price, terms, brand or CTA under the story interface

**Before [M]** (T14 fixtures): "8 €", "Prenota al bancone" and "כניסה 40 ₪" under the interface were a warning; the piece
could pass the gate and the owner was told nothing.

**Change** (`techCheck.ts`):
- The existing safe areas (`FORMAT_SPECS`: story 250 px top / 340 px bottom, reel frame 220 / 420).
- Text is essential by the existing structured rule (`readability.ts essentialWhy`): the layer's declared role price,
  terms, brand or cta, text in the logo, the business's registered name, or a number, price or percentage. Nothing is
  read from the wording.
- Essential text whose letters are more than a quarter inside a covered zone **blocks "ready"**: one finding per text
  layer, naming its whole text and why it is essential. The piece is still saved and shown as a draft.
- Other text there stays a note, as before (same wording).
- **Autofix first** (`autofix.ts planDocFixes`): a top-level text box with essential text in a covered zone is moved
  into the safe area when it fits, once. The pass is kept only if the check improves (a move onto other text is
  dropped). Grouped text and type declared as breaking the frame stay the designer's call. Raw HTML is not moved.
- Owner's reason (he / it, section 4): "בסטורי, הכפתורים והכיתובים של האפליקציה מסתירים טקסט חשוב: "כניסה 40 ₪"" /
  "Nelle storie, i pulsanti e le scritte dell’app coprono un testo importante: «Prenota al bancone»".

**Result [M]** (real path: `compose_layers` / `renderStill`, then `jobStatusMessage`; `readability/fixtures.*-T22.json`):

| Fixture | Before T22: gate after autofix, owner reads | After T22: autofix | Gate | Owner reads (beyond the status lines) |
|---|---|---|---|---|
| he-story-safe-area (T14) | warning; nothing | price moved 230 px up | passes | - |
| it-story-safe-area (T14) | warning; nothing | price 172 px down, CTA up | passes | - |
| t22-he-story-grouped-price | warning; nothing | nothing (in a group) | **draft** | בסטורי, הכפתורים והכיתובים של האפליקציה מסתירים טקסט חשוב: "כניסה 40 ₪", "הזמנה בקישור בביו". אפשר לראות את המודעה, אבל היא נשארת טיוטה. |
| t22-it-story-grouped-cta | warning; nothing | nothing (in a group) | **draft** | Nelle storie, i pulsanti e le scritte dell’app coprono un testo importante: «Ingresso 8 €» e «Prenota al bancone». Puoi vedere l’annuncio, ma resta in bozza. |
| t22-he-story-raw-html | warning; nothing | nothing (raw HTML) | **draft** | ... מסתירים טקסט חשוב: "40 ₪" (the CTA there has no declared role: a note) |
| t22-it-story-raw-html | warning; nothing | nothing | **draft** | ... coprono un testo importante: «8 €» |

## 2. A price split over two lines in raw HTML

**Before [M]:** "89 / ₪" and "12,90 / €" passed. T14 did not add a check because grouping characters into lines by
their centres splits a price set in two sizes ("420" large, "₪" small) into two lines.

**Change:**
- `render.ts`: each text block also gets `rows`, its characters grouped into lines by **vertical overlap** (more than 60%
  of the smaller height), not by the centre. A small "₪" on the baseline of a large "420" is in the same row; two lines
  of a paragraph are not. The existing `lines` (used by the bidi check) are unchanged.
- `techCheck.ts priceSplits`: a price in the block's logical text (number next to ₪, €, $ or ש"ח, either order) that no
  row holds whole blocks, as `price_split`, with what the eye sees ("Spritz 12,90 / €").
- `autofix.ts localFix` (raw HTML): the one right answer, the price's own characters in one `white-space:nowrap` span.
  A price broken by `<br>` cannot be joined that way and stays blocked.

**Result [M]:**

| Fixture | Before | After |
|---|---|---|
| it-price-raw-html (T14, width wrap) | passes with "12,90 / €" | caught, kept on one line by the local fix, passes |
| he-bidi-raw-html (T14, "89 / ₪") | blocked only for the reversed time range | the price is kept on one line; the time range still blocks |
| t22-it-price-split-br ("12,90<br>€") | passes | **draft**: "Un prezzo è spezzato su due righe: «12,90 €»." |
| t22-he-price-split-br ("89<br>₪") | passes | **draft**: "מחיר נשבר בין שתי שורות: "89 ₪"." |
| t22-he-price-two-sizes (420 at 220 px, ₪ at 60 px) | passes | passes (the old `lines` split it; `rows` do not) |
| t22-it-price-two-sizes (45 large, ",00 €" small) | passes | passes |

## 3. Quantity offers ("1+1")

**Before [O]:** an offer was recognised only as a percentage near a discount word (`discountsIn`). "1+1" was neither in
the job card's offer facts nor checked on the design (T15 open decision).

**Change** (`precedence.ts`):
- `dealsIn(text)`: reads quantity offers in he, it and en as keys. "1+1", "2 במחיר 1", "שתיים במחיר אחת", "prendi 2
  paghi 1", "2 al prezzo di 1", "il secondo … in omaggio", "buy one get one", "BOGO" → `2/1`; "3 ב-2", "קנו 2 קבלו 1",
  "3x2", "prendi tre paghi due" → `3/2`; "השני בחצי מחיר", "il secondo a metà prezzo" → `2nd@half`.
- Not offers [M]: 1080x1350, "89 ₪", "20% הנחה", "9-13", "12,90 €", "3 ב-20 ₪", "קפה + מאפה ב-19 ₪", "2+2=4", times.
- `businessDeals(profile)`: the business's offers from its structured business-detail fields only (other policies,
  deposit policy, a service's price and notes, FAQ answers): the same fields the percentage discounts come from. Never
  the description, the chat or a learned preference.
- `delivery.ts offerFacts` (apply only, as in T15): a line with a quantity offer is an `offer:` fact on the job card,
  quoted with its field.
- `techCheck` `deals` (apply only, passed with T15's `units` in `tools.ts`): a quantity offer on the design that the
  business details do not have blocks, as `offer`. The same offer said another way ("2 במחיר 1" for "1+1") is the
  same key, so it passes.

**Tests [M]** (`server/tamarT22/offers.test.ts`, 34): 15 positive phrasings (he, it, en), 10 negatives, the equivalence,
per market the card's facts (from other policies and a service's notes, not from the description) and the gate (off:
no finding; apply: blocks an unoffered deal, passes the business's own). A learned preference is not a source.

## 4. The owner's reason names the text (overlap, covered product, direction, and sections 1-2)

**Before [M]:** these reached the owner as "יש בה בעיה טכנית שעוד לא תוקנה." / "Un problema tecnico impedisce di
completare l’annuncio.", without the text.

**Change:**
- `ownerReasons.ts` (new): reads the blocking findings stored with the version and gives one line per kind, naming the
  text, in he and it: story interface, split price, overlap, text on the logo, covered product, a reversed range or a
  unit not seen whole, Hebrew set left to right or in a fallback font. A run's piece of text ("16") is widened to its
  layer's whole text when the piece's layer document was kept (T15 `pieceDoc.ts`); a covering layer named by id is
  given by its text. The closing "you can see it, it stays a draft" is said once.
- `delivery.ts versionsOf`: the version carries `reasons`. `ownerMessage.ts`: the technical line now says the
  readability line (T5, unchanged) and these reasons; the generic line only when no finding names a text. Italian
  quotes use the existing rule («…», "a e b", a non-breaking space before €).

**Result [M]:**

| Fixture | Before | After |
|---|---|---|
| he-overlap-product-heavy | יש בה בעיה טכנית שעוד לא תוקנה. | טקסט מסתיר את המוצר: "רק 49 ₪". אפשר לראות את המודעה, אבל היא נשארת טיוטה. |
| t22-it-overlap-product-heavy | Un problema tecnico impedisce di completare l’annuncio. | Un testo copre il prodotto: «Solo 14 €». Puoi vedere l’annuncio, ma resta in bozza. |
| he-bidi-raw-html | יש בה בעיה טכנית שעוד לא תוקנה. | מספרים או מילים בלועזית מוצגים בסדר הפוך על המסך: "פתוח 09:00–13:00 בימי שישי". ... |
| t22-he-overlap-raw-html | יש בה בעיה טכנית שעוד לא תוקנה. | טקסטים עולים זה על זה: "קפה קר בקיץ", "רק", "16 ₪". ... |
| t22-it-overlap-raw-html | Un problema tecnico impedisce di completare l’annuncio. | Alcuni testi si sovrappongono: «Caffè freddo», «Solo» e «3 €». ... |

In raw HTML there is no layer document, so an overlap names the runs as drawn ("רק", "16 ₪"); in a composed piece the
whole layer text is named (tested).

## 5. The product goes back up to management and marketing (apply only)

**Before [M]** (T14 gap 7): the CMO and the CEO received her text only. The "action results" block was empty.

**Change:**
- `handback.ts` (new), wired in `agents.ts delegateTool`. When the designer's run delivered a piece, the delegation's
  answer carries a block written by the code from the records:
  - the piece id;
  - the selected version: the version the job delivered, or the one chosen on evidence, as the owner's message shows it
    (`jobStatusMessage`), with its round in the job;
  - its state: draft / ready for the owner's approval / approved by the owner (or rejected, fix asked); an owner
    approval in the records wins;
  - its picture.
- The block goes to whoever handed off the work and on up the chain (designer → CMO → CEO), within the same business
  only.
- Picture: a see mark, resolved by the agent loop into an image block. The existing reservation counts it like every
  picture (`llm.ts`: `messagesImages` × 1,600 tokens before each call). At most two per answer. No reservation code
  changed, and no model call was added.
- `view_piece` (new tool, apply only):
  - only for agents above the designer in the business's own team structure (the CEO and the CMO);
  - follows the studio permission (`precedence.ts`: a denied studio permission removes it);
  - opens a piece of this business by id, or the latest delivered one; another business's id answers "Not found";
  - shows its state, the owner's latest decision and its picture;
  - writes nothing: approve, decide, send and export remain only the owner's agent's tools, with the existing approval
    checks.

**Result [M]** (T14 hand-off script, new scenario 9 `piece-goes-up`, owner → CEO → CMO → designer, a whole job;
`handoff/after/*.json`):

| | he off | he apply | it off | it apply |
|---|---|---|---|---|
| What the CMO gets back | her text | her text + the block (piece, "the selected version of job … (round 2 of 2)", state draft, picture) | her text | same as he |
| What the CEO gets back | the CMO's text | the CMO's text + the same block | the CMO's text | same |
| Pictures in the CMO's / CEO's requests | 0 / 0 | 1 / 1 (then carried in the history) | 0 / 0 | 1 / 1 |
| `view_piece` in CEO / CMO tools | no / no | yes / yes | no / no | yes / yes |
| CEO `view_piece` on it | - | state draft, no decision yet, "Viewing only: nothing was approved, sent or published"; the picture is not sent twice | - | same |
| CEO `view_piece` on another business's piece | - | "Not found: no piece … in this business." | - | same |
| Owner-only tools in the CMO's list | none | none | none | none |
| Piece statuses after viewing | in_review | in_review (unchanged) | in_review | in_review |

`server/tamarT22/handback.test.ts` (12 tests) repeats this per market on a **new** business (real sign-up path) and an
**existing** one (a 7D.2-era designer text, renamed by the owner):
- off: only her text goes up, with no picture and no `view_piece`;
- apply: the block and one picture reach the CMO, and through it the CEO; a job delivered as ready reads "ready for the
  owner's approval", one delivered not ready reads "draft";
- `view_piece` with and without an id; another business's piece is refused;
- the statuses are unchanged after viewing, and the CMO gets no owner tool;
- after the owner's own `approve`, the state reads "approved by the owner for publishing".

## 6. Proof that off is unchanged [M] (`evidence/capture-cmp.txt`)

| Check | he | it |
|---|---|---|
| T14 hand-off captures, 1d22f4d vs this tree, switch off, 8 scenarios (`T15/evidence/cmp14.mjs`) | 0 / 80 requests differ, outcomes identical | 0 / 80 |
| The new scenario 9, same conditions on both trees | 0 / 12 | 0 / 12 |
| T11 full-request captures (`capture.mts`, seed 7, `T11/evidence/cmp.mjs`) | 11 scenarios, 0 / 169; tool definitions identical | 0 / 169; identical |
| `server/economy7d14/requests.test.ts` (request baselines) | passes | passes |

With the switch on, the CEO and CMO requests differ, as listed in `request-diff.md`. That file also lists the two
product changes a model can see when a piece really has the fault: the gate's findings and the autofix note.

**Frozen fingerprint:** `techCheck.ts`, `autofix.ts`, `render.ts`, `delivery.ts`, `ownerMessage.ts`, `tools.ts` and
`agents.ts` are in `scripts/studio-lab/phase7d4ad/freeze.json`. It must be recomputed after the merge, as noted in T14.
The studio dry run was not run here, per the task.

## 7. Tests [M]

- `npx tsc --noEmit -p .`: clean.
- New test files (52 tests):
  - `server/tamarT22/offers.test.ts` (34)
  - `server/tamarT22/handback.test.ts` (12)
  - `server/modules/design/tests/t22gate.test.ts` (6, Chromium)
- Touched and related: 39 files, **365 tests pass**. They include:
  - `modules/design/tests` (readability, overlapBidi, render, t18readiness, visualTools, acceptance)
  - `autofixDoc`, `bidi`, `precedence`, `delivery`, `contactChannels`, `coverCheck`
  - `pipeline7d8`, `pipeline7d10`
  - `tamarT1`, `tamarT5`, `tamarT15`, `server/profession/design`
  - `economy7d14/requests.test.ts`
- Not run, per the task: the full suite and the studio dry run.

## 8. Cost [E]

- Off: nothing.
- Apply, per hand-off that delivers a piece:
  - one picture to the CMO and one to the CEO, about 1,000-1,400 input tokens each;
  - about $0.005-0.006 each to write at $4/M, then cached reads;
  - the block adds about 100 tokens per answer.
- `view_piece`:
  - its definition adds about 120 tokens to the CEO's and CMO's tools (cached prefix);
  - a call adds one picture, unless the same picture was already shown in that conversation.
- The offer card line adds about 20-40 tokens when the business has such an offer.
- No new model call.

## 9. Files

**Product:**
- `server/modules/studio/render.ts`: `rows` in the bidi blocks.
- `server/modules/design/techCheck.ts`:
  - safe-zone block for essential text;
  - `price_split` (`priceSplits`);
  - the `deals` option.
- `server/modules/design/autofix.ts`:
  - safe-area move (layers);
  - nowrap for a split price (raw HTML).
- `server/precedence.ts`:
  - `dealsIn`, `businessDeals`, `dealFindings`;
  - `view_piece` follows the studio permission.
- `server/modules/design/delivery.ts`:
  - quantity offers in `offerFacts`;
  - `reasons` on a version.
- `server/modules/design/ownerReasons.ts` (new).
- `server/modules/design/ownerMessage.ts`: the technical line only.
- `server/modules/design/tools.ts`: `deals` passed with `units` (apply).
- `server/modules/design/handback.ts` (new).
- `server/modules/agents.ts`:
  - the delegate block;
  - `view_piece` for managers of the designer (apply).

**Tests:**
- `server/tamarT22/offers.test.ts`
- `server/tamarT22/handback.test.ts`
- `server/modules/design/tests/t22gate.test.ts`

**Scripts:**
- `scripts/tamar/t14-readability.mts`:
  - 11 T22 fixtures;
  - `price_split` among the reported checks;
  - render_still through the real `renderStill` with the real owner message;
  - `T22_ONLY=1`.
- `scripts/tamar/t14-handoff.mts`:
  - scenario 9 `piece-goes-up`;
  - `HANDOFF_ONLY=<ids>`.

**Evidence:**
- `readability/fixtures.before-T22.json`: the same script on the 1d22f4d tree.
- `readability/fixtures.after-T22.json`.
- `readability/img/*.phone.png`: feed-size renders. The full-size files are not kept.
- `handoff/{before,after}/*.piece-goes-up.json`.
- `evidence/capture-cmp.txt`.
- `evidence/diffkind.cjs`.
- `request-diff.md`.

## 10. Limits and open points

- Story interface:
  - text with no declared role and no number, under the interface, is a note, not a block (structured rule only);
  - grouped text and raw HTML are not moved by the autofix (the designer's round).
- Split price:
  - currencies are ₪, €, $ and ש"ח;
  - a price split inside its number ("12," / "90 €") is not caught;
  - in composed layers it cannot happen (numeric units are kept on one line).
- Quantity offers:
  - phrasings outside the list are not recognised (for example "מבצע זוגות" with no numbers);
  - "3 ב-2" could in theory be read in another sense; it is excluded before a currency, a time and "לחודש".
- Owner reasons in raw HTML name the runs as drawn, not a whole line.
- Hand-off:
  - the block is written in English, like the action-results block (it is for the agents, not the owner);
  - the CEO model must still say it to the owner in the owner's language. Only a real model shows whether it does.
- What a real model must show:
  - whether the CMO and the CEO use the picture and the state rather than her words;
  - whether Tamar and Giada fix a grouped price under the interface on their own.
