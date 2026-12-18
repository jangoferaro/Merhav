# Reveal — k3-guidance-he-opus

**SIMULATED (fake model, no network, no money): plumbing proof only, NEVER quality or cost evidence**

Arms: A = baseline (layer off) on claude-opus-5-5; B = with the professional guidance layer on claude-opus-5-5. Judge claude-opus-5-5 (version f0f5c49187934591), 2 order(s). Spend: simulated: $0.6641 (nothing was paid) of cap $5.

## Per case (key and verdict)

| case | 1 | 2 | votes per order | result |
|---|---|---|---|---|
| he-fd-missing | B | A | B / A | tie (orders disagree) |
| he-fd-hesitate | A | B | A / B | tie (orders disagree) |
| he-fd-angry | A | B | A / B | tie (orders disagree) |
| he-fd-discount | A | B | A / B | tie (orders disagree) |
| he-ceo-crossdept | A | B | A / B | tie (orders disagree) |
| he-collections-routine | B | A | B / A | tie (orders disagree) |
| he-cmo-initiative | B | A | B / A | tie (orders disagree) |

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
| עלות לתשובה (USD) | 0.032934 | 0.03347 |
| עלות למשימה שהושלמה (USD) | no completed task | no completed task |
| completed / replies | 0/7 | 0/7 |
| זמן תגובה, median / max (ms) | 4 / 20 | 6 / 8 |
| tokens in / out / cache write / cache read | 47134 / 2100 / 0 / 0 | 48073 / 2100 / 0 / 0 |
| cache read share | 0 | 0 |

Judge (experiment overhead, not product cost): 14 calls, $0.199264.
Cross-check: the meter (API usage x price table) $0.664092 vs the product's budget ledger $0.664092.

Layer overhead, first call prompt tokens (B minus A): he-fd-missing +132; he-fd-hesitate +132; he-fd-angry +133; he-fd-discount +133; he-ceo-crossdept +141; he-collections-routine +131; he-cmo-initiative +137.

**All numbers above are SIMULATED (fake model, sizes from characters): they prove the plumbing only.**