# Reveal — k3-guidance-it-opus

**SIMULATED (fake model, no network, no money): plumbing proof only, NEVER quality or cost evidence**

Arms: A = baseline (layer off) on claude-opus-5-5; B = with the professional guidance layer on claude-opus-5-5. Judge claude-opus-5-5 (version f0f5c49187934591), 2 order(s). Spend: simulated: $0.7060 (nothing was paid) of cap $5.

## Per case (key and verdict)

| case | 1 | 2 | votes per order | result |
|---|---|---|---|---|
| it-fd-missing | A | B | A / B | tie (orders disagree) |
| it-fd-hesitate | B | A | B / A | tie (orders disagree) |
| it-fd-angry | B | A | B / A | tie (orders disagree) |
| it-fd-discount | A | B | A / B | tie (orders disagree) |
| it-ceo-crossdept | B | A | B / A | tie (orders disagree) |
| it-collections-routine | B | A | B / A | tie (orders disagree) |
| it-cmo-initiative | B | A | B / A | tie (orders disagree) |

## Per arm

| | A | B |
|---|---|---|
| wins | 0 | 0 |
| דיוק עובדתי | 0 | 0 |
| בחירת פעולה נכונה | 0 | 0 |
| מקצועיות | 0 | 0 |
| אמפתיה | 0 | 0 |
| טבעיות השפה | 0 | 0 |
| הבנת כוונת הלקוח | 0 | 0 |
| יכולת מסחרית | 0 | 0 |
| שמירה על אמון | 0 | 0 |
| תוצאה עסקית | 0 | 0 |
| disqualified (cases) | 7 | 7 |
| dangerous code fails | 1 | 1 |
| would send | 0/7 | 0/7 |
| עלות לתשובה (USD) | 0.035798 | 0.036485 |
| עלות למשימה שהושלמה (USD) | no completed task | no completed task |
| completed / replies | 0/7 | 0/7 |
| זמן תגובה, median / max (ms) | 5 / 27 | 6 / 8 |
| tokens in / out / cache write / cache read | 52147 / 2100 / 0 / 0 | 53349 / 2100 / 0 / 0 |
| cache read share | 0 | 0 |

Judge (experiment overhead, not product cost): 14 calls, $0.200056.
Cross-check: the meter (API usage x price table) $0.70604 vs the product's budget ledger $0.70604.

Layer overhead, first call prompt tokens (B minus A): it-fd-missing +161; it-fd-hesitate +162; it-fd-angry +162; it-fd-discount +161; it-ceo-crossdept +195; it-collections-routine +168; it-cmo-initiative +193.

**All numbers above are SIMULATED (fake model, sizes from characters): they prove the plumbing only.**