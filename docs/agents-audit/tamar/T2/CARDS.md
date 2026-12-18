# The design profession's decision cards (core + locale layers)

Source of truth: `server/profession/design/core.ts` (logic) and `locales/he.ts`, `locales/it.ts` (wording). This
table is generated from the code (ids, signals, sources); the wording is not repeated here to avoid a second copy.
A card fires only on a verified structured signal, at most 2 per request (N6; 1 when Prime Brains also sends text
in that request, and never a card citing the Prime Brains rule sent with it).

## Changes from T3's proposal (`T3/cards-proposed.json`)

- `brief.photo_weak` -> `compose.photo_weak`: no photo measurement exists when the brief is written; it does at produce.
- `revise.price_only` -> `compose.price_only`: a price-only change is an adaptation made in produce, not a fix.
- Added `compose.many_prices` (pair P5: air for one offer, dense order for several), `compose.first_piece` (P7:
  brand prominence for an unknown business, a small signature for a known one).
- `compose.mixed_script` moved to the Hebrew layer (`he.compose.mixed_script`): a Hebrew-only convention; refs
  D094 -> R28 (D094 is a device, not a typography rule).
- `revise.typography` refs D098 -> M044 (the readable-size method).
- `handoff.not_ready` kept dormant: no designer request exists at handoff in the reduced path; the same honest
  sentence is asked in the fix step (`owner_sentence`) and added to the owner's message when the piece is not ready.
- Hebrew texts revised from T3's proposal so each carries its pair's condition for the opposite choice; Italian written
  natively (not translated).

## Live core cards

| id | stage | signal (verified source) | priority | pairs | package refs → product sources |
|---|---|---|---|---|---|
| design.brief.no_photo | brief | no_photo: the ad job has no owner photo (runPipeline mediaId empty) | 10 | P9 | R30 R23 → prime-brains-v1:visual, prime-brains-v1:proof |
| design.brief.new_work | brief | new_work: stage default: the request has no more specific verified signal | 90 | P2 | M001 R22 → lab:methods/M001, prime-brains-v1:benefit |
| design.choose.similar_routes | choose | similar_routes: code: the concept team's call was refused in this job (ConceptEvent outcome failed) or the saved concepts collapse in the style-word test (judgment.styleWordTest) | 10 | P4 | C007 M038 → lab:critique/C007, lab:methods/M038 |
| design.choose.no_photo | choose | no_photo: the ad job has no owner photo (runPipeline mediaId empty) | 30 | P9 | M042 C009 → lab:methods/M042, lab:critique/C009 |
| design.choose.new_work | choose | new_work: stage default: the request has no more specific verified signal | 80 | P2 P6 | C007 M047 → lab:critique/C007, lab:methods/M047 |
| design.compose.price_only | compose | price_only: job.kind adapt AND the only difference from the previous job's verified facts is a price (code diff) | 5 | - | M026 R08 → lab:methods/M026, prime-brains-v1:quote |
| design.compose.photo_weak | compose | photo_weak: inspectPhoto (the free measurement behind assess_photo) gives a weak or bad verdict on sharpness, exposure, colour cast or noise | 20 | P1 | M023 R28 → lab:methods/M023, prime-brains-v1:presentation |
| design.compose.many_prices | compose | many_prices: business details: three or more services with a price | 25 | P5 | R29 M026 → prime-brains-v1:layout, lab:methods/M026 |
| design.compose.price_fact | compose | price_fact: business details: a service with a price (profile.services[].price) | 40 | P10 | R08 M026 → prime-brains-v1:quote, lab:methods/M026 |
| design.compose.no_photo | compose | no_photo: the ad job has no owner photo (runPipeline mediaId empty) | 45 | P10 P12 | RD13 R21 → refbank:etched, prime-brains-v1:scene |
| design.compose.owner_photo | compose | owner_photo: the ad job has an owner photo asset (use_photo returned an asset id) | 50 | P1 | R28 M023 → prime-brains-v1:presentation, lab:methods/M023 |
| design.compose.vertical_format | compose | vertical_format: delivery.format is story or reel_frame | 55 | P14 | R29 M044 → prime-brains-v1:layout, lab:methods/M044 |
| design.compose.first_piece | compose | first_piece: no earlier critiqued piece of this business (design_critiques has no other subject) | 60 | P7 | M032 R26 → lab:methods/M032, prime-brains-v1:distinct |
| design.compose.series | compose | series: earlier critiqued pieces of this business exist (design_critiques, another subject) | 65 | P8 | RD09 M034 → refbank:family, lab:methods/M034 |
| design.compose.brand_language | compose | brand_language: the business has a stored visual language (visualLanguageText non-empty) | 70 | - | R28 M034 → prime-brains-v1:presentation, lab:methods/M034 |
| design.compose.new_work | compose | new_work: stage default: the request has no more specific verified signal | 85 | P6 P11 | R29 D167 → prime-brains-v1:layout, lab:devices/D167 |
| design.revise.material | revise | material: a MATERIAL defect in the critic's comparison, a techCheck offer finding, or a failed product-preservation check | 5 | P15 | R23 R28 → prime-brains-v1:proof, prime-brains-v1:presentation |
| design.revise.tech_block | revise | tech_block: techCheck finding with severity block on the last round | 10 | P11 | M044 C006 → lab:methods/M044, lab:critique/C006 |
| design.revise.restates | revise | restates: critic commercial.restatesBrief.answer == yes | 20 | P15 | C002 R31 → lab:critique/C002, prime-brains-v1:peak |
| design.revise.not_owned | revise | not_owned: critic commercial.ideaOwnedByBusiness.answer == no | 25 | P2 P15 | C001 M032 → lab:critique/C001, lab:methods/M032 |
| design.revise.no_stop | revise | no_stop: critic commercial.stopsScroll.answer == no, or the measured blur test does not keep her intended order | 30 | P4 P12 | M018 D167 → lab:methods/M018, lab:devices/D167 |
| design.revise.typography | revise | typography: techCheck finding on text (legibility, rtl, spacing, overflow) on the last round | 35 | P13 P14 | C006 M044 → lab:critique/C006, lab:methods/M044 |
| design.revise.compare | revise | compare: a fix round exists and the critic returned a comparison | 40 | P15 | M048 R32 → lab:methods/M048, prime-brains-v1:review |

Local (Hebrew layer only):

| id | stage | signal (verified source) | priority | pairs | refs |
|---|---|---|---|---|---|
| he.compose.mixed_script | compose | mixed_script: characters only: Latin letters in the business name or in a service name (a Hebrew line that carries a Latin name) | 75 | P13 | C006 R28 |

Dormant (never sent, no wording in any locale):

| id | refs | why |
|---|---|---|
| design.handoff.not_ready | R06 C010 | no designer request at handoff in the reduced path; the same sentence is asked in the fix step's self-look (owner_sentence) |
| design.brief.missing_proof | M022 M024 C003 R23 | no verified signal: would need a claim-versus-asset analysis of free text |
| design.choose.handmade | M042 D101 RD13 R26 | no verified signal (no craft flag in the profile) and the learning sketch turned into a rule: dropped as a template risk |
| design.choose.privacy | D081 D088 D167 R30 | no verified signal, and it prescribes one composition (the other learning sketch): dropped |
| design.choose.intangible | D079 D080 R23 | no verified signal (no product-versus-service field) |
| design.choose.reveal | M042 C005 | an idea property, not product state; its logic is kept as judgement pair P3 |
| design.compose.old_label | M023 M024 C003 R25 | no detector of text inside the owner's photo; covering a label can alter the product |
