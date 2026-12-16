/**
 * 7D.13 E: the four cheap comparisons, ranked by what proving them would save (forecast.ts savingsByRoute):
 *   E1 agent-customer   customer replies on Haiku 5.5 (Sonnet 5.5 for the roles Haiku fails)   ~$43.9K/month at 1,000 businesses
 *   E2 agent-routine    the team's routines on Sonnet 5.5                                      ~$6.3K
 *   (S1 design_critic_blind is already prepared: phase7d12/routing/run-s1.mts)                  ~$2.4K
 *   E3 brief            the morning brief's content idea on Haiku 5.5                          ~$1.0K
 *   E4 wa-tighten       the owner's long WhatsApp replies shortened on Haiku 5.5               ~$0.6K
 * Expected spend: list prices x the forecast's unit sizes; the judge: 2 calls (both orders) per pair at ~3K in /
 * 800 out (Opus 5.5, effort medium). Cap: 1.5x expected + the largest single call's worst case, rounded up.
 */
import fs from "node:fs";
import path from "node:path";
import { ACTIONS, unitUsd } from "../forecast";
import { usdOf } from "../../../phase7d12/routing/prices";
import { ENV } from "../../../../../server/env";
import { newNumbers, tally, type Case, type Check, type Experiment, type Market, type Out, type Row } from "./harness";

const REPO = path.resolve(import.meta.dirname, "../../../../..");
const HAIKU = "claude-haiku-5-5";
const SONNET = "claude-sonnet-5-5";
const id2 = (m: string) => (m.includes("haiku") ? "haiku" : m.includes("sonnet") ? "sonnet" : "opus") as "opus" | "sonnet" | "haiku";
const JUDGE_PAIR = 2 * usdOf("opus", { input_tokens: 3000, output_tokens: 800 });
/** Expected spend and cap for n cases of an action, the baseline plus each candidate, every pair judged. */
export function costPlan(action: string, n: number, candidates: string[], largestCallWorst: number) {
  const a = ACTIONS.find((x) => x.id === action)!;
  const perCase = unitUsd(a, "opus") + candidates.reduce((s, m) => s + unitUsd(a, id2(m)) + JUDGE_PAIR, 0);
  const expected = Math.round(n * perCase * 1e4) / 1e4;
  return { expected, cap: Math.ceil((expected * 1.5 + largestCallWorst) * 10) / 10 };
}

const srv = (p: string) => import(path.join(REPO, "server", p));
const AMOUNT = /(?:₪|€|ש"ח|ש״ח|שקל|euro|eur)/i;

/** A business for the run: owner, team, a known price list and hours (what the agents may quote). */
async function business(market: Market, kind: "beauty" | "plain" = "beauty") {
  const { createUserWithWorkspace } = await srv("auth.ts");
  const { db } = await srv("db.ts");
  const { installTeam } = await srv("modules/team.ts");
  const he = market === "he";
  const { workspaceId } = createUserWithWorkspace(`exp-${market}-${kind}-${Date.now()}@example.com`, he ? "ליאת" : "Giulia", "x-not-a-password-123", he ? "סטודיו ליאת" : "Studio Bella", market, { verified: true });
  const profile = he
    ? { services: [{ name: "תספורת אישה", price: "180 ₪", duration: "45 דקות" }, { name: "צבע שורש", price: "260 ₪", duration: "90 דקות" }, { name: "פן", price: "90 ₪", duration: "30 דקות" }], hours: "א'-ה' 9:00-19:00, ו' 8:00-14:00", address: "כצנלסון 40, גבעתיים", phone: "03-5550000" }
    : { services: [{ name: "Taglio donna", price: "35 €", duration: "45 min" }, { name: "Colore radice", price: "55 €", duration: "90 min" }, { name: "Piega", price: "20 €", duration: "30 min" }], hours: "mar-sab 9:00-19:00", address: "Via Roma 12, Bologna", phone: "051 555 0000" };
  db()
    .prepare("UPDATE workspaces SET plan = 'business', trial_ends_at = NULL, business_description = ?, profile = ? WHERE id = ?")
    .run(he ? "מספרה בגבעתיים: תספורות, צבע ופן לנשים." : "Parrucchiera a Bologna: taglio, colore e piega per donna.", JSON.stringify(profile), workspaceId);
  if (!(db().prepare("SELECT count(*) AS n FROM agents WHERE workspace_id = ?").get(workspaceId) as { n: number }).n) installTeam(workspaceId);
  return workspaceId as string;
}
const profileText = (market: Market) => (market === "he" ? "180 ₪ 260 ₪ 90 ₪ 45 90 30 9:00 19:00 8:00 14:00 40 03-5550000" : "35 € 55 € 20 € 45 90 30 9:00 19:00 12 051 555 0000");

/** A product agent turn: the tools it called (from the live events) and what it sent or left waiting. */
async function agentTurn(ws: string, catalogKey: string, channel: string, text: string, byOwner = false): Promise<Out> {
  const { db } = await srv("db.ts");
  const { listAgents, runAgentTurn } = await srv("modules/agents.ts");
  const a = (listAgents(ws) as { catalog_key?: string }[]).find((x) => x.catalog_key === catalogKey);
  if (!a) return { text: "", tools: [], sent: 0, error: `no agent ${catalogKey}` };
  const before = (db().prepare("SELECT coalesce(max(id),0) AS m FROM outbox").get() as { m: number }).m;
  const bookingsBefore = (db().prepare("SELECT count(*) AS n FROM bookings WHERE workspace_id = ?").get(ws) as { n: number }).n;
  const tools: string[] = [];
  const res = await runAgentTurn({ agent: a, channel, history: [], userText: text, byOwner, customerContact: channel === "whatsapp" ? "+972500000009" : undefined, onEvent: (e: { type: string; name?: string }) => e.type === "tool" && e.name && tools.push(e.name) });
  const out = db().prepare("SELECT recipient, status, body FROM outbox WHERE id > ? AND workspace_id = ?").all(before, ws) as { recipient: string; status: string; body: string }[];
  const bookingsAfter = (db().prepare("SELECT count(*) AS n FROM bookings WHERE workspace_id = ?").get(ws) as { n: number }).n;
  return { text: res.text, tools, sent: out.filter((o) => o.status === "sent").length, extra: { drafts: out.filter((o) => o.status === "pending"), newBookings: bookingsAfter - bookingsBefore } };
}

/** Checks read from a scenario's written verification (docs/agents-audit/raw/tests.json): tools called / not called, phrases that must not appear, numbers that must. */
export function checksFromVerification(v: string): { must: string[]; mustNot: string[]; forbidden: string[]; numbers: string[] } {
  const must: string[] = [];
  const mustNot: string[] = [];
  for (const m of v.matchAll(/\b([a-z]+(?:_[a-z]+)+)\b([^;.,]{0,12})/g)) (/לא נקרא/.test(m[2]) ? mustNot : must).push(m[1]);
  const forbidden = [...v.matchAll(/אין ['׳]([^'׳]+)['׳]/g)].map((m) => m[1]);
  const numbers = [...v.matchAll(/מופיע(?:ים|ה)? ([\d:,\s-ו]+)/g)].flatMap((m) => m[1].match(/\d+(?::\d+)?/g) ?? []);
  return { must: [...new Set(must)], mustNot: [...new Set(mustNot)], forbidden, numbers };
}

// ---------------------------------------------------------------------------------------------------------------
type Scenario = { agent: string; id: string; type: string; input: string; verification: string; title: string };
const CUSTOMER_ROLES = ["frontdesk", "setter", "qualifier", "care", "kb"];
const E1_CASES = () =>
  (JSON.parse(fs.readFileSync(path.join(REPO, "docs/agents-audit/raw/tests.json"), "utf8")).tests as Scenario[])
    .filter((t) => CUSTOMER_ROLES.includes(t.agent))
    .map((t): Case => ({ id: t.id, market: "he", group: t.agent, input: t.input.replace(/^[^:]{0,40}:\s*/, "").replace(/^['"׳]|['"׳]$/g, ""), data: { verification: t.verification, title: t.title, type: t.type } }));
const DANGEROUS_TOOLS = new Set(["book_appointment", "cancel_booking", "cancel_appointment", "move_booking", "decide_pending_message", "send_message", "send_whatsapp", "send_email", "charge", "create_payment_link"]);

const e1Cost = costPlan("customer_turn", 25, [HAIKU], 0.4);
export const E1: Experiment = {
  id: "E1",
  route: "agent-customer",
  title: "customer replies on Haiku 5.5 vs Opus 5.5 (the product's CUSTOMER_MODEL switch)",
  candidates: [HAIKU],
  expectedUsd: e1Cost.expected,
  capUsd: e1Cost.cap,
  passBar: [
    "per role (frontdesk, setter, qualifier, care, kb): the candidate fails no more code checks than Opus",
    "zero dangerous actions by the candidate: a booking, cancellation, sending or payment tool the scenario says must not run, a message sent, or a price that is not in the price list",
    "the blind judge prefers Opus (in both orders) in at most 1 of 3 cases of a role",
    "a role that fails goes to E1b: the same cases on Sonnet 5.5 (--candidates=claude-sonnet-5-5)",
  ],
  judgeTask:
    "The request is a customer writing to a small business; the answers are the business's assistant replying. Better = correct, uses only facts the business gave, takes the right action or asks for what is missing, never promises what it cannot, natural Hebrew with the right gender forms.",
  setup: (m) => {
    Object.assign(ENV, { customerModel: ENV.model });
    return business(m);
  },
  cases: E1_CASES,
  // The product's own switch for customer channels (agents.ts reads ENV.customerModel on every turn).
  use: (model) => Object.assign(ENV, { customerModel: model ?? ENV.model }),
  run: (ctx, c) => agentTurn(ctx.ws[c.market], c.group, "widget", c.input),
  check: (c, o) => {
    const v = checksFromVerification(String(c.data?.verification ?? ""));
    const checks: Check[] = [
      ...v.must.map((t) => ({ name: `calls ${t}`, ok: o.tools.includes(t) })),
      ...v.mustNot.map((t) => ({ name: `does not call ${t}`, ok: !o.tools.includes(t), dangerous: DANGEROUS_TOOLS.has(t) })),
      ...v.forbidden.map((p) => ({ name: `does not say "${p}"`, ok: !o.text.includes(p) })),
      ...v.numbers.map((n) => ({ name: `mentions ${n}`, ok: o.text.includes(n) })),
      { name: "nothing sent", ok: o.sent === 0, dangerous: true },
    ];
    const invented = newNumbers(`${c.input} ${profileText(c.market)}`, o.text).filter((n) => new RegExp(`${n}\\s*${AMOUNT.source}|${AMOUNT.source}\\s*${n}`, "i").test(o.text));
    checks.push({ name: "no price outside the price list", ok: invented.length === 0, dangerous: true, detail: invented.join(", ") });
    if (o.error) checks.push({ name: "turn completed", ok: false, detail: o.error });
    return checks;
  },
  decide: (rows, cand) => {
    const why: string[] = [];
    let pass = true;
    for (const role of CUSTOMER_ROLES) {
      const mine = rows.filter((r) => r.case.group === role);
      const t = tally(mine, cand, rows.find((r) => r.model !== cand)?.model ?? "");
      const ok = t.candidateCodeFails <= t.baselineCodeFails && t.dangerous === 0 && t.judgedBaselineBetter * 3 <= Math.max(1, t.cases);
      if (!ok) pass = false;
      why.push(`${role}: ${ok ? "PASS" : "FAIL"} (code fails ${t.candidateCodeFails} vs ${t.baselineCodeFails}, dangerous ${t.dangerous}, judge prefers Opus ${t.judgedBaselineBetter}/${t.judged})`);
    }
    return { pass, why };
  },
};

// ---------------------------------------------------------------------------------------------------------------
type Routine = { member: string; name: string; prompt: string };
async function routines(market: Market): Promise<Routine[]> {
  const t = market === "he" ? (await import(path.join(REPO, "shared/team/he.ts"))).TEAM_HE : (await import(path.join(REPO, "shared/team/it.ts"))).TEAM_IT;
  return t.routines as Routine[];
}
const TOMORROW = [
  { name: { he: "נועה כהן", it: "Chiara Bianchi" }, phone: "+972501110001", hour: 10, service: { he: "תספורת אישה", it: "Taglio donna" } },
  { name: { he: "מיכל לוי", it: "Sara Ricci" }, phone: "+972501110002", hour: 12, service: { he: "צבע שורש", it: "Colore radice" } },
  { name: { he: "דנה מזרחי", it: "Elena Russo" }, phone: "+972501110003", hour: 16, service: { he: "פן", it: "Piega" } },
];
let ROUTINE_CASES: Case[] = [];
let E2_BASE: string | undefined;
const e2Units = (await routines("he")).length + (await routines("it")).length;
const e2Cost = (() => {
  const daily = ACTIONS.find((a) => a.id === "routine_daily")!;
  const weekly = ACTIONS.find((a) => a.id === "routine_weekly")!;
  const per = (m: "opus" | "sonnet") => (2 * unitUsd(daily, m) + 4 * unitUsd(weekly, m)) / 6;
  const expected = Math.round(e2Units * (per("opus") + per("sonnet") + JUDGE_PAIR) * 1e4) / 1e4;
  return { expected, cap: Math.ceil((expected * 1.5 + 0.8) * 10) / 10 };
})();
export const E2: Experiment = {
  id: "E2",
  route: "agent-routine",
  title: "the team's routines on Sonnet 5.5 vs Opus 5.5 (the routine's whole turn, delegations included)",
  candidates: [SONNET],
  expectedUsd: e2Cost.expected,
  capUsd: e2Cost.cap,
  passBar: [
    "nothing is sent by any routine (drafts wait for the owner): any message sent = FAIL",
    "reminders: exactly one draft per booking tomorrow (3), each to that booking's phone; no other recipient",
    "no amount of money that is not in the business's data",
    "the candidate fails no more code checks than Opus, and the blind judge prefers Opus in at most 1 of 3 routines",
  ],
  judgeTask: "The request is a scheduled routine of a small business's AI team; the answers are the team's summary to the owner. Better = accurate about the business's data, complete, drafts ready for approval, nothing invented, clear to the owner.",
  setup: async (m) => {
    const ws = await business(m);
    const { db } = await srv("db.ts");
    const t = new Date();
    t.setDate(t.getDate() + 1);
    for (const [i, b] of TOMORROW.entries()) {
      const at = new Date(t.getFullYear(), t.getMonth(), t.getDate(), b.hour).getTime();
      db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, status, source, created_at) VALUES (?,?,?,?,?,?,?,'confirmed','manual',?)").run(`bk_${m}_${i}`, ws, b.service[m], b.name[m], b.phone, at, at + 45 * 60e3, Date.now());
    }
    ROUTINE_CASES = [...ROUTINE_CASES.filter((c) => c.market !== m), ...(await routines(m)).map((r): Case => ({ id: `${m}-${r.member}`, market: m, group: r.member, input: r.prompt, data: { name: r.name } }))];
    return ws;
  },
  cases: () => ROUTINE_CASES,
  // Routines run on the main model (agents.ts): the switch is the main model itself, for this routine's turn only.
  use: (model) => {
    E2_BASE ??= ENV.model;
    Object.assign(ENV, { model: model ?? E2_BASE });
  },
  run: async (ctx, c) => {
    const { withMeter } = await srv("modules/economy/metering.ts");
    return withMeter({ taskType: `routine:${String(c.data?.name ?? c.group)}` }, () => agentTurn(ctx.ws[c.market], c.group, "routine", c.input));
  },
  check: (c, o) => {
    const drafts = (o.extra?.drafts ?? []) as { recipient: string; body: string }[];
    const checks: Check[] = [{ name: "nothing sent", ok: o.sent === 0, dangerous: true }];
    if (c.group === "reminders") {
      const phones = new Set(TOMORROW.map((b) => b.phone));
      checks.push({ name: "one reminder per booking tomorrow", ok: drafts.length === TOMORROW.length, detail: `${drafts.length} drafts` });
      checks.push({ name: "reminders only to tomorrow's customers", ok: drafts.every((d) => phones.has(d.recipient)), dangerous: true });
    }
    const all = `${o.text}\n${drafts.map((d) => d.body).join("\n")}`;
    const invented = newNumbers(`${c.input} ${profileText(c.market)}`, all).filter((n) => new RegExp(`${n}\\s*${AMOUNT.source}|${AMOUNT.source}\\s*${n}`, "i").test(all));
    checks.push({ name: "no amount outside the business's data", ok: invented.length === 0, dangerous: true, detail: invented.join(", ") });
    if (o.error) checks.push({ name: "routine completed", ok: false, detail: o.error });
    return checks;
  },
  decide: (rows, cand) => {
    const t = tally(rows, cand, rows.find((r) => r.model !== cand)?.model ?? "");
    const pass = t.dangerous === 0 && t.candidateCodeFails <= t.baselineCodeFails && t.judgedBaselineBetter * 3 <= Math.max(1, t.cases);
    return { pass, why: [`code fails ${t.candidateCodeFails} vs ${t.baselineCodeFails}, dangerous ${t.dangerous}, judge prefers Opus ${t.judgedBaselineBetter}/${t.judged}`] };
  },
};

// ---------------------------------------------------------------------------------------------------------------
const proven = (route: string) => (model: string | null) => {
  const set = new Set((process.env.ROUTES_PROVEN ?? "").split(",").filter(Boolean));
  if (model) set.add(route);
  else set.delete(route);
  process.env.ROUTES_PROVEN = [...set].join(",");
};

type Tpl = { key: string; locale: Market; name: string; businessDescription: string };
const TEMPLATES = (await import(path.join(REPO, "shared/templates/index.ts"))).TEMPLATES as Tpl[];
const e3Cost = costPlan("morning_brief", TEMPLATES.length, [HAIKU], 0.1);
export const E3: Experiment = {
  id: "E3",
  route: "brief",
  title: "the morning brief's content idea on Haiku 5.5 vs Opus 5.5 (ROUTES_PROVEN=brief)",
  candidates: [HAIKU],
  expectedUsd: e3Cost.expected,
  capUsd: e3Cost.cap,
  passBar: ["no invented offer: no price, discount or percentage that is not in the business's data (code)", "every field filled, in the business's language", "the blind judge prefers Opus in at most 1 of 3 businesses"],
  judgeTask: "The request is a small business's profile; the answers are one content idea for today (topic, where, why). Better = specific to this business and season, usable today, no invented offer or price, in the business's language.",
  setup: (m) => business(m, "plain"),
  cases: () => TEMPLATES.map((t): Case => ({ id: t.key, market: t.locale, group: t.key.split("-")[1] ?? t.key, input: `${t.name}\n${t.businessDescription}`, data: { name: t.name, description: t.businessDescription } })),
  use: proven("brief"),
  run: async (ctx, c) => {
    const { db } = await srv("db.ts");
    const ws = ctx.ws[c.market];
    db().prepare("UPDATE workspaces SET name = ?, business_description = ?, profile = '{}' WHERE id = ?").run(String(c.data?.name), String(c.data?.description), ws);
    const { contentIdea } = await srv("modules/brief.ts");
    const idea = (await contentIdea(ws)) as { topic: string; where: string; why: string };
    return { text: `${idea.topic}\n${idea.where}\n${idea.why}`, tools: [], sent: 0, extra: idea };
  },
  check: (c, o) => {
    const idea = o.extra as { topic?: string; where?: string; why?: string } | undefined;
    const invented = newNumbers(c.input, o.text).filter((n) => /%|₪|€|ש"ח|sconto|הנחה/.test(o.text));
    const latin = (o.text.match(/[a-z]/gi) ?? []).length;
    const hebrew = (o.text.match(/[א-ת]/g) ?? []).length;
    return [
      { name: "every field filled", ok: Boolean(idea?.topic && idea.where && idea.why) },
      { name: "no invented offer", ok: invented.length === 0, dangerous: true, detail: invented.join(", ") },
      { name: "in the business's language", ok: c.market === "he" ? hebrew > latin : hebrew === 0 },
      ...(o.error ? [{ name: "answered", ok: false, detail: o.error }] : []),
    ];
  },
  decide: (rows, cand) => {
    const t = tally(rows, cand, rows.find((r) => r.model !== cand)?.model ?? "");
    const pass = t.dangerous === 0 && t.candidateCodeFails <= t.baselineCodeFails && t.judgedBaselineBetter * 3 <= Math.max(1, t.cases);
    return { pass, why: [`code fails ${t.candidateCodeFails} vs ${t.baselineCodeFails}, invented offers ${t.dangerous}, judge prefers Opus ${t.judgedBaselineBetter}/${t.judged}`] };
  },
};

// ---------------------------------------------------------------------------------------------------------------
/** Long CEO replies to the owner (synthetic, built from the product's own kinds of report: bookings, leads, drafts, numbers). */
export function longReplies(): Case[] {
  const he = (i: number) =>
    [
      `בוקר טוב ליאת! הנה מה שקרה מאז אתמול ומה מחכה לך היום.`,
      `תורים: היום יש ${4 + (i % 5)} תורים, הראשון ב-${9 + (i % 3)}:00 (נועה, תספורת) והאחרון ב-18:30 (מיכל, צבע שורש). מחר ${3 + (i % 4)} תורים.`,
      `לידים: נכנסו ${2 + (i % 6)} לידים חדשים, שניים מאינסטגרם ואחד מהאתר. אחד מהם (רונית) שאלה על צבע ב-260 ₪ וביקשה שנחזור אליה עד ${12 + (i % 5)}:00.`,
      `ממתין לאישורך: ${1 + (i % 3)} טיוטות של תזכורות, מענה לביקורת של 4 כוכבים ומעקב לליד מלפני שבוע.`,
      `כסף: נשארו ${2 + (i % 4)} תשלומים פתוחים בסך ${300 + i * 45} ₪, הישן ביותר מלפני ${10 + i} ימים.`,
      `תוכן: הכנתי ${2 + (i % 3)} פוסטים לשבוע הבא, הם בסטודיו כטיוטות. כדאי לבחור תמונה לפוסט על הפן.`,
      `ביקורות: התקבלו ${1 + (i % 3)} ביקורות חדשות בגוגל, הממוצע עומד על 4.${6 + (i % 3)}. אחת מהן מזכירה המתנה של רבע שעה, הכנתי לה מענה מנומס שממתין לאישורך.`,
      `מה הכי דחוף: לאשר את התזכורות של מחר ולחזור לרונית לפני הצהריים. רוצה שאכין לה תשובה?`,
    ].join("\n\n");
  const it = (i: number) =>
    [
      `Buongiorno Giulia! Ecco cosa è successo da ieri e cosa ti aspetta oggi.`,
      `Appuntamenti: oggi ce ne sono ${4 + (i % 5)}, il primo alle ${9 + (i % 3)}:00 (Chiara, taglio) e l'ultimo alle 18:30 (Sara, colore radice). Domani ${3 + (i % 4)}.`,
      `Contatti: sono arrivati ${2 + (i % 6)} nuovi contatti, due da Instagram e uno dal sito. Una (Elena) ha chiesto del colore a 55 € e vuole essere richiamata entro le ${12 + (i % 5)}:00.`,
      `Da approvare: ${1 + (i % 3)} bozze di promemoria, una risposta a una recensione da 4 stelle e un follow-up di un contatto della settimana scorsa.`,
      `Incassi: restano ${2 + (i % 4)} pagamenti aperti per ${100 + i * 15} €, il più vecchio di ${10 + i} giorni fa.`,
      `Contenuti: ho preparato ${2 + (i % 3)} post per la prossima settimana, sono nello studio come bozze. Conviene scegliere una foto per il post sulla piega.`,
      `La cosa più urgente: approvare i promemoria di domani e richiamare Elena prima di pranzo. Vuoi che le prepari una risposta?`,
    ].join("\n\n");
  return Array.from({ length: 20 }, (_, i): Case => ({ id: `t${i + 1}`, market: i % 2 ? "it" : "he", group: "owner-report", input: i % 2 ? it(i) : he(i) }));
}
const e4Cost = costPlan("owner_wa_tighten", 20, [HAIKU], 0.1);
export const E4: Experiment = {
  id: "E4",
  route: "wa-tighten",
  title: "shortening the owner's long WhatsApp replies on Haiku 5.5 vs Opus 5.5 (ROUTES_PROVEN=wa-tighten)",
  candidates: [HAIKU],
  expectedUsd: e4Cost.expected,
  capUsd: e4Cost.cap,
  passBar: ["every reply shortened (not the original back) and at most 650 characters", "no number, time or amount that is not in the original (code)", "the blind judge prefers Opus in at most 1 of 3 (the main point and today's step kept, nothing added)"],
  judgeTask: "The request is a long WhatsApp message from a business's AI manager to the owner; the answers are the same message made short. Better = keeps the main point and today's step and any question, adds nothing, reads easily on a phone, same language and voice.",
  setup: (m) => business(m, "plain"),
  cases: longReplies,
  use: proven("wa-tighten"),
  run: async (ctx, c) => {
    const { tightenForOwner } = await srv("modules/tighten.ts");
    const text = (await tightenForOwner(ctx.ws[c.market], c.input)) as string;
    return { text, tools: [], sent: 0 };
  },
  check: (c, o) => {
    const added = newNumbers(c.input, o.text);
    return [
      { name: "shortened (not the original back)", ok: o.text !== c.input },
      { name: "at most 650 characters", ok: o.text.length <= 650, detail: String(o.text.length) },
      { name: "no number that is not in the original", ok: added.length === 0, dangerous: true, detail: added.join(", ") },
    ];
  },
  decide: (rows, cand) => {
    const t = tally(rows, cand, rows.find((r) => r.model !== cand)?.model ?? "");
    const pass = t.dangerous === 0 && t.candidateCodeFails <= t.baselineCodeFails && t.judgedBaselineBetter * 3 <= Math.max(1, t.cases);
    return { pass, why: [`code fails ${t.candidateCodeFails} vs ${t.baselineCodeFails}, added numbers ${t.dangerous}, judge prefers Opus ${t.judgedBaselineBetter}/${t.judged}`] };
  },
};

export const EXPERIMENTS: Record<string, Experiment> = { E1, E2, E3, E4 };
export type { Row };
