/**
 * 7D.13 E: monthly model cost of the whole product per business (small / medium / busy) and for 100 / 1,000 / 10,000
 * businesses, against plan revenue; and what proving the candidate routes would save.
 *
 * Every number has a basis:
 *   list       official list price (phase7d12/routing/prices.ts, read 2026-12-15; confirmed by the owner)
 *   measured   from our own runs (7D.3 designer ledgers, 7D.12 request sizes)
 *   calculated derived here from measured sizes and stated rules
 *   assumed    a planning assumption: replace with the metering report (costReport.ts) once real months exist
 * Model cost only (Claude). Paid services (pictures, speech, transcription, live voice/video, phone lines) and compute
 * are listed apart with their own basis; they are not in the margin unless said.
 */
import { usdOf } from "../../phase7d12/routing/prices";
import { perPiece } from "../../../../server/modules/economy/unitEconomics";
import { PLANS, PRICES as PLAN_PRICES } from "../../../../shared/plans";

export type Basis = "list" | "measured" | "calculated" | "assumed";
/** One unit of work: its route, its tokens per unit (all calls of the unit), and the candidate the route names. */
export type Action = {
  id: string;
  what: string;
  route: string;
  /** Tokens per unit, all calls together; thinking counts as output. */
  in: number;
  out: number;
  basis: Basis;
  source: string;
  /** The route's candidate (ROUTES); undefined: advanced, no candidate. */
  candidate?: "sonnet" | "haiku";
  /** A fixed dollar amount per unit instead of tokens (the designer's measured piece). */
  usd?: number;
  usdCandidate?: number;
};

const HE_FIRST_CALL = "7D.12 run-tasks.mts: the product's first request 4,300-11,300 Hebrew characters = 1,700-4,500 tokens at 2.5 chars/token";
export const ACTIONS: Action[] = [
  { id: "customer_turn", what: "customer reply (widget / WhatsApp / e-mail), incl. bookings", route: "agent-customer", in: 15_000, out: 1_500, basis: "calculated", source: `${HE_FIRST_CALL}; a turn = 3 calls with the history growing (15K input), 1.5K output incl. thinking (7D.12 PLAN)`, candidate: "sonnet" },
  { id: "phone_call", what: "phone call, ~3 minutes (~9 replies, effort low)", route: "agent-phone", in: 9 * 5_000, out: 9 * 200, basis: "assumed", source: "9 replies a call, each one call reading ~5K tokens (prompt + growing call), 200 output tokens at effort low", candidate: "sonnet" },
  { id: "team_request", what: "owner / team request in the dashboard or the owner's WhatsApp", route: "agent-team", in: 30_000, out: 2_500, basis: "assumed", source: "4 calls, the owner-facing prompt is the largest (company map, needs, errands): 30K input, 2.5K output" },
  { id: "routine_daily", what: "daily routine run (lead follow-up / tomorrow's reminders)", route: "agent-routine", in: 25_000, out: 3_000, basis: "assumed", source: "4 calls reading the day's records, drafts for approval", candidate: "sonnet" },
  { id: "routine_weekly", what: "weekly routine run (CEO brief with heads' updates, content plan, report, collections), average", route: "agent-routine", in: 60_000, out: 6_000, basis: "assumed", source: "the CEO brief and the content plan delegate (several sub-turns); averaged with the single-agent report and collections", candidate: "sonnet" },
  { id: "morning_brief", what: "morning brief content idea (1 call, effort high)", route: "brief", in: 900, out: 1_500, basis: "calculated", source: "brief.ts prompt ~2,200 chars; one short object, thinking at effort high ~1.5K", candidate: "haiku" },
  { id: "owner_wa_tighten", what: "owner WhatsApp reply over 650 chars rewritten short", route: "wa-tighten", in: 900, out: 1_000, basis: "calculated", source: "tighten.ts: the reply + rules; short output plus thinking", candidate: "haiku" },
  { id: "studio_post", what: "studio post texts (+ editor pass 30% of the time)", route: "studio", in: 3_500, out: 3_000, basis: "assumed", source: "writeContent: profile + house style, thinking at effort high; editor pass assumed 1 in 3" },
  { id: "designed_ad", what: "designed ad, one delivered piece (designer + critic, 7D.4 savings in)", route: "agent-team", in: 0, out: 0, usd: perPiece("now").model, usdCandidate: perPiece("after_eval").model, basis: "measured", source: "unitEconomics.ts perPiece('now'): 7D.3 measured ledgers ($0.473 designer, $0.134 critic) with patches and skipped critiques, x1.25 assumed redo" },
  { id: "blog", what: "blog article", route: "blog", in: 4_000, out: 6_000, basis: "assumed", source: "article ~1,000 words he/it + thinking", candidate: "sonnet" },
  { id: "review_reply", what: "reply to a Google review", route: "gbp:reply", in: 1_500, out: 1_200, basis: "assumed", source: "review + profile + rules; short reply + thinking", candidate: "sonnet" },
  { id: "broadcast", what: "broadcast message draft", route: "broadcast-draft", in: 2_000, out: 1_500, basis: "assumed", source: "facts + audience; one short message + thinking", candidate: "sonnet" },
  { id: "meeting", what: "meeting / recording summary", route: "meeting-summary", in: 12_000, out: 2_500, basis: "assumed", source: "a 30-minute transcript ~12K tokens", candidate: "sonnet" },
  { id: "niqqud", what: "Hebrew vowel points before speech (only with OpenAI speech; ElevenLabs skips it)", route: "niqqud", in: 800, out: 500, basis: "calculated", source: "niqqud.ts system ~1,300 chars + the reply; vowelled Hebrew is token-heavy", candidate: "haiku" },
];

/** Monthly units per business. Stated assumptions, sized from the product's own allowances and routines. */
export type Profile = { id: "small" | "medium" | "busy"; plan: "starter" | "pro" | "business"; who: string; units: Record<string, number>; services: { aiImages: number; voiceMinutes: number; transcribeMinutes: number; phoneMinutes: number } };
const D = 30;
const W = 4.3;
export const PROFILES: Profile[] = [
  {
    id: "small",
    plan: "starter",
    who: "one-person business (a hair or nail studio): ~8 customer messages answered a day, 2 bookings a day, the owner asks the team once a day, two daily routines on (reminders, follow-up), weekly routines off, 3 posts a week, 1 ad a week",
    units: { customer_turn: 8 * D, phone_call: 0, team_request: 30, routine_daily: 2 * D, routine_weekly: 0, morning_brief: D, owner_wa_tighten: 10, studio_post: 12, designed_ad: 4, blog: 2, review_reply: 4, broadcast: 1, meeting: 0, niqqud: 0 },
    services: { aiImages: 2, voiceMinutes: 10, transcribeMinutes: 20, phoneMinutes: 0 },
  },
  {
    id: "medium",
    plan: "pro",
    who: "small team (a clinic, a studio with 2-3 staff): ~30 customer messages a day, 6 bookings a day, ~20 phone calls a month (the plan's 60 minutes), the owner 3 requests a day, all six routines on, 5 posts a week, 3 ads a week",
    units: { customer_turn: 30 * D, phone_call: 20, team_request: 80, routine_daily: 2 * D, routine_weekly: 4 * W, morning_brief: D, owner_wa_tighten: 30, studio_post: 20, designed_ad: 12, blog: 4, review_reply: 10, broadcast: 4, meeting: 4, niqqud: 0 },
    services: { aiImages: 6, voiceMinutes: 40, transcribeMinutes: 120, phoneMinutes: 60 },
  },
  {
    id: "busy",
    plan: "business",
    who: "busy business (a gym, a restaurant, a multi-staff salon): ~120 customer messages a day (3,600 a month, inside the plan's 4,000 replies), ~65 phone calls (200 minutes), 7 owner requests a day, all routines, 10 posts a week, 10 ads a week",
    units: { customer_turn: 120 * D, phone_call: 65, team_request: 200, routine_daily: 2 * D, routine_weekly: 4 * W, morning_brief: D, owner_wa_tighten: 60, studio_post: 40, designed_ad: 40, blog: 8, review_reply: 30, broadcast: 8, meeting: 15, niqqud: 0 },
    services: { aiImages: 15, voiceMinutes: 150, transcribeMinutes: 400, phoneMinutes: 200 },
  },
];

/** Plan revenue in USD a month, before VAT, both markets averaged. Exchange rates and VAT are assumptions. */
export const FX = { ilsPerUsd: 3.6, usdPerEur: 1.08, ilVat: 0.18 };
export function planRevenueUsd(plan: "starter" | "pro" | "business") {
  const ils = Number(PLAN_PRICES.he[plan].replace(/[^\d.]/g, ""));
  const eur = Number(PLAN_PRICES.it[plan].replace(/[^\d.]/g, ""));
  const he = ils / (1 + FX.ilVat) / FX.ilsPerUsd; // Israel: shown with VAT
  const it = eur * FX.usdPerEur; // Italy: shown before IVA
  return { he, it, avg: (he + it) / 2 };
}

/**
 * Services outside the model (list basis "unverified": not read at the source in this work): per unit, USD.
 * Shown for completeness; the margin line includes them separately.
 */
export const SERVICE_USD = { aiImage: 0.2, voicePerMinute: 0.1, transcribePerMinute: 0.006, phonePerMinute: 0.08 };

const PRICE_ID = { opus: "opus", sonnet: "sonnet", haiku: "haiku" } as const;
/** Cost of one unit on a model. cache: share of input read from cache / written to cache (the agent loop caches). */
export function unitUsd(a: Action, model: "opus" | "sonnet" | "haiku", cache = { read: 0, write: 0 }) {
  if (a.usd !== undefined) return model === "opus" ? a.usd : (a.usdCandidate ?? a.usd);
  const read = Math.round(a.in * cache.read);
  const write = Math.round(a.in * cache.write);
  return usdOf(PRICE_ID[model], { input_tokens: a.in - read - write, cache_read_input_tokens: read, cache_creation_input_tokens: write, output_tokens: a.out });
}

/** The agent loop sends cache_control: later calls of a turn read the prefix. Assumed split for agent routes. */
export const AGENT_CACHE = { read: 0.6, write: 0.25 };
const cacheFor = (a: Action, on: boolean) => (on && a.route.startsWith("agent-") && a.usd === undefined ? AGENT_CACHE : { read: 0, write: 0 });

export type Scenario = "today" | "proven" | "aggressive";
/**
 * today       every route on the main model (Opus 5.5), as the code runs now
 * proven      every candidate route proven on its named candidate (ROUTES): customer, phone, routines on Sonnet;
 *             brief, tighten, niqqud on Haiku; the blind critic on Sonnet (designer 'after_eval')
 * aggressive  as proven, but customer and phone turns on Haiku (what B1 tests first)
 */
export function modelFor(a: Action, s: Scenario): "opus" | "sonnet" | "haiku" {
  if (s === "today" || !a.candidate) return a.usd !== undefined && s !== "today" ? "sonnet" : "opus";
  if (s === "aggressive" && (a.id === "customer_turn" || a.id === "phone_call")) return "haiku";
  return a.candidate;
}

export function businessMonth(p: Profile, s: Scenario, cache = false) {
  const lines = ACTIONS.map((a) => {
    const n = p.units[a.id] ?? 0;
    const m = modelFor(a, s);
    const unit = unitUsd(a, m, cacheFor(a, cache));
    return { id: a.id, route: a.route, units: n, model: m, unitUsd: unit, usd: n * unit };
  });
  const model = lines.reduce((x, l) => x + l.usd, 0);
  const sv = p.services;
  const services = sv.aiImages * SERVICE_USD.aiImage + sv.voiceMinutes * SERVICE_USD.voicePerMinute + sv.transcribeMinutes * SERVICE_USD.transcribePerMinute + sv.phoneMinutes * SERVICE_USD.phonePerMinute;
  const revenue = planRevenueUsd(p.plan).avg;
  return { profile: p.id, plan: p.plan, scenario: s, cache, lines, modelUsd: model, servicesUsd: services, revenueUsd: revenue, marginModel: 1 - model / revenue, marginAll: 1 - (model + services) / revenue };
}

/** Paying businesses by plan (assumed): most start small. */
export const MIX = { small: 0.5, medium: 0.35, busy: 0.15 } as const;
export function fleet(n: number, s: Scenario, cache = false) {
  const per = PROFILES.map((p) => ({ p, b: businessMonth(p, s, cache), k: n * MIX[p.id] }));
  const model = per.reduce((x, r) => x + r.k * r.b.modelUsd, 0);
  const services = per.reduce((x, r) => x + r.k * r.b.servicesUsd, 0);
  const revenue = per.reduce((x, r) => x + r.k * r.b.revenueUsd, 0);
  return { businesses: n, scenario: s, cache, modelUsd: model, servicesUsd: services, revenueUsd: revenue, marginModel: 1 - model / revenue, marginAll: 1 - (model + services) / revenue };
}

/** Savings by route if its candidate is proven (medium-weighted fleet of 1,000), ranked: which experiments pay most. */
export function savingsByRoute(n = 1000, cache = false) {
  const out = new Map<string, number>();
  for (const p of PROFILES)
    for (const a of ACTIONS) {
      const k = n * MIX[p.id] * (p.units[a.id] ?? 0);
      const save = k * (unitUsd(a, modelFor(a, "today"), cacheFor(a, cache)) - unitUsd(a, modelFor(a, "proven"), cacheFor(a, cache)));
      const key = a.usd !== undefined ? "design_critic_blind (+ designer effort)" : a.route;
      if (save > 0) out.set(key, (out.get(key) ?? 0) + save);
    }
  return [...out.entries()].map(([route, usd]) => ({ route, usdPerMonth: usd })).sort((x, y) => y.usdPerMonth - x.usdPerMonth);
}

/**
 * What one included AI reply brings in when a plan's allowance is used in full (revenue / aiReplies), against what one
 * customer turn costs: the break-even a model must meet for the heaviest user of each plan.
 */
export function perReply() {
  const turn = ACTIONS.find((a) => a.id === "customer_turn")!;
  return (["starter", "pro", "business"] as const).map((plan) => {
    const rev = planRevenueUsd(plan).avg;
    return { plan, aiReplies: PLANS[plan].aiReplies, revenuePerReply: rev / PLANS[plan].aiReplies, opus: unitUsd(turn, "opus"), opusCached: unitUsd(turn, "opus", AGENT_CACHE), sonnet: unitUsd(turn, "sonnet"), haiku: unitUsd(turn, "haiku") };
  });
}
