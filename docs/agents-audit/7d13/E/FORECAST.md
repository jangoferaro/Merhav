# 7D.13 E: monthly model cost forecast

Printed by `npx tsx scripts/studio-lab/phase7d13/E/print-forecast.mts` (model in `forecast.ts`, checked by `server/forecast7d13.test.ts`). No paid call was made. Model cost is Claude only at list price; "today" = every route on Opus 5.5, as the code runs now; "proven" = every candidate route on its named candidate (Sonnet for customer, phone and routine turns; Haiku for brief, tighten, niqqud; the blind critic on Sonnet); "aggressive" = proven + customer and phone turns on Haiku (what experiment E1 tests). Margin = 1 - model cost / plan revenue (before VAT), services and compute excluded.

## Unit cost per action (list prices, no cache)
| action | route | tokens in/out | Opus 5.5 today | Sonnet 5.5 | Haiku 5.5 | basis |
|---|---|---|---|---|---|---|
| customer reply (widget / WhatsApp / e-mail), incl. bookings | agent-customer | 15,000 / 1,500 | $0.0900 | $0.0450 | $0.0023 | calculated |
| phone call, ~3 minutes (~9 replies, effort low) | agent-phone | 45,000 / 1,800 | $0.2160 | $0.1080 | $0.0054 | assumed |
| owner / team request in the dashboard or the owner's WhatsApp | agent-team | 30,000 / 2,500 | $0.1700 | $0.0850 | $0.0043 | assumed |
| daily routine run (lead follow-up / tomorrow's reminders) | agent-routine | 25,000 / 3,000 | $0.1600 | $0.0800 | $0.0040 | assumed |
| weekly routine run (CEO brief with heads' updates, content plan, report, collections), average | agent-routine | 60,000 / 6,000 | $0.3600 | $0.1800 | $0.0090 | assumed |
| morning brief content idea (1 call, effort high) | brief | 900 / 1,500 | $0.0336 | $0.0168 | $0.0008 | calculated |
| owner WhatsApp reply over 650 chars rewritten short | wa-tighten | 900 / 1,000 | $0.0236 | $0.0118 | $0.0006 | calculated |
| studio post texts (+ editor pass 30% of the time) | studio | 3,500 / 3,000 | $0.0740 | $0.0370 | $0.0019 | assumed |
| designed ad, one delivered piece (designer + critic, 7D.4 savings in) | agent-team | measured $ | $0.6870 | $0.4877 | - | measured |
| blog article | blog | 4,000 / 6,000 | $0.1360 | $0.0680 | $0.0034 | assumed |
| reply to a Google review | gbp:reply | 1,500 / 1,200 | $0.0300 | $0.0150 | $0.0008 | assumed |
| broadcast message draft | broadcast-draft | 2,000 / 1,500 | $0.0380 | $0.0190 | $0.0010 | assumed |
| meeting / recording summary | meeting-summary | 12,000 / 2,500 | $0.0980 | $0.0490 | $0.0025 | assumed |
| Hebrew vowel points before speech (only with OpenAI speech; ElevenLabs skips it) | niqqud | 800 / 500 | $0.0132 | $0.0066 | $0.0003 | calculated |

## Per business per month (model cost; plan revenue before VAT, both markets averaged)
| business | plan | revenue | today | margin today | today, cache* | proven | margin proven | aggressive | services (unverified) |
|---|---|---|---|---|---|---|---|---|---|
| small | starter | $40.95 | $41.61 | -1.6% | $29.43 | $23.78 | 41.9% | $13.52 | $1.52 |
| medium | pro | $95.02 | $127.54 | -34.2% | $88.30 | $72.22 | 24.0% | $31.70 | $10.72 |
| busy | business | $219.16 | $424.46 | -93.7% | $291.58 | $235.32 | -7.4% | $74.75 | $36.40 |

*cache: the agent loop's own cache_control, assumed 60% of an agent turn's input read from cache and 25% written (to be replaced by the metering report).

### Where a business's month goes (today)
- **small**: customer_turn $21.60 (51.9%), routine_daily $9.60 (23.1%), team_request $5.10 (12.3%), designed_ad $2.75 (6.6%), morning_brief $1.01 (2.4%)
- **medium**: customer_turn $81.00 (63.5%), team_request $13.60 (10.7%), routine_daily $9.60 (7.5%), designed_ad $8.24 (6.5%), routine_weekly $6.19 (4.9%)
- **busy**: customer_turn $324.00 (76.3%), team_request $34.00 (8.0%), designed_ad $27.48 (6.5%), phone_call $14.04 (3.3%), routine_daily $9.60 (2.3%)

## Fleet per month (mix: small 50%, medium 35%, busy 15%)
| businesses | revenue | model today | margin today | model proven | margin proven | saving proven | model aggressive | services (unverified) |
|---|---|---|---|---|---|---|---|---|
| 100 | $8,661 | $12,911 | -49.1% | $7,247 | 16.3% | $5,664 (43.9%) | $2,907 | $997 |
| 1,000 | $86,608 | $129,113 | -49.1% | $72,470 | 16.3% | $56,643 (43.9%) | $29,070 | $9,972 |
| 10,000 | $866,079 | $1,291,128 | -49.1% | $724,696 | 16.3% | $566,432 (43.9%) | $290,698 | $99,720 |

## Break-even per AI reply (a plan's allowance used in full)
| plan | AI replies included | revenue per reply | customer turn: Opus | Opus, cache* | Sonnet | Haiku |
|---|---|---|---|---|---|---|
| starter | 600 | $0.0683 | $0.0900 | $0.0596 | $0.0450 | $0.0023 |
| pro | 2,000 | $0.0475 | $0.0900 | $0.0596 | $0.0450 | $0.0023 |
| business | 4,000 | $0.0548 | $0.0900 | $0.0596 | $0.0450 | $0.0023 |

## Savings by route if proven (1,000 businesses, per month, no cache): the experiments' order
| route | saving / month |
|---|---|
| agent-customer | $43,875 |
| agent-routine | $6,348 |
| design_critic_blind (+ designer effort) | $2,432 |
| agent-phone | $1,809 |
| brief | $983 |
| wa-tighten | $564 |
| blog | $245 |
| meeting-summary | $179 |
| gbp:reply | $150 |
| broadcast-draft | $59 |

## Assumptions
- **small** (starter): one-person business (a hair or nail studio): ~8 customer messages answered a day, 2 bookings a day, the owner asks the team once a day, two daily routines on (reminders, follow-up), weekly routines off, 3 posts a week, 1 ad a week. Units/month: customer_turn 240, team_request 30, routine_daily 60, morning_brief 30, owner_wa_tighten 10, studio_post 12, designed_ad 4, blog 2, review_reply 4, broadcast 1.
- **medium** (pro): small team (a clinic, a studio with 2-3 staff): ~30 customer messages a day, 6 bookings a day, ~20 phone calls a month (the plan's 60 minutes), the owner 3 requests a day, all six routines on, 5 posts a week, 3 ads a week. Units/month: customer_turn 900, phone_call 20, team_request 80, routine_daily 60, routine_weekly 17, morning_brief 30, owner_wa_tighten 30, studio_post 20, designed_ad 12, blog 4, review_reply 10, broadcast 4, meeting 4.
- **busy** (business): busy business (a gym, a restaurant, a multi-staff salon): ~120 customer messages a day (3,600 a month, inside the plan's 4,000 replies), ~65 phone calls (200 minutes), 7 owner requests a day, all routines, 10 posts a week, 10 ads a week. Units/month: customer_turn 3600, phone_call 65, team_request 200, routine_daily 60, routine_weekly 17, morning_brief 30, owner_wa_tighten 60, studio_post 40, designed_ad 40, blog 8, review_reply 30, broadcast 8, meeting 15.
- Revenue: Israel price shown with 18% VAT, removed; ₪3.6/$; Italy before IVA, $1.08/€. Starter $39.78 he / $42.12 it; Pro $93.93 / $96.12; Business $223.40 / $214.92. Add-ons not counted (upside). Free and trial businesses not in the mix: a trial month costs at most a medium month.
- Services (not read at the source here, "unverified"): AI picture $0.20, speech $0.10/min, transcription $0.006/min, live phone voice $0.08/min. Compute (Railway) not included.
- Every unit size marked assumed must be replaced by the metering report's real averages (cost per task type) after the first month.
