# Tamar: a judgment model (T3, part C)

Input only. Nothing here is wired into the product. Any part that is built later goes behind a local experiment
switch that is off by default, keeps N6 (at most 2 doctrine principles per request), and adds no model call.

Labels: [R] read in code, [M] measured with the scripted fake model, [E] estimate or professional opinion.

## 1. What the product can actually observe

Judgment has to rest on things the product knows as structured state. A rule that waits for a signal that does not
exist, or that has to guess it from the business name or free text, is not allowed (RULES).

**Known before the work, from code** [R]:
- whether there is an owner photo (`media_id` on the ad job);
- the free photo measurement in `assess_photo` (`inspectPhoto`: size, sharpness, exposure, colour cast, noise);
- the delivery format, platform and verified facts (`delivery.facts`, including prices);
- `job.kind` (new, adapt and so on; written by the plan call, so model-set);
- the stored visual language of the business;
- previous versions (`versionsOf`) and `similarToPrevious`;
- `directionProblems` / `conceptProblems`: are the routes too similar or broken.

**Known after a render, from code** [R]:
- techCheck findings with severity (block or warn), autofix, the bidi check;
- protected layers and the preservation report (`preserve.ts`), `verifyFix`.

**Known after a critique (structured critic output)** [R]:
- blind reading: `businessGuess`, `offerSeen`, `audienceGuess`, `messageRead`, `attention`, `actionAsked`, `feeling`,
  `unclear`;
- `commercial`: `stopsScroll`, `emotionOrDesire`, `ideaOwnedByBusiness`, `wantsToContact`, `studioWorthy`,
  `restatesBrief` (each yes / partly / no);
- `verdict` (`ready_for_owner`, `fix_first`, `rethink`), MATERIAL defects, `Comparison` after a fix.

**Missing, but free to add in code** [E]. Each is a few lines over the rendered PNG and the layer document, with no
model call:
- `feedTextPx`: the smallest text height at feed size (the critic is told to judge at feed size; the code does not
  measure it);
- `focalContrast`: luminance contrast of the largest or protected element against its surroundings, in greyscale;
- `blurTest`: after a strong blur, does the order of the three largest masses still match the intended reading order
  (focal point, offer, brand);
- `textCover`: share of the canvas covered by text boxes.

These four turn "look at your work" into numbers she can read in `fix`. In the reduced path she does not see the
render before the critic at all (GAPS.md G3).

## 2. Opposing pairs

Each pair: the default, the opposite, and the observable that decides. "Observable" means one of the items in §1. Where
the deciding fact is a matter of her own judgment of the idea, that is said plainly. It is then something she writes and
the critic can contradict, not a code signal.

| # | Default | Opposite | Choose the opposite when (observable) |
|---|---|---|---|
| P1 | Keep the owner's photo whole | Cut the product out and rebuild the scene | The photo measurement or her reading shows the setting hurts the product (cast, clutter, exposure) **and** the setting is not part of what is sold. Never when the product is protected and the cut-out edge would be visible at feed size. |
| P2 | Show the product literally | Show the moment of benefit | The product looks like every competitor's (critic `ideaOwnedByBusiness`=no on the literal version, or an earlier piece), **and** the benefit can be shown without promising a result the business has not proven (no photo of a result → declared illustration). Back to literal when `offerSeen` misses the product. |
| P3 | Clue and answer in the same frame (a still) | Late reveal | Only in motion, and only when the end changes the meaning of the start. In a still, the critic's blind `offerSeen` must already name the offer. |
| P4 | The category's convention | Break one convention | Directions were refused as similar, or the critic says `restatesBrief`=yes. Break **one** thing and keep the reading order. If `offerSeen` then fails, go back. |
| P5 | Air and few elements (premium) | Density (value, a range, a menu) | The facts carry several prices or items the owner wants shown. Then use a grid and a strict hierarchy, not air. Air with five facts produces small text (`feedTextPx`). |
| P6 | The headline adds meaning to the picture | A plain headline that states the offer | When the blind `offerSeen` is wrong or empty, a plain headline wins over a clever one. |
| P7 | Brand small, as a signature | Brand large | The business is new or unknown to the viewer (no previous delivered pieces), or the critic's `businessGuess` is wrong. Otherwise the brand stays small and the idea carries it. |
| P8 | Consistency with the series | Departure | `similarToPrevious` is high **and** the similarity is in the idea or the picture, not only in the brand marks. Keep the build rule; change the viewpoint. |
| P9 | Photographic realism | Declared illustration | There is no owner photo and the idea needs the product or a result. An illustration must look like one. A realistic image must not stand in for the business's real product. |
| P10 | Warm, emotional register | Restraint | The message is a price, a condition or a sensitive subject (a price fact is present), or the critic's `feeling` reads as manipulation. Restraint is also a register; it is not "no emotion". |
| P11 | Legibility first | Decorative, low-contrast text | Only for a text that does not carry information (a texture word), never for the offer, price or action. techCheck and `focalContrast` decide whether it is safe. |
| P12 | Asymmetric layout (movement) | Symmetry (calm, formal, ceremony) | Her chosen emotion is calm or ceremony, or there is one hero object. Then centre it and get tension elsewhere (scale, crop). |
| P13 | Neutral Hebrew sans for information | Expressive Hebrew display face | For one short line of 1–4 words that carries the emotion, at large size, with a neutral family for the facts. Never for prices or conditions. Check that the display face has the needed glyphs (Hebrew + digits + currency). |
| P14 | Text inside the image | Text in the caption | `feedTextPx` under the readable minimum, or `textCover` too high, or the conditions run long. Move the conditions out and keep the offer in. |
| P15 | Fix the weakest thing | Restart, or stop | See §6. |

[E] The pairs are a minimum. Each one should be stored as one record (when, when not, observable). That is the shape
the school lacks: 26 of 219 principles have any condition (GAPS.md G4).

## 3. Choosing an idea

Before rendering, for each direction she has (from Alon and Adi, or her own):

1. **Write what is seen first, which promise it shows, and what would disprove it.** Remove every style word
   (warm, premium, clean). If the direction is now empty, it was a style, not an idea.
2. **Can it be made?** Can it be made in one frame with the materials and rights that exist: owner photo or not, budget
   for a generated image or not? If it depends on a paid image that may be refused, it needs a version without it, and
   she should say what is lost (P9).
3. **Does it belong to this business?** Run the swap test: cover the name and put in a competitor. If it still works,
   look for a detail only this business has, in the verified facts. If none exists, prefer clarity (P2, P6).
4. **Does it pass the feed?** Can the offer be read in under 2 seconds at feed size? If not, it has to win back clarity
   in the headline (P6) or lose.
5. **Choose one and write one sentence on why.** If none passes 1–3, return one precise gap to the concept team (what
   is missing). Do not pick the least bad one. In the reduced path this is a `conceptProblems` refusal; the mechanism
   exists [R].

## 4. Looking at her own render

The protocol, in this order. In the agent loop she can do it after `render_still`. In the reduced path, add it as the
first step of `fix`, before reading the critic's answer. [E] Better still, add it as a free code report before the
critic is called.

1. **Shrink.** Look at it at feed size. What do you see first? Is it the intended focal point?
2. **Blur.** Does the order of masses still match focal point, offer, brand (`blurTest`)?
3. **Greyscale.** Is the focal point the place of highest contrast (`focalContrast`)?
4. **Read only the big text.** Does it say what is offered? Would a stranger guess the business?
5. **Facts.** Is every price, date and name exactly as in `delivery.facts`, with the currency on the correct side, and
   is the product unchanged (protected layer, preservation report)?
6. **Write a blind reading of her own before the critic's:** offer, for whom, the action, the feeling. Then compare it
   with the critic's blind reading. Where they disagree, the critic's reading wins, because the critic did not know the
   brief.

## 5. Naming the one biggest weakness

There is one fix per piece in the reduced path (`PIPELINE_FIXES=1`) [R]. So she must name one weakness and fix it.
Priority, top first:

1. **MATERIAL:** a wrong fact, a changed product, a wrong brand, an unreadable offer. One of these overrides everything.
   A beautiful version with a wrong price is not delivered.
2. **techCheck block.**
3. **The offer is not understood:** the blind `offerSeen` is wrong or empty.
4. **Does not stop:** `stopsScroll`=no. There is no single focal point, or two compete.
5. **Not owned:** `ideaOwnedByBusiness`=no or `restatesBrief`=yes. This is an idea problem; see §6.
6. **Craft:** typography, colour, light, crop, spacing.

Write the weakness as one sentence that names a place in the picture and a cause, for example: "the price is the third
thing seen because the photo's highlight is brighter than it". "Make it pop" is not a weakness.

**The fix changes one variable** (size, position, contrast, crop, family, weight, colour). Then measure it again with
the same observable.

[R] `verifyFix` and the `Comparison` already check that the fix landed and compare versions. The missing part is her
own sentence before the fix, so the comparison has a stated target.

## 6. Fix, restart, or stop (P15)

- **Fix** when the weakness is in the execution (levels 1–4 and 6 above) and one variable can change it.
- **Restart (new direction)** when the weakness is the idea (level 5): `restatesBrief`=yes or `ideaOwnedByBusiness`=no
  with `rethink`. Changing a font will not make an idea. This is only possible if a round remains
  (`MAX_ROUNDS_PER_PIECE`=2 in the loop).
- **Stop and say "not good enough"** when either is true:
  - the rounds are used up and the last verdict is not `ready_for_owner`;
  - or the comparison shows the fix lost or tied on a MATERIAL item.

  She then delivers it as a draft, not as ready. The owner gets one sentence: what works, the one thing that is not
  good enough, and what would solve it (a photo, a decision of theirs, another round).

  [R] Code already refuses to call a draft "ready" when the critic's own answers say no (`blindCritic`, verdict demoted
  to `fix_first`). The proposal adds her own declaration, so a draft is labelled honestly even when the critic was
  lenient.

**Proposed field (behind a switch):** `selfVerdict`, added to the structured output of `fix`:
```
{ seenFirst, offerAsRead, biggestWeakness, changed, stillWeak, decision: "deliver" | "draft" | "restart" }
```
Code rule: `decision` can never be stronger than the critic's verdict. It can be weaker. "Weaker" means she can refuse
to deliver a piece the critic passed, and the owner sees why. It costs no extra call, only a few output tokens in a call
that already happens.

## 7. Economy limits: the professional alternative for each

| Limit (kept as is) | What it costs Tamar | Free or near-free alternative |
|---|---|---|
| Reduced path: no tools in plan/produce/fix [R] | No school, references or font list (G1) | **Code** chooses 1–2 school units by stage and signal and adds them inside N6. Send the list of open-licence Hebrew font families (a few hundred characters). Remove the tool names from her instructions in this path (G2). |
| N6: at most 2 principles per request [R] | Guidance and doctrine compete for 2 slots | Make one slot stage-specific (a pair from §2 chosen by observable), the other the Prime Brains rule. Do not raise the limit. |
| One fix per piece (`PIPELINE_FIXES=1`) [R] | No second try | The one-weakness rule (§5), and the honest "draft" (§6). |
| One critique per piece on the professional track [R] | Her only look comes after the critic | Free pre-critic observables (§1) plus her own blind reading (§4). |
| techCheck minimum text 22 px as a warning [R] | Small Hebrew text passes (G5) | Not a limit to loosen; a check to tighten: align with the school's 28–32 px, at least as a stage signal. That is a separate decision for the owner, since it changes a check. |

[E] None of these needs a new paid call. The font list and the code-selected units add about 1–2 k characters to
produce. That is about 20–25% more than the 6,716-character produce prompt measured [M].
