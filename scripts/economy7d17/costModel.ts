/**
 * 7D.17 N9: unit costs and the "busy business" month, rebuilt on the 7D.16 pilot's MEASURED calls.
 * No network, no money. Every number carries a tag:
 *   measured    read from a paid run's usage (7D.16 pilot sealed.json, 7D.3 designer ledgers) or from the code
 *   calculated  arithmetic on measured numbers only
 *   estimated   at least one assumption (named in `source`)
 * Prices: server/llm.ts MODEL_PRICES through its exported costOf() (Opus 5.5: $4 in, $20 out, $0.20 cache read,
 * $5 cache write per million). Plan prices and allowances: shared/plans.ts. Nothing here changes either.
 *
 * Owner decision 7D.17 (payments): we never process end-customer payments; a business connects its own provider and
 * the money goes to it. Nothing in this model (nor in 7D.13 E / 7D.14 T2 / T3) counts processing revenue or
 * processing fees on end-customer money. The only card fee here is the fee on OUR subscription (the owner's plan),
 * which the decision leaves unchanged.
 */
import { costOf } from "../../server/llm";
import { PLANS } from "../../shared/plans";
import * as T2 from "../studio-lab/phase7d14/T2/economics";
import { PROFILES } from "../studio-lab/phase7d13/E/forecast";
import { perRole, mean, sum } from "./pilot";

export type Tag = "measured" | "calculated" | "estimated";
export type N = { v: number; tag: Tag; source: string };
const n = (v: number, tag: Tag, source: string): N => ({ v, tag, source });

export type ModelId = "claude-opus-5-5" | "claude-sonnet-5-5" | "claude-haiku-5-5";
export const OPUS: ModelId = "claude-opus-5-5";
const usd = (model: ModelId, u: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number }) =>
  costOf({ model, input: u.input ?? 0, output: u.output ?? 0, cacheRead: u.cacheRead ?? 0, cacheWrite: u.cacheWrite ?? 0, searches: 0 });

// ---------------------------------------------------------------------------------------------------------------
// 1. Anchors from the pilot (arm A = the product as shipped, guidance off)
// ---------------------------------------------------------------------------------------------------------------
export function anchors() {
  const rows = perRole();
  const A = (role: string) => rows.find((r) => r.arm === "A" && r.role === role)!;
  const fd = A("frontdesk");
  const ceo = A("ceo");
  const col = A("collections");
  const cmo = A("cmo");
  const loopWrites = rows.filter((r) => r.arm === "A" && r.role !== "cmo" && r.loopCalls > 0);
  return {
    deskPrefixTokens: n(fd.firstCallPromptTokensMean, "measured", "7D.16 pilot, front desk he, arm A: first call of 4 single-message conversations, cache write + input (5,270-5,402 tokens, 12 tools)"),
    deskFirstOutput: n(fd.firstCallOutputMean, "measured", "same 4 first calls: output tokens incl. thinking (186-394)"),
    deskFirstCallUsd: n(fd.firstCallUsdMean, "measured", "same 4 first calls, cold cache ($0.030-0.034)"),
    deskReplyUsdSingleTurn: n(fd.usdPerReply, "measured", "front desk he, arm A: $0.1353 / 4 replies (5 calls, 1 of them a tool loop call), cold cache, first message"),
    deskLoopOutput: n(fd.loopCallOutputMean, "measured", "front desk he, arm A: the one tool-loop call (handoff), n = 1"),
    loopWrite: n(sum(loopWrites.map((r) => r.loopCallWriteMean * r.loopCalls)) / sum(loopWrites.map((r) => r.loopCalls)), "measured", "pilot arm A, front desk + ceo + collections tool-loop calls (n = 6): new tokens written per loop call (tool call + tool result)"),
    ceoRequestUsd: n(ceo.usdPerReply, "measured", "ceo he, arm A: one owner request, 3 calls, 49 tools (15.4K-token prefix), no delegation, cold"),
    ceoPrefixTokens: n(ceo.firstCallPromptTokensMean, "measured", "ceo he, arm A: first call prompt"),
    collectionsRoutineUsd: n(col.usdPerReply, "measured", "collections he, arm A: one routine run, 4 calls, cold (and blocked from drafting by the taint guard: a completed run may cost more)"),
    delegationUsd: n(cmo.delegateUsd, "measured", "cmo he, arm A: the social agent's 2 calls inside one delegate_task (arm B: $0.1044)"),
    cmoWithDelegationUsd: n(cmo.usdPerReply, "measured", "cmo he, arm A: initiative with one delegation, 6 calls"),
    designedAdUsd: n(0.687, "measured", "server/modules/economy/unitEconomics.ts perPiece('now'): 7D.3 measured designer + critic ledgers with 7D.4 patches, x1.25 assumed redo (the redo is an assumption)"),
    replyLatencyMs: n(fd.wallMsPerReply, "measured", "front desk he, arm A: wall time per single-message reply, mean (2.6-6.2 s)"),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// 2. A customer conversation, turn by turn, cold or warm
// ---------------------------------------------------------------------------------------------------------------
export type ConvOpts = {
  model?: ModelId;
  market?: "he" | "it";
  turns?: number;
  /** share of customer messages that arrive within the 5-minute cache life of the previous call */
  warmShare?: number;
  /** extra tool-loop calls per reply */
  loopPerReply?: number;
  /** tokens added to the history per finished turn */
  growth?: number;
  /** multiply the measured output tokens (thinking + text) */
  outputFactor?: number;
  /** CACHE_SPLIT=1 and the business's stable prefix warm from other conversations (busy hours): share of the first-call prefix read, not written */
  splitStableShare?: number;
};
export const CONV_DEFAULTS = {
  turns: n(6, "estimated", "the 7D.14 T2 scripted booking conversation (price, availability, booking, parking, add-on, lookup): 6 customer messages"),
  warmShare: n(0.5, "estimated", "no traffic data: half the customer messages arrive within 5 minutes of the previous reply (7D.14 T2's assumption kept)"),
  loopPerReply: n(0.83, "estimated", "7D.14 T2 SIM booking conversation: 11 calls for 6 replies with the real tools and a fake model (the pilot's single-message replies measured 0.25)"),
  growth: n(400, "estimated", "7D.14 T2 SIM: the history grew from 55 to 3,963 characters over 6 messages, / 2.05 characters a token ~ 390 tokens a turn; whether earlier thinking is re-sent is not measured"),
  itPrefixFactor: n(6260 / 5347, "calculated", "7D.14 T2 requests.json: the Italian front desk's first call is 6,260 tokens against 5,347 in Hebrew (system prompt 8,159 vs 6,302 characters)"),
};

/** Dollars of reply k (1-based) of a conversation, with its tool-loop calls. */
export function replyUsd(k: number, warm: boolean, o: ConvOpts = {}) {
  const a = anchors();
  const model = o.model ?? OPUS;
  const P = a.deskPrefixTokens.v * (o.market === "it" ? CONV_DEFAULTS.itPrefixFactor.v : 1);
  const G = o.growth ?? CONV_DEFAULTS.growth.v;
  const out = a.deskFirstOutput.v * (o.outputFactor ?? 1);
  const loopOut = a.deskLoopOutput.v * (o.outputFactor ?? 1);
  const loops = o.loopPerReply ?? CONV_DEFAULTS.loopPerReply.v;
  const W = a.loopWrite.v;
  const prompt = P + G * (k - 1);
  let first: number;
  if (warm && k > 1) first = usd(model, { cacheRead: prompt - G, cacheWrite: G, output: out });
  else {
    // cold: the whole prompt is written; with CACHE_SPLIT and a warm business prefix, the stable part is read instead
    const stable = o.splitStableShare ? Math.min(P * o.splitStableShare, prompt) : 0;
    first = usd(model, { cacheRead: stable, cacheWrite: prompt - stable, output: out });
  }
  const loop = loops * usd(model, { cacheRead: prompt + W / 2, cacheWrite: W, output: loopOut });
  return first + loop;
}

/** Mean dollars per reply over a conversation (first reply always cold unless the split prefix is warm). */
export function conversationUsd(o: ConvOpts = {}) {
  const K = o.turns ?? CONV_DEFAULTS.turns.v;
  const w = o.warmShare ?? CONV_DEFAULTS.warmShare.v;
  const per: number[] = [];
  for (let k = 1; k <= K; k++) per.push(k === 1 ? replyUsd(1, false, o) : w * replyUsd(k, true, o) + (1 - w) * replyUsd(k, false, o));
  return { perReply: per, meanPerReply: mean(per), conversation: sum(per) };
}

/** The pilot's single-message reply, reproduced from the anchors (check that the model reads the data right). */
export const reproducePilotDeskReply = () => replyUsd(1, false, { loopPerReply: 0.25 });

export function customerReplyTable() {
  const he = (o: ConvOpts) => conversationUsd({ ...o, market: "he" }).meanPerReply;
  const it = (o: ConvOpts) => conversationUsd({ ...o, market: "it" }).meanPerReply;
  const row = (label: string, o: ConvOpts, tag: Tag) => ({ label, he: he(o), it: it(o), avg: (he(o) + it(o)) / 2, tag });
  return [
    row("first message, cold, no tool call (pilot shape, he measured $0.0321 a call)", { turns: 1, loopPerReply: 0 }, "calculated"),
    row("6-message booking conversation, every message cold (gaps > 5 min)", { warmShare: 0 }, "estimated"),
    row("6-message booking conversation, half the messages warm (central)", {}, "estimated"),
    row("6-message booking conversation, all follow-ups warm", { warmShare: 1 }, "estimated"),
    row("central, output tokens x2 (longer thinking in booking turns)", { outputFactor: 2 }, "estimated"),
    row("central, history growth 800 tokens a turn (thinking carried)", { growth: 800 }, "estimated"),
    row("central + CACHE_SPLIT with the business prefix warm (85% of it stable; default OFF, never run on a real model)", { splitStableShare: 0.85 }, "estimated"),
    row("central on Sonnet 5.5 (route not proven)", { model: "claude-sonnet-5-5" }, "estimated"),
    row("central on Haiku 5.5 (route not proven)", { model: "claude-haiku-5-5" }, "estimated"),
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Unit costs per line of a month, measured where a paid run exists
// ---------------------------------------------------------------------------------------------------------------
export function units(o: ConvOpts = {}) {
  const a = anchors();
  const t2 = Object.fromEntries(T2.rebuiltUnits(T2.loadRequests()).map((u) => [u.id, u]));
  const cust = (conversationUsd({ ...o, market: "he" }).meanPerReply + conversationUsd({ ...o, market: "it" }).meanPerReply) / 2;
  const teamMix = 0.5;
  return {
    customer_turn: n(cust, "estimated", "measured pilot prefix, output and loop sizes, in a 6-message conversation (turns, warm share, loop calls and growth estimated); he/it average"),
    phone_call: n(t2.phone_call.usd.opus, "estimated", "7D.14 T2 rebuilt unit (no phone call was ever measured)"),
    team_request: n((1 - teamMix) * a.ceoRequestUsd.v + teamMix * (a.ceoRequestUsd.v + a.delegationUsd.v), "estimated", "measured CEO request $0.1035 (no delegation) and measured delegation $0.0702; half the owner requests assumed to delegate once"),
    routine_daily: n(a.collectionsRoutineUsd.v, "measured", "pilot collections routine, one run, arm A (n = 1, blocked before drafting)"),
    routine_weekly: n(a.ceoRequestUsd.v + 3 * a.delegationUsd.v, "estimated", "measured CEO request + 3 measured-size delegations (the weekly brief asks the department heads)"),
    morning_brief: n(t2.morning_brief.usd.opus, "estimated", "7D.13 E size, unmeasured"),
    owner_wa_tighten: n(t2.owner_wa_tighten.usd.opus, "estimated", "7D.13 E size, unmeasured"),
    studio_post: n(t2.studio_post.usd.opus, "estimated", "7D.13 E size, unmeasured"),
    designed_ad: n(a.designedAdUsd.v, "measured", a.designedAdUsd.source),
    blog: n(t2.blog.usd.opus, "estimated", "7D.13 E size, unmeasured"),
    review_reply: n(t2.review_reply.usd.opus, "estimated", "7D.13 E size, unmeasured"),
    broadcast: n(t2.broadcast.usd.opus, "estimated", "7D.13 E size, unmeasured"),
    meeting: n(t2.meeting.usd.opus, "estimated", "7D.13 E size, unmeasured"),
  } as Record<string, N>;
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Revenue (verified from shared/plans.ts) and the busy business
// ---------------------------------------------------------------------------------------------------------------
export function revenueCheck() {
  const he = T2.revenue("business", "he");
  const it = T2.revenue("business", "it");
  return {
    he: { shown: he.shown, net: he.localNet, usd: he.usd, tag: "calculated" as Tag, how: "₪949 incl. 18% VAT (shared/plans.ts PRICES) / 1.18 / ₪3.6 per $ (FX estimated, 7D.13 E)" },
    it: { shown: it.shown, net: it.localNet, usd: it.usd, tag: "calculated" as Tag, how: "€199 before IVA (shared/plans.ts PRICES) x $1.08 per € (FX estimated)" },
    avg219: (he.usd + it.usd) / 2,
    note: "the $219.16 is the average of the two markets' Business plan, the subscription the business pays us; it includes no end-customer payment processing (we process none: owner decision 7D.17)",
  };
}

export const CARD_FEE = n(0.03, "estimated", "fee on our own subscription charge (7D.14 T2's assumption); unaffected by the 7D.17 payments decision");

export function month(unitsUsed: Record<string, number>, u: Record<string, N>) {
  const lines = Object.entries(unitsUsed)
    .filter(([id]) => u[id])
    .map(([id, k]) => ({ id, units: k, unitUsd: u[id].v, usd: k * u[id].v, tag: u[id].tag }));
  const byTag = { measured: 0, calculated: 0, estimated: 0 } as Record<Tag, number>;
  for (const l of lines) byTag[l.tag] += l.usd;
  return { lines, modelUsd: sum(lines.map((l) => l.usd)), byTag };
}

/** The $424 business: E's volumes, cut to the allowances the product enforces, priced on measured units. */
export function busyBusiness() {
  const busy = PROFILES.find((p) => p.id === "busy")!;
  const capped = T2.cappedUnits(busy) as Record<string, number>;
  const rev = revenueCheck();
  const services = 36.4; // T2: E's services line, unverified prices
  const scen = (label: string, o: ConvOpts) => {
    const m = month(capped, units(o));
    const fee = CARD_FEE.v * rev.avg219;
    const total = m.modelUsd + services + fee;
    return { label, modelUsd: m.modelUsd, byTag: m.byTag, customerUsd: m.lines.find((l) => l.id === "customer_turn")!.usd, servicesUsd: services, feeUsd: fee, totalUsd: total, marginModelOnly: 1 - m.modelUsd / rev.avg219, marginAll: 1 - total / rev.avg219 };
  };
  return {
    revenueUsd: rev.avg219,
    capped,
    allowance: { aiReplies: PLANS.business.aiReplies, teamTasks: PLANS.business.teamTasks, eWanted: { aiReplies: 3600 + 65 * 9, teamTasks: 200 + 60 + 17.2 } },
    steps: [
      { label: "7D.13 E: E's volumes and sizes, no cache", modelUsd: 424.4582, tag: "estimated" as Tag },
      { label: "7D.14 T2: cut to the allowances (calculated) ", modelUsd: 393.5468, tag: "calculated" as Tag },
      { label: "7D.14 T2: rebuilt request sizes, product cache, thinking 400/call assumed", modelUsd: 253.87, tag: "estimated" as Tag },
    ],
    rebuilt: [
      scen("7D.17: measured pilot units, central (half the follow-ups warm)", {}),
      scen("7D.17: every customer message cold (WhatsApp gaps > 5 min)", { warmShare: 0 }),
      scen("7D.17: output x2 and history growth 800 (pessimistic)", { outputFactor: 2, growth: 800, warmShare: 0 }),
      scen("7D.17: central + CACHE_SPLIT business prefix warm (switch off today; unmeasured)", { splitStableShare: 0.85 }),
    ],
  };
}

/** The Business plan at 45% / 75% / 100% of its allowances (T2's construction), measured units, both markets. */
export function businessPlanScenarios() {
  const out = [];
  for (const s of ["typical", "busy_realistic", "full_allowance"] as const) {
    for (const cold of [false, true]) {
      const m = month(T2.scenarioUnits("business", s), units(cold ? { warmShare: 0 } : {}));
      for (const market of ["he", "it"] as const) {
        const r = T2.revenue("business", market).usd;
        const services = T2.servicesUsd("business", s);
        const total = m.modelUsd + services + CARD_FEE.v * r;
        out.push({ scenario: s, cache: cold ? "all cold" : "central", market, revenueUsd: r, modelUsd: m.modelUsd, servicesUsd: services, totalUsd: total, margin: 1 - total / r });
      }
    }
  }
  return out;
}

/** The most one customer reply may cost for a target gross margin on the Business plan (other lines at their unit costs, services at T2's unverified prices); negative = unreachable whatever replies cost. */
export function breakEvenReply(marginTarget = 0.7, scenario: "typical" | "busy_realistic" | "full_allowance" = "full_allowance") {
  const full = T2.scenarioUnits("business", scenario);
  const u = units();
  const others = month({ ...full, customer_turn: 0 }, u).modelUsd;
  return (["he", "it"] as const).map((market) => {
    const r = T2.revenue("business", market).usd;
    const budget = r * (1 - marginTarget) - T2.servicesUsd("business", scenario) - CARD_FEE.v * r - others;
    return { market, scenario, marginTarget, revenueUsd: r, otherModelUsd: others, maxPerCustomerReplyUsd: budget / full.customer_turn, replies: full.customer_turn };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// 5. Per-call unit prices the next real test uses (measured means, pilot arm A + B)
// ---------------------------------------------------------------------------------------------------------------
export function perCallPrices() {
  const rows = perRole();
  const per = (role: string) => {
    const rs = rows.filter((r) => r.role === role);
    return sum(rs.map((r) => r.usd)) / sum(rs.map((r) => r.calls));
  };
  return {
    desk: n(per("frontdesk"), "measured", "pilot front desk, both arms: $ per model call"),
    ceo: n(per("ceo"), "measured", "pilot ceo, both arms: $ per call (49 tools)"),
    routine: n(per("collections"), "measured", "pilot collections routine, both arms: $ per call"),
    marketing: n(per("cmo"), "measured", "pilot cmo + social delegate, both arms: $ per call"),
  };
}
