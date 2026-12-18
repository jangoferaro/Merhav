# Tamar (role `designer`): professional gaps by domain

Sub-team T3, base e304a99. Scope: owner brief item 3 (which professional abilities are missing), read as the creative
director of an agency reviewing the training of a chief designer.

Evidence labels used throughout:

- **[R]** read in the code or data at e304a99.
- **[M]** measured by running product code locally with a scripted (fake) model. No paid call. The scratch harness
  ran `runPipeline` (the reduced path) to the produce step and stored the exact `system` and `prompt` of every
  request (`design_plan`, `design_concepts`, `design_produce`), once with `PROFESSIONAL_GUIDANCE` off (the default) and
  once with `apply`. A fake model only shows wiring, not quality.
- **[E]** my professional judgment or estimate. Not measured.

Nothing here says whether Tamar is good or ready. Only renders she makes herself in the product, judged by Tal, can say that.

---

## 0. Where Tamar's knowledge is, and what reaches her

| Store | Path | Size | Reaches Tamar? |
|---|---|---|---|
| Design school, 32 domains | `server/modules/design/school/*.json`, `school.ts` | 219 principles, 164 failures, 161 checks (81 marked machine-checkable) [R] | **Agent loop:** only if she calls `recall_design_knowledge`, which matches words and returns 6 units [R]. **Reduced path:** never [M]. |
| Analysed references | `design/refs/research-7d2.json` (41), `studio/refs/creative/units.json` (38), `design_refs` table; `library.ts` | 79+ [R] | **Agent loop:** 3 references per `recall_design_knowledge` call [R]. **Reduced path:** they go to Alon and Adi's concept call, with "learn without copying" and "Limits" lines [M]. Tamar sees only the concepts that come out of that call [M]. |
| Studio handbook (M/D/H/T/C/S) | `studio/refs/lab/*.json`, `studio/lab.ts` | 50 / 200 / 100 / 30 / 10 / 100 [R] | **No.** `studio/brief.ts` (`crackBrief`, Alon's film path) draws from it [R]. It is not in the ad job, and not in the plan, concepts or produce requests [M]. |
| Reference bank (RD works) | `studio/refs/seed.json`, `refbank.ts` | [R] | **No.** Studio film path only [R]. |
| Prime Brains v1 (37 rules) | `server/guidance/sources/prime-brains-v1.json` | [R] | Through `studio7d15/studioGuidance.ts` only. It is **off by default**. With `apply`, she gets 2 rules plus the 9 questions at plan, produce and fix [M]. |
| Business learnings, visual language | `design/learnings.ts`, `design/visualLanguage.ts` | per business [R] | Yes, both paths, in her system prompt [M]. |
| Toolbox, font list | `design/toolbox.ts`, `design/fonts.ts` | 24 capabilities, 33 families [R] | **Agent loop:** yes, through tool descriptions [R]. **Reduced path:** `LAYER_HELP` lists 5 variable fonts and then says "plus the static families of render_still", but that list is never sent [M]. |
| Measured checks | `techCheck.ts`, `autofix.ts`, `visual/bidi.ts`, `visual/preserve.ts`, `visual/verifyFix.ts` | 11 check kinds [R] | Yes, as findings after render [R]. |
| Critic | `blindCritic.ts` | blind, then informed; 10 dimensions plus ad and commercial questions [R] | Its verdict and fixes reach her only in the fix stage [R]. |

Measured request sizes in the reduced path, guidance off [M]:

| Request | System (chars) | Prompt (chars) | Images |
|---|---|---|---|
| plan | 2,426 | 1,172 | 1 |
| concepts (Alon and Adi) | 3,255 | 3,056 | 1 |
| produce | 5,693 | 6,716 | 1 |

With guidance on (`apply`), the system prompts are byte-identical and only the prompts grow: plan +374, concepts +873,
produce +896 chars [M]. The words "Design school" do not appear in any request on either setting [M].

## 1. Cross-cutting gaps (the ones that matter most)

**G1. The reduced path cuts Tamar off from her own craft knowledge.** [M]
In plan, produce and fix she gets no school unit, no reference, no handbook item and no font list. Her craft has to come
from the model's general training plus a schema-level `LAYER_HELP`.
The agent loop can fetch them, but only when she remembers to query, and by word overlap against English text [R].
The reduced path is the one used by the certification runner (`scripts/studio-lab/phase7d13/accept5-real.mts`) [R].
So the cheap path is the one that would be judged.

**G2. Her instructions name tools she cannot call there.** [M]
In the reduced path the system prompt carries the catalog instructions (`shared/team/he.ts`, designer). They tell her to
use `recall_design_knowledge`, `propose_directions`, `render_still`, "הסתכלי בעצמך על התוצר" and `finish_ad_job`.
None of these exists in a structured step.
The concept team gets a line saying "tool names in them do not apply in this answer". Tamar does not [M].
[E] This invites invented process ("I checked the render") in her rationale. The critic reads that rationale.

**G3. No look at her own work before the critic, in the reduced path.** [R]
`produce` writes the whole layer document blind, in one call. The first time she sees the picture is in `fix`, already
next to the critic's verdict. She never forms her own judgment before hearing someone else's.
There is one fix (`PIPELINE_FIXES=1`) and one critique per piece on the professional track (`outputBudget`) [R].

**G4. The school is almost all one-way rules of thumb.** [R]
Of 219 principles, 26 carry any condition word (unless, except, instead, only if, only when). Hebrew typography,
colour, gestalt, branding, art direction, lighting and critique have none.
What it does well: numbers you can check (sizes, ratios, safe zones) and failure/fix pairs.
What it lacks: the pair "use X when ..., use the opposite when ...", which is the judgment the owner asks for (item 5).

**G5. Two minimums for text size that disagree.** [R]
`techCheck.FORMAT_SPECS` sets the minimum at 22 px for post and portrait, as a *warn*. `autofix` raises text to that
22 px.
The school says 32 px or more for body text and nothing under about 28 px on 1080 (domains 01 and 25).
So small Hebrew text can be delivered as "technically clean".

**G6. Retrieval tuned to one practice case.** [R]
`glossary.ts` (7D.7) adds trade words that are exactly the Harsit brief: חימר, סדנה/סדנת, ידיים, זוג/זוגות/לשניים,
מתנה, חום, קרבה.
[E] Retrieval quality on a business that is not a pottery workshop is unknown. The training material is shaped by a
learning sketch, which the owner forbids as a template (item 6).

**G7. Guidance for a designer is framed as "wording only".** [M]
With guidance on, Tamar's produce and fix prompts open with "הנחיות ניסוח בלבד" (the Prime Brains preamble).
She is an art director, and the two rules she gets there (presentation, layout) are visual.
The fix stage gets the same two rules as produce (`review.visual` = layout + presentation) [R], so there is no guidance
specific to fixing.

**G8. No structured state about the kind of business.** [R]
`shared/profile.ts` has services (name, price, duration, notes), hours and so on. It has no industry, no
product-versus-service flag, no "handmade", nothing about privacy or exclusivity.
Any domain rule keyed to the type of business either has to be inferred from free text (forbidden) or stay generic.

**G9. Emotion has no home.** [R]
None of the 32 school domains is about emotion. It appears as one critic dimension (`emotion`), as the commercial
question `emotionOrDesire`, and as `DesignDirection.emotion`, which is a free 3–200 character string.
Nothing teaches how to choose an emotional register or which visual levers produce it.

---

## 2. Domain by domain

Each domain gives: what exists, how deep it goes, what is missing for agency-grade work, and one concrete failure.

### 2.1 Creative thinking (choosing and developing an idea)
- **Exists [R]:**
  - school `visual_concept_development` (insight sentence, diverge 8–12, cliché list, renderable, extendable, reduce) and `art_direction` (concept before execution; image and word make meaning together; edit ruthlessly);
  - `directions.ts` checks in code that directions differ in at least 3 of 6 craft fields, including idea or composition;
  - `concepts.ts` (Alon and Adi, references by facet with a minimum score; `restatedFacts` refuses an idea made of 70% or more of the brief's words);
  - the critic's `restatesBrief` and `ideaOwnedByBusiness`;
  - the handbook (`studio/refs/lab`), which is the richest idea material in the repo.
- **Depth:** good gates against no idea and against near-duplicates. They are gates, not teaching [E].
- **Missing:**
  - In the ad job, Tamar does not generate ideas. Alon does, and she weighs them. She has no criteria for weighing, beyond "why it is right for this brief, not only safe" [M].
  - She has no test that an idea can be drawn as one frame with the assets she actually has. Package Practice §3 has a good one (remove "מודרני"/"מרגש" and see whether the ideas collapse into one).
  - The handbook's 200 devices never reach the concept team in the ad job [M].
- **Failure:** all three concepts depend on a moment the owner's photo does not show, such as hands exchanging an object. Tamar picks the strongest-sounding one. Produce then has to fake the moment with an AI picture (which waits for owner money, so it does not exist) or fall back to type on a background. The result is the generic layout the critic marks low on originality [E].

### 2.2 Composition
- **Exists [R]:** school `composition` (structure first, thirds, weight and balance, RTL reading flow, empty space as shape, scale contrast, tangents and crops), `grids_layout`, `gestalt`; `artDirection.ts` (16 single-variable axes, Alon's film path).
- **Depth:** solid rules of thumb with numbers. Three conditions exist (symmetry "unless intentional", premium 40–60% empty space, scale for emotional versus informational). None is tied to anything Tamar can observe.
- **Missing:**
  - When to centre versus go asymmetric, and when density beats air (a market stall or a sale), decided by observable state.
  - No measured composition signal: focal dominance, area share, value structure. `Probe` has text boxes and sizes but nothing on the visual weight of the focal layer [R].
- **Failure:** "empty space = premium" is applied to a cheap-and-plenty offer. The price is small and isolated, and the blind critic's `offerSeen` misreads it as luxury [E].

### 2.3 Typography (Hebrew and RTL)
- **Exists [R]:**
  - school `hebrew_typography`, 8 principles, the strongest domain: emphasis without caps, reverse stroke contrast, optical size against Latin, bidi isolation, finals/geresh/maqaf, niqqud leading, tracking and breaks, mirroring;
  - `latin_typography`;
  - `visual/bidi.ts` and `techCheck` rtl (Hebrew set LTR, fallback font, reversed time ranges);
  - `typeset.ts` (no line ends on של/על/עם; maqaf kept together; film path);
  - `LAYER_HELP` says the engine keeps prices, times and Latin whole;
  - 21 Hebrew-capable open-licence families.
- **Depth:** real decision criteria for correctness. Almost none for *choice*. The family notes are three words each ("heavy slab display", "condensed poster display").
- **Missing:**
  - Choosing a typeface by brand voice and offer, with counter-cases: a handwritten face for warmth versus never for prices and terms; a classical serif for heritage versus the risk of looking "religious/official".
  - The Hebrew display vocabulary of Israeli advertising. No commercial Hebrew display faces: toolbox `needsDev` says so [R].
  - Currency convention as a brand decision ("420 ₪" or "₪420", applied consistently). It is in the school but never sent in the reduced path.
  - Punctuation at the left end of an RTL line, and ellipsis direction, as checks. Today D094 in the handbook only warns.
  - Latin brand names inside a Hebrew lockup (which script leads).
  - In the reduced path she does not even see the family list [M].
- **Failure:** a warm family business gets Heebo for everything, because Heebo and Rubik are the only Hebrew variable fonts named in `LAYER_HELP` [M]. Or a terms line is set in Gveret Levin at 24 px. It passes techCheck (22 px is the minimum, warn only) and cannot be read in the feed [R][E].

### 2.4 Colour
- **Exists [R]:** school `color_theory` (value before hue, 60/30/10 roles, OKLCH, simultaneous contrast, harmony schemes, category conventions, brand hex fidelity); techCheck contrast over real pixels; autofix of contrast; visual language `colorRules`.
- **Depth:** good mechanics. No conditions at all: the domain has none of the condition words counted in G4.
- **Missing:**
  - When to break category colour codes and when to keep them. A reference in the library has this as a "Limit" line, and it reaches Alon, not Tamar [M].
  - No grayscale/value check in code, although "works in grayscale" is the domain's first rule.
  - How to take colour from the owner's photo (sample the product's own colours) versus from the brand kit, when they clash.
- **Failure:** the brand teal is laid over a warm, tungsten-lit food photo. Contrast passes. The food looks cold and grey, and no check names it [E].

### 2.5 Photography (reading raw material, light, cut-outs, keeping the product)
- **Exists [R]:**
  - school `product_photography` (real product, source quality gate in px, shot list, perspective, clean cut-outs, two-part shadows, grade matching, rights), `lifestyle_photography`, `lighting_shadow`, `compositing` ("decide believable or graphic"; truthful composites only);
  - `assess_photo` measures size, sharpness, exposure, colour cast and noise [M];
  - `cut_out` with SAM and an honest "rough" flag;
  - `protected` layers and `visual/preserve.ts` (product unchanged, measured);
  - the critic's `photoTreatment` and `productPreserved`.
- **Depth:** the most code-backed domain. Preservation is enforced, not advised.
- **Missing:**
  - Reading the photo for *meaning*: what the photo honestly proves and what it cannot. The plan schema asks for "commercial_potential" with no criteria.
  - When a weak but authentic photo beats a cleaner rebuilt one, and the reverse.
  - How to ask the owner for one specific reshoot that can be done on a phone. Package Practice §2 is good here, and nothing in the product has it.
  - Light direction is not measured in code. The school asks to read it, but in the reduced path the school is never sent.
- **Failure:** a sharp but cluttered photo. `assess_photo` says "good". Tamar keeps the clutter because nothing told her that distractions decide whether she can crop or must ask for a reshoot. Or she cuts the product out of hard sunlight and puts it on a soft studio background, with no cast shadow that matches [E].

### 2.6 Visual psychology (attention, hierarchy, gestalt, scanning a feed)
- **Exists [R]:**
  - school `visual_psychology` (one pre-attentive odd-one-out, gaze, fluency for trust, load at most 3–4 chunks, schema versus breaking one convention, congruence, ethical persuasion), `visual_hierarchy` (reading order first, steps of 1.5x or more, isolation beats size, price hierarchy, blur and thumbnail tests), `gestalt`, `social_design`;
  - the blind critic's `attention`, `readingOrder` and `feed` (picture 2 at feed size).
- **Depth:** good. "Break one convention deliberately when distinctiveness matters" is one of the few conditions in the school.
- **Missing:**
  - The feed *context*: an ad competes with friends' photos. Looking "too much like an ad" costs attention, while looking native can hide the offer. No rule or check covers this trade-off.
  - The blur test and the 120 px thumbnail test are written as rules, but no code makes them. Only the critic sees a feed-size picture, and only after production.
- **Failure:** the headline is the largest element, the product photo second, and the price wins the pre-attentive contrast (accent colour). Two odd-ones-out compete. The blind critic reports attention on the price and `messageRead` on the price only [E].

### 2.7 Branding
- **Exists [R]:** school `visual_identity_branding` (positioning first, 2–3 distinctive assets, codified system, flexible but bounded, bilingual fit, image style), `logo_design`; per-business `visualLanguage` (rules versus range, versioned, owner versus proposal); `similarToPrevious` (measured); the critic's `brandFit` and `tooSimilar`; MATERIAL `brand`.
- **Depth:** good structure. Most small businesses have no visual language. The prompt then says "propose one", with no criteria [M].
- **Missing:**
  - What to do when the brand kit is thin: keep neutral, or set one ownable device in the first piece and declare it as a proposal.
  - When a new business needs the name big (recognition) versus small (an established local brand).
  - Series logic: what stays fixed across pieces.
- **Failure:** every piece for the same business invents a new palette and type. Each one alone is fine. Over a month the feed is unrecognisable. `tooSimilar` only guards the opposite risk [E].

### 2.8 Emotion
- **Exists [R]:** the critic's `emotion` dimension and the `emotionOrDesire` commercial question; `DesignDirection.emotion` (free text); Prime Brains `scene`, `respect`; handbook D001–D010 (human insight; not delivered to Tamar).
- **Depth:** checked after the fact, not taught.
- **Missing:**
  - Choosing an emotional register (warmth, pride, relief, curiosity, humour, calm) from the offer and the audience's moment.
  - The visual levers of each register: light temperature, distance, faces versus hands, colour value, type texture.
  - When to hold emotion back (prices, terms, health, money, grief).
- **Failure:** a funeral flower arrangement service gets "joyful" saturated colour because the direction said "warm". Or a precise technical service is softened until it looks unprofessional [E].

### 2.9 Illustrating benefit (showing an intangible service honestly)
- **Exists [R]:**
  - school `illustration` ("use illustration for what photos cannot show"; choose photography when the real product is the selling point) and `ad_design` ("benefit, not feature");
  - Prime Brains `visual` ("if it is an illustration, do not present it as photographic proof"), only with guidance on;
  - the `studio.demo` route when there is no photo;
  - the critic's MATERIAL `product`/`facts`; handbook D071–D080 (visual metaphor); package cards `service`/`intangible`.
- **Depth:** honesty is protected for the *product*: `protected` layers, preservation. For a *service* nothing in code tells a demonstration apart from evidence.
- **Missing:**
  - A way to label a made picture as an illustration. There is no structured field on the output, and no caption convention.
  - When metaphor beats literal demonstration, and the reverse.
  - The "result without a result photo" problem: what may be shown when the owner has no photo of the outcome.
- **Failure:** a cleaning service ad shows an AI "after" picture of a spotless sofa. A viewer reads it as the business's real result. Nothing flags it, because the product-preservation check only covers protected layers [R][E].

### 2.10 Self-critique
- **Exists [R]:** school `critique` (describe before judging, evidence per claim, technical versus artistic, P1/P2/P3, actionable, keep list); blind then informed critic; `Comparison` after a fix (keep_original, take_fix, neither_ready, idea_fails ...); `verifyFix` (did each change land); `fixTypes.ts` (what kind of fix is open, given money and permissions); FixOut `fix_type: none`.
- **Depth:** the *critic* is agency-grade in structure. *Tamar's own* critique is not exercised before the critic, in the reduced path [R].
- **Missing:**
  - Tamar names her own single biggest weakness before the critic speaks, so the two can be compared, and her calibration learned.
  - An explicit "not good enough" call of her own. Today only the critic's verdict and code decide "ready".
  - Priority rules that map to MATERIAL first.
- **Failure:** the critic says `fix_first` with three fixes. Tamar applies all three in one patch. The comparison returns `fix_new_problems`. Nothing taught her to fix one variable. FixOut lets her send many changes [E].

### 2.11 Technical execution (rendering engine, export sizes, feed legibility)
- **Exists [R]:** layer engine (`visual/layers.ts`: masks, blends, effects, text-on-path, glyphs, variable axes), `docRepair`, `autofix` (legibility, contrast, overflow), techCheck (11 kinds including bidi and offer), delivery (platform → format, file checked by its pixels, version states), preservation, `verifyFix`, safe zones per format.
- **Depth:** the strongest part of the product.
- **Missing:**
  - The legibility minimum conflict (G5).
  - No feed-size measurement for Tamar: the rendered px of each text at 390 px CSS width. The critic only sees it as a picture.
  - Story/reel safe zones are checked, but `LAYER_HELP` does not tell her the numbers before she composes [M].
  - `canvas_webgl` exists but is not connected for stills (toolbox) [R].
- **Failure:** an Instagram feed post at 1080x1350 has a 24 px terms line. It passes as a warn, becomes about 8–9 px on a phone, and the critic notes it only if it happens to look [R][E].

---

## 3. Domain coverage at a glance

| Domain | Knowledge exists | Reaches Tamar (reduced path) | Decision criteria with counter-cases | Checked in code after render |
|---|---|---|---|---|
| Creative thinking | yes | through Alon's concepts only | weak | partly (restatement, difference) |
| Composition | yes | no | weak | no |
| Typography, Hebrew | yes (strong) | only the bidi sentence in `LAYER_HELP` | no | yes (bidi, rtl, size, overflow) |
| Colour | yes | no | none | contrast only |
| Photography | yes (strong) | measured reading only | partial | yes (preservation, resolution) |
| Visual psychology | yes | no | one | no (critic only) |
| Branding | yes | visual language only | no | similarity only |
| Emotion | **no domain** | no | no | critic only |
| Benefit, honestly | partial | guidance only (off) | partial | product only, not services |
| Self-critique | yes (critic) | at fix only | no | yes (`verifyFix`, comparison) |
| Technical execution | yes (strong) | `LAYER_HELP` | n/a | yes |

The next two files hold what to do about it: `PACKAGE-REVIEW.md` covers the package as input, and `JUDGMENT.md` covers
how the conditions decide between opposite principles.
