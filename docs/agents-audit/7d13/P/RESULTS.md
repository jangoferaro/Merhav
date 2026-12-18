# 7D.13-P: promise vs capability (plan limits, the demo fixture, landing texts), he / it

Local only. No paid calls, keys, network, push or deploy. Base `c3ee334` (`claude/stoic-babbage-5od09h`).
Designer, design/visual/studio render, studio-lab: not touched. Proof files: `proof/*-before.txt` (fail on the base).

## 1. Plan limits

**Gap (proven, `proof/agents-before.txt`):** the agent allowance was checked only when an agent was created. A
business that installed the 31-agent team on its trial (Pro) and then bought Starter (8), or fell to Free (2),
kept all 31 answering, taking tasks and running routines.

**Now (one place: `server/modules/agentLimit.ts`):** the allowance counts *active* agents.
- Every path that adds an active agent goes through it: `saveAgent` (create, templates, team, industry roles,
  team builder, which now checks room for the whole drafted team first), the upgrade engine's new kinds
  (room = active agents), and the owner's "resume".
- Every way the allowance shrinks (trial ends, downgrade, cancelled plan) is enforced before any turn, in
  the nightly entitlements step, and on the plan page: the extra agents are **paused, never deleted**
  (instructions, conversations, routines kept). Paused: no team task, not offered for delegation or
  `ask_teammate`, no routine (no model call), and a customer who reaches one is handed to a person.
- Who stays active until the owner chooses: the team lead, the agents answering customers, department
  heads, then the oldest. The owner picks who works on the plan page (at most the allowance), pauses or
  resumes one agent (resume only with room). Plan-paused agents come back by themselves only when the
  allowance grows (an upgrade); owner-paused ones stay paused. Logged in the activity feed (he/it).
- Plan page: "active agents" bar, a "paused agents" card with resume and "choose who is active"; Agents
  page: "paused" badge. Routes: `GET /api/agents-limit`, `POST /api/agents-limit/choose`,
  `POST /api/agents/:id/pause|resume` (owner only), `/api/plan` → `agentsActive`.

**Other promised limits checked:**

| Promise (plan page) | Enforced | Where |
|---|---|---|
| AI replies / team tasks / phone minutes / images-videos / recordings | yes, at use | `plans.ts` |
| WhatsApp, e-mail answering (Starter+) | **was not** for inbound customer replies on Free; now handed to the owner, no AI | `agents.ts` runTurn; sending already checked (`channels.ts`) |
| Custom domain, phone number | yes, released a week after the plan stops including them | `entitlements.ts` |
| No "powered by" (Business) | yes, computed live | `site.ts`, `public.ts`, `calendar.ts` |
| Apps, documents | at creation only; extra ones kept after a downgrade (owner decision 2) | `assertRoom` |

Tests: `server/plans7d13/agentLimit.test.ts` (he Starter after trial, it Free after trial, routines,
delegation, customer hand-off, owner choice, upgrade return, WhatsApp/e-mail on Free). Level: code-proof.

**Template duplicates (QA, `proof/templateDuplicate-before.txt`):** team first, then a template from the
picker, gave two front desks; the same template twice failed halfway (apps created, then a duplicate key).
Now `installTemplate` maps a role the business already has to its agent: the same industry role to its
agent, the template's receptionist to the desk already answering (team's or the owner's own). The existing
agent is not changed (owner edits kept), the template's routines for that role go to it, and the plan check
counts only the agents really created. Tests: `plans7d13/templateDuplicate.test.ts` (he-beauty, it-fitness).
`upgrades/tests/x7.test.ts` changed to the new rule (a template added later makes no second desk; the
"old business with two desks" case is rebuilt by hand); D2's `bookingUpgrade` uses onboarding's order.
Still open: installing the same template twice adds its apps and documents again.

## 2. Demo fixture and the 5 agents

- `registerDemoV2` now registers each demo version on top of the newest real version (`DEMO_TARGETS`, id
  `demo-next`); the CEO routine demo uses the version `registerRoutineVersion` returns. Tests read those
  instead of a literal 2. Checked by adding a throw-away real release of copywriter and social: the fixture
  tests pass; one test that relied on social's text never changing now uses social's `rules` (same merge
  loop, same assertion). Nothing weakened.

| Agent | he / it | Gap | Fix | Level |
|---|---|---|---|---|
| seo | both | promises articles "on the business page after approval", but its text said "return title, text, keywords": a model following it never saved a draft; promised Google profile updates with no tool to post | v2: `write_blog_post` (draft, one per topic), Google texts are the owner's to post, search terms only from `web_search` | code-proof + simulation |
| frontdesk (team) | both | calendar tools (services, staff, combined visit, seats, waitlist) not named; the 8 template desks got this in D2 | v2: the same line | code-proof |
| copywriter, social | both | none proven in code | none | needs-real-model |
| CEO weekly routine | both | none proven (it reads appointments, cases and the pending list itself) | none; routine versions still cannot ship from `releases.ts` (no persistent routine release list) | code-proof |

Release `RELEASE_7D13P` (`7d13-promises`, appended last in `releases.ts`): seo 2, frontdesk 2. Instructions
only, no permission added or removed. Owner edits kept (edited instructions = conflict, the owner's text
stays; a tool the owner removed stays removed). Rollback exact. Tests: `agents7d13/promisesP.test.ts`,
`promisesPUpgrade.test.ts` (he legacy, it versioned). Nothing is rolled out.

## 3. Landing / pricing / onboarding texts

| Claim (where) | Code | Changed to |
|---|---|---|
| "every customer message, every appointment and reminder waits for you" (he steps, control card, FAQ, office bullet; it points, control card, FAQ, team paragraph; tour.3 he/it; sales-assistant facts) | chat/WhatsApp replies go out at once; bookings default `auto`; only team-started messages and reminders wait | says exactly that, keeps "you choose what goes alone" and the stop button |
| "the assistant does not confirm appointments by itself" (it) | bookings `auto` by default | appointments confirm at once, or wait if you choose |
| review request to every customer after the visit; review replies prepared (it results; he sales agent) | automatic requests and replies are the Reviews add-on (Business includes it); replies need Google connected | "with the Reviews module" |
| reminder "with time, address and what to bring" (it) | system reminder: day, time, service | "day, time and service"; re-contact "the team prepares, you approve" |
| "31 agents" (he, it) | Starter 8 active, Free 2 | full team on trial, Pro, Business; Starter picks 8 |
| "30 days with all capabilities / try everything" (he, it FAQ) | trial = Pro, add-ons excluded | "everything in Pro" |
| plan facts "agents: N" (sales assistant) | active agents | "active agents: N (extra paused, kept)" |

Kept (true, or already marked): phone answering (plan page shows minutes; it marks "soon"), custom domain
("can"), AI images (work when the provider is configured), Gmail drafts, backups, encryption. Test:
`server/plans7d13/landingPromises.test.ts`: each claim is checked against the code fact it depends on.

## Runs

`npx tsc --noEmit -p .` clean before each commit. Full `npx vitest run` after merging the branch (QA +
security): 268 files, 2075/2076. The one failure is `upgrades/tests/d1.test.ts` "two processes…", which
spawns `node_modules/.bin/tsx` that this worktree does not have (environmental, as in C2/D2).

## Owner decisions

1. Paused agents: auto-choice order (lead, customer desks, heads, oldest) until you choose; plan-paused agents come back on upgrade. Keep?
2. Apps and documents over the allowance after a downgrade stay usable (only new ones are blocked). Or pause them too?
3. Default `bookings: auto` vs the old promise "every appointment waits": the texts now follow the code. Or switch the default to "approve"?
4. Free plan: customer WhatsApp and e-mail now go to the owner with no AI answer (plan page promise). Keep?
5. Start the `7d13-promises` rollout (nothing is scheduled).
6. A template's receptionist added to a business with a desk now maps onto that desk (its trade text is not added; the template's documents are). Before (X7) a second desk was made and you were asked. Keep?
