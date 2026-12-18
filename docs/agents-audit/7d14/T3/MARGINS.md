# 7D.14 T3: gross-margin scenarios per plan and market

Printed by `npx tsx scripts/studio-lab/phase7d14/T3/print-margins.mts`. **Nothing here is measured spend.** Request sizes are measured (characters of the real assembled request, fake model); token conversion, traffic, reply length, services, fees and FX are assumptions; every cost is calculated. Prices and allowances are unchanged (no approval).

FX (assumed, as 7D.13 E): ₪3.6 per $, $1.08 per €; Israeli prices include 18% VAT, removed; Italian prices are before IVA. Gross margin = 1 − (model + services + WhatsApp fees + card fees + compute) / revenue before VAT. Other costs (assumed, unverified): WhatsApp $0.005 per message each way, card fees 2.5% of revenue, compute $1 per business.

## 1. What a business may cost at each margin (calculated from plan prices; per month, before VAT)

| plan | market | price shown | revenue before VAT | cost at 60% | 70% | 75% | 80% |
|---|---|---|---|---|---|---|---|
| starter | he | ₪169 | ₪143 ($39.78) | ₪57 ($15.91) | ₪43 ($11.94) | ₪36 ($9.95) | ₪29 ($7.96) |
| starter | it | €39 | €39 ($42.12) | €16 ($16.85) | €12 ($12.64) | €10 ($10.53) | €8 ($8.42) |
| pro | he | ₪399 | ₪338 ($93.93) | ₪135 ($37.57) | ₪101 ($28.18) | ₪85 ($23.48) | ₪68 ($18.79) |
| pro | it | €89 | €89 ($96.12) | €36 ($38.45) | €27 ($28.84) | €22 ($24.03) | €18 ($19.22) |
| business | he | ₪949 | ₪804 ($223.40) | ₪322 ($89.36) | ₪241 ($67.02) | ₪201 ($55.85) | ₪161 ($44.68) |
| business | it | €199 | €199 ($214.92) | €80 ($85.97) | €60 ($64.48) | €50 ($53.73) | €40 ($42.98) |

## 2. The unit that matters: one customer turn (calculated)

Measured request (fresh demo business, he): front desk on WhatsApp (12 tools): tools 5865 + system 5918 characters → 3516 tokens (assumed 3.8 / 3 characters per token) + 1500 assumed for a real business = 5016 tokens. Turn shape (assumed): 2 calls, history 1200 tokens, 1500 output tokens incl. thinking (7D.13 E's figure). Conversation warm (next message within 5 minutes): 45% (assumed).

| model | cache | customer turn | output share | vs 7D.13 E's $0.0900 |
|---|---|---|---|---|
| opus | auto | $0.0524 | 57% | 58% |
| opus | split5m (busy business, prefix warm 57%) | $0.0449 | 67% | 50% |
| opus | split1h (busy business, prefix warm 100%) | $0.0392 | 77% | 44% |
| sonnet | auto | $0.0262 | 57% | 29% |
| sonnet | split5m (busy business, prefix warm 57%) | $0.0225 | 67% | 25% |
| sonnet | split1h (busy business, prefix warm 100%) | $0.0196 | 77% | 22% |
| haiku | auto | $0.0014 | 55% | 2% |
| haiku | split5m (busy business, prefix warm 57%) | $0.0012 | 64% | 1% |
| haiku | split1h (busy business, prefix warm 100%) | $0.0010 | 72% | 1% |

Reading: on Opus the output (reply + thinking at effort medium) is most of a customer turn; caching only touches the rest. With the loop's own cache, the input side is already well below 7D.13 E's uncached 15K-token assumption (to be confirmed by the metering report: cache reads are never measured locally).

## 3. Margin per plan, market and configuration (calculated)

### Realistic (7D.13 E profiles: small on Starter, medium on Pro, busy on Business)

| plan | market | config | model | services | fees + compute | total | margin | ≥ 70% |
|---|---|---|---|---|---|---|---|---|
| starter | he | now | $29.29 | $1.52 | $4.39 | $35.21 | 12% | no |
| starter | he | split | $29.11 | $1.52 | $4.39 | $35.03 | 12% | no |
| starter | he | split1h | $30.31 | $1.52 | $4.39 | $36.22 | 9% | no |
| starter | he | sonnet (proof needed) | $19.29 | $1.52 | $4.39 | $25.21 | 37% | no |
| starter | he | haiku (proof needed) | $13.41 | $1.52 | $4.39 | $19.32 | 51% | no |
| starter | it | now | $29.29 | $1.52 | $4.45 | $35.27 | 16% | no |
| starter | it | split | $29.11 | $1.52 | $4.45 | $35.09 | 17% | no |
| starter | it | split1h | $30.31 | $1.52 | $4.45 | $36.28 | 14% | no |
| starter | it | sonnet (proof needed) | $19.29 | $1.52 | $4.45 | $25.27 | 40% | no |
| starter | it | haiku (proof needed) | $13.41 | $1.52 | $4.45 | $19.38 | 54% | no |
| pro | he | now | $84.96 | $10.72 | $12.35 | $108.03 | -15% | no |
| pro | he | split | $82.66 | $10.72 | $12.35 | $105.73 | -13% | no |
| pro | he | split1h | $76.56 | $10.72 | $12.35 | $99.63 | -6% | no |
| pro | he | sonnet (proof needed) | $53.28 | $10.72 | $12.35 | $76.35 | 19% | no |
| pro | he | haiku (proof needed) | $30.79 | $10.72 | $12.35 | $53.86 | 43% | no |
| pro | it | now | $84.96 | $10.72 | $12.40 | $108.09 | -12% | no |
| pro | it | split | $82.66 | $10.72 | $12.40 | $105.78 | -10% | no |
| pro | it | split1h | $76.56 | $10.72 | $12.40 | $99.68 | -4% | no |
| pro | it | sonnet (proof needed) | $53.28 | $10.72 | $12.40 | $76.40 | 21% | no |
| pro | it | haiku (proof needed) | $30.79 | $10.72 | $12.40 | $53.91 | 44% | no |
| business | he | now | $272.64 | $36.40 | $42.58 | $351.62 | -57% | no |
| business | he | split | $245.31 | $36.40 | $42.58 | $324.29 | -45% | no |
| business | he | split1h | $225.33 | $36.40 | $42.58 | $304.31 | -36% | no |
| business | he | sonnet (proof needed) | $154.69 | $36.40 | $42.58 | $233.67 | -5% | no |
| business | he | haiku (proof needed) | $74.18 | $36.40 | $42.58 | $153.16 | 31% | no |
| business | it | now | $272.64 | $36.40 | $42.37 | $351.41 | -64% | no |
| business | it | split | $245.31 | $36.40 | $42.37 | $324.08 | -51% | no |
| business | it | split1h | $225.33 | $36.40 | $42.37 | $304.10 | -41% | no |
| business | it | sonnet (proof needed) | $154.69 | $36.40 | $42.37 | $233.46 | -9% | no |
| business | it | haiku (proof needed) | $74.18 | $36.40 | $42.37 | $152.95 | 29% | no |

### Heavy (every allowance of the plan used)

| plan | market | config | model | services | fees + compute | total | margin | ≥ 70% |
|---|---|---|---|---|---|---|---|---|
| starter | he | now | $66.03 | $7.12 | $7.99 | $81.15 | -104% | no |
| starter | he | split | $64.99 | $7.12 | $7.99 | $80.11 | -101% | no |
| starter | he | split1h | $62.06 | $7.12 | $7.99 | $77.18 | -94% | no |
| starter | he | sonnet (proof needed) | $46.16 | $7.12 | $7.99 | $61.28 | -54% | no |
| starter | he | haiku (proof needed) | $31.74 | $7.12 | $7.99 | $46.85 | -18% | no |
| starter | it | now | $66.03 | $7.12 | $8.05 | $81.20 | -93% | no |
| starter | it | split | $64.99 | $7.12 | $8.05 | $80.17 | -90% | no |
| starter | it | split1h | $62.06 | $7.12 | $8.05 | $77.24 | -83% | no |
| starter | it | sonnet (proof needed) | $46.16 | $7.12 | $8.05 | $61.34 | -46% | no |
| starter | it | haiku (proof needed) | $31.74 | $7.12 | $8.05 | $46.91 | -11% | no |
| pro | he | now | $179.27 | $24.52 | $21.55 | $225.34 | -140% | no |
| pro | he | split | $170.89 | $24.52 | $21.55 | $216.95 | -131% | no |
| pro | he | split1h | $157.30 | $24.52 | $21.55 | $203.37 | -117% | no |
| pro | he | sonnet (proof needed) | $120.40 | $24.52 | $21.55 | $166.47 | -77% | no |
| pro | he | haiku (proof needed) | $77.92 | $24.52 | $21.55 | $123.99 | -32% | no |
| pro | it | now | $179.27 | $24.52 | $21.60 | $225.39 | -134% | no |
| pro | it | split | $170.89 | $24.52 | $21.60 | $217.01 | -126% | no |
| pro | it | split1h | $157.30 | $24.52 | $21.60 | $203.42 | -112% | no |
| pro | it | sonnet (proof needed) | $120.40 | $24.52 | $21.60 | $166.53 | -73% | no |
| pro | it | haiku (proof needed) | $77.92 | $24.52 | $21.60 | $124.04 | -29% | no |
| business | he | now | $372.16 | $73.40 | $40.55 | $486.12 | -118% | no |
| business | he | split | $347.29 | $73.40 | $40.55 | $461.25 | -106% | no |
| business | he | split1h | $327.54 | $73.40 | $40.55 | $441.50 | -98% | no |
| business | he | sonnet (proof needed) | $260.64 | $73.40 | $40.55 | $374.60 | -68% | no |
| business | he | haiku (proof needed) | $183.89 | $73.40 | $40.55 | $297.84 | -33% | no |
| business | it | now | $372.16 | $73.40 | $40.34 | $485.91 | -126% | no |
| business | it | split | $347.29 | $73.40 | $40.34 | $461.04 | -115% | no |
| business | it | split1h | $327.54 | $73.40 | $40.34 | $441.29 | -105% | no |
| business | it | sonnet (proof needed) | $260.64 | $73.40 | $40.34 | $374.38 | -74% | no |
| business | it | haiku (proof needed) | $183.89 | $73.40 | $40.34 | $297.63 | -38% | no |

Configurations:
- **now**: today: every route on Opus 5.5, the loop's automatic cache only (recalculated from measured request sizes)
- **split**: + CACHE_SPLIT (stable prompt cached across conversations, 5-minute cache)
- **split1h**: + CACHE_SPLIT with the 1-hour cache for the stable prompt
- **sonnet**: split + customer, phone and routine turns on Sonnet 5.5 (needs E1/E2 proof)
- **haiku**: split + customer and phone turns on Haiku 5.5, routines on Sonnet (needs E1 proof)

### Where a realistic month goes today (model, calculated)

| profile | model total | largest lines |
|---|---|---|
| small (starter) | $29.29 | customer_turn $12.58 (240 × $0.05); routine_daily $7.23 (60 × $0.12); team_request $4.17 (30 × $0.14); designed_ad $2.75 (4 × $0.69); morning_brief $1.01 (30 × $0.03) |
| medium (pro) | $84.96 | customer_turn $47.19 (900 × $0.05); team_request $11.13 (80 × $0.14); designed_ad $8.24 (12 × $0.69); routine_daily $7.23 (60 × $0.12); routine_weekly $4.10 (17.2 × $0.24) |
| busy (business) | $272.64 | customer_turn $188.77 (3600 × $0.05); team_request $27.82 (200 × $0.14); designed_ad $27.48 (40 × $0.69); phone_call $8.10 (65 × $0.12); routine_daily $7.23 (60 × $0.12) |

### Path to 70% in the realistic scenario (calculated): the model money left once services and fees are paid

| plan | market | model budget at 70% | today | split | sonnet (proof) | haiku (proof) | customer turn needed if the rest stays as 'haiku' |
|---|---|---|---|---|---|---|---|
| starter | he | $6.02 | $29.29 | $29.11 | $19.29 | $13.41 | not reachable: the rest alone is over budget |
| starter | it | $6.66 | $29.29 | $29.11 | $19.29 | $13.41 | not reachable: the rest alone is over budget |
| pro | he | $5.11 | $84.96 | $82.66 | $53.28 | $30.79 | not reachable: the rest alone is over budget |
| pro | it | $5.71 | $84.96 | $82.66 | $53.28 | $30.79 | not reachable: the rest alone is over budget |
| business | he | $-11.97 | $272.64 | $245.31 | $154.69 | $74.18 | not reachable: the rest alone is over budget |
| business | it | $-14.30 | $272.64 | $245.31 | $154.69 | $74.18 | not reachable: the rest alone is over budget |

Reading: no configuration that needs no proof reaches 70% on any plan. Even with customer turns on Haiku the other work (owner requests on Opus, routines, ads, the morning brief) and the assumed WhatsApp and card fees keep Starter and Business below 70%. Reaching it needs, together: a cheaper model proven for customer turns (E1), the routines and the other candidate routes proven (E2-E4), fewer output tokens per turn (effort / reply length, proof needed), and the fee assumptions checked at the source.

## 4. Loss protection: monthly model cap per plan (calculated, for the owner to decide; nothing is set)

The budget engine already enforces a `business_month` cap when one is set (7D.4). 7D.14 T3 made a customer turn refused by that cap hand the conversation to the team with the holding reply (as when the plan's AI replies run out), instead of 'temporary issue'. The cap below keeps a heavy business from costing more than revenue × (1 − floor), after its services and fees (heavy profile, today's configuration).

| plan | market | cap for floor 0% (never a loss) | floor 30% | floor 50% | heavy model cost, today |
|---|---|---|---|---|---|
| starter | he | $24.67 | $12.73 | $4.78 | $66.03 |
| starter | it | $26.95 | $14.31 | $5.89 | $66.03 |
| pro | he | $47.86 | $19.68 | $0.90 | $179.27 |
| pro | it | $50.00 | $21.16 | $1.94 | $179.27 |
| business | he | $109.44 | $42.42 | $0.00 | $372.16 |
| business | it | $101.18 | $36.70 | $0.00 | $372.16 |

