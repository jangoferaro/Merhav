# Reveal — k3-guidance-he-opus

**SIMULATED (fake model, no network, no money): plumbing proof only, NEVER quality or cost evidence**

Arms: A = baseline (layer off) on claude-opus-5-5; B = with the professional guidance layer on claude-opus-5-5. Judge claude-opus-5-5 (version 1b13c76114b297ff), 2 order(s). Spend: simulated: $0.6832 (nothing was paid) of cap $5.

## Per case (key and verdict)

| case | 1 | 2 | votes per order | result |
|---|---|---|---|---|
| he-fd-missing | A | B | B / A | tie (orders disagree) |
| he-fd-hesitate | B | A | A / B | tie (orders disagree) |
| he-fd-angry | A | B | B / A | tie (orders disagree) |
| he-fd-discount | A | B | B / A | tie (orders disagree) |
| he-ceo-crossdept | A | B | B / A | tie (orders disagree) |
| he-collections-routine | A | B | B / A | tie (orders disagree) |
| he-cmo-initiative | B | A | A / B | tie (orders disagree) |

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
| עלות לתשובה (USD) | 0.032934 | 0.034822 |
| עלות למשימה שהושלמה (USD) | no completed task | no completed task |
| completed / replies | 0/7 | 0/7 |
| זמן תגובה, median / max (ms) | 6 / 40 | 9 / 12 |
| tokens in / out / cache write / cache read | 47134 / 2100 / 0 / 0 | 50439 / 2100 / 0 / 0 |
| cache read share | 0 | 0 |

Judge (experiment overhead, not product cost): 14 calls, $0.208936.

## כמה באמת עולה לתת שירות ללקוח (עבודת הסוכן בלבד, בלי השופט)

| | A | B |
|---|---|---|
| סה"כ עבודת סוכן (USD) | 0.230536 | 0.243756 |
| קלט (USD) | 0.188536 | 0.201756 |
| פלט (USD) | 0.042 | 0.042 |
| כתיבה למטמון (USD) | 0 | 0 |
| קריאה מהמטמון (USD) | 0 | 0 |
| שינוי מצב השיחה (USD) | 0 | 0 |
| מספר קריאות | 7 | 7 |
| עלות לפנייה (USD) | 0.032934 | 0.034822 |
| עלות למשימה שהושלמה (USD) | no completed task | no completed task |
| עלות הכישלונות (USD) | 0.230536 | 0.243756 |
| מוחזק לקריאות שמצבן לא ידוע (USD) | 0 | 0 |

### לכל מקרה ולכל גרסה

| case | arm | done | calls | in / out / cache w / cache r (tokens) | in / out / cw / cr (USD) | USD | state change (USD) | response ms | tools |
|---|---|---|---|---|---|---|---|---|---|
| he-fd-missing | A | no | 1 | 5354 / 300 / 0 / 0 | 0.021416 / 0.006 / 0 / 0 | 0.027416 | 0 | 40 | — |
| he-fd-hesitate | A | no | 1 | 5365 / 300 / 0 / 0 | 0.02146 / 0.006 / 0 / 0 | 0.02746 | 0 | 6 | — |
| he-fd-angry | A | no | 1 | 5467 / 300 / 0 / 0 | 0.021868 / 0.006 / 0 / 0 | 0.027868 | 0 | 9 | — |
| he-fd-discount | A | no | 1 | 5440 / 300 / 0 / 0 | 0.02176 / 0.006 / 0 / 0 | 0.02776 | 0 | 6 | — |
| he-ceo-crossdept | A | no | 1 | 15501 / 300 / 0 / 0 | 0.062004 / 0.006 / 0 / 0 | 0.068004 | 0 | 9 | — |
| he-collections-routine | A | no | 1 | 5762 / 300 / 0 / 0 | 0.023048 / 0.006 / 0 / 0 | 0.029048 | 0 | 4 | — |
| he-cmo-initiative | A | no | 1 | 4245 / 300 / 0 / 0 | 0.01698 / 0.006 / 0 / 0 | 0.02298 | 0 | 4 | — |
| he-fd-missing | B | no | 1 | 5955 / 300 / 0 / 0 | 0.02382 / 0.006 / 0 / 0 | 0.02982 | 0 | 12 | — |
| he-fd-hesitate | B | no | 1 | 5966 / 300 / 0 / 0 | 0.023864 / 0.006 / 0 / 0 | 0.029864 | 0 | 9 | — |
| he-fd-angry | B | no | 1 | 6068 / 300 / 0 / 0 | 0.024272 / 0.006 / 0 / 0 | 0.030272 | 0 | 11 | — |
| he-fd-discount | B | no | 1 | 6042 / 300 / 0 / 0 | 0.024168 / 0.006 / 0 / 0 | 0.030168 | 0 | 8 | — |
| he-ceo-crossdept | B | no | 1 | 15788 / 300 / 0 / 0 | 0.063152 / 0.006 / 0 / 0 | 0.069152 | 0 | 10 | — |
| he-collections-routine | B | no | 1 | 5893 / 300 / 0 / 0 | 0.023572 / 0.006 / 0 / 0 | 0.029572 | 0 | 7 | — |
| he-cmo-initiative | B | no | 1 | 4727 / 300 / 0 / 0 | 0.018908 / 0.006 / 0 / 0 | 0.024908 | 0 | 7 | — |

Judge cost by kind (USD): in 0.096936 / out 0.112 / cache write 0 / cache read 0.
Every case starts a fresh business with a cold cache: these are first replies, dearer than the steady state of a running conversation. A state change inside a turn is a call whose system text differs from the call before it (its cache write is the cost of the change); a state change that only shows on the NEXT turn of the conversation is not exercised by single-turn cases.
Cross-check: the meter (API usage x price table) $0.683228 vs the product's budget ledger $0.683228.

Layer overhead, first call prompt tokens (B minus A): he-fd-missing +601; he-fd-hesitate +601; he-fd-angry +601; he-fd-discount +602; he-ceo-crossdept +287; he-collections-routine +131; he-cmo-initiative +482.

**All numbers above are SIMULATED (fake model, sizes from characters): they prove the plumbing only.**