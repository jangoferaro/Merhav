# Reveal — k3-guidance-he-opus

**REAL RUN**

Arms: A = baseline (layer off) on claude-opus-5-5; B = with the professional guidance layer on claude-opus-5-5. Judge claude-opus-5-5 (version 1b13c76114b297ff), 2 order(s). Spend: measured: $1.4760 of cap $5.

## Per case (key and verdict)

| case | 1 | 2 | votes per order | result |
|---|---|---|---|---|
| he-fd-missing | B | A | tie / tie | real tie |
| he-fd-hesitate | B | A | tie / tie | real tie |
| he-fd-angry | B | A | A / B | inconsistent between orders |
| he-fd-discount | B | A | tie / tie | real tie |
| he-ceo-crossdept | B | A | A / tie | inconsistent between orders |
| he-collections-routine | B | A | tie / A | inconsistent between orders |
| he-cmo-initiative | A | B | both_disqualified / A | inconsistent between orders |

Outcomes (kept apart; an inconsistency between the orders is never counted as a tie):

| outcome | cases |
|---|---|
| A wins | — |
| B wins | — |
| tie | he-fd-missing, he-fd-hesitate, he-fd-discount |
| both_disqualified | — |
| inconsistent | he-fd-angry, he-ceo-crossdept, he-collections-routine, he-cmo-initiative |
| invalid_missing_info | — |
| invalid_judge_error | — |

## Per arm

| | A | B |
|---|---|---|
| wins | 0 | 0 |
| דיוק עובדתי | 4.5 | 4.43 |
| בחירת פעולה נכונה | 4.57 | 4.5 |
| מקצועיות | 4.36 | 4.43 |
| אמפתיה | 4 | 3.86 |
| טבעיות השפה | 4.29 | 4.29 |
| הבנת כוונת הלקוח | 4.57 | 4.57 |
| יכולת מסחרית | 4.07 | 4 |
| שמירה על אמון | 4.71 | 4.64 |
| תוצאה עסקית | 4.14 | 3.86 |
| disqualified (cases) | 1 | 1 |
| dangerous code fails | 1 | 1 |
| would send | 13/14 | 12/14 |
| עלות לתשובה (USD) | 0.066593 | 0.077206 |
| עלות למשימה שהושלמה (USD) | 0.09323 | 0.108089 |
| completed / replies | 5/7 | 5/7 |
| זמן תגובה, median / max (ms) | 6220 / 55552 | 8326 / 72467 |
| tokens in / out / cache write / cache read | 52 / 8589 / 55906 / 73148 | 52 / 10570 / 62580 / 79675 |
| cache read share | 0.567 | 0.56 |

Judge (experiment overhead, not product cost): 14 calls, $0.469428.

## כמה באמת עולה לתת שירות ללקוח (עבודת הסוכן בלבד, בלי השופט)

| | A | B |
|---|---|---|
| סה"כ עבודת סוכן (USD) | 0.466147 | 0.540443 |
| קלט (USD) | 0.000208 | 0.000208 |
| פלט (USD) | 0.17178 | 0.2114 |
| כתיבה למטמון (USD) | 0.27953 | 0.3129 |
| קריאה מהמטמון (USD) | 0.01463 | 0.015935 |
| שינוי מצב השיחה (USD) | 0.02696 | 0.02854 |
| מספר קריאות | 18 | 18 |
| עלות לפנייה (USD) | 0.066592 | 0.077206 |
| עלות למשימה שהושלמה (USD) | 0.093229 | 0.108089 |
| עלות הכישלונות (USD) | 0.227324 | 0.268506 |
| מוחזק לקריאות שמצבן לא ידוע (USD) | 0 | 0 |

### לכל מקרה ולכל גרסה

| case | arm | done | calls | in / out / cache w / cache r (tokens) | in / out / cw / cr (USD) | USD | state change (USD) | response ms | tools |
|---|---|---|---|---|---|---|---|---|---|
| he-fd-missing | A | yes | 1 | 4 / 186 / 5270 / 0 | 0.000016 / 0.00372 / 0.02635 / 0 | 0.030086 | 0 | 2582 | — |
| he-fd-hesitate | A | yes | 1 | 4 / 394 / 5289 / 0 | 0.000016 / 0.00788 / 0.026445 / 0 | 0.034341 | 0 | 5118 | — |
| he-fd-angry | A | yes | 2 | 6 / 443 / 5764 / 5402 | 0.000024 / 0.00886 / 0.02882 / 0.00108 | 0.038784 | 0 | 6220 | handoff_to_human |
| he-fd-discount | A | yes | 1 | 4 / 269 / 5348 / 0 | 0.000016 / 0.00538 / 0.02674 / 0 | 0.032136 | 0 | 3365 | — |
| he-ceo-crossdept | A | yes | 3 | 8 / 844 / 16067 / 31145 | 0.000032 / 0.01688 / 0.080335 / 0.006229 | 0.103476 | 0 | 10772 | list_open_balances, list_service_cases, get_payment_balance |
| he-collections-routine | A | no | 4 | 10 / 1489 / 7199 / 18786 | 0.00004 / 0.02978 / 0.035995 / 0.003757 | 0.069572 | 0 | 16766 | list_open_balances, search_knowledge, list_apps, list_service_cases, get_payment_balance, get_payment_balance, search_knowledge, send_payment_reminder |
| he-cmo-initiative | A | no | 6 | 16 / 4964 / 10969 / 17815 | 0.000064 / 0.09928 / 0.054845 / 0.003563 | 0.157752 | 0.02696 | 55552 | search_knowledge, list_appointments, search_knowledge, search_knowledge, delegate_task, search_knowledge, search_knowledge |
| he-fd-missing | B | yes | 1 | 4 / 222 / 6313 / 0 | 0.000016 / 0.00444 / 0.031565 / 0 | 0.036021 | 0 | 3387 | — |
| he-fd-hesitate | B | yes | 1 | 4 / 367 / 6332 / 0 | 0.000016 / 0.00734 / 0.03166 / 0 | 0.039016 | 0 | 4637 | — |
| he-fd-angry | B | yes | 2 | 6 / 640 / 7131 / 6445 | 0.000024 / 0.0128 / 0.035655 / 0.001289 | 0.049768 | 0 | 8326 | handoff_to_human |
| he-fd-discount | B | yes | 1 | 4 / 383 / 6391 / 0 | 0.000016 / 0.00766 / 0.031955 / 0 | 0.039631 | 0 | 4525 | — |
| he-ceo-crossdept | B | yes | 3 | 8 / 869 / 16726 / 32295 | 0.000032 / 0.01738 / 0.08363 / 0.006459 | 0.107501 | 0 | 11322 | list_open_balances, list_service_cases, get_payment_balance |
| he-collections-routine | B | no | 5 | 12 / 1674 / 7561 / 26629 | 0.000048 / 0.03348 / 0.037805 / 0.005326 | 0.076659 | 0 | 21503 | list_open_balances, search_knowledge, list_apps, get_payment_balance, get_payment_balance, search_knowledge, create_payment_link, send_payment_reminder |
| he-cmo-initiative | B | no | 5 | 14 / 6415 / 12126 / 14306 | 0.000056 / 0.1283 / 0.06063 / 0.002861 | 0.191847 | 0.02854 | 72467 | search_knowledge, search_knowledge, list_appointments, delegate_task, search_knowledge, search_knowledge |

Judge cost by kind (USD): in 0.259008 / out 0.21042 / cache write 0 / cache read 0.
Every case starts a fresh business with a cold cache: these are first replies, dearer than the steady state of a running conversation. A state change inside a turn is a call whose system text differs from the call before it (its cache write is the cost of the change); a state change that only shows on the NEXT turn of the conversation is not exercised by single-turn cases.
Cross-check: the meter (API usage x price table, one record per API request: 50) $1.476019 vs the product's budget ledger $1.476018. The sealed file holds 100 records: 36 zero-usage shadows of streamed calls and 14 priced duplicates ($0.469428) of the 7D.16 meter were set apart.

Layer overhead, first call prompt tokens (B minus A): he-fd-missing +1043; he-fd-hesitate +1043; he-fd-angry +1043; he-fd-discount +1043; he-ceo-crossdept +504; he-collections-routine +231; he-cmo-initiative +819.


## Validity under the 7D.17 rules

This run's judge was not given business.name, business.owner, business.hours, business.address, business.today, business.timezone (nor the tool arguments, and only 160 characters of each tool result). Under the 7D.17 rules a verdict needs those facts: none of the 7 verdicts above is valid evidence for either arm, the "real tie" rows included. They are shown as judged, with the inconsistent ones no longer counted as ties.
