/**
 * 7D.14 T3: cost per agent turn from the MEASURED size of the request the product assembles, the cache rules of the
 * API, and stated traffic assumptions; then gross-margin scenarios (60/70/75/80%) per plan and market.
 *
 * Every number carries its basis:
 *   measured    characters of the real assembled request (server/economy7d14/requests.test.ts, request-sizes.json)
 *   list        model list prices (scripts/studio-lab/phase7d12/routing/prices.ts, read 2026-12-15)
 *   calculated  derived here from the two above and the stated rules
 *   assumed     a planning assumption (traffic, reply length, real-business prompt growth, services, fees, FX)
 * Nothing here was billed. Nothing here is a measured cost: the metering report (costReport.ts) replaces it after a
 * real month.
 */
import { PRICES } from "../../scripts/studio-lab/phase7d12/routing/prices";
import { ACTIONS, PROFILES, SERVICE_USD, unitUsd, type Profile } from "../../scripts/studio-lab/phase7d13/E/forecast";
import { PLANS, PRICES as PLAN_PRICES } from "../../shared/plans";

export type ModelId = "opus" | "sonnet" | "haiku";
const price = (m: ModelId) => PRICES.find((p) => p.id === m)!;

/** Characters → tokens (assumed): tool definitions are English JSON (~3.8 chars a token); the system prompts mix English rules with Hebrew/Italian content (~3.0). The code's own worst case uses 2.5. */
export const CHARS_PER_TOKEN = { tools: 3.8, system: 3.0 };
/** Measured characters (request-sizes.json, he market; it is within 15%): tool definitions + system prompt of the first call. */
export const MEASURED_CHARS = {
  customer: { tools: 5865, system: 5918, what: "front desk on WhatsApp (12 tools)" },
  owner: { tools: 26361, system: 11844, what: "CEO, the owner in the dashboard (49 tools)" },
  routine: { tools: 9033, system: 3724, what: "lead follow-up routine (15 tools)" },
};
/** A real business's prompt is longer than a fresh demo's (profile, owner instructions, preferences): assumed +1,500 tokens. */
export const REAL_BUSINESS_EXTRA = 1500;
export const prefixTokens = (k: keyof typeof MEASURED_CHARS) =>
  Math.round(MEASURED_CHARS[k].tools / CHARS_PER_TOKEN.tools + MEASURED_CHARS[k].system / CHARS_PER_TOKEN.system) + REAL_BUSINESS_EXTRA;

/** One agent turn's shape (assumed except the prefix). */
export type TurnShape = { prefix: number; history: number; calls: number; delta: number; out: number; newMsg: number };
export const SHAPES: Record<"customer" | "owner" | "routine", TurnShape> = {
  // 2 calls on average (an answer, or a knowledge/availability look-up then the answer); 1,500 output tokens incl. thinking (7D.13 E's figure, kept to compare).
  customer: { prefix: prefixTokens("customer"), history: 1200, calls: 2, delta: 500, out: 1500, newMsg: 200 },
  owner: { prefix: prefixTokens("owner"), history: 3000, calls: 4, delta: 1500, out: 2500, newMsg: 300 },
  routine: { prefix: prefixTokens("routine"), history: 0, calls: 4, delta: 2000, out: 3000, newMsg: 100 },
};

export type CacheMode = "auto" | "split5m" | "split1h";
/**
 * Expected cost of one turn. The loop sends top-level automatic caching (the breakpoint at the end of the request):
 * later calls of a turn read what the earlier ones wrote; the first call reads the conversation only when its previous
 * turn was under 5 minutes ago (warmConv). With CACHE_SPLIT the stable prefix (tools + stable system) is also read
 * when ANY request of this agent on this channel wrote it within the TTL (warmPrefix), else written (5m: 1.25x input,
 * 1h: 2x input).
 */
export function turnUsd(s: TurnShape, m: ModelId, mode: CacheMode, warmConv: number, warmPrefix: number) {
  const p = price(m);
  const read = (t: number) => (t * p.cachedInUsd) / 1e6;
  const write = (t: number, x = p.cacheWriteUsd) => (t * x) / 1e6;
  const prefixWrite = mode === "split1h" ? p.inUsd * 2 : p.cacheWriteUsd;
  const ctx = s.prefix + s.history;
  const warmFirst = read(ctx) + write(s.newMsg);
  const coldFirst = mode === "auto" ? write(ctx + s.newMsg) : warmPrefix * (read(s.prefix) + write(s.history + s.newMsg)) + (1 - warmPrefix) * (write(s.prefix, prefixWrite) + write(s.history + s.newMsg));
  let usd = warmConv * warmFirst + (1 - warmConv) * coldFirst;
  for (let i = 1; i < s.calls; i++) usd += read(ctx + s.newMsg + (i - 1) * s.delta) + write(s.delta);
  return usd + (s.out * p.outUsd) / 1e6;
}

/** Chance a request finds the stable prefix still cached: Poisson arrivals over business hours (assumed 12 h a day). */
export const warmChance = (perDay: number, ttlMin: number) => 1 - Math.exp(-(perDay / 12) * (ttlMin / 60));
/** Chance a customer's next message comes within 5 minutes of the last turn (assumed: half the turns are follow-ups in a live exchange, 0.45 overall). */
export const WARM_CONV = { customer: 0.45, owner: 0.3, routine: 0 };

// --- revenue -------------------------------------------------------------------------------------------------
/** Exchange rates and VAT (assumed, as 7D.13 E): ₪3.6 per $, $1.08 per €, Israeli VAT 18% included in the shown price. */
export const FX = { ilsPerUsd: 3.6, usdPerEur: 1.08, ilVat: 0.18 };
export type Market = "he" | "it";
export type PaidPlan = "starter" | "pro" | "business";
export function revenue(plan: PaidPlan, market: Market) {
  const shown = Number(PLAN_PRICES[market][plan].replace(/[^\d.]/g, ""));
  const local = market === "he" ? shown / (1 + FX.ilVat) : shown;
  const usd = market === "he" ? local / FX.ilsPerUsd : local * FX.usdPerEur;
  return { shown: PLAN_PRICES[market][plan], local, currency: market === "he" ? "₪" : "€", usd };
}
const toLocal = (usd: number, market: Market) => (market === "he" ? usd * FX.ilsPerUsd : usd / FX.usdPerEur);
/** What the business may cost (everything: model, services, fees, compute) for a gross margin m: revenue × (1 − m). */
export function allowedCost(plan: PaidPlan, market: Market, margin: number) {
  const r = revenue(plan, market);
  return { usd: r.usd * (1 - margin), local: r.local * (1 - margin), currency: r.currency };
}

// --- costs other than the model (assumed, unverified at the source) -------------------------------------------
/** WhatsApp per message through Twilio (both directions), card fees on the price, compute per business: assumed. */
export const OTHER = { whatsappPerMessage: 0.005, paymentFeeShare: 0.025, computePerBusiness: 1.0 };

// --- configurations ----------------------------------------------------------------------------------------------
export type Config = { id: string; what: string; cache: CacheMode; customerModel: ModelId; routineModel: ModelId; proofNeeded: boolean; precheckSkips?: number };
export const CONFIGS: Config[] = [
  { id: "now", what: "today: every route on Opus 5.5, the loop's automatic cache only (recalculated from measured request sizes)", cache: "auto", customerModel: "opus", routineModel: "opus", proofNeeded: false },
  { id: "split", what: "+ CACHE_SPLIT (stable prompt cached across conversations, 5-minute cache)", cache: "split5m", customerModel: "opus", routineModel: "opus", proofNeeded: false },
  { id: "split1h", what: "+ CACHE_SPLIT with the 1-hour cache for the stable prompt", cache: "split1h", customerModel: "opus", routineModel: "opus", proofNeeded: false },
  { id: "sonnet", what: "split + customer, phone and routine turns on Sonnet 5.5 (needs E1/E2 proof)", cache: "split5m", customerModel: "sonnet", routineModel: "sonnet", proofNeeded: true },
  { id: "haiku", what: "split + customer and phone turns on Haiku 5.5, routines on Sonnet (needs E1 proof)", cache: "split5m", customerModel: "haiku", routineModel: "sonnet", proofNeeded: true },
];

/** Per-business-month usage (units) of a profile: the realistic ones from 7D.13 E, and "heavy" = every allowance used. */
export function heavyProfile(plan: PaidPlan): Profile {
  const L = PLANS[plan];
  const base = PROFILES.find((p) => p.plan === plan)!;
  return {
    ...base,
    id: base.id,
    who: `every allowance of ${plan} used in full: ${L.aiReplies} AI replies, ${L.teamTasks} team requests, ${L.phoneMinutes} phone minutes, half the ${L.media} studio pieces as designed ads (assumed)`,
    units: {
      ...base.units,
      // AI replies cover customer turns and phone replies; the phone minutes are spent as ~3-minute calls of ~9 replies.
      customer_turn: Math.max(0, L.aiReplies - Math.round(L.phoneMinutes / 3) * 9),
      phone_call: Math.round(L.phoneMinutes / 3),
      team_request: L.teamTasks,
      designed_ad: Math.round(L.media / 2),
    },
    services: { ...base.services, aiImages: Math.round(L.media / 2), phoneMinutes: L.phoneMinutes },
  };
}

/** One business's month on a configuration: model lines, services, other costs; USD. */
export function month(p: Profile, c: Config) {
  const perDay = (u: number) => u / 30;
  const cust = turnUsd(SHAPES.customer, c.customerModel, c.cache, WARM_CONV.customer, c.cache === "auto" ? 0 : warmChance(perDay(p.units.customer_turn ?? 0), c.cache === "split1h" ? 60 : 5));
  const owner = turnUsd(SHAPES.owner, "opus", c.cache, WARM_CONV.owner, c.cache === "auto" ? 0 : warmChance(perDay(p.units.team_request ?? 0), c.cache === "split1h" ? 60 : 5));
  const routine = turnUsd(SHAPES.routine, c.routineModel, c.cache, 0, 0);
  const lines: { id: string; units: number; unitUsd: number; usd: number; basis: string }[] = [];
  for (const a of ACTIONS) {
    const n = p.units[a.id] ?? 0;
    let unit: number;
    let basis = `7D.13 E forecast (${a.basis})`;
    if (a.id === "customer_turn") (unit = cust), (basis = "calculated from measured request size + assumed traffic");
    else if (a.id === "team_request") (unit = owner), (basis = "calculated from measured request size + assumed turn shape");
    else if (a.id === "routine_daily") (unit = routine), (basis = "calculated from measured request size + assumed turn shape");
    else if (a.id === "phone_call") unit = unitUsd(a, c.customerModel, { read: 0.6, write: 0.25 });
    else if (a.id === "routine_weekly") unit = unitUsd(a, c.routineModel, { read: 0.6, write: 0.25 });
    else unit = unitUsd(a, "opus");
    lines.push({ id: a.id, units: n, unitUsd: unit, usd: n * unit, basis });
  }
  const model = lines.reduce((x, l) => x + l.usd, 0);
  const sv = p.services;
  const services = sv.aiImages * SERVICE_USD.aiImage + sv.voiceMinutes * SERVICE_USD.voicePerMinute + sv.transcribeMinutes * SERVICE_USD.transcribePerMinute + sv.phoneMinutes * SERVICE_USD.phonePerMinute;
  return { lines, model, services };
}

export function scenario(p: Profile, c: Config, market: Market) {
  const m = month(p, c);
  const r = revenue(p.plan, market);
  const other = (p.units.customer_turn ?? 0) * 2 * OTHER.whatsappPerMessage + r.usd * OTHER.paymentFeeShare + OTHER.computePerBusiness;
  const total = m.model + m.services + other;
  return { plan: p.plan, market, config: c.id, revenueUsd: r.usd, modelUsd: m.model, servicesUsd: m.services, otherUsd: other, totalUsd: total, margin: 1 - total / r.usd, modelLocal: toLocal(m.model, market), totalLocal: toLocal(total, market) };
}

/**
 * Loss protection: the monthly money cap (budget level business_month, infrastructure since 7D.4) a plan would need so
 * that a heavy business can never cost more than revenue × (1 − floor) in MODEL money, after the other costs. A value
 * for the owner to decide; nothing is set by this code.
 */
export function capFor(plan: PaidPlan, market: Market, floorMargin: number, servicesAndOtherUsd: number) {
  return Math.max(0, revenue(plan, market).usd * (1 - floorMargin) - servicesAndOtherUsd);
}
