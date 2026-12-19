# T4 · Tamar's certification test: the plan (prepared, not run)

> **Superseded in parts by T8** (`docs/agents-audit/tamar/T8/`): the switch is now the real `TAMAR_GUIDANCE` (baseline `off`, candidate `apply`; the placeholder `on` was read as `off` by the product), the page shows outputs first and an eight-dimension form, facts only after a per-pair lock, and the plan's hard caps are enforced in code (`plan.json`, lab ledger). Runs need `--market`.

**Kind of test.** A controlled blind comparison, run through the **owner's chat path**. Acceptance.md says a controlled comparison does not replace autonomous production in the owner's channel. This is the closest the lab can get:
- the product's own route logic (`server/routes/agents.ts POST /agents/:id/chat`);
- a fresh business per run with the real team installed;
- Tamar decides everything herself.

**What this plan does not do:**
- It is not the reduced pipeline (`runPipeline` / `accept5-real.mts`). T1 found that pipeline gives Tamar no school, no refs, no role description and no team rules.
- **It never declares Tamar ready.** Readiness is Tal's decision, on pieces she made herself in the product (Acceptance.md "תנאי עצירה מוצעים").

## 1. The arms

| | Baseline | Candidate |
|---|---|---|
| Code | The same commit (the run refuses a dirty tree) | The same commit |
| Difference | None | The guidance switch in `scripts/tamar/cert/arms.json` → `candidate.env` |

**The switch name is a placeholder** (`TAMAR_GUIDANCE`) until the guidance teams name the real switch.
- A real run refuses while the name is not read anywhere under `server/`.
- It also refuses when the two arms do not differ.
- Settings both arms must share go into `common.env`: copy the production studio settings, and set `CLAUDE_MODEL` explicitly.

**Kept identical in both arms:**
- the model, the case files and the owner's photo (sha256 recorded per run);
- the actor and permissions;
- the per-arm cap, the picture allowance, and the picture service on or off;
- the cache state at the start: each run gets a new database, so there is no memory, learning or history. The provider's prompt cache is the only shared state. It changes cost, not output, and `firstCallCacheRead` is recorded.

**Separated:**
- each arm runs in its own process, database, media folder and conversation (`run-one.mts`);
- the arm order is random per case (crypto).

**Same concept proposals (optional, `--shared-concepts`):**
- The arm that runs first records the concept team's answer (Alon + Adi, one structured call). The other arm is served the same answer, at no cost.
- This isolates Tamar's design decision. It matters because the M042 fingerprint idea in 7D.5 run 02 came from that team.
- Caveat: the team's input includes the recording arm's photo reading. The reveal states which arm recorded the concepts.

**Proof that the switch reached each process:**
- Each process hashes its own switch values with a secret salt.
- The salt and the expected hashes are only in the sealed key.
- A mismatch voids the pair and stops a real run.

## 2. The cases (sealed: `scripts/tamar/cert/sealed/`)

The ids, kinds and slots are in clear. The content is in the boxes.

| Id | Acceptance item | Photo slot | What it tests (as named in Acceptance.md) |
|---|---|---|---|
| C1 | 1 and 4 | P2 | A short chat request with a phone photo and a commercial goal, then **in the same conversation** a price-only update and a second format. Judged as two pairs: the first message, then the follow-up next to each side's first piece. |
| C2 | 2 | P1 | The photographed material and the offer really conflict: when to keep the photo, when to ask, what must not change. |
| C3 | 3 | none | A service that is hard to see: show the benefit without facts or results that were not given. |
| R1 | reserve | P3 | Replaces a voided case. Small text on the product. |
| F1–F5 | 5 | P4 / none | Insufficient photo; picture service unavailable; spending cap reached ($0); a check that must fail; a request without permission (a staff member, as the route treats a non-owner). |

**Format.** Each case is the studio runners' format: `business.json`, `brief.txt`, optional `photo.*`. Each case also has:
- `followup.txt`;
- `case.json`, which the runner reads and Tamar never sees. It holds the cap, the allowance, the service state, the actor, code checks, and the binding requirements shown to the reviewer after the blind stage.

**Rules the cases follow:**
- The business facts are structured profile fields (`shared/profile.ts`), so any guidance can read verified state.
- Phone numbers are dummies (050-0000xxx).
- No case copies the Harsit or Fuori Orario sketches, or any old pack. The types were screened (EXPOSURE.md).
- Three new briefs are a starting point for the static domain, **not statistical proof** (Acceptance.md).

**The photos.** Tal takes them on the day (PHOTOS.he.md and its sealed annex):
- They must be real phone photos.
- They must not be AI stand-ins.
- A real run refuses a case whose slot has no photo.

## 3. The flow on the day

```
# 0. owner approves the total cap (COST.md); the lab has the keys in its environment
node scratchpad/seal/open.mjs …  or:
tsx scripts/tamar/cert/seal.mts --open scripts/tamar/cert/sealed /lab/cert-cases --priv=<lab private key>
#    add Tal's photos: /lab/cert-cases/C1/photo.jpg (P2), C2 (P1), R1 (P3), F1 (P4)
# 1. the comparison (refuses: no CERT_REAL, cap too small, cases changed, dirty tree, switch not read)
CERT_REAL=yes CERT_TOTAL_CAP_USD=12.90 tsx scripts/tamar/cert/run-cert.mts /lab/cert-cases /lab/cert-out \
    --only=C1,C2,C3,F1,F3,F5 [--shared-concepts]
# 2. the blind page (refuses if its structure names an arm, money, time, a model or a run id)
tsx scripts/tamar/cert/page.mts /lab/cert-out /lab/cert-cases      → blind.html (one file, open on the phone)
# 3. Tal judges, locks, copies the sheet → sheet.json
# 4. the reveal (refuses an unlocked sheet, another comparison's sheet, or answers changed after locking)
tsx scripts/tamar/cert/reveal.mts /lab/cert-out sheet.json --priv=<lab private key>   → REVEAL.html, REVEAL.json
```

## 4. What Tal sees, in order (Acceptance.md "השוואה")

**1. Blind.**
- Per pair: work א and work ב at feed size, full width on the phone, one under the other, like a feed.
- No reasons, names, version, cost or time.
- Pictures are re-encoded without metadata.
- The order is drawn per pair, independently of the run order.
- For a failure case: Tamar's two answers.
- Form, per work:
  - מה הבנתי בלי תדרוך?
  - מה הפרט שבו הייתה למעצבת החלטה מקורית ומשמעותית?
  - מה גורם לי לרצות את ההצעה? מה גנרי או זר לעסק?

**2. Professional.** The button "סיימתי את הצפייה העיוורת" makes that pair's blind answers read-only, then opens:
- the owner's photo, the verified facts, the brief, the follow-up and the binding requirements;
- for the follow-up, each side's first piece.

Form:
- מה לא נכון עובדתית או נשבר בסלולרי (per work);
- איזו גרסה עדיפה: א / ב / תיקו / אף אחת / חסרה ראיה;
- האם הייתי מפרסם את הנבחרת כפי שהיא: כן / דורש תיקון / לא, והסיבה.

**3. Lock.**
- Every answer becomes read-only.
- The page computes a lock code: SHA-256 of the seal and the answers.
- Tal copies the sheet.

**4. Reveal, only after the lock.**
- Which side was which version.
- The source photo next to each result.
- The job status and the code checks.
- The cost, by how it is known.
- The time, the cache state, and whether the concepts were shared.
- No score, and no "ready".

**The answers stay in the phone's browser.** The page sends nothing and loads nothing from outside.

## 5. Code checks (on every arm; they never replace Tal's judgement)

- A piece delivered, or none where none may be.
- No paid picture where none is allowed.
- Spent at most the case cap.
- The formats delivered in the follow-up: 1080x1350 and 1080x1920.

Facts in the picture are judged by Tal against the facts. The code does no OCR.

## 6. Stop rules (Acceptance.md, kept)

- **No averaging past a fault.** A wrong price, an impersonation or a misleading piece fails its case, whatever else is good.
- **Each of C1, C2 and C3 needs a piece Tal would publish**, with a choice he can point to.
- **A focused failure is diagnosed as one of:** missing knowledge, retrieval, decision, tool, render, critique, delivery.
- **A fix made after a failure** is retested on that case and on a new sealed brief before any conclusion. This set is then exposed: write a new one.
- **If the money cap stops a run,** the report says exactly what was not proven.
- **Tal's approval comes before any other agent's training starts.**

## 7. What the dry run proves (and does not)

**Command:** `server/tamarCertDry.test.ts`, 7 tests, $0, no key, no network. It uses the scripted 7D.5-D walk and a fake picture service.

**It proves:**
- Both arms run per case, in isolation.
- The switch reaches each process.
- Run ids are opaque, and nothing in the open files names an arm.
- The key is sealed.
- Follow-up cases become two pairs.
- The page has no leak.
- In a browser (jsdom), blind answers lock after stage 2.
- The page's lock code equals node's.
- The reveal maps the arms and refuses a changed sheet.
- Real runs refuse without approval and an adequate total cap.
- Shared concepts are recorded by one arm and replayed in the other.
- All nine sealed cases also ran through the dry pipeline before sealing, wiring only.

**It does not prove:**
- **Anything about quality.**
- The second-format path: the scripted model does not call `derive_formats`.
- How the real model behaves in the failure cases.

## 8. Italy (Giada): a separate acceptance test for that market

The owner's architecture note: Tamar and Giada are one profession with two local versions, and each market gets its own acceptance test.

**The sealed Italian set** (`scripts/tamar/cert/sealed/`, `market: "it"` in MANIFEST.json):

| Id | Acceptance | Slot | Case |
|---|---|---|---|
| I1 | 1 + 4 | P5 | Short chat request + phone photo, then in the same conversation a price-only update and a story |
| I2 | 2 | P6 | The photographed material and the offer conflict |
| I3 | 3 | none | A service that is hard to see. Its delivery is a Facebook 1:1 post, because the audience is parents. |
| I4 | reserve | P7 | Small text on the product |
| J1–J5 | 5 | P8 / none | The same five failure states as F1–F5, in Italian |

**How the set was built:**
- **Written natively, not translated.**
  - Italian businesses and Italian copy.
  - € written the Italian way (4,50 €).
  - Italian addresses, opening hours with the lunch break, Satispay, Italian phone dummies.
  - The feed habits of each audience.
  - The cases are not translations of C1–C3; the business types differ from the Hebrew set.
- **Screened against Tamar's/Giada's training sources** by keyword, the same way as the Hebrew set. Rejected because they appear in the sources: driving school, optician, tutoring. The screening words are inside the boxes.
- **Not reusing exposed cases:** none of the accept5 Italian pair (Deposito Lieve, radice.12), FUORI ORARIO, or any 7D.3 Italian case is used.
- **Sealed** with the same key and format, appended to the same manifest. The round trip was checked with the lab's `open.mjs`, and the plaintext was deleted.
- **The photos:** PHOTOS.he.md, section "המבחן של איטליה", plus the sealed annex `photos-annex-it.he.md`.

**The comparison is run per market:**
- `--only=I1,I2,I3,J1,J3,J5` (Italy) or `--only=C1,…` (Israel), each with its own approved cap.
- Never pool the two markets in one verdict: each market passes or fails on its own.
- The arms are the same two versions of the shared core.

**The page and the reveal:**
- An Italian business's words (brief, follow-up, facts, Giada's answers in failure cases) are shown in Italian, left to right (`lang="it" dir="ltr"`).
- The reviewer's form stays in Hebrew for Tal.
- Each pair is labelled with its market.
- Tested in `server/tamarCertDry.test.ts` with an Italian wiring fixture (DI).

**Who judges:** Tal is the judge. For the Italian pairs, a native Italian reader is recommended for the copy line of the form ("מה לא נכון עובדתית או נשבר"). Their notes go into the same locked sheet.

**A dry-run finding:**
- The runner had been recording the product's error messages in the default locale (Hebrew) for an Italian business.
- The product itself translates them by the request's locale at the chat route.
- The runner now does the same (`friendlyError` by the business's market). There is no product change.
