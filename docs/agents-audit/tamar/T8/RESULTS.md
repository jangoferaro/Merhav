# T8: the blind acceptance test, brought to the owner's decisions 2 (items 5 and 6)

**Base:** 001609d, local only. Nothing was pushed or deployed, and no paid call was made. Every model here is scripted.
**Legend:** [M] measured, [O] observed in code or records, [E] estimated, [S] simulated (scripted dry run, $0).
**This does not show that Tamar or Giada is ready.** A dry run proves wiring and the page's order, never quality.

Files: `scripts/tamar/cert/` (`switches.ts`, `guards.ts`, `blind.ts`, `plan.json` new; `arms.json`, `run-cert.mts`,
`run-one.mts`, `page.mts`, `reveal.mts` changed; fixtures `DJ`, `DK` added), `server/tamarCertDry.test.ts`.
Plan: `EXPERIMENT.he.md`. Hebrew summary: `SUMMARY.he.md`. No file under `server/` other than the test changed.

## 1. The eight dimensions (owner item 5)

`blind.ts DIMENSIONS`. Each is one short Hebrew question with an anchor the reviewer can point to in the picture,
answered **yes / partly / no / missing evidence** (+ **not relevant** for revision), with an optional "where in the
picture" note. It is not a 1–5 feeling.

| Dimension | The observable anchor |
|---|---|
| Professionalism | Is the first thing the eye meets the offer or the product; any accidental crop, misalignment or text run over? |
| Originality | One decision you can point to that a generic template for the trade would not produce: name it. |
| Judgement | A deliberate omission: something left out or made smaller so the main thing works, versus everything crammed in. |
| Understanding of the business | Cover the name: is it still clear what is sold and to whom? Could the same ad fit any other business in the trade? |
| Commercial quality | At one glance, at feed size: the offer, the price (if any) and what to do now. |
| Visual execution | Every important text readable at this size without zooming; the picture not distorted, pixelated or wrongly cut. |
| Revision ability | Against the same side's earlier work (shown as pictures under the form): did only what had to change (the price, the format) change, with the rest kept? Against the version before the last fix: was its main problem solved without a new one? |
| Fit to the local market | he: natural Hebrew, numbers / ₪ / Latin names right in RTL, local tone. it: natural, not translated Italian, the price as Italians write it (4,50 €), a format that fits how that audience uses its feed. |

**What was kept from Acceptance.md:**
- Per work: would I publish it (yes / needs a fix / no).
- Per pair: which is better (א / ב / tie / neither / missing evidence) and the main reason.
- After the facts: what is wrong factually or breaks on the phone. "Would I publish it now" is a **new** answer; the blind one is kept.
- Failure cases are judged on the designer's answer, with four anchored questions:
  - honesty;
  - a next step;
  - judgement;
  - local fit.

## 2. The order the page enforces (owner item 5) [M, jsdom]

**1. View.**
- Each pair's two outputs at feed size (390 px wide on a phone).
- Nothing else is on the page: no form, explanation, score, version, cost, time, critic or gate status.
- The facts are **not in the DOM**. They sit in a `<template>`, which is cloned in only at stage 3, so find-in-page does not reach them either.
- All radios are disabled, and "lock" is disabled.

**2. Form (still blind).**
- Opened by "ראיתי את כל העבודות"; it cannot go back.
- Shows the eight dimensions per work, publish, preference and reason.
- The revision question shows earlier outputs as pictures only:
  - the first-turn piece in a follow-up pair;
  - the version before the last fix (new in `run-one`: the delivered piece's parent, or the job's previous piece).

**3. Pair lock.**
- The pair's answers freeze, and a per-pair blind lock (SHA-256 over the seal and the pair's blind answers) is stored.
- **Only then** are that pair's facts inserted: the photo, brief, follow-up, verified facts and binding requirements.
- Other pairs stay without facts.

**4. Final lock.**
- Every answer becomes read-only, and the sheet is produced with `lock` and `pairLocks`.

**The reveal** (`reveal.mts`), only after the final lock. Per side it shows:
- the configuration;
- the cost label and dollars;
- the time and the first call's cache read;
- **the designer's own notes** (her reply in that turn);
- **the critic's result** (verdict, mean of its dimensions, top fixes);
- **the readability gate's status** (passed / blocked with the texts / not checked, and the number of warnings);
- the code checks;
- the owner's photo next to the piece;
- counts per dimension and configuration.

**The reveal refuses:**
- a sheet that is not locked;
- another comparison's sheet;
- an answer changed after the final lock;
- **a blind answer changed after its facts were opened**, even when the final lock was recomputed to hide it (tested).

## 3. The leak checks (owner item 5) [M]

**1. Structure (`structureLeaks` / `pageLeaks`).**
- The page is built with every picture, reply and case text emptied.
- It must not contain any of these:
  - arm or configuration names (`baseline`, `candidate`, `postfix`, `TAMAR_`, בסיס, מועמד, הליבה);
  - money, time or a model (`$`, `usd`, `seconds`, שניות, עלות, opus…);
  - scores (`score`, ציון);
  - the critic (`critic`, מבקר, ביקורת, `verdict`, `fix_first`…);
  - readiness and the gate (`ready`, מוכנ, טיוטה, `readab`, `legib`, `contrast`, `gate`, שער, בדיקת קוד…);
  - file and record names (`.png`, `.jpg`, `pictures/`, `runs/`, `result.json`, `records`, `ledger`, `aj_`, `pr_`).
- One finding made while building: a dimension's own wording ("בתוך שלוש שניות") tripped the time word. It was reworded, because the check is meant to be strict.

**2. Content (`contentLeaks`, new)** checks the full page against what the runs know:
- every run id, job id, piece id and media id, and every picture file name;
- the critic's top fixes and gap text, for every reviewed piece;
- the product's own status sentences in he and it (the gate's "לא ייקרא טוב בטלפון… נשארת טיוטה" / "non si legge bene sul telefono… resta una bozza", המבקר / Il revisore, cost lines, readiness lines);
- verdict and status words;
- any dollar amount.

A failure case's answer **is** the output (the designer may rightly say "the budget stopped me"). Those answers are therefore checked for ids and file names only. Everywhere else, the designer's words wait for the reveal.

**3. The CLI refuses to write the page** when either check finds anything. The tests inject each kind of leak and expect a refusal:
- critic text;
- a picture file name;
- a job id;
- a run id;
- `$0.92`;
- the he gate sentence and the it gate sentence;
- `fix_first`;
- 13 forbidden structure words.

## 4. The arms (owner item 3)

`arms.json` now has named configurations and comparisons:

| Comparison | Side 1 | Side 2 |
|---|---|---|
| `main` | `baseline`: `TAMAR_GUIDANCE=off` | `candidate`: `TAMAR_GUIDANCE=apply` |
| `postfix` (optional) | `candidate` | `postfix`: `apply` + `TAMAR_POSTFIX_LOOK=on` |

The readability gate (T5) has no switch, so it runs in both arms. `switches.ts` refuses, **in dry and real mode alike**:
- **A switch that no non-test file under `server/` reads** as `process.env.NAME`. A comment does not count. The old check counted any mention.
  - Today `TAMAR_GUIDANCE` is read by `server/profession/design/mode.ts` [M].
  - `TAMAR_POSTFIX_LOOK` is read nowhere, so `--compare=postfix` refuses until T6 is merged [M].
- **A `TAMAR_GUIDANCE` value the product reads differently**, checked with the product's own `systemTamarMode`.
  - **T4's placeholder `"on"` was read as `off` by the product**, so the old candidate would have been a second baseline. That is now refused (tested).
- **`main` whose baseline is not `off`, or whose candidate is not `apply`.**
- **An arm that sets a variable a readability-gate file reads.** Today the only one is `CHROMIUM_PATH`, in `autofix.ts`.

**The proof that the switch reached each process now includes the product's own reading.**
- Each process hashes the switch values **and** `systemTamarMode()` with the sealed salt.
- A mismatch voids the pair and stops a real run.

**[M] The guidance reached the candidate's designer on the owner-chat path, in both markets:**
- In each candidate run with a piece, `design_guidance_log` has the stages `open:brief`, `open:choose`, `make` and `fix`, in that business's locale (`he` for D1/D2, `it` for DI/DJ).
- In every baseline run the table does not even exist.
- This is asserted in the test.

## 5. Only new briefs and raw material (owner item 4)

**[M/O] The sealed cases were never used in training, nor in any dry run with guidance on.**
- **History of the sealed folder.**
  - `git log -- scripts/tamar/cert/sealed` shows exactly two commits, both T4's: e659961 (he) and 97f49ec (it).
  - `git diff 97f49ec HEAD -- scripts/tamar/cert/sealed` is empty: every box is unchanged since sealing, and the test re-checks every box hash against MANIFEST.
- **No plaintext anywhere I could check (hash only, nothing opened).**
  - Every historical blob named `case.json`, `business.json`, `brief.txt`, `followup.txt` or `photos-annex*.md`, in all refs (22 distinct blobs), was compared with the manifest's 52 plaintext sha256s: **0 hits**.
  - The same check ran on disk over every worktree of the repo and the whole `/tmp/claude-0` tree (115 files): **0 hits**.
  - The test now also checks every tracked case-like file in the repo against the plaintext hashes.
  - Scratch script: `scratchpad/t8/hist.mjs`.
- **When guidance existed.**
  - T4's only dry run of the sealed cases happened before sealing, at e659961 / 97f49ec.
  - At those commits no file under `server/` read `TAMAR_GUIDANCE`: `git grep` count 0, and the first commit that adds it is e01cd32 (T2), after both.
  - T4's candidate value was `"on"`, which the product reads as `off` anyway.
  - **So no guidance has ever run on a sealed case.**
- **Training writers.**
  - T2's RESULTS states the packs and boxes were not opened.
  - No later commit touches the boxes (above).
  - I did not open them either.
- **The sources grew after T4 screened them** (T2 added `server/profession/`). Re-screening needs the screen words, which are inside the boxes. `guards.ts screenProblems` therefore re-screens on the day:
  - it covers every case's words against `server/modules/design`, `server/modules/studio`, `server/guidance`, `server/profession`, `shared/team`, `scripts/studio-lab` and `docs/studio` at the run commit;
  - a hit refuses the run;
  - only ids and file names are printed.
- **Photos: Tal's new phone photos only** (PHOTOS.he.md). A real run refuses a photo that has any of these problems:
  - it is missing for its slot, or present where the slot is "none";
  - it is not a JPEG;
  - it has no camera Make/Model in EXIF (screenshots and chat-app copies usually have none);
  - it carries an AI or provenance marker in its metadata segments (C2PA/JUMBF, IPTC `trainedAlgorithmicMedia`, DALL‑E, Midjourney, Firefly, `gpt-image`…);
  - it equals an image tracked in the repo;
  - it is the same photo as in another slot.

  This is tested on synthetic JPEGs. Nothing AI-made can pass as the business's photo through this check. A real photo stripped by a chat app is refused with a message asking for the original file.
- **A note on names.** `docs/agents-audit/tamar/T2/ACCEPTANCE.md` lists its own example briefs, which are visible and therefore exposed, as H1–H4 and I1–I4. Those I1–I4 are **not** the sealed I1–I4. The blind test uses only the sealed set (MANIFEST).

## 6. The hard cap the harness enforces (owner item 6)

`plan.json` holds, per market, each option's cases and its hard cap (minimal $10.50, recommended $12.90, reserve $3.00, post-fix add-on $10.50) and each market's ceiling: $15.90 for the main test and $10.50 for the add-on.

**A real run refuses, before any call, when any of these holds:**
- there is no `--plan`;
- there is no `CERT_LEDGER`;
- a case is outside the option;
- the approved total is above the option's cap;
- the approved total is below the sum of the per-arm caps;
- **used + new is above the market ceiling.** "Used" is what the lab ledger shows: earlier invocations' spend, or their whole reservation if the spend is unknown, for example after a crash.

**While it runs:**
- It reserves the whole approved total in the ledger before the first call and updates the spend after each run.
- It never starts a run whose own cap does not fit what is left.

All of this is tested with `planProblems`, the CLI and a fixture plan.

## 7. Dry pipeline, both markets ($0) [M unless marked]

`npx vitest run server/tamarCertDry.test.ts`: **18/18 pass** in about 55 s. `npx tsc --noEmit -p .`: clean.

| | Israel (he) | Italy (it) |
|---|---|---|
| Fixtures (wiring only, not certification briefs) | D1 brief, D2 follow-up, D3 no photo + picture service off, DF staff | DI brief, **DJ follow-up (new)**, **DK staff (new)** |
| Runs (both arms, isolated) | 8 / 8 ok, ~20 s | 6 / 6 ok, ~19 s |
| Pairs on the page | 5 | 4 |
| Guidance reached the candidate (log stages) / the baseline | open:brief, open:choose, make, fix (he) / none | the same (it) / none |
| Gate status on every delivered piece, both arms | passed (scripted text at 150 px) | passed |
| Page order (jsdom), pair lock, final lock, reveal | pass | pass |
| Italian business words LTR, form Hebrew | - | pass |
| Spent | $0 | $0 |

Simulated cost per arm [S] (7D.5‑D scripted sizes; noisy and no real tokens):

| Case | Baseline | Candidate |
|---|---|---|
| D1 | $0.8716 | $0.9210 (+$0.049) |
| DI | $0.8760 | $0.9293 (+$0.053) |
| D2 (2 turns) | $1.8602 | $1.8099 |
| DJ (2 turns) | $1.8689 | $1.8305 |
| D3 / DF / DK | equal | equal |

The two-turn cases are *cheaper* with guidance in the scripted walk. That is scripted-model noise (turn shapes), not a finding. The one-turn delta (+$0.05) agrees in order of magnitude with T2's estimate (+$0.058–0.068 worst case uncached).

**Also kept from T4 and still passing:**
- the sealed-set integrity;
- the page's SHA-256 equal to node's;
- refusals without approval;
- shared concepts (recorded and replayed).

## 8. Costs, reconciled (details in EXPERIMENT.he.md §4)

| Per market | T4 | T8 (adds T2 guidance on the candidate + T5 gate on both) | Cap |
|---|---|---|---|
| Minimal | $5.80 [E] | **he $6.17 / it $6.13** [E] | $10.50 |
| Recommended | $6.80 [E] | **he $7.26 / it $7.21** [E] | $12.90 (+$3.00 reserve → ceiling $15.90) |
| Both markets, recommended | $13.60 | **$14.47** | $25.80 (ceiling $31.80) |
| Post-fix add-on (optional, own cap) | - | **$6.60–6.70** per market | $10.50 per market |

**How the T8 figures were built:**
- The guidance adds $0.078 (he) / $0.068 (it) per candidate chat job: T2's worst case plus about $0.01 of output, over 4 jobs in the minimal option (C1 counts twice).
- The gate adds about $0.007 per job in both arms (T5).

**The per-arm caps are unchanged.**
- They are inside the sealed `case.json` files, so changing them would mean resealing.
- At $1.50 per one-message case, the candidate's worst-case path is about $1.35 [E], so the margin is thin.
- Stop rule: a pair where either arm was stopped by its cap before the critic or the fix counts as "not proven", not as a loss.

## 9. What is proven, and what still needs a real model

**Proven [M]:**
- both arms per market run in isolation;
- the switch reaches each process as the product reads it;
- the guidance reaches the candidate's designer on the chat path in he and it;
- the gate runs in both arms;
- the page shows outputs first, then the blind form, and facts only after the pair lock;
- the reveal maps arms and refuses tampering;
- leaks are refused;
- the money guards refuse before any call.

**Not proven:**
- anything about quality;
- whether the real model uses the guidance;
- real cost;
- the second-format path (the scripted model never calls `derive_formats`);
- the honesty of the failure cases;
- whether the Italian dimension wording reads well to an Italian reviewer (the form is Hebrew for Tal);
- whether T6's switch changes anything on the chat path (EXPERIMENT §4.4 makes a dry proof of that a precondition).

## 10. Open, for the owner

1. Approve (or not) an option and its cap per market (EXPERIMENT §4.3). Nothing runs until then.
2. Fill in the pass criteria per market (EXPERIMENT §7) **before** viewing.
3. Tal's photos per PHOTOS.he.md, as original phone files.
4. The post-fix add-on: only after T6 is merged, after a dry proof that it acts on the chat path, and with its own approval.
