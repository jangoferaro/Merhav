# 7D.16-M4: the owner's four UI decisions (brief, section 8)

All of this ran locally on the base `4ff5603`. The setup:
- no keys, and outbound HTTP went to a dead proxy;
- the payment provider was a mock;
- all data was dummy.

Nothing was pushed or deployed. Railway was not touched and no paid call was made.

Plans, prices and allowances are unchanged. A snapshot test checks `PLANS` and `PRICES`. The money logic is unchanged too: the refund rule is only explained on screen.

No frozen studio file was touched, and neither was `llm.ts`, `agents.ts`, `tools.ts` or `budget.ts`. The default models are unchanged. Agent requests are byte-identical: `server/economy7d14/requests.test.ts` passes.

## Decisions → what was done

| # | Decision (verbatim) | Server | Screen |
|---|---|---|---|
| 1 | "עלויות ה-AI הפנימיות בדולרים יוצגו למנהל המערכת בלבד בשלב זה." | `GET /api/costs` and `GET /api/usage` are now `requireAdmin`. Before, they were owner-only. Owner, staff and API key all get 403. The admin can read one business with `?ws=`. | No owner or staff screen showed $ before, and none does now. The admin's cost report (7D.14-T5) still works. |
| 2 | "בעל העסק יוכל לראות ניצול מכסות בצורה ברורה." | Only new he/it texts, under `meters.atLimit.*` and `plan.atLimit.*`. Each one is taken from the code that enforces that limit. | Plan page, for each monthly allowance: what is left (large), "used X of Y included in the plan", **what happens when it runs out**, the renewal date, and the WhatsApp alert at 80% and at 100%. Agents, apps and docs are shown under "how many you have now (does not renew monthly)", each with its at-limit line. Dashboard: once an allowance passes 80%, its at-limit line appears. A new owner's dashboard hides the numbers until the first steps are done, but it now still shows a card for allowances that are near or at their end. |
| 3 | "הסבר במסך מה משמעות החזר כספי והשפעתו על היתרה." | No change. The rule is C's rule from `payments.ts`: balance = amount − paid − credited − written off. A refund lowers what was collected, closes that part and does not reopen the balance. | Payments card:<ul><li>Choosing an action (payment, refund, credit, write-off) explains it before the click. For a refund it says: money already paid goes back; collected goes down; the balance does not change; that part is closed, not asked for again and gets no reminder; the refund is capped at paid minus already refunded; if the customer still owes, make a new request.</li><li>After a refund the card says "₪50 returned. The balance did not grow because of the refund…" and adds "what you keep" (paid − refunded).</li><li>The summary shows "net after refunds".</li></ul> |
| 4 | "אפשר לבעל העסק להשהות את המנכ"לית לאחר הסבר ברור על ההשלכות ואישורו." | Pausing the team lead (`teamLead()`: Maya / Chiara) needs `confirm: "pause_team_lead"`. Without it the server answers **409** `confirm_team_lead`, with a localized reason. The same check guards `/agents-limit/choose` when the owner's list leaves her out. Staff were already refused (`ownerOnly`, 403). Pausing any other agent is unchanged. `GET /api/agents/:id` now has `team_lead`. | On her page, "pause" opens an explanation: "what stops" and "what goes on" (below). The pause button stays disabled until "I read and understand what stops" is ticked. After the pause, the page says what that means. The plan page's "who works" picker shows the same dialog if she is left out. Staff see no pause button. |

### What stops when the team lead is paused (read from the code, not assumed)

**What stops:**
- **The owner's WhatsApp.** Messages from the owner's WhatsApp line go to `teamLead()` (`routes/public.ts`) and then to `runAgentTurn`, which refuses a paused agent (`agents.ts:610`). The owner gets only the `err.agentPaused` notice. That includes approvals and receipts given over WhatsApp: the lead holds the `approvals` tool, and the invoice tools come through her.
- **The app chat with her** is refused.
- **Delegation.** She is the only one who hands the owner's requests to department heads. The owner can still message each agent directly.
- **Her routines**, including the weekly brief, are skipped (`scheduler.ts:16`).
- **The video meeting.** It runs her turn (`routes/voice.ts`), so it gets no answer.
- **Customers, if she answers them.** This applies only if `widget_enabled` is on for her. Their messages are handed to the owner (`agents.ts:611`). The dialog shows this line only in that case.

**What goes on:**
- **The other agents** keep answering customers and running their own routines.
- **The morning brief and system alerts** are written by code (`brief.ts`, `alerts.ts`), so they still arrive. A reply to them reaches her and gets no answer.
- **Approvals** can still be given in the app ("Outbox").
- **Nothing is deleted**, and she can be resumed at any time.

**Small fix that goes with this:** `err.agentPaused` used to say "{name} is paused: the plan includes fewer active agents". After a pause by the owner, that wrong text would have reached the owner on WhatsApp. It is now neutral in he and it: paused, so this was not done; how to bring her back. It is the same key, and the code that uses it is unchanged.

## Tests (failing first)

New tests are in `server/ui7d16M4/`. `proof/tests-before.txt` is the run on the unchanged code: **9 fail, 3 pass**. The 3 that passed were the snapshot, which was written on that first run, and the 2 neutral checks.

- `internalCosts.test.ts`:
  - owner, staff and API key get 403 on `/costs` and `/usage`, and the admin gets 200;
  - a sweep GETs every literal `/api/...` path in the client and every parameterless GET route on the server, as owner and as staff, and finds **no dollar key or "$N"** in any 200 answer. Before the change it found `owner /api/costs` and `owner /api/usage`.
- `ceoPause.test.ts`:
  - `team_lead` flag;
  - 409 without the confirmation, and with a wrong word;
  - staff 403, even with the word;
  - with the confirmation: paused, kept, resumed;
  - other agents unchanged;
  - the picker needs the same confirmation;
  - neutral paused text, he and it.
- `quota.test.ts`: every meter and every plan total has its at-limit text in he and it, and the snapshot of `PLANS` + `PRICES` matches.

Two existing tests asserted the old rule that the owner reads `/api/costs`. Both now assert the owner gets 403, with a comment that quotes the decision:
- `server/security7d13S/tenant.test.ts` T3: the admin reads `?ws=he1` and sees he1 only. The tenant check is kept.
- `server/upgrade7d14T1B/prodUpgrade.test.ts`: the old-rows report is read through `costReport({ws})`, and the owner gets 403.

After: `proof/tests-after.txt` shows 27 files, **445 tests pass**. The run covered:
- the files above;
- authz matrix, plans7d13, decisions7d14, i18n, style-it, plans;
- `economy7d14/requests` (byte-identical agent requests);
- `server/payments`;
- `client/src`.

`npx tsc --noEmit -p .` is clean (`proof/tsc.txt`). Per the rules, the full suite was not run.

## Through the real UI (Playwright)

The client was built with `npx vite build`, and the server ran in production mode on ports 5761 (he) and 5762 (it), with fresh temp DBs. The flows ran on desktop (1366), iPhone 13 and Galaxy S8 (360 px). `scripts/e2e7d16M4/run.sh` kills both server process groups when it ends. It waits only for its own browser jobs: a bare `wait` hung on the servers in the first try.

| flow | he/desktop | he/iphone13 | he/android-small | it/desktop | it/iphone13 | it/android-small |
|---|---|---|---|---|---|---|
| costs | pass 3/3 | pass 2/2 | pass 2/2 | pass 3/3 | pass 2/2 | pass 2/2 |
| screens | pass 7/7 | pass 7/7 | pass 7/7 | pass 7/7 | pass 7/7 | pass 7/7 |
| quotas | pass 4/4 | pass 4/4 | pass 4/4 | pass 4/4 | pass 4/4 | pass 4/4 |
| refund | pass 3/3 | pass 3/3 | pass 3/3 | pass 3/3 | pass 3/3 | pass 3/3 |
| lead | pass 5/5 | pass 4/4 | pass 4/4 | pass 5/5 | pass 4/4 | pass 4/4 |
| run | pass 1/1 | pass 1/1 | pass 1/1 | pass 1/1 | pass 1/1 | pass 1/1 |

**130 checks pass and 0 fail.** Evidence: `proof/browser-checks.txt`, `proof/matrix.md` and `proof/rows-m4-*.json`. The 64 screenshots are in `shots/`, named `<market>-<device>-m4-*.png`.

The checks:
- **Costs:**
  - the owner gets 403 from `/api/costs` and `/api/usage`;
  - 8 owner screens (including the lead's page) have no "$", USD or "dollar";
  - the admin's report is on screen, and `/api/costs?ws=` answers 200.
- **Quotas:**
  - **plan page:** each meter shows its name, its at-limit text, the label, the alerts note, the totals title and the agents at-limit line;
  - **seeded usage:** dummy rows bring team tasks to 100% and customer replies to 85%;
  - **new owner's dashboard:** a short card shows only those two, with what happens, and not media;
  - **"show all" dashboard:** both appear in amber and red, with their text;
  - **plan page:** "used 20 of 20 included".
- **Refund:**
  - choosing "refund" shows the explanation before the click;
  - after ₪50/€50 is refunded on ₪300/€300 with 100 paid, the balance stays 200 (the rule is untouched), and the card shows the note and "what you keep".
- **Lead:**
  - the dialog lists what stops and what goes on;
  - the pause button is disabled before the tick;
  - cancel changes nothing;
  - the API without the word gives 409;
  - tick + confirm → paused, with the explanation shown → resume;
  - plan picker (desktop): leaving her out opens the same dialog, and cancel keeps her;
  - a staff member invited through the UI sees no pause button and gets 403 from pause and from `/api/costs`.
- **Screens:** `dir`, overflow, English leaks, raw keys, text off screen and squeezed text, on every new screen.
- **Run:** no 5xx and no page errors.

**Found in the browser and fixed:** on Italian phones, the dashboard's activity dates ("18 dic, 13:50") stretched to the height of a 3-line summary. The audit flagged them as squeezed. The rows now align to the top and the date never wraps (`Dashboard.tsx`, one line).

Not re-run: the full 7D.14-T5 matrix. Its pause flow uses a non-lead agent, and that path is unchanged and covered by `ceoPause.test.ts`. Its payments flow uses the same ledger, which this work does not change.

## Changed files

- **Server:**
  - `server/routes/core.ts`: `/usage` and `/costs` are admin-only;
  - `server/routes/agents.ts`: `team_lead`, the confirmation on pause and on choose.
- **Texts:** `shared/i18n/he.ts` and `it.ts`. New keys, plus two reworded: `err.agentPaused` (now neutral) and `meters.used` ("used X of Y included in the plan").
- **Client:**
  - `client/src/components/LeadPauseDialog.tsx` (new);
  - `MetersCard.tsx`: at-limit text, the alerts note, and an `onlyNear` card;
  - `pages/AgentView.tsx`, `pages/Plan.tsx`, `pages/Payments.tsx`, `pages/Dashboard.tsx`;
  - `lib/api.ts`: `ApiError.body`, so the screen can read the 409 code.
- **Tests:** `server/ui7d16M4/*` (new), plus the 2 existing tests described above.
- **Browser runs:** `scripts/e2e7d16M4/{run.sh,m4.mts,matrix.mts}`. They reuse `scripts/e2e7d14/lib.mts` and `start.sh`.

## Found, not changed (needs a decision, or is behind the studio freeze)

1. **Studio and designer texts still carry dollar amounts to the owner, through the agent:**
   - `design/adTools.ts`: "Cost so far: $…" in a tool result;
   - `design/visualTools.ts` and `studio/productionTools.ts`: AI-picture spend requests "up to $…", told to "tell the owner … what it costs";
   - the owner's picture allowance itself, in $.
   These are paid image calls the owner approves, not our model cost. They are also inside the studio freeze ("שמור על הקפאת מבחן הסטודיו"). Owner decision needed: whether picture spend should be shown in ₪/€, or only as "within your allowance".
   `design/ownerMessage.ts` "Cost of the work so far: $…" reaches only the lab pipeline (`runPipeline`). The product's code close passes `showCost: false`.
2. **The morning brief and system alerts** keep arriving while the lead is paused, because they are written by code, not by her. A reply goes to the paused lead and gets the paused notice. The dialog says exactly this. Whether the brief should also pause is a product choice, so it was not changed.
3. **The "at the limit" texts describe today's code.** If enforcement changes, `server/ui7d16M4/quota.test.ts` only checks that each text exists, not what it says.
4. **The owner no longer sees any AI cost.** "AI replies" and "team tasks" are the owner's units. If owners later get a cost view, it should be in those units or in ₪/€, not in our dollars.
