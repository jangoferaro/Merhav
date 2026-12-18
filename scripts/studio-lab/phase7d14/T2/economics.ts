/**
 * 7D.14 T2: where the 7D.13 forecast's $424.46 comes from, checked against the code and against the request
 * sizes measured locally (measure-requests.mts -> docs/agents-audit/7d14/T2/requests.json), and corrected
 * scenarios per plan and per market. No paid call, no network.
 *
 * Every number carries a tag:
 *   measured    read from a run or from the code (request characters measured locally with the product's own
 *               request assembly; plan prices and allowances in shared/plans.ts; list prices in prices.ts; the
 *               designer's cost from the 7D.3 paid ledgers; the 2.05 characters per token of the 7D.5 paid run)
 *   calculated  arithmetic on measured numbers and stated rules only
 *   estimated   needs at least one assumption (usage volumes, thinking length, cache timing, FX, service prices)
 */
import fs from "node:fs";
import path from "node:path";
import { ACTIONS, PROFILES, FX, SERVICE_USD, businessMonth, planRevenueUsd, unitUsd, type Profile } from "../../phase7d13/E/forecast";
import { usdOf, priceOf } from "../../phase7d12/routing/prices";
import { PLANS, PRICES as PLAN_PRICES } from "../../../../shared/plans";

export type Tag = "measured" | "calculated" | "estimated";
export type N = { v: number; tag: Tag; source: string };
const n = (v: number, tag: Tag, source: string): N => ({ v, tag, source });
export type Model = "opus" | "sonnet" | "haiku";
export type Market = "he" | "it";
export type PlanId = "starter" | "pro" | "business";
export const PLAN_IDS: PlanId[] = ["starter", "pro", "business"];
export const MARKETS: Market[] = ["he", "it"];

const REPO = path.resolve(import.meta.dirname, "../../../..");
export const REQUESTS_FILE = path.join(REPO, "docs/agents-audit/7d14/T2/requests.json");
type CallSize = { totalChars: number; messageChars: number };
type Turn = { user: string; calls: number; toolsCalled: string[]; inputCharsAllCalls: number; perCall: CallSize[] };
type FirstCall = { key: string; frontDesk?: boolean; toolCount: number; systemChars: number; toolChars: number; messageChars: number; totalChars: number; effort: string; model: string };
type MarketReq = { agents: number; frontDesk: string; firstCalls: FirstCall[]; conversation: Turn[]; with25Memories: FirstCall; ownerToCeo: FirstCall; routineCeo: FirstCall; phone: FirstCall };
export const loadRequests = (file = REQUESTS_FILE) => JSON.parse(fs.readFileSync(file, "utf8")) as Record<Market, MarketReq> & { measuredAt: string };

// ---------------------------------------------------------------------------------------------------------------
// 0. Constants with their sources
// ---------------------------------------------------------------------------------------------------------------
/** The only paid calibration of characters to tokens for this product's requests: 7D.5 run 01 first call. */
export const CHARS_PER_TOKEN = n(2.05, "measured", "docs/agents-audit/7d5/D/REPORT.md:23-28 and scripts/studio-lab/phase7d5d/simulate.mts:33-37: the designer's first call billed 19,952 tokens for 5,182 system + 32,107 tool characters + request/photo (paid run 7D.5-01)");
export const CHARS_PER_TOKEN_E = n(2.5, "estimated", "the 7D.13 forecast and llm.ts runToolLoop reservations (llm.ts:427) read 2.5 characters a token");
export const THINKING_PER_CALL = { customer: n(400, "estimated", "no paid measurement of a customer turn exists (7d12/STATUS.md:47 'cost per task measured only for the designer'); effort is medium (env.ts:14 CHAT_EFFORT default, llm.ts:449)"), phone: n(120, "estimated", "phone runs at effort low (agents.ts:800)"), team: n(900, "estimated", "owner requests at effort medium with 49 tools"), routine: n(700, "estimated", "routines at effort medium") };
export const VISIBLE_OUT = { reply: n(150, "estimated", "a short customer reply in he/it (the fake answers in requests.json are 25-75 characters; a real one is ~150-400 characters)"), toolCall: n(60, "estimated", "a tool_use block's input (check_availability / book_appointment) ~120-200 characters") };
/** Share of customer messages that arrive while the previous call's cache (5 minutes) is still warm. */
export const WARM_SHARE = n(0.5, "estimated", "no traffic data: half the customers answer within 5 minutes");
export const FX_NOTE = n(FX.ilsPerUsd, "estimated", "scripts/studio-lab/phase7d13/E/forecast.ts:93 FX = { ilsPerUsd: 3.6, usdPerEur: 1.08, ilVat: 0.18 }: E's assumption, not read from a rate source");
export const PAYMENT_FEE = n(0.03, "estimated", "card processing (Cardcom / Stripe) not in the code's prices; 3% of the price paid is an assumption");

// ---------------------------------------------------------------------------------------------------------------
// 1. The $424.46, line by line (E's own numbers, reproduced)
// ---------------------------------------------------------------------------------------------------------------
/** Model calls per unit as E's source text states them (forecast.ts ACTIONS[].source). */
export const E_CALLS_PER_UNIT: Record<string, number | null> = { customer_turn: 3, phone_call: 9, team_request: 4, routine_daily: 4, routine_weekly: null, morning_brief: 1, owner_wa_tighten: 1, studio_post: 1.3, designed_ad: null, blog: 1, review_reply: 1, broadcast: 1, meeting: 1, niqqud: 1 };
export const E_GROUP: Record<string, string> = { customer_turn: "front desk (customer replies)", phone_call: "phone receptionist", team_request: "team for the owner (CEO + delegations)", designed_ad: "designer + critic", routine_daily: "routines", routine_weekly: "routines", morning_brief: "content and small jobs", owner_wa_tighten: "content and small jobs", studio_post: "content and small jobs", blog: "content and small jobs", review_reply: "content and small jobs", broadcast: "content and small jobs", meeting: "content and small jobs", niqqud: "content and small jobs" };

export function decomposeE(profileId: Profile["id"] = "busy") {
  const p = PROFILES.find((x) => x.id === profileId)!;
  const opus = priceOf("opus");
  const lines = ACTIONS.map((a) => {
    const units = p.units[a.id] ?? 0;
    const unit = unitUsd(a, "opus");
    const tokIn = a.usd !== undefined ? null : units * a.in;
    const tokOut = a.usd !== undefined ? null : units * a.out;
    return {
      id: a.id,
      group: E_GROUP[a.id],
      units: n(units, "estimated", `forecast.ts PROFILES '${profileId}' (assumption by E): ${p.who}`),
      callsPerUnit: E_CALLS_PER_UNIT[a.id],
      callsPerMonth: E_CALLS_PER_UNIT[a.id] === null ? null : units * (E_CALLS_PER_UNIT[a.id] as number),
      inPerUnit: a.usd !== undefined ? null : n(a.in, a.basis === "measured" ? "measured" : "estimated", `forecast.ts ACTIONS '${a.id}' basis "${a.basis}": ${a.source}`),
      outPerUnit: a.usd !== undefined ? null : n(a.out, "estimated", `forecast.ts ACTIONS '${a.id}' (thinking counted as output)`),
      inputTokensMonth: tokIn,
      outputTokensMonth: tokOut,
      inputUsd: tokIn === null ? null : (tokIn * opus.inUsd) / 1e6,
      outputUsd: tokOut === null ? null : (tokOut * opus.outUsd) / 1e6,
      unitUsd: unit,
      usd: units * unit,
      unitTag: (a.usd !== undefined ? "measured" : a.basis === "assumed" ? "estimated" : "calculated") as Tag,
    };
  });
  const total = lines.reduce((s, l) => s + l.usd, 0);
  const byGroup: Record<string, number> = {};
  for (const l of lines) byGroup[l.group] = (byGroup[l.group] ?? 0) + l.usd;
  const inputTokens = lines.reduce((s, l) => s + (l.inputTokensMonth ?? 0), 0);
  const outputTokens = lines.reduce((s, l) => s + (l.outputTokensMonth ?? 0), 0);
  return {
    profile: profileId,
    plan: p.plan,
    model: "every line on Opus 5.5 at list price ($4 in / $20 out per million), no cache (E's 'today')",
    lines,
    total,
    byGroup,
    byModel: { opus: total, sonnet: 0, haiku: 0 },
    inputTokens,
    outputTokens,
    inputUsd: lines.reduce((s, l) => s + (l.inputUsd ?? 0), 0),
    outputUsd: lines.reduce((s, l) => s + (l.outputUsd ?? 0), 0),
    fixedUsd: lines.filter((l) => l.inputUsd === null).reduce((s, l) => s + l.usd, 0),
    cache: "none: E's 'today' prices every input token as fresh; the product sends cache_control on every agent call (llm.ts:450), so writes (1.25x) and reads (0.05x) both happen in reality",
    notModelled: ["tool definitions, history, memory as separate items (inside the lump 15K / 30K / 25K)", "retries and failed calls", "services (separate line, $36.40, unverified prices)", "compute, storage, WhatsApp/phone carrier fees, payment fees"],
    revenue: businessMonth(p, "today").revenueUsd,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Is "busy" inside the plan? The allowances the code enforces
// ---------------------------------------------------------------------------------------------------------------
/** Phone replies per 3-minute call (E's assumption); each reply is an agent turn counted as an AI reply (agents.ts:806, plans.ts:86-89). */
export const PHONE_REPLIES_PER_CALL = n(9, "estimated", "forecast.ts phone_call: ~9 replies a 3-minute call");
export function allowanceCheck(p: Profile) {
  const L = PLANS[p.plan];
  const u = p.units;
  // aiReplies counts every agent turn on a customer channel, the phone included (each spoken reply is a turn).
  const aiReplies = (u.customer_turn ?? 0) + (u.phone_call ?? 0) * PHONE_REPLIES_PER_CALL.v;
  // teamTasks counts the owner's requests and the routines (TEAM_TASK_KINDS, shared/plans.ts:46; scheduler.ts:26 runs a routine as a depth-0 turn, agents.ts:606 refuses it past the allowance).
  const teamTasks = (u.team_request ?? 0) + (u.routine_daily ?? 0) + (u.routine_weekly ?? 0);
  const media = (u.designed_ad ?? 0) + p.services.aiImages;
  const row = (used: number, allowed: number) => ({ used: Math.round(used * 10) / 10, allowed, share: used / allowed, blockedByProduct: Math.max(0, Math.round((used - allowed) * 10) / 10) });
  return { profile: p.id, plan: p.plan, aiReplies: row(aiReplies, L.aiReplies), teamTasks: row(teamTasks, L.teamTasks), media: row(media, L.media), phoneMinutes: row(p.services.phoneMinutes, L.phoneMinutes || 0.0001) };
}

// ---------------------------------------------------------------------------------------------------------------
// 3. A customer turn rebuilt from the measured requests
// ---------------------------------------------------------------------------------------------------------------
export type CacheMode = "none" | "auto";
export type TurnOpts = { cpt?: number; thinking?: number; warmShare?: number; cache?: CacheMode };
/**
 * Replays the measured 6-message booking conversation: each call's prompt = its measured characters / cpt + the
 * thinking of every earlier call (thinking blocks stay in the history the product re-sends; agents.ts appends the
 * whole assistant content). Output per call = thinking + a reply or a tool call.
 * Cache "auto" is what the product does (top-level cache_control on every call, llm.ts:450): a call whose previous
 * call is warm reads the previous prompt and writes the rest; a cold call writes its whole prompt at 1.25x.
 * Inside a turn the previous call is always warm; between turns, with probability warmShare.
 */
export function conversationCost(turns: Turn[], model: Model, o: TurnOpts = {}) {
  const cpt = o.cpt ?? CHARS_PER_TOKEN.v;
  const think = o.thinking ?? THINKING_PER_CALL.customer.v;
  const warm = o.warmShare ?? WARM_SHARE.v;
  const cache = o.cache ?? "auto";
  let carried = 0;
  let prevPrompt = 0;
  let usd = 0;
  let input = 0;
  let output = 0;
  let calls = 0;
  let readTok = 0;
  let writeTok = 0;
  let freshTok = 0;
  const perTurn: { calls: number; promptTokens: number; outputTokens: number; usd: number }[] = [];
  turns.forEach((t, ti) => {
    let tu = 0;
    let tin = 0;
    let tout = 0;
    t.perCall.forEach((c, ci) => {
      const prompt = Math.round(c.totalChars / cpt) + carried;
      const last = ci === t.perCall.length - 1;
      const out = think + (last ? VISIBLE_OUT.reply.v : VISIBLE_OUT.toolCall.v);
      let cost: number;
      if (cache === "none") {
        cost = usdOf(model, { input_tokens: prompt, output_tokens: out });
        freshTok += prompt;
      } else {
        const isWarm = ci > 0 ? 1 : ti === 0 ? 0 : warm;
        const hot = usdOf(model, { cache_read_input_tokens: prevPrompt, cache_creation_input_tokens: Math.max(0, prompt - prevPrompt), output_tokens: out });
        const cold = usdOf(model, { cache_creation_input_tokens: prompt, output_tokens: out });
        cost = isWarm * hot + (1 - isWarm) * cold;
        readTok += isWarm * prevPrompt;
        writeTok += isWarm * Math.max(0, prompt - prevPrompt) + (1 - isWarm) * prompt;
      }
      usd += cost;
      tu += cost;
      tin += prompt;
      tout += out;
      input += prompt;
      output += out;
      calls++;
      carried += think;
      prevPrompt = prompt;
    });
    perTurn.push({ calls: t.perCall.length, promptTokens: tin, outputTokens: tout, usd: tu });
  });
  return { turns: turns.length, calls, callsPerTurn: calls / turns.length, inputPerTurn: input / turns.length, outputPerTurn: output / turns.length, usdPerTurn: usd / turns.length, cacheReadPerTurn: readTok / turns.length, cacheWritePerTurn: writeTok / turns.length, uncachedPerTurn: freshTok / turns.length, perTurn };
}

/** First-call composition of the front desk (system / tool definitions / message), measured characters. */
export function frontDeskComposition(r: MarketReq) {
  const fd = r.firstCalls.find((f) => f.frontDesk)!;
  return {
    agent: fd.key,
    tools: fd.toolCount,
    systemChars: n(fd.systemChars, "measured", "requests.json firstCalls (front desk, widget, empty history)"),
    toolChars: n(fd.toolChars, "measured", "requests.json: JSON of the 10 tool definitions sent"),
    messageChars: n(fd.messageChars, "measured", "requests.json"),
    tokens: n(Math.round(fd.totalChars / CHARS_PER_TOKEN.v), "calculated", "characters / 2.05 (7D.5 paid calibration)"),
    memories25AddChars: n(r.with25Memories.systemChars - fd.systemChars, "measured", "same front desk with 25 saved owner preferences (memoriesPrompt keeps at most 25)"),
    phoneSystemChars: n(r.phone.systemChars, "measured", "front desk on the phone channel (phone notes added)"),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Per-unit cost, rebuilt (Opus today, Sonnet / Haiku if a route is proven)
// ---------------------------------------------------------------------------------------------------------------
export type UnitRow = { id: string; what: string; usd: Record<Model, number>; tag: Tag; how: string };
export function rebuiltUnits(req: Record<Market, MarketReq>): UnitRow[] {
  const turns = [...req.he.conversation, ...req.it.conversation];
  const cust = (m: Model) => (conversationCost(req.he.conversation, m).usdPerTurn + conversationCost(req.it.conversation, m).usdPerTurn) / 2;
  // Phone: 9 replies; each reply ~1.2 calls; prompt = measured phone first call + the call so far (~90 tokens an exchange) + thinking carried.
  const phonePrompt0 = (req.he.phone.totalChars + req.it.phone.totalChars) / 2 / CHARS_PER_TOKEN.v;
  const phone = (m: Model) => {
    let usd = 0;
    let prev = 0;
    for (let i = 0; i < PHONE_REPLIES_PER_CALL.v; i++) {
      const prompt = phonePrompt0 + i * (90 + THINKING_PER_CALL.phone.v);
      const out = THINKING_PER_CALL.phone.v + 60;
      const one = i === 0 ? usdOf(m, { cache_creation_input_tokens: prompt, output_tokens: out }) : usdOf(m, { cache_read_input_tokens: prev, cache_creation_input_tokens: prompt - prev, output_tokens: out });
      // 1 in 5 replies needs a tool first (one more call on the same prefix + ~300 tokens of tool result).
      const tool = usdOf(m, { cache_read_input_tokens: prompt, cache_creation_input_tokens: 300, output_tokens: out });
      usd += one + 0.2 * tool;
      prev = prompt;
    }
    return usd;
  };
  // Owner request: measured CEO first call (49 tools); 3 calls of the CEO + one delegation of 2 specialist calls.
  const ceo0 = (req.he.ownerToCeo.totalChars + req.it.ownerToCeo.totalChars) / 2 / CHARS_PER_TOKEN.v;
  const spec0 = (req.he.firstCalls.filter((f) => !f.frontDesk).reduce((s, f) => s + f.totalChars, 0) / (req.he.firstCalls.length - 1) + req.it.firstCalls.filter((f) => !f.frontDesk).reduce((s, f) => s + f.totalChars, 0) / (req.it.firstCalls.length - 1)) / 2 / CHARS_PER_TOKEN.v;
  const chain = (m: Model, p0: number, calls: number, grow: number, think: number, cold = true) => {
    let usd = 0;
    let prev = 0;
    for (let i = 0; i < calls; i++) {
      const prompt = p0 + i * (grow + think);
      const out = think + 150;
      usd += i === 0 && cold ? usdOf(m, { cache_creation_input_tokens: prompt, output_tokens: out }) : usdOf(m, { cache_read_input_tokens: prev, cache_creation_input_tokens: prompt - prev, output_tokens: out });
      prev = prompt;
    }
    return usd;
  };
  const team = (m: Model) => chain(m, ceo0, 3, 1500, THINKING_PER_CALL.team.v) + chain(m, spec0, 2, 1500, THINKING_PER_CALL.routine.v);
  const r0 = (req.he.routineCeo.totalChars + req.it.routineCeo.totalChars) / 2 / CHARS_PER_TOKEN.v;
  const daily = (m: Model) => chain(m, r0, 3, 1500, THINKING_PER_CALL.routine.v);
  const weekly = (m: Model) => chain(m, r0, 4, 2000, THINKING_PER_CALL.routine.v) + 3 * chain(m, spec0, 2, 1500, THINKING_PER_CALL.routine.v);
  const E = (id: string): UnitRow => {
    const a = ACTIONS.find((x) => x.id === id)!;
    return { id, what: a.what, usd: { opus: unitUsd(a, "opus"), sonnet: unitUsd(a, "sonnet"), haiku: unitUsd(a, "haiku") }, tag: a.usd !== undefined ? "measured" : "estimated", how: a.usd !== undefined ? "unchanged: 7D.3 measured ledgers (unitEconomics.ts perPiece)" : `unchanged from E (${a.basis}): ${a.in} in / ${a.out} out, no cache` };
  };
  const all = (f: (m: Model) => number) => ({ opus: f("opus"), sonnet: f("sonnet"), haiku: f("haiku") });
  return [
    { id: "customer_turn", what: "customer reply (one AI reply)", usd: all(cust), tag: "estimated", how: `measured request sizes of a 6-message booking conversation (${turns.length} turns, ${turns.reduce((s, t) => s + t.calls, 0)} calls, he+it) / 2.05 chars a token, + estimated thinking ${THINKING_PER_CALL.customer.v}/call carried in the history, product cache (auto), ${WARM_SHARE.v * 100}% of messages within 5 minutes` },
    { id: "phone_call", what: "phone call (9 replies)", usd: all(phone), tag: "estimated", how: `measured phone first call ${Math.round(phonePrompt0)} tokens (effort low) + call history; 1.2 calls a reply; cache warm inside the call` },
    { id: "team_request", what: "owner request to the team", usd: all(team), tag: "estimated", how: `measured CEO first call ${Math.round(ceo0)} tokens (49 tool definitions); 3 CEO calls + 1 delegation (2 calls of a ${Math.round(spec0)}-token specialist)` },
    { id: "routine_daily", what: "daily routine run", usd: all(daily), tag: "estimated", how: `measured routine first call ${Math.round(r0)} tokens; 3 calls, tool results ~1.5K each` },
    { id: "routine_weekly", what: "weekly routine run", usd: all(weekly), tag: "estimated", how: "4 CEO calls + 3 delegations of 2 calls (the CEO brief asks each department head; the content plan writes drafts)" },
    ...["morning_brief", "owner_wa_tighten", "studio_post", "designed_ad", "blog", "review_reply", "broadcast", "meeting"].map(E),
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// 5. Scenarios per plan and market
// ---------------------------------------------------------------------------------------------------------------
export type ScenarioId = "light" | "typical" | "busy_realistic" | "full_allowance";
/** Share of each plan's allowances used (estimated: there is no real usage month yet). */
export const SHARE: Record<ScenarioId, N> = {
  light: n(0.2, "estimated", "a business that mostly uses the site and a few chats"),
  typical: n(0.45, "estimated", "planning guess until the metering report (costReport.ts) has a real month"),
  busy_realistic: n(0.75, "estimated", "a busy business that stays inside its plan"),
  full_allowance: n(1, "calculated", "every allowance used in full at once (aiReplies, teamTasks, phoneMinutes, media): the most the plan permits"),
};
/** What "full" means per plan, from the enforced allowances (shared/plans.ts:34-41); the split inside is estimated. */
export function fullUnits(plan: PlanId) {
  const L = PLANS[plan];
  const phoneCalls = Math.floor(L.phoneMinutes / 3);
  const phoneReplies = phoneCalls * PHONE_REPLIES_PER_CALL.v;
  const routines = Math.min(L.teamTasks * 0.4, 60 + 17);
  const owner = L.teamTasks - routines;
  const content: Record<PlanId, { post: number; ad: number; blog: number; review: number; broadcast: number; meeting: number }> = {
    starter: { post: 12, ad: 6, blog: 2, review: 4, broadcast: 1, meeting: 0 },
    pro: { post: 20, ad: 15, blog: 4, review: 10, broadcast: 4, meeting: 4 },
    business: { post: 40, ad: 40, blog: 8, review: 30, broadcast: 8, meeting: 15 },
  };
  const c = content[plan];
  return {
    customer_turn: L.aiReplies - phoneReplies,
    phone_call: phoneCalls,
    team_request: owner,
    routine_daily: routines * 0.8,
    routine_weekly: routines * 0.2,
    morning_brief: 30,
    owner_wa_tighten: owner * 0.3,
    studio_post: c.post,
    designed_ad: c.ad,
    blog: c.blog,
    review_reply: c.review,
    broadcast: c.broadcast,
    meeting: c.meeting,
  } as Record<string, number>;
}
export function scenarioUnits(plan: PlanId, s: ScenarioId) {
  const f = fullUnits(plan);
  const k = SHARE[s].v;
  return Object.fromEntries(Object.entries(f).map(([id, v]) => [id, id === "morning_brief" ? v : v * k]));
}
/** Services at E's unverified prices, scaled the same way. */
export function servicesUsd(plan: PlanId, s: ScenarioId) {
  const k = SHARE[s].v;
  const L = PLANS[plan];
  const full = { aiImages: plan === "starter" ? 4 : plan === "pro" ? 10 : 20, voiceMinutes: plan === "starter" ? 15 : plan === "pro" ? 50 : 150, transcribeMinutes: plan === "starter" ? 30 : plan === "pro" ? 150 : 400, phoneMinutes: L.phoneMinutes };
  return k * (full.aiImages * SERVICE_USD.aiImage + full.voiceMinutes * SERVICE_USD.voicePerMinute + full.transcribeMinutes * SERVICE_USD.transcribePerMinute + full.phoneMinutes * SERVICE_USD.phonePerMinute);
}

export function revenue(plan: PlanId, market: Market) {
  const local = Number(PLAN_PRICES[market][plan].replace(/[^\d.]/g, ""));
  const net = market === "he" ? local / (1 + FX.ilVat) : local; // Israel shown with VAT; Italy before IVA (shared/plans.ts:52)
  const usd = market === "he" ? net / FX.ilsPerUsd : net * FX.usdPerEur;
  return { shown: PLAN_PRICES[market][plan], localNet: net, currency: market === "he" ? "ILS" : "EUR", usd, usdPerLocal: market === "he" ? 1 / FX.ilsPerUsd : FX.usdPerEur };
}

export type Routing = "opus_today" | "sonnet_proven" | "haiku_customer";
const routeModel = (id: string, r: Routing): Model => {
  if (r === "opus_today") return "opus";
  const sonnetOk = ["customer_turn", "phone_call", "routine_daily", "routine_weekly", "blog", "review_reply", "broadcast", "meeting"];
  const haikuOk = ["morning_brief", "owner_wa_tighten"];
  if (r === "haiku_customer" && (id === "customer_turn" || id === "phone_call")) return "haiku";
  if (haikuOk.includes(id)) return "haiku";
  if (sonnetOk.includes(id) || id === "designed_ad") return "sonnet"; // designed_ad's "sonnet" = E's after_eval piece
  return "opus";
};

export function scenarioMonth(units: Record<string, number>, rows: UnitRow[], r: Routing) {
  const lines = rows.map((u) => {
    const m = routeModel(u.id, r);
    const k = units[u.id] ?? 0;
    return { id: u.id, units: k, model: m, unitUsd: u.usd[m], usd: k * u.usd[m] };
  });
  return { lines, modelUsd: lines.reduce((s, l) => s + l.usd, 0) };
}

export const TARGET_MARGINS = [0.6, 0.7, 0.75, 0.8];
export function scenarios(req: Record<Market, MarketReq>) {
  const rows = rebuiltUnits(req);
  const out: Record<string, unknown>[] = [];
  for (const plan of PLAN_IDS)
    for (const market of MARKETS) {
      const rev = revenue(plan, market);
      const fee = PAYMENT_FEE.v * (market === "he" ? rev.usd * (1 + FX.ilVat) : rev.usd);
      for (const s of Object.keys(SHARE) as ScenarioId[]) {
        const units = scenarioUnits(plan, s);
        const sv = servicesUsd(plan, s);
        const byRouting = Object.fromEntries(
          (["opus_today", "sonnet_proven", "haiku_customer"] as Routing[]).map((r) => {
            const m = scenarioMonth(units, rows, r);
            const cost = m.modelUsd + sv + fee;
            return [r, { modelUsd: m.modelUsd, servicesUsd: sv, paymentFeeUsd: fee, totalUsd: cost, grossMargin: 1 - cost / rev.usd, modelUsdLocal: m.modelUsd / rev.usdPerLocal }];
          })
        );
        out.push({ plan, market, scenario: s, share: SHARE[s].v, aiReplies: units.customer_turn + units.phone_call * PHONE_REPLIES_PER_CALL.v, teamTasks: units.team_request + units.routine_daily + units.routine_weekly, revenueUsd: rev.usd, revenueLocalNet: rev.localNet, currency: rev.currency, byRouting });
      }
    }
  return out;
}

/** The most a business may cost (model + services + fees) for a target gross margin, per plan and market. */
export function marginCeilings() {
  return PLAN_IDS.flatMap((plan) =>
    MARKETS.map((market) => {
      const rev = revenue(plan, market);
      return { plan, market, revenueUsd: rev.usd, revenueLocalNet: rev.localNet, currency: rev.currency, maxCostUsd: Object.fromEntries(TARGET_MARGINS.map((t) => [`${t * 100}%`, rev.usd * (1 - t)])), maxPerAiReplyUsd: Object.fromEntries(TARGET_MARGINS.map((t) => [`${t * 100}%`, (rev.usd * (1 - t)) / PLANS[plan].aiReplies])) };
    })
  );
}

// ---------------------------------------------------------------------------------------------------------------
// 6. Experiments (Part B): cost arithmetic and what a sample size can show
// ---------------------------------------------------------------------------------------------------------------
/** E1's cap, exactly as defs.ts derives it: perCase = Opus turn + Haiku turn + judge pair; cap = ceil((1.5 x expected + 0.40) x 10) / 10. */
export function e1CapDerivation(customerTurnOpus = unitUsd(ACTIONS.find((a) => a.id === "customer_turn")!, "opus"), customerTurnCand = unitUsd(ACTIONS.find((a) => a.id === "customer_turn")!, "haiku"), cases = 25) {
  const judgePair = 2 * usdOf("opus", { input_tokens: 3000, output_tokens: 800 });
  const perCase = customerTurnOpus + customerTurnCand + judgePair;
  const expected = Math.round(cases * perCase * 1e4) / 1e4;
  const cap = Math.ceil((expected * 1.5 + 0.4) * 10) / 10;
  return { cases, customerTurnOpus, customerTurnCand, judgePair, perCase, expected, cap };
}
/** Exact one-sided 95% upper bound on a failure rate after k failures in n trials (Clopper-Pearson). */
export function upper95(k: number, nTrials: number) {
  if (k >= nTrials) return 1;
  const cdf = (p: number) => {
    let s = 0;
    let c = 1;
    for (let i = 0; i <= k; i++) {
      if (i > 0) c = (c * (nTrials - i + 1)) / i;
      s += c * p ** i * (1 - p) ** (nTrials - i);
    }
    return s;
  };
  let lo = 0;
  let hi = 1;
  for (let it = 0; it < 60; it++) {
    const mid = (lo + hi) / 2;
    if (cdf(mid) > 0.05) lo = mid;
    else hi = mid;
  }
  return hi;
}
/** How many cases a budget buys for a given cost per case, with E's cap rule (1.5x expected + largest call). */
export function casesForBudget(budget: number, perCase: number, largestCall = 0.4) {
  return Math.max(0, Math.floor((budget - largestCall) / (1.5 * perCase)));
}

// ---------------------------------------------------------------------------------------------------------------
// 7. The bridge from $424.46 to a corrected figure for the same "busy" business
// ---------------------------------------------------------------------------------------------------------------
/** E's units cut to what the product lets through (aiReplies, teamTasks): the product refuses the rest (agents.ts:606-618). */
export function cappedUnits(p: Profile) {
  const L = PLANS[p.plan];
  const u = { ...p.units };
  const ai = (u.customer_turn ?? 0) + (u.phone_call ?? 0) * PHONE_REPLIES_PER_CALL.v;
  if (ai > L.aiReplies) u.customer_turn = Math.max(0, L.aiReplies - (u.phone_call ?? 0) * PHONE_REPLIES_PER_CALL.v);
  const team = (u.team_request ?? 0) + (u.routine_daily ?? 0) + (u.routine_weekly ?? 0);
  if (team > L.teamTasks) {
    const k = L.teamTasks / team;
    for (const id of ["team_request", "routine_daily", "routine_weekly"]) u[id] = (u[id] ?? 0) * k;
    u.owner_wa_tighten = (u.owner_wa_tighten ?? 0) * k;
  }
  return u;
}
export function bridge(req: Record<Market, MarketReq>, profileId: Profile["id"] = "busy") {
  const p = PROFILES.find((x) => x.id === profileId)!;
  const eUnit = (id: string) => unitUsd(ACTIONS.find((a) => a.id === id)!, "opus");
  const sumE = (units: Record<string, number>) => ACTIONS.reduce((s, a) => s + (units[a.id] ?? 0) * eUnit(a.id), 0);
  const rows = rebuiltUnits(req);
  const sumR = (units: Record<string, number>) => rows.reduce((s, r) => s + (units[r.id] ?? 0) * r.usd.opus, 0);
  const capped = cappedUnits(p);
  const steps = [
    { step: "E's forecast: E's volumes, E's unit sizes, Opus, no cache", usd: sumE(p.units), tag: "estimated" as Tag },
    { step: "the same, cut to the plan's allowances the product enforces (aiReplies 4,000 incl. phone replies; teamTasks 200 incl. routines)", usd: sumE(capped), tag: "calculated" as Tag },
    { step: "unit sizes rebuilt from the measured requests, with the product's own prompt cache (Opus, today's routing)", usd: sumR(capped), tag: "estimated" as Tag },
  ];
  return { profile: profileId, plan: p.plan, revenueUsdAvg: planRevenueUsd(p.plan).avg, cappedUnits: capped, steps };
}

/** Sensitivity of one customer turn (Opus, product cache) to the three estimated inputs. */
export function customerSensitivity(req: Record<Market, MarketReq>) {
  const both = (o: TurnOpts, m: Model = "opus") => (conversationCost(req.he.conversation, m, o).usdPerTurn + conversationCost(req.it.conversation, m, o).usdPerTurn) / 2;
  return {
    base: both({}),
    cpt: Object.fromEntries([2.05, 2.5, 3.2].map((c) => [c, both({ cpt: c })])),
    thinking: Object.fromEntries([150, 400, 1000].map((t) => [t, both({ thinking: t })])),
    warmShare: Object.fromEntries([0, 0.5, 1].map((w) => [w, both({ warmShare: w })])),
    worst: both({ cpt: 2.05, thinking: 1000, warmShare: 0 }),
    best: both({ cpt: 3.2, thinking: 150, warmShare: 1 }),
    noCache: both({ cache: "none" }),
  };
}

/** Where a month goes, by agent group and by model, for one scenario. */
export function breakdownByGroup(units: Record<string, number>, rows: UnitRow[], r: Routing) {
  const m = scenarioMonth(units, rows, r);
  const byGroup: Record<string, number> = {};
  const byModel: Record<string, number> = {};
  for (const l of m.lines) {
    const g = E_GROUP[l.id] ?? l.id;
    byGroup[g] = (byGroup[g] ?? 0) + l.usd;
    byModel[l.model] = (byModel[l.model] ?? 0) + l.usd;
  }
  return { total: m.modelUsd, byGroup, byModel, lines: m.lines };
}

// ---------------------------------------------------------------------------------------------------------------
// 8. The graded paid-experiment plan (prepared, not run): expected cost and cap from the rebuilt unit costs
// ---------------------------------------------------------------------------------------------------------------
/** E's cap rule (defs.ts costPlan): 1.5 x expected + the largest single call's worst case, rounded up to 10 cents. */
export const capOf = (expected: number, largestCall: number) => Math.ceil((expected * 1.5 + largestCall) * 10) / 10;
/** One rubric judgement (Opus, ~4K in / 1K out) and one blind pair (both orders, E's size). */
export const JUDGE_ONE = usdOf("opus", { input_tokens: 4000, output_tokens: 1000 });
export const JUDGE_PAIR = 2 * usdOf("opus", { input_tokens: 3000, output_tokens: 800 });
export function experimentPlan(req: Record<Market, MarketReq>) {
  const u = Object.fromEntries(rebuiltUnits(req).map((r) => [r.id, r.usd]));
  const turnsPerConv = req.he.conversation.length;
  const convo = (m: Model) => turnsPerConv * u.customer_turn[m];
  const a = {
    id: "A",
    title: "minimal routing validation and token calibration",
    parts: [
      { what: "the measured 6-message booking conversation, he + it, on Opus 5.5", calls: 2 * 11, usd: 2 * convo("opus") },
      { what: "the same on Sonnet 5.5 (the route's named candidate)", calls: 2 * 11, usd: 2 * convo("sonnet") },
      { what: "the same on Haiku 5.5 (E1's candidate)", calls: 2 * 11, usd: 2 * convo("haiku") },
    ],
    largestCall: 0.1,
  };
  const b = {
    id: "B",
    title: "professional acceptance test of the core agents (current product, Opus), rubric-judged",
    parts: [
      { what: "front desk: 6 scenario types (missing info, hesitant, angry, changes the decision, another agent's mistake, needs another department) x he/it, 3 turns each", calls: 12 * 3 * 1.83, usd: 12 * 3 * u.customer_turn.opus },
      { what: "CEO for the owner: 4 requests x he/it (one cross-department, one with feedback from last week, one approval, one missing data)", calls: 8 * 5, usd: 8 * u.team_request.opus },
      { what: "routines: lead follow-up + weekly CEO brief, he/it", calls: 2 * (3 + 10), usd: 2 * (u.routine_daily.opus + u.routine_weekly.opus) },
      { what: "phone receptionist, text-simulated: 3 calls x he/it, ~4 replies each", calls: 6 * 4 * 1.2, usd: (6 * 4 * u.phone_call.opus) / PHONE_REPLIES_PER_CALL.v },
      { what: "rubric judge (Opus), one judgement a case", calls: 12 + 8 + 4 + 6, usd: 30 * JUDGE_ONE },
    ],
    largestCall: 0.3,
  };
  const c = {
    id: "C",
    title: "the five frozen studio businesses (accept5-real.mts, unchanged)",
    parts: [{ what: "5 businesses x one delivered piece (designer + critic, 7D.3 measured, 7D.4 savings in)", calls: 5 * 9, usd: 5 * u.designed_ad.opus }, { what: "AI pictures if a business's spend request is approved (unverified $0.20 each; at most 1 business asks)", calls: 1, usd: 0.2 }],
    largestCall: 0.5,
    fixedCap: 7.5,
  };
  const d = {
    id: "D",
    title: "a full business day with the real model, he + it",
    parts: [
      { what: "owner sets up and runs the day with the CEO: 3 requests a market", calls: 2 * 3 * 5, usd: 2 * 3 * u.team_request.opus },
      { what: "5 customer WhatsApp conversations of 6 messages a market (bookings, questions, a cancellation)", calls: 2 * 5 * 11, usd: 2 * 5 * convo("opus") },
      { what: "2 phone calls a market", calls: 2 * 2 * 11, usd: 2 * 2 * u.phone_call.opus },
      { what: "1 daily + 1 weekly routine a market", calls: 2 * 13, usd: 2 * (u.routine_daily.opus + u.routine_weekly.opus) },
      { what: "1 designed ad + the morning brief a market", calls: 2 * 10, usd: 2 * (u.designed_ad.opus + u.morning_brief.opus) },
    ],
    largestCall: 0.7,
  };
  return [a, b, c, d].map((e) => {
    const expected = e.parts.reduce((s, p) => s + p.usd, 0);
    const calls = Math.round(e.parts.reduce((s, p) => s + p.calls, 0));
    return { ...e, calls, expected, cap: "fixedCap" in e ? (e as { fixedCap: number }).fixedCap : capOf(expected, e.largestCall) };
  });
}
