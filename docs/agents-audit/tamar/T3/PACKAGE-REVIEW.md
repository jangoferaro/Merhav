# Critical review of the Tamar package ("Astra 6.3")

Input to brief item 4. The package was read in full: START-HERE, Practice, Acceptance, Sources, all 651 catalogue
entries, the 21 cards and `guidance()`, try/test, both SVGs and the 6 pages of Tamar.pdf.

Labels as in GAPS.md: [R] read, [M] measured locally with a fake model, [E] judgment.

The package's own test was not run in the product. It is a standalone file and was read, not executed.

## 1. Verdict in one paragraph

The package is a careful, honest *process* document.
Its best parts:
- Practice §1–§6, as a work method;
- the honesty rules (illustration is not evidence; do not attribute an invented mark to the maker);
- the acceptance protocol (blind first, feed size first, no average that excuses a wrong price).

Its weak part is the 21 decision cards:
- About half restate rules the product already has.
- Several prescribe a visual *solution* rather than a judgment, and two of those are the learning sketches turned into rules.
- Most are keyed to signals the product cannot supply without reading free text.

The catalogue (651 entries) adds no new knowledge. It is a re-keyed copy of material already in the repo.

## 2. The catalogue is a duplicate of what the product already has [R]

| Package keys | Already in the product | Identical? |
|---|---|---|
| M001–M050, D001–D200, H001–H100, T001–T030, C001–C010, S001–S100 | `server/modules/studio/refs/lab/{methods,devices,hooks,drills,critique,sources}.json` | Same counts. C006 checked field by field: identical text. M042 identical. |
| R01–R37 | `server/guidance/sources/prime-brains-v1.json` (37 rules: `answer`, `listen` … `respect`) | Same 37 rules, Hebrew and Italian texts, re-keyed by order (R22=`benefit`, R23=`proof`, R26=`distinct`, R28=`presentation`, R29=`layout`, R30=`visual`…). |
| RD01–RD18 | `server/modules/studio/refs/seed.json` (Draw Ketchup, LifePaint, Jungler, Rejected Ales, …) | Same works, one-line principles. |
| PB001–PB080, BB01–BB14, MD01–MD12 | Titles only in the package | **No content.** A card citing them cites a title. |

What follows from this:
1. Nothing in the catalogue should be imported again. The product needs a mapping from local keys to product ids
   (`R22` → `prime-brains-v1/benefit`, `M042` → `lab/methods/M042`). It does not need a new store.
2. `usedRefs` duplicate suppression in `guidance()` only works if the host translates its own ids into package keys.
   Without that, a card and the identical Prime Brains rule are both sent: the same principle twice.
3. Citations to PB, BB and MD cannot be checked by a reader of the product. Of the 21 cards, 14 cite at least one of them.
   Proposed cards cite only keys whose text exists.

## 3. Signals: which ones the product can really supply [R]

Rule: use only verified structured state, never free text, and no extra model call.

| Signal | Structured source in the product | Verdict |
|---|---|---|
| `price_only` | `job.kind === "adapt"` (written by Tamar's own plan call, from the owner's words) + a price change in `delivery.facts` | **Partly.** `adapt` covers size, price and text changes together, and the model sets it. Usable if narrowed to "adapt + the only change is a fact of type price", compared in code against the previous piece. |
| `defect` | techCheck findings with severity `block`; MATERIAL kinds in the critic's judgement | **Yes**, verified in code or structured. |
| `compare` | a fix exists (`fixOnce` path, `Comparison`) | **Yes.** |
| `similar_routes` | `directionProblems` / `conceptProblems` returned a refusal | **Yes**, computed in code. |
| `preserve_product` | a `protected:true` layer or a preservation report | **Yes**, but the card fires only after the layer document exists. At compose time, use "there is an owner photo" (`mediaId`). |
| `small_feed` | `delivery.platform` is a feed | **Always true** for Instagram/Facebook feed. It never discriminates, so it is not a signal. |
| `brand_series` | `similarToPrevious` (measured), `versionsOf` | **Yes**, if a threshold is set in code. |
| `weak_concept` | critic `commercial.restatesBrief = yes`, `ad.idea`, verdict `rethink` | **Yes**: structured critic output. |
| `generic` | critic `commercial.ideaOwnedByBusiness = no` | **Yes** after a critique. **No** at `choose`, where the card is placed. |
| `new_work`, `action` | stage defaults | **Yes.** |
| `missing_proof` | none (would need a claim-versus-asset analysis) | **No.** Free-text inference. |
| `unclear_offer` | brief `sells` = "unknown" is model-written; no verified flag | **Weak**: model-derived. |
| `service` | no product/service field in `shared/profile.ts` | **No.** |
| `intangible` | none | **No.** |
| `handmade` | none (no industry, no craft flag) | **No.** It would need the business name or description, which the rules forbid. |
| `privacy` | none | **No.** |
| `reveal` | none (an idea property) | **No.** |
| `old_label` | no OCR of photos in the repo (`grep ocr` finds nothing); techCheck `offer` only reads the *rendered* text | **No.** It would need detection of text inside the photo. That is possible later with a local OCR, as a new verified signal, but it does not exist now. |

So 7 of the 17 distinct signals have no verified source today (`missing_proof`, `service`, `intangible`, `handmade`,
`privacy`, `reveal`, `old_label`), and `unclear_offer` has only a weak, model-derived one.
Those cards would be dead code. Worse, they would invite someone to infer the signal from the business name, the
owner's message or the brief text.

## 4. The 21 cards, one by one

Duplicate = says the same as an existing rule that already reaches Tamar or her critic (when guidance is on, or always).

| # | Stage / signal | Domain | Duplicate of | Signal OK? | Main problem | Recommendation |
|---|---|---|---|---|---|---|
| 1 | brief / missing_proof | benefit, honesty | Prime Brains `proof`, `visual`; school `illustration` | no | Good honesty line ("do not present the illustration as the business's example"), but no signal. | **Rewrite** onto a verified signal: no owner photo (`mediaId` empty) → proposed card. |
| 2 | brief / unclear_offer | brief | `benefit`; start_ad_job's "unknown, ask one question" | weak | Restates the existing start_ad_job behaviour. Good idea: the chooser and the beneficiary are different people. | **Merge** that idea into a plan card on `unknown` fields. |
| 3 | brief / service | benefit | `scene`, `visual` | no | Good thought (show the moment the service has worked; raw material versus result). Unkeyable. | **Keep the text as a generic `brief/new_work` alternative**, drop the signal. |
| 4 | brief / new_work | brief | `scene`, `benefit` | yes | Fine but generic. | Keep, shorten. |
| 5 | choose / similar_routes | concept | `directionProblems`, C007 (already enforced in code) | yes | The code already refuses similar routes. The card adds "remove font and colour names" (good) and then prescribes three idea types ("process proof / moment of use / cost of giving up"), which narrows the space. | **Rewrite** without the menu of idea types. |
| 6 | choose / handmade | concept | — | **no** | This is the Harsit sketch turned into a rule ("trace of a hand"; "swap the business for a housewares shop"). Template risk. | **Drop.** Generalise as "the logo-swap test" (C001/M032), which is not tied to craft. |
| 7 | choose / privacy | concept | — | **no** | This is the Fuori Orario solution as a rule: "a large place, a small identifiable presence". It writes the composition for her. It also breaks the existing rule in `studioGuidance.ts` (7D.12) that no creative solution or art direction is written for the agents. | **Drop.** |
| 8 | choose / intangible | benefit | `scene`, `visual`; handbook D079/D080 | no | Prescribes "time = an action interrupted" as the example. Good warning about fake charts. | Keep the warning in a benefit card; drop the prescribed metaphor. |
| 9 | choose / reveal | concept | — | no | A good conditional (late reveal only if the end changes the meaning; in a still, clue and answer together). This is the shape all cards should have. | **Keep the logic**, move it to a verified place: always available at `choose` as a judgment pair (see JUDGMENT.md, pair P3). |
| 10 | choose / generic | concept | nine question #6, critic `ideaOwnedByBusiness`, Prime Brains `distinct` | no at this stage | Third copy of the logo-swap test. | **Move to revise** on critic `ideaOwnedByBusiness=no`. |
| 11 | choose / new_work | concept | — | yes | Good: what is seen first, which promise, what could disprove it; prefer what can be executed. | **Keep**, sharpen. |
| 12 | compose / old_label | photo, facts | `proof`, `presentation`; techCheck `offer` | **no** | "Cover with a declared mask" of a visible old price on a product photo: ethically sensitive. If the label is part of the product, covering it alters the product, which the preservation rule forbids. | **Drop** until a verified detector of text in the photo exists. The general rule is in proposed card "photo text". |
| 13 | compose / preserve_product | photo | `presentation`; `protected` and `preserve.ts` (enforced) | yes (owner photo) | Mostly enforced in code already. Useful extra: "report a cover separately from a change to the product". | Keep a short version keyed to "owner photo". |
| 14 | compose / small_feed | feed | `layout` (same R29), school 01/25, D167 | always true | Not a signal. Content duplicates the layout rule. | **Merge** "two speeds of reading" into `compose/new_work`. |
| 15 | compose / brand_series | brand | RD09, M034 | yes (measured similarity) | Good. | **Keep**, key to the measured similarity threshold. |
| 16 | compose / new_work | composition | `layout` (R29) | yes | Fine. "Let the picture show an action and the words say why it matters" is good. | Keep, merge with #14. |
| 17 | revise / price_only | revise | `adapt` path, `quote` | partly | Good and needed. | **Keep**, narrow the signal (§3). |
| 18 | revise / defect | technical | techCheck, autofix, `verifyFix` | yes | Good principle (fix the cause, keep the idea). "Compare the pixels" is done by code (`verifyFix`), not by her. | Keep, say what code measures. |
| 19 | revise / weak_concept | concept | critic `restatesBrief`, C002 | yes (critic) | Good: "colour alone will not solve it". | Keep. |
| 20 | revise / compare | self-critique | `Comparison`, delivery states | yes | Duplicates what code enforces (relative win ≠ ready). | Shorten to what she decides. |
| 21 | handoff / action | delivery | delivery.ts (real contact, selected file = critiqued file), R06/R15 | yes | Fully enforced in code already. | **Drop** as a card. Keep it as a test. |

Tally:
- keep or shorten: 8 (#4, #11, #13, #15, #16, #17, #18, #19);
- rewrite or move: 6 (#1, #2, #3, #5, #8, #10);
- shorten to what she decides: 1 (#20);
- drop: 4 (#6, #7, #12, #21);
- merge into #16: 1 (#14);
- logic kept, card replaced by judgment pair P3: 1 (#9).

## 5. Professional weaknesses

1. **The cards do not cover the craft domains.** Mapped to the owner's 11 domains:

   | Domain | Cards |
   |---|---|
   | Creative thinking | 7 |
   | Benefit illustration | 3 |
   | Composition / feed | 2 |
   | Photography (preservation) | 1 |
   | Branding | 1 |
   | Self-critique | 3 |
   | Technical | 1 |
   | Hebrew typography | **0** (one clause in #16 and #17) |
   | Colour | **0** |
   | Light | **0** |
   | Emotion | **0** |
   | Visual psychology beyond "two speeds" | **0** |

   A chief designer's daily failures are typographic and tonal. The cards are mostly strategy.
2. **Few counter-principles.** Only #9 (reveal) and partly #6 and #8 say when to do the opposite. The owner asked for
   exactly this (item 5).
3. **Prescriptions dressed as judgment.** #5 offers a three-item idea menu, #7 a composition, #8 a metaphor.
   - [E] Delivered to a model as "decision cards", these become defaults, and the critic's `tooSimilar` will then fight them.
   - The product's own principle (studioGuidance header, 7D.12) says no art direction is written for the agents.
4. **Practice.md contains case material that must not reach a model.**
   - §2: "בפיצה, בחר טל פעם אחת…" is one owner's preference from another business. `learnings.ts` forbids exactly this ("one owner's reaction never becomes general knowledge").
   - §3 and §5 use Harsit specifics (three directions, logo enlargement).
   - Acceptance §"תרגול גלוי" names development businesses (Harsit, פריים חוזר, Scorza, pizza). They appear in 17–93 repo files (7D.5–7D.12 runs) [R], so they are exposed.
   - Card #12 (`old_label`) and #17 (`price_only`) read as written from those cases.
   - [E] Fine as practice; never as certification. Whether any of them overlaps the five prepared briefs is for the item 8 team to check *without* opening the packs here.
5. **Mechanics of `guidance()` against the existing guidance.**
   - N6 allows at most 2 doctrine principles per turn.
   - With `PROFESSIONAL_GUIDANCE=apply`, studio guidance already sends 2 rules at plan, produce and fix [M]. `remaining` is then 0, so a card can never be added.
   - Either a card replaces a Prime Brains rule on that stage, chosen in code, or cards stay in a separate experiment arm.
   - The package's `remaining` contract is correct; the host must compute it honestly.
6. **The test anchors on the sketch.** `check/test.mjs` uses `signals:['handmade']` as its base case and asserts that
   the default contains M042 (the fingerprint-on-a-cup example). It is a harmless test, but a sign of where the cards
   come from.
7. **Advice that cannot be done in the reduced path.**
   - "נסי סקיצה בהירה וכהה" (Practice §4), "פתחי את הייצוא… בגודל פיד" (§6) and "השווי את הפיקסלים" (card #18) all assume Tamar sees renders, can render twice, or measures.
   - In the reduced path she writes one document blind, and code does the measuring [R].
   - Such texts must say what code measures and what she decides.

## 6. The two sketches: what would go wrong if they were copied

Both are illustrated, centred, warm, single-object compositions. Copying them as templates would produce:

| What would be copied | Why it harms |
|---|---|
| A symbolic object made of a "trace" (fingerprint → bowl) | The device works once. As a habit it becomes the cliché of every craft ad: fingerprint, thread, hand. The handbook (D101, RD13) already warns that the mark must have a reason in the story. |
| The stack layout: name at top, object, headline, subline, rule, price, CTA (Harsit) | This is the "familiar layout that could belong to any business" the critic's system prompt scores low on originality [R]. |
| Big empty room + two small silhouettes (Fuori Orario) | Prescribes one way to show exclusivity. It also implies "for couples" (the package's own page 4 notes this). |
| Parallel two-clause copy ("הידיים שלך. הכלי שלי.") | A copy formula. Adi owns words; Tamar should not carry copy templates. |
| Illustration in place of the owner's photo | Brief item 6 and the rules: the sketches are not a substitute for real material. |
| Palette (terracotta on cream; ultramarine/orange) | Category defaults for craft and for art. These are the kind of codes the library's "Limits" lines tell the team to question. |

The learning to keep from the sketches: the *decision record* on PDF pages 3–5 (three ways to tell the same brief,
why one was chosen, when to give it up). Their look is not the learning.

## 7. Factual and ethical risks

1. **Illustration presented as the business's real work.**
   - The Harsit bowl is invented. In a workshop ad, viewers may expect to make or receive that bowl.
   - PDF p.3 says so itself ("איור עלול להטעות"). Any card that suggests illustration must require it to be *declared*.
   - The product has no structured "this is an illustration" mark on a delivered piece [R]. See proposed card `no_photo` and JUDGMENT.md P9.
2. **Claims inside the sketches** ("כולל חומרים ושריפה", "אוספים אחרי כשלושה שבועות", "senza altri visitatori", "120 € in totale").
   - These are invented facts for a fictional brief.
   - If a sketch ever reached a model as an example, its facts could leak into a real business's ad.
3. **Covering a label on a product photo** (card #12). If the label is a material fact (old price, expiry, origin), hiding
   it can mislead. The product's rule is not to alter the product or hide a material defect (Prime Brains `presentation`).
4. **Cross-business leakage**: the pizza preference (§5.4).
5. **"Tal's choice" as evidence.** Practice §2 and Sources cite Tal's single choice as a reason. One preference is not a sales result. The package itself says so in §6; keep it that way.

## 8. What to keep from the package (it is good)

- Practice §1: classify the request (new work / fact fix / resize / critique only). A price change keeps concept, photo and style.
- Practice §2: describe the photo as fact, then implication, then caution. Ask for one specific reshoot that can be done on a phone.
- Practice §3: the "remove the style words" test for whether directions really differ. Return a precise gap to the peer.
- Practice §4: "turn off the shadow or noise: does the idea survive?" (equivalent to C002 and the ninth question).
- Practice §5: name the one thing that most hurts the promise. Tell a render fault from weak art from a change of taste. Check whether "bigger logo" is really spacing, contrast or status.
- Acceptance: blind feed-size viewing first, the short form per work, "no average excuses a wrong price".

## 9. Proposed card texts

`cards-proposed.json` holds 23 cards in the package's format (`stage`, `signal`, `refs`, `he`):
- every text 300 characters or fewer;
- at most 2 refs per card, all of them keys with real text in the catalogue (no PB, BB or MD);
- every signal mapped to a verified product state, listed in the file's `signals` table;
- most texts carry the condition for the opposite choice;
- no text names a test business, a sketch, or a test brief's offer.

The script that checked these limits is kept in the T3 scratchpad and was not committed. JUDGMENT.md gives the logic
behind the opposing pairs the cards use.
