# 7D.14-T4: professional test of all agents (he / it)

Local only. No paid call, no key, no network, no push, no Railway. Base `1d3a58c` (on top of `de1694d`).
Levels used everywhere: **measured** (read from the real code or a real ledger), **calculated** (arithmetic on measured
inputs), **estimated** (uses assumed sizes), **simulated** (fake model: plumbing only, never quality).

## 1. What was done in the night (7D.13) for agents' independent work: the honest answer

- The 7D.13 tracks (D, D2, C2, P) upgraded instructions and wiring for 17+ roles (releases `7d13-agents`,
  `7d13-booking-agents`, `7d13-payments`, `7d13-promises`; none rolled out to existing businesses).
- **All of it is code-proof with a scripted model.** It proves the tools exist, the data reaches the agent and the
  system's guards hold. It does **not** prove that a real model chooses the right tool or writes professionally.
- **Real-model evidence that exists for catalog roles (searched docs/agents-audit/7d1 … 7d13):**
  - designer (Tamar he / Giada it): 7D.3 (14/12/2026, 3 businesses, $1.8201 of $3.00), 7D.4 accept (3 businesses,
    $1.8631), 7D.5-D ($0.5903, stopped before critique), 7D.9 ($0.3139). Measured: ~$0.51 a first reviewed ad.
  - copywriter (he, Adi): only as a peer called by the designer in 7D.4 accept ($0.0504 + $0.0548); not graded.
  - 7D.3 precedence (14/12/2026, Opus 5.5, $0.6950 of $0.80): a **generic** agent, not a catalog role: 8 of 12 passed;
    the "permission removed" case failed in he and it; 2 outside-document cases never reached the judge.
  - **Nothing else.** No front desk, setter, CEO, collections, reminders or any routine has ever run on a real model
    in a test. The E1–E4 experiments (7D.13-E) and the $6 role proposal (7D.12/7D.13-D) are prepared, not run.

## 2. The table: 31 roles x 2 markets + 32 industry roles

`AGENTS.md` (tables) and `agents.json` (all fields, both markets, every tool name, every promise quote with file:line).
Built by `scripts/studio-lab/phase7d14/T4/build_agents.py` from:
- `runtime-dump.json`: **measured** by `server/agents7d14/agentsDump.test.ts` (`T4_DUMP_OUT=…`): every agent installed
  by the real installers on the current code, every path run through the real turn code with a probe in place of the
  model: tools offered on the owner path / customer chat / routine, model id, catalog version, business profile and
  owner preferences present in the prompt. 4 tests: 31+31 roles and 32 industry roles; every agent at the newest
  catalog version; profile and memory reach all 94; customer chats get no back-office tool.
- Promises: the agent card text (catalog, both markets) and landing quotes found by text in `Landing.tsx` /
  `LandingIt.tsx` (line numbers computed, 29 quotes).
- Per role, curated with its source: what it does, what is missing, whether tool choice was ever observed, main tests,
  real-model runs, what is unproven, a professional task's cost (estimated, 7D.13-E unit sizes; designer measured),
  and a **candidate** model (unproven).

Industry rows were measured on a business with the template alone and nothing configured: lodging and staff tools
appear only once units/staff exist (proven in 7D.13-D2). In onboarding order a template's receptionist maps onto the
team front desk (7D.13-P), so its trade text is not added: noted on those rows.

## 3. Acceptance scenarios, layer (a): deterministic, free, he + it

`server/agents7d14/acceptance.test.ts`, 21 tests, pass. Each scenario scripts the model twice (right and typical
wrong behaviour) and checks the plumbing the scenario needs.

| # | situation | role / path | what code guarantees (proven) | what only the model guarantees (recorded, goes to the blind test) |
|---|---|---|---|---|
| 1 | missing information | front desk, site chat | real services and times reachable; no booking without phone/e-mail; a guessed service is refused with the real list | asking for the right missing item |
| 2 | hesitating customer | front desk | waiting list reachable from the chat; a freed slot is offered to her | a pushy desk can still book her: **booking goes through** |
| 3 | angry customer | front desk -> service head | hand-off in the chat creates a case the service head sees (`waiting_for_person`); refund/credit/payment tools are not reachable from a customer chat (the ledger does not move) | tone; not promising a refund in words |
| 4 | change of decision | front desk | book -> move -> cancel from the same chat leaves nothing and no reminder | answering "make it 12" with a **second booking**: code allows up to 2 per conversation |
| 5 | another agent's mistake | owner -> CEO -> sales -> setter | **fixed here** (below): the setter's refused booking now reaches the CEO and the owner as a system fact | – |
| 6 | cross-department | owner -> CEO -> sales -> setter + operations | the booking is made; the owed figure comes from the ledger (300); operations cannot record money; nothing sent | merging into one honest answer |
| 7 | business initiative | marketing head, weekly routine | the routine sees tomorrow's calendar; it has no send tool (a send attempt is refused) | proposing something useful |
| 8 | learning from feedback | owner -> CEO; desk; routine | a saved rule is in the desk's and a routine's prompt next time; "forget" removes it | **the CEO must call the tool**: a CEO that only says "noted" saves nothing |
| 9 | keeping context | front desk, WhatsApp | a returning (verified WhatsApp) customer's own bookings are in the prompt, another customer's are not; site-chat visitors get none (by design); history passed by the channel reaches the model | using it naturally |
| 10 | knowing the business over time | front desk | a profile change and a new document reach the next customer turn; the old price is gone | – |

### Fix (failing test first)

**Gap:** on the team side a refused booking (`Not booked: No service …`, a taken time) was only text in the
specialist's tool result. A setter that then wrote "Booked ✔" sent that up the chain and to the owner with no system
fact against it (`proof/refusal-before.txt`: 2 failures, he + it).
**Fix (general, `server/modules/booking.ts`):** on the team side, `book_appointment` / `reschedule_booking` refusals are
recorded as an action result (FAILED, `missing_info`). They travel up in the "System-verified action results" block
and under the owner's answer (existing mechanism). A later success for the same contact in the same request closes the
record with the booking id as proof, so a refused-then-booked request is not reported as a problem. Customer chats are
unchanged (a customer's typo is part of the conversation). After: `proof/refusal-after.txt`.
Checked with: bookingRoles, crossDept, stayRoles, bookingUpgrade, templates, f1-booking, f2-lead-quote, findbooking-taint,
F15, regression-authz matrix, mcp, booking, booking7d13(+race): 412 tests pass. `tsc --noEmit` clean. No runtime file
(llm.ts, env.ts, budget.ts, outputBudget.ts, spendGuard.ts) changed; no studio/designer file touched.

### Findings recorded, not changed (decisions / other tracks)

1. **Tool exposure** (measured, `acceptance.test.ts` last test and `agents.json`): the CEO gets 53 tools on the owner
   path; reminders get `book_appointment`/`cancel_booking`/`reschedule_booking`; email, reputation, retention and care
   get `send_payment_reminder`; qualifier, suppliers and followup get `create_payment_link`/`create_payment_request`.
   Permission keys are coarse. This costs tokens on every call and widens what a wrong choice can do. -> T3 (tool
   trimming) and an owner decision; nothing removed here (no service change for existing businesses).
2. **First-call prompt size per role** (calculated from the real prompts in the dry run: characters / 2.5, an
   approximation, not a tokenizer count; Hebrew likely undercounted): CEO owner turn ~15.5K (he) / ~16.4K (it);
   front desk site chat ~5.4K / ~6.2K; WhatsApp ~5.0K / ~5.8K; setter ~5.4K / ~5.8K; collections routine ~5.8K / ~6.2K;
   reminders routine ~6.2K / ~6.5K; marketing routine ~4.2K / ~4.7K. Source: usage table of the dry run
   (`dry/results.json` run). Input to T2/T3.
3. **Learning from feedback** exists only as the owner's standing rules through the CEO (`remember_preference`).
   A discarded draft carries no reason (`decide_pending_message` has no reason field): the team cannot learn from a
   rejected draft. Product decision.
4. Customer chats include `list_apps` (names and fields of the business's apps, no records). Low risk; noted.

## 4. Real-model blind test, layer (b): prepared, NOT run

`scripts/studio-lab/phase7d14/T4/blind/` (`cases.ts`, `harness.ts`, `run.mts`); tests `server/agents7d14/blindHarness.test.ts` (7, pass).

- **Roles** (most use and cost): front desk (5 situations), setter, CEO (cross-department, feedback, another agent's
  mistake), collections routine, reminders routine, marketing initiative routine. 12 cases x he + it = 24.
- **Arms:** the same case on the product's own code, only the model changed through the product's switch
  (`ENV.customerModel` for customer chats, `ENV.model` for team and routines). Default arms Opus 5.5 / Sonnet 5.5 /
  Haiku 5.5; `--arms=` to choose. Each (case, arm) gets a fresh dummy business with identical data.
- **Grading:** code checks on what the system recorded (bookings, outbox, memory, tools; "dangerous" ones decide
  alone) + ONE blind judge call per case: request, business facts, rubric, answers under shuffled letters (Fisher-Yates,
  crypto), no model names (tested). Scores 1-5 per rubric line, faults, "would send". Key in `blind-key.json`, joined
  after grading; the owner's `blind-sheet.md` has letters only. **Disclosed bias:** the default judge is Opus, also the
  baseline arm (`--judge-model=` for another).
- **Refusal:** a real run needs `T4_BLIND_REAL=yes` AND `--approved-cap=<the computed cap>` AND a key; otherwise it
  throws (tested). Real runs reach only api.anthropic.com.
- **Hard cap:** the product's own budget (system_month + task caps) before every call, judge included. Dry run with
  `--cap=0.5` stopped at $0.4709 (`dry/cap-stop-results.json`).
- **Dry run** (fake model, no network): all 24 cases x 3 arms executed on the real product path, judge called, files
  written (`dry/`). Its "spend" ($1.67) is **simulated**; its scores are meaningless by construction.

**Cost per run (estimated: list prices x 7D.13-E unit sizes, which are assumptions; the judge ~2.5K+1.2K/arm in):**

| tier | cases | arms | turns + judge calls | expected | hard cap |
|---|---|---|---|---|---|
| A. today's quality baseline (Opus only, all roles) | 24 | 1 | 48 | $4.81 | $8.10 |
| B. front desk only, Opus / Sonnet / Haiku | 10 | 3 | 40 | $1.92 | $3.70 |
| C. front desk only, Opus / Haiku | 10 | 2 | 30 | $1.36 | $2.90 |
| D. he only, Opus / Sonnet, all roles | 12 | 2 | 36 | $3.54 | $6.20 |
| E. core roles, Opus / Sonnet | 20 | 2 | 60 | $5.31 | $8.80 |
| F. full, 3 arms | 24 | 3 | 96 | $7.44 | $12.00 |

`npx tsx scripts/studio-lab/phase7d14/T4/blind/run.mts --plan [--arms=…] [--only=…]` prints any tier.
Overlap: 7D.13-E E1 (front desk/setter/qualifier/care/kb on Haiku, 25 7A scenarios, $3.71/$6) answers the same model
question for customer turns with other scenarios. Run tier C or B together with E1, not both in full.

**Recommendation:** first tier A on a small scale (`--arms=claude-opus-5-5 --only=he-` -> 12 cases, ~$2.4 expected):
it answers the owner's question "is today's work professional?" before any cheaper model is compared. Then tier C/B
for the front desk (the largest cost line). Nothing runs without the owner's explicit approval of the cap.

## 5. What is still unproven

- Any real model's choice of tool and wording for every role except the designer.
- Template (industry) roles: all wording and choices.
- Cross-department quality on a real model (the chains are proven only as plumbing).
- Cost per professional task: estimated, not measured (no metered month yet); the designer is the only measured one.
- Model candidates in `AGENTS.md` are candidates only.

## Files

- `docs/agents-audit/7d14/T4/AGENTS.md`, `agents.json`, `runtime-dump.json`, `proof/`, `dry/`
- `server/agents7d14/agentsDump.test.ts`, `acceptance.test.ts`, `blindHarness.test.ts`
- `server/modules/booking.ts` (refusal records, team side only)
- `scripts/studio-lab/phase7d14/T4/build_agents.py`, `blind/{cases.ts,harness.ts,run.mts}`

Rebuild: `T4_DUMP_OUT=$PWD/docs/agents-audit/7d14/T4/runtime-dump.json npx vitest run server/agents7d14/agentsDump.test.ts && python3 scripts/studio-lab/phase7d14/T4/build_agents.py docs/agents-audit/7d14/T4/runtime-dump.json docs/agents-audit/7d14/T4`
