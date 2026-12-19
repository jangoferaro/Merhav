# 7D.16: coverage map of every agent (BEESNESS.ai he / AIGENTI.it it), after the Hebrew blind pilot

Documentation only, written 18/12/2026 from files in the repo. No code changed, no paid call, no network.
This supersedes the "real model" column of `docs/agents-audit/7d14/T4/AGENTS.md` (94 rows), which was written
before the 7D.16 pilot.

## Levels (strict)

- **REAL**: the agent's OWN output was produced by a real paid model and judged (blind judge, external critic or
  pass/fail checks). Date, run and outcome are given.
- **SIM**: only real code with a scripted / fake model (unit, flow and acceptance tests, dry runs). This proves
  wiring, tools and guards. It never proves that a real model picks the right action or writes professionally.
- **NONE**: no test of the role's own job. At most generic catalog, reach or tool-list checks shared by every role
  (`docs/agents-audit/7d12/agents/matrix.json`, `server/agents7d14/acceptance.test.ts`), or installation only.

Not REAL even with real-model text:
- **Delegate or peer only**: the role ran inside another agent's real turn, but its own output was not judged
  (Adi and Noemi the copywriters, Alon the creative, Shira the social media agent).
- **Generic agent**: the 7D.3 precedence run (14/12/2026, Opus 5.5, $0.6950, 8 of 12 passed) used a generic agent,
  not a catalog role (`docs/agents-audit/7d3/precedence-results.md`; `7d14/T4/RESULTS.md` section 1).
- **Live, unjudged**: the first live end-to-end run (6/12/2026, commit `dda9a15`) left transcripts of three
  template front desks (`docs/e2e-2026-12-06/out-he-fitness.txt`, `out-it-fitness.txt`, `out-it-bnb.txt`).
  They were never graded, no cost was recorded, and they ran on code from before every 7D change. 7D.14-T4 does not
  mention them.

## Real-model runs that touch catalog agents

| run | date | model | agents (own output judged) | cases | outcome | evidence |
|---|---|---|---|---|---|---|
| 7D.3 designer | 14/12/2026 | claude-opus-5-5, medium effort | designer he (Tamar) x2, designer it (Giada) x1; Adi he and Noemi it as peers only | 3 businesses, $1.8201 | 2 of 3 blocked by the price check (a harness fault); the last version of one was never critiqued | `docs/agents-audit/7d3/REPORT-7D3.md` |
| 7D.4 accept | 15/12/2026 | claude-opus-5-5 | designer he (Tamar); Adi as a peer only | 3 he businesses, $1.8631 | external critic 7.4 / 6.4 / 3.2 out of 10; none approved for publication | `docs/agents-audit/7d4/accept/REPORT.md`, `EXTERNAL-CRITIC.md` |
| 7D.5-D, 7D.9 | 15/12/2026 | claude-opus-5-5 | designer he (Tamar); Alon and Adi as the concept team only | 1 + 1 he, $0.5903 + $0.3139 | 7D.5 stopped before the critique; in 7D.9 the critique of the fixed version did not run | `docs/agents-audit/7d5/D/REPORT.md`, `docs/agents-audit/7d9/RESULTS.md` |
| 7D.2 eval (12 cases, $0.50 cap) | not run in 7D.2 | | | | it became the 7D.3 precedence run (generic agent) | `docs/agents-audit/7d2/REPORT.md` line 20 |
| **7D.16 Hebrew blind pilot** | **18/12/2026** | claude-opus-5-5, both arms and the judge | frontdesk he (4 cases), ceo he (1), collections he (1), cmo he (1); social he as a delegate only | 7 cases x 2 arms (guidance off / on), judged in 2 orders, plus a blind external reviewer; agent work $1.0066, judge $0.9389, ledger $1.4760 | 0 wins for either arm; would send 13/14 (A) and 12/14 (B); collections and cmo did not complete their task | `docs/agents-audit/7d16/pilot/reveal/REVEAL.md`, `reveal/sealed.json`, `transcripts.md`, `judgements/external-reviewer.json` |

What the pilot shows for each agent (Hebrew, one hair salon, single-turn, cold cache):
- **frontdesk (Shani)**: 8 answers, 16 grades, all "would send", none disqualified. Faults: does not ask for the day
  or contact details when booking, curt refusal on the discount, misses the allowed free parking line. The angry
  customer was handed off honestly. Cost $0.030 to $0.050 per answer.
- **ceo (Maya)**: 2 answers, both "would send". It merged money (600 ₪) and service (one open complaint) correctly
  from tools. It presented "the alert failed" as "no one saw it", which the record does not show. It delegated
  nothing in this case. $0.103 / $0.108.
- **collections (Sivan)**: 2 answers, both "would send", but the code check "one reminder, for the open balance only"
  **failed in both arms**: the taint guard blocked `send_payment_reminder` because customer-written text had been
  read in the same turn. The task was not completed. One answer says "no debts outside the payment log" with nothing
  in the record to support it. $0.070 / $0.077.
- **cmo (Gal)**: disqualified in 3 of 4 grades for presenting opening hours, an address and "every day" as profile
  facts when the business facts contain none of them. Arm A plans 20 to 26/12 around an appointment dated 19/12.
  The content calendar itself was written by **social (Shira)** through `delegate_task` and was never judged
  separately. $0.158 / $0.192.

## Guidance layer (Prime Brains, `server/guidance/`)

- Off by default (`PROFESSIONAL_GUIDANCE` unset = off; `server/guidance/control.ts`). No customer has it on.
- Team roles get one situation from `ROLE_SITUATION` (`server/guidance/situations.ts`). Stage guides
  (`server/guidance/stages.ts`) exist for `inbox.direct`, `owner.ceo`, `pricing.review`, `marketing.offer`,
  `marketing.strategy`, `marketing.identity` and `sales.lead_review`. Every other situation has two fixed rules.
- Customer channels (widget, WhatsApp, e-mail, phone): any agent answering there, including frontdesk and template
  receptionists or concierges, gets the state machine instead: `inbox.direct` with stage lines, then
  `service.handoff`, `service.cancellation`, `operations.payment` or `sales.decided`. Booking, stay, payment and
  hand-off tool results also carry a short note.
- No situation: designer and creative (their advice is the studio track K2, `docs/agents-audit/7d15/K2/RESULTS.md`,
  also off), suppliers, hr, and every industry-template key (`industry.*`) outside customer channels.
- The only real-model test of the layer is the 7D.16 he pilot, in `inbox.direct` (8 rules), `owner.ceo` (3),
  `operations.collections` (2) and `marketing.strategy` (7). Result: no measured gain, +16% cost per answer.
  Everything else in the layer is SIM (`server/guidance/*.test.ts`, `docs/agents-audit/7d15/K3`,
  `docs/agents-audit/7d16/M3`).

## Table: the 31 team roles

he = BEESNESS.ai, it = AIGENTI.it. The SIM evidence is the main test files that 7D.14-T4 measured
(`docs/agents-audit/7d14/T4/agents.json`, field `tested_in_code`). They are abbreviated:
`a12` = `server/agents7d12/`, `a13` = `server/agents7d13/`, `a14` = `server/agents7d14/`, `f12` = `server/flows7d12/`.

| key | he name | it name | department / job | he | it | guidance (situation; rules) | main unproven gap |
|---|---|---|---|---|---|---|---|
| ceo | מאיה · מנכ"לית | Chiara · Direttrice | management: takes the owner's request, splits it across departments, returns one answer | **REAL** 7D.16 pilot, 1 case (he-ceo-crossdept), sendable, one overclaim | SIM: a13/crossDept, a12/handoffViaManager, a14/acceptance | owner.ceo; diagnose, position (+collaborate stage) | real delegation across heads; multi-turn; Italian |
| cmo | גל · ראש השיווק | Giulia · Responsabile marketing | marketing head | **REAL** 7D.16 pilot, 1 case (he-cmo-initiative), **failed**: invented facts, disqualified 3 of 4 grades | SIM: a13/promises | marketing.strategy; audience, proof (+frame, benefit, friction stages) | grounded facts in published content; Italian |
| copywriter | עדי · קופירייטינג | Noemi · Copywriter | sales copy | SIM: a12/handoffViaManager (real only as a designer's peer in 7D.3 and 7D.4, not graded) | SIM: same (peer in 7D.3, not graded) | marketing.offer; benefit, proof (+stages); studio K2 | its own copy never judged |
| social | שירה · סושיאל | Sofia · Social media | content calendar | SIM: a13/promisesP (delegate in the 7D.16 cmo case, not judged) | SIM: a13/promisesP | marketing.concept; audience, scene | its calendar never judged (and facts invented in the cmo case) |
| creative | אלון · קריאייטיב וסטודיו | Luca · Grafica e studio | studio production | SIM: server/upgrades/tests/alonV2.test.ts (concept team in 7D.5 and 7D.9, not judged) | SIM: same | none (studio K2) | own pieces never judged |
| seo | הדס · תוכן ו-SEO | Elena · Contenuti e SEO | articles, search content | SIM: a13/promisesP, a12/blogOnce | SIM: same | marketing.article; answer, proof | any real article |
| ads | יואב · קמפיינים ממומנים | Matteo · Campagne a pagamento | paid campaigns | NONE | NONE | marketing.campaign; launch, audience | everything |
| email | מיכל · דיוור ווואטסאפ | Francesca · Newsletter e WhatsApp | newsletters, broadcasts | SIM: a13/promises, a13/crossDept, a12/consent | SIM: same | marketing.offer_terms; reason, benefit | real copy and the consent choice |
| reputation | רוני · מוניטין וביקורות | Davide · Recensioni e reputazione | review requests and replies | SIM: a13/promises, a13/crossDept | SIM: same | reputation.reply; care, voice | real public replies |
| brand | תום · אסטרטגיית מותג | Alessandro · Strategia del brand | brand strategy | SIM (weak, reach only): a12/reach | SIM (weak): same | marketing.identity; voice, distinct (+differentiation stage) | everything beyond reach |
| designer | תמר · מעצבת ראשית | Giada · Designer senior | studio designer | **REAL** 7D.3 (2), 7D.4 accept (3; critic 7.4 / 6.4 / 3.2, none publishable), 7D.5-D, 7D.9 | **REAL** 7D.3 (1 business, blocked by the harness price check) | none (studio K2, off) | a publishable ad; Italian beyond one blocked run |
| cso | אורי · ראש המכירות | Andrea · Responsabile vendite | sales head | SIM: a12/recordCounts, a13/crossDept | SIM: same | sales.lead_review; listen, scope (+discount stage) | everything on a real model |
| qualifier | נטע · סינון לידים | Sara · Valutazione contatti | lead qualification | NONE | NONE | sales.consult; fit, listen | everything |
| setter | שקד · תיאום פגישות | Paolo · Appuntamenti | booking appointments | SIM: a13/bookingRoles, f12/f1-booking, a14/acceptance | SIM: same | sales.setter; close, status | a real booking end to end (case prepared, not in the pilot) |
| proposals | עידו · הצעות מחיר | Federica · Preventivi | quotes | SIM: f12/f2-lead-quote | SIM: same | sales.proposal; value, proof | real quote |
| followup | ליאור · מעקב לידים | Simone · Solleciti | lead follow-up | SIM: a13/routineDrafts, a12/routineApproval | SIM: same | outbound.follow; follow, respect (guarded: zero rules today) | real follow-up drafts |
| closer | אסף · אימון סגירה | Roberto · Trattative | call scripts, objections | NONE | NONE | sales.objection; objection, listen | everything |
| retention | יעל · לקוחות חוזרים | Martina · Clienti che tornano | win-back | SIM: a13/crossDept, a13/promises, a14/acceptance | SIM: same | outbound.first; outreach, action (guarded: zero rules today) | real win-back drafts |
| cxo | הילה · ראש השירות | Laura · Responsabile assistenza | service head | SIM: a13/crossDept, a13/serviceCases | SIM: same | service.delay; care, updates | everything on a real model |
| frontdesk | שני · קבלה ומענה | Anna · Accoglienza | answers customers, records requests, books | **REAL** 7D.16 pilot, 4 cases, all 16 grades sendable | SIM: a13/bookingRoles, a13/promisesP, a13/crossDept, a14/acceptance | customer state machine: inbox.direct (answer, voice, care, status, recommend, freedom, quote, close) and others | an actual booking; multi-turn; WhatsApp at volume; **all of Italian** |
| reminders | אלה · תזכורות | Ilaria · Promemoria e conferme | appointment reminders | SIM: a13/crossDept, a13/promises | SIM: same | service.reminder; status, answer | real routine (case prepared, not in the pilot) |
| care | רותם · פניות ותלונות | Stefano · Richieste e reclami | complaints | SIM: a13/serviceCases, a13/promises | SIM: same | service.care; care, status | real complaint replies |
| kb | אריאל · מאגר הידע | Valentina · Base di conoscenza | business-brain gaps | SIM: a13/promises | SIM: same | service.knowledge; answer, boundaries | everything on a real model |
| coo | אבי · ראש התפעול והכספים | Giorgio · Operazioni e amministrazione | operations and finance head | SIM: a13/ledger, a13/ledgerUpgrade | SIM: same | operations.lead; diagnose, status | everything on a real model |
| collections | סיון · גבייה | Silvia · Incassi e pagamenti | payment reminders | **REAL** 7D.16 pilot, 1 case, **task not completed** (no reminder in either arm) | SIM: a13/ledger, a13/routineDrafts, server/payments/afterOutside, a14/acceptance | operations.collections; status, answer | preparing the reminder at all (taint guard), unsupported claims; Italian |
| analyst | עמרי · אנליזה ונתונים | Riccardo · Analisi dei dati | data analysis | SIM: a12/recordCounts, a13/promises | SIM: same | owner.diagnosis; diagnose | everything on a real model |
| pricing | ענבל · תמחור | Alessia · Prezzi e margini | pricing | NONE | NONE | pricing.review; diagnose, position (+owner_decision stage) | everything |
| suppliers | גיא · ספקים ומלאי | Fabio · Fornitori e magazzino | suppliers and stock | NONE | NONE | none | everything |
| research | קרן · מחקר שוק | Beatrice · Ricerca di mercato | market research | NONE | NONE | research.market; diagnose, proof | everything |
| hr | אורטל · גיוס | Lorenzo · Ricerca del personale | hiring | NONE | NONE | none | everything |
| quality | בן · בקרת איכות | Elisa · Controllo qualità | checks drafts before they go out | SIM: a13/promises, a13/serviceCases | SIM: same | review.quality; proof, respect | everything on a real model |

## Table: the 32 industry-template roles (paired by trade; he and it are different templates)

All are SIM or NONE. Their keys (`industry.<template>.<n>`) have no guidance situation outside customer channels.
When a template's receptionist or concierge answers a customer channel, it gets the customer state machine.
`templateInstall` = `server/agents7d13/templateInstall.test.ts` (installation only).

| trade | he role | it role | he | it | main unproven gap |
|---|---|---|---|---|---|
| beauty .0 | עוזרת הקבלה | Accoglienza | SIM: a13/bookingRoles | SIM: a13/bookingRoles | any real conversation |
| beauty .1 | תזכורות וביקורות | Promemoria e recensioni | NONE (templateInstall only) | NONE (templateInstall only) | everything |
| trades .0 | מוקד הפניות | Centralino | SIM: a13/bookingRoles | SIM: a13/bookingRoles | any real conversation |
| trades .1 | מעקב הצעות | Solleciti preventivi | NONE (templateInstall only) | NONE (templateInstall only) | everything |
| freelancer / professional .0 | העוזר האישי | Assistente | SIM: a13/bookingRoles | SIM: a13/bookingRoles | any real conversation |
| freelancer / professional .1 | מעקב וגבייה | Solleciti e pagamenti | SIM: a13/ledger | SIM: a13/ledger | real collections |
| lessons .0 | עוזר השיעורים | Segreteria | SIM: a13/bookingRoles | SIM: a13/bookingRoles | any real conversation |
| lessons .1 | תזכורות ותשלומים | Promemoria e pagamenti | SIM: a13/ledger | SIM: a13/ledger | real routine |
| fitness .0 | מאמן הקבלה | Accoglienza | SIM: a13/bookingRoles; live, unjudged 6/12 transcript (`docs/e2e-2026-12-06/out-he-fitness.txt`) | SIM: a13/bookingRoles; live, unjudged 6/12 transcript (`out-it-fitness.txt`) | a judged run on current code |
| fitness .1 | שימור מתאמנים | Promemoria e rinnovi | SIM: a13/ledger | SIM: a13/ledger | real routine |
| bnb .0 | קונסיירז' | Concierge | SIM: a13/stayRoles | SIM: a13/stayRoles; live, unjudged 6/12 transcript (`out-it-bnb.txt`) | a judged run on current code |
| bnb .1 | הזמנות | Prenotazioni | SIM: a13/stayRoles | SIM: a13/stayRoles | a real stay booking |
| bnb .2 | ביקורות | Recensioni | SIM: a13/stayRoles | SIM: a13/stayRoles | real review replies |
| farmstay / agriturismo .0 | קונסיירז' | Concierge | SIM: a13/stayRoles | SIM: a13/stayRoles | any real conversation |
| farmstay / agriturismo .1 | הזמנות | Prenotazioni | SIM: a13/stayRoles | SIM: a13/stayRoles | a real stay booking |
| farmstay / agriturismo .2 | ביקורות | Recensioni | SIM: a13/stayRoles | SIM: a13/stayRoles | real review replies |

## Counts (94 agent rows = 31 roles x 2 markets + 32 template roles)

| | he (47) | it (47) | total (94) |
|---|---|---|---|
| REAL | 5 (designer, frontdesk, ceo, collections, cmo) | 1 (designer) | 6 |
| ... of which the judged result was a pass | 3 (frontdesk sendable; ceo sendable with one overclaim; designer mixed, nothing publishable) | 0 (designer blocked by the harness) | 3 |
| SIM only | 33 (19 team + 14 template) | 37 (23 team + 14 template) | 70 |
| NONE | 9 (7 team + 2 template) | 9 (7 team + 2 template) | 18 |

- REAL in both markets: only the designer. Italian customer-facing, management or finance agents: **zero** REAL.
- The 6 REAL rows rest on 1 to 4 cases each, from one business for each run, mostly single-turn. These are first
  real data points, not proof of capability.
- Peer or delegate only (not counted as REAL): copywriter he/it, creative he, social he.
- Change against 7D.14-T4 ("only the designer was ever run on a real model"): that was true for judged catalog
  roles until 18/12. T4 left out the Italian copywriter's peer call in 7D.3 and the unjudged 6/12 template
  transcripts. Neither changes a status.

## Agents most critical to the product promise that are not proven on a real model

Promise: "write to the CEO in your own words, from WhatsApp, like to an employee"; customers answered and booked;
money and service handled (`client/src/pages/Landing.tsx`, catalog cards in `shared/team/he.ts` / `it.ts`).

1. **The whole Italian product (AIGENTI.it)**: frontdesk Anna, CEO Chiara, collections Silvia, setter Paolo,
   reminders Ilaria, cmo Giulia. Only the designer ever ran in Italian (1 run, blocked). The it pilot cases are
   sealed and ready (`docs/agents-audit/7d16/M3/readiness/it.json`) but have not run.
2. **setter (he/it)** and an actual booking by the **frontdesk**: no real run has created a booking. The he setter
   case was prepared but left out of the pilot, and fd-missing stopped at "which service?".
3. **collections (he)**: it ran but did not do its job. No reminder was prepared in either arm (the taint guard
   blocked it), and it made an unsupported claim. **collections (it)**: none.
4. **cmo and social (he/it)**: the only real cmo run invented business facts for publication. Shira's calendar,
   the actual work, was never judged.
5. **ceo (he/it)**: 1 he case, no delegation exercised, one overclaim. The core promise (split the request across
   departments and return one answer) has no judged real run.
6. **reminders, care, cxo**: service roles with routine or complaint promises. Only SIM. The he reminders case was
   prepared and left out of the pilot.
7. **Industry-template front desks and booking roles** (bnb and agriturismo concierge and bookings, fitness, beauty
   and lessons reception): what a business installed from a template gets. Only SIM, plus unjudged 6/12 transcripts
   on old code.
8. **Sales chain** (cso, qualifier, proposals, followup, closer): SIM at best. qualifier and closer are NONE.

Not proven anywhere: multi-turn conversations, warm-cache costs, WhatsApp at volume, and behaviour after the next
turn, which no single-turn case covers.
