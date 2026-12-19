# T17: workbook and recall parity, Tamar (he) and Giada (it) (G259-G262)

Labels: **[M]** measured, **[O]** observed in code, **[E]** estimate (a usefulness judgement by reading, not a model test).

## The answer to G259-G262, from the code (base 0ab84fc) [O]

- **Giada did not receive the workbook.** Tamar's studio handbook (`studio/refs/lab`: 50 methods, 200 devices, 10 critique checks) is scoped `HANDBOOK_SCOPE = {markets:["he"]}`. `afterRecall` added it only when `L.hebrewStems` was true. An Italian business got no handbook section at all.
- **Her search was weaker.** `recallOpts` gave Hebrew morphology (`heForms`) to Tamar and nothing to Giada. An Italian plural or feminine form (`prezzi`, `tipografica`, `concorrenti`) did not meet its base word, so Italian queries matched less.
- **Both markets shared the rest.** The school and the references were the same for both, through the glossary (`queryTokens`, Italian and Hebrew to English terms).

## What T17 changed (all behind `TAMAR_GUIDANCE=apply`; off is byte-identical, see `evidence/off-identity.txt`) [M]

1. **An Italian workbook, `server/modules/studio/refs/lab-it/`**: `methods.json` M001-M050, `devices.json` D001-D200 and `critique.json` C001-C010.
   - It carries the same professional content, item for item, with the same ids, the same fields and the same 20 device families.
   - It is written natively for Italy, not translated:
     - Italian trades and customs (saggio di fine anno, piadineria, friggitoria, sagra, ragù della vigilia);
     - Italian places (lago di Garda instead of the Kinneret);
     - local language play (the «l» of «bollente», the space in «buon giorno», the occhiello of the «a»);
     - an Italian greeting recorded for a grandmother.
   - Examples built on pottery were moved to other crafts (mosaico, legatoria, pasta fresca) so the learning sketch does not become a template.
   - It passes the market audit: no Hebrew script, no ₪, no Israeli place (`recall.test.ts`).
   - Its scope is `IT_HANDBOOK_SCOPE = {markets:["it"]}`.
2. **Italian morphology, `server/profession/design/ita.ts`**:
   - `itForms` gives the singular and base forms for the school and references search, for example plural to singular, and a field adjective to the field (`tipografica` to `tipografia`).
   - `itStem` and `itStems` match the handbook (`-mente`, `-ità`, `-ico/-ica`, final vowel, and noun/participle pairs such as `concorrenza` and `concorrenti`).
   - The matching rule is the same as the Hebrew handbook's: at least 2 distinct query stems, and a title hit counts 2.
3. **`recall.ts`**:
   - `recallOpts(it)` now returns `itForms`.
   - `afterRecall` takes the market's own handbook. An Italian business gets the Italian handbook, a Hebrew business the Hebrew one, and neither ever gets the other's.
   - Tamar's section header and content are unchanged, byte for byte. [M]

## Parallel queries: 14 needs, he and it, the real `recall_design_knowledge` under apply [M]

The script is `scripts/tamar/t17-recall.mts`.

- "before" is the same script run against a detached checkout of base 0ab84fc (`--root`).
- Counts are school units / references / handbook items. The Hebrew side is identical before and after.

| # | need | he | it before | it after | he handbook, first | it handbook, first (after) | it usefulness [E] |
|---|---|---|---|---|---|---|---|
| 1 | price and offer hierarchy | 6/2/3 | 6/2/0 | 6/3/3 | M026 the price per unit of use | M026 Il prezzo per unità d’uso | high, same item |
| 2 | small text readable in the feed | 6/0/3 | 6/1/0 | 6/1/3 | M044 thumb size | M044 Formato pollice (+ C006 Leggibilità) | high, same item |
| 3 | no product photo: how to show proof | 6/3/3 | 6/3/0 | 6/3/3 | D022 | M025 La voce dal bancone | high |
| 4 | directions that differ only in style | 6/3/3 | 6/3/0 | 6/3/3 | C007 | C007 Differenza tra le direzioni | high, same item |
| 5 | brand recognisable without its logo | 6/3/3 | 6/3/0 | 6/3/3 | M032 | M034 / M032 La prova del logo scambiato | high |
| 6 | a dark, blurred product photo | 6/3/2 | 6/3/0 | 6/3/3 | D130 | D089, D049, D130 | low (devices about photos, not a photo fix); the school units carry the fix in both |
| 7 | vertical story and safe zones | 6/3/0 | 6/3/0 | 6/3/1 | - | M020 L’aspettativa di base | low; the school "Safe zones for vertical formats" carries it |
| 8 | proof instead of superlatives | 0/0/3 | 4/1/0 | 4/1/1 | M021 | D018 Il negozio si mette alla prova | medium (he gets M021 itself) |
| 9 | a list with many prices | 6/2/3 | 2/0/0 | 6/2/2 | M033 | D016, D029 Aprire il conto | medium; school price hierarchy now found (2 to 6) |
| 10 | one clear action at the end | 2/0/3 | 6/3/0 | 6/3/3 | M043 | M050, C005 | high |
| 11 | standing apart from competitors | 0/0/1 | 6/0/0 | 6/0/2 | M017 | M017, M018 | high, same item |
| 12 | colour contrast and headline typography | 6/3/3 | 6/3/0 | 6/3/3 | D093 | D099, D100, D093 | medium (typographic ideas, not contrast) in both |
| 13 | a local event and when to publish | 6/3/3 | 6/3/0 | 6/3/3 | M013 | M013 Il calendario del quartiere | high, same item |
| 14 | comparing two versions of an ad | 4/0/3 | 3/0/0 | 3/0/3 | M048 | M048 Due versioni pulite | high, same item |

- **Italian needs with a handbook hit:** 0/14 before, 14/14 after. Hebrew stays at 13/14. [M]
- **Italian school units:** 75 before, 79 after. References: 28 before, 31 after. Hebrew: 66 school units, 25 references. [M]
- **Same first item in both markets:** 7 of 14 needs (1, 2, 4, 11, 13, 14, and 5 by its second item). [M]

## Gaps left [M]/[E]

- **Tamar is now the weaker side on two needs.** For proof and competitors she gets 0 school units. The cause is that the Hebrew glossary has no entry for those words. The glossary is shared (`modules/design/glossary.ts`) and was not changed here. [M]
- **Some handbook hits are weak in both markets.** Rows 6, 7 and 12 return devices that share words with the query but not its need. Stem matching cannot read meaning, and no model call is allowed for retrieval. [E]
- **The Italian workbook needs a native read before any real use.** It was written by this agent, not by an Italian professional. The Italian reviewer should read it. [E]
- **Usefulness is a reading judgement.** Whether the returned item changes Giada's work can only be shown in a real blind test. [E]
