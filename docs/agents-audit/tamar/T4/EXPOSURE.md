# T4 · Are the prepared brief packs still fit for a blind test?

**Conclusion: no. None of the existing packs can serve as Tamar's blind certification test.** They stay useful as a dry regression and as visible practice. A new sealed set was written for the certification (CERT-PLAN.md).

**Method.** I used repo files and git history only, by name: commit messages, file names, the names in `conversion.json`, and run summaries. I did not open any pack's briefs or the scratchpad copies (`accept5`, `briefs5`, `briefs-zip`, `acc-in`, the uploaded zips).

## 1. The "five briefs" (the accept5 set)

One correction to the facts I was given: **7007e53 is a different, older set of five.**

| Set | Where it came from | Businesses (names from history only) |
|---|---|---|
| Studio 5.5 film briefs | 6d33138 / 7007e53 (2026-12-14) | Commit message: latte art workshop, branded packaging, personal notebooks, vet, swim teacher |
| BEESNESS-5-Briefs (accept5) | Converted in 7D.12, a6f73a3 (2026-12-15) | `docs/agents-audit/7d12/studio/conversion.json`: 01 מיתר שני (he, photo), 02 Deposito Lieve (it), 03 סיבוב ראשון (he), 04 radice.12 (it, photo), 05 עוד סיבוב (he) |

**Studio 5.5 set: exposed in clear.**
- `docs/studio/phase5_5/briefs.json` was committed in 6d33138 and edited in 7007e53.
- 9a196d8 moved it to `scripts/studio-lab/phase55/briefs.json`, and it is still tracked at HEAD.
- Anyone working in the repo can read it. It was also written for films, not static ads.

**accept5 set: used in development, repeatedly.**
- **7D.12** (a6f73a3)
  - Converted word for word (`convert-brief.mts`).
  - Dry run of all five on every path (`docs/agents-audit/7d12/studio/dry5/run.sh`).
  - 24 result files committed under `docs/agents-audit/7d12/studio/dry5/`. Each one holds up to 400 characters of every pipeline step.
  - Tags `accept5-frozen` and `accept5-run`.
- **7D.13 G** (aa2109d)
  - Real runner `scripts/studio-lab/phase7d13/accept5-real.mts`, prepared but never run.
  - `server/studio7d13.test.ts` smoke-runs it.
- **7D.14 T2:** costed as "experiment C, the five frozen studio businesses".
- **7D.15 K2:** the studio dry regression ran twice: once with the professional guidance layer OFF (`dry5-off`) and once with it ON (`dry5-apply`). That layer was guidance for Tamar, Alon and Adi.
  - So the authors of Tamar's guidance ran that guidance against these exact businesses.
  - That is development exposure, even though the model was scripted.
- **7D.15, 7D.16, 7D.17:** the dry regression was rerun and the studio refrozen in every phase (`scripts/studio-lab/phase7d15/K2/dry5.sh`, `scratchpad/7d15|7d16|7d17/dry5*`).
- **Not suited to this domain either:**
  - 2 of the 5 businesses are Italian. Only 3 are Hebrew static-ad candidates.
  - 3 of the 5 have no photo.

## 2. The "Tamar 3 briefs" pack (7D.4 / 7D.5)

The businesses are פריים חוזר, חרסית and Scorza. All of this is exposed:
- **Real paid runs, 7D.4** (`docs/agents-audit/7d4/accept/`): the owner photos, every round, Tamar's turns, the critics, and an external critic's report, all committed.
- **7D.5 repeat runs** (`docs/agents-audit/7d5/accept`, `7d5/D/run02`).
- **Fix experiments on חרסית** in 7D.8–7D.11 (`docs/agents-audit/7d10/harsit`, `7d11/harsit`).
- **The Astra package itself** lists חרסית, פריים חוזר and Scorza (and the pizza case) under "תרגול גלוי" (visible practice) in `check/Acceptance.md`. חרסית is also one of its two learning sketches.

## 3. The 7D.3 three (FUORI ORARIO, עקום, בקול שלך)

- The briefs are in clear in `scripts/studio-lab/phase7d3/briefs.json`.
- They were run for real in 7D.3 and 7D.4 E1.
- FUORI ORARIO is the package's second learning sketch.

## What the old packs are still good for

- **The dry regression.** The proof that a switch which is off leaves the studio unchanged (14/14 identical). Keep it as is.
- **Visible practice and diagnosis.** Acceptance.md "תרגול גלוי".
- **Never** as the blind certification test, and never to report "Tamar passed".

## The new sealed set: what it inherits and what it does not

- **Author.** I (T4) wrote the new cases. I wrote no guidance and changed no Tamar code. The plaintext existed only in a scratch folder during sealing, and I deleted it after the round-trip check.
- **Business types.** They are different from every type above, and from the package's sketches and practice cases.
  - Before sealing, each type was screened by keyword against Tamar's training sources: `server/modules/design`, `server/modules/studio`, `server/guidance`, `shared/team`, `scripts/studio-lab`, `docs/studio`.
  - These types were rejected because they already appear there: plant nursery, bicycle repair, honey, cheese, spices, piano, locksmith, olive oil.
  - The screening words are inside the boxes, not in clear.
- **What is readable in the repo.** Only ids, kind, Acceptance item, photo slot, and the sha256 of every file and box (`scripts/tamar/cert/sealed/MANIFEST.json`).
- **Residual risk.**
  - The lab private key is in the session scratchpad (`scratchpad/seal/private.pem`), like for 7D.3. The seal is procedural, like the rule for the zips, not a cryptographic barrier against someone who has the scratchpad.
  - Any opening is detectable only by the rule. Any change is detectable by the hashes: the real runner refuses changed cases.
  - When guidance work starts after the test, treat this set as exposed and write a new one.


## The Italian set (Giada)

- **The Italian cases** of the old packs are all exposed, so none is reused:
  - accept5's Italian pair;
  - FUORI ORARIO;
  - the 7D.3 Italian case.
- **The new Italian set** (I1–I4, J1–J5) was written natively:
  - for business types that have no hit in the training sources (calzolaio, merceria, ripetizioni, tintoria, caldaie);
  - avoiding the types that did hit (driving school, optician). Caveat: the word "tutoring" appears in the references research, but there is no Italian ripetizioni case or copy in the sources. I3 is kept, and the owner may swap it for the reserve I4 if he judges this too close.
- **Sealed** like the Hebrew set and listed in the same MANIFEST.json with `market: "it"`.
