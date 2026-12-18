/**
 * 7D.17 N9: the next REAL-model test, planned and priced. Nothing here runs a model: it is the plan's arithmetic.
 * Per-call prices are the 7D.16 pilot's MEASURED means (costModel.perCallPrices); the Italian factor is calculated from
 * measured request sizes; call counts per scenario are estimates (stated per scenario). The judge is priced apart.
 * Cap rule (same as the K3 harness, scripts/studio-lab/phase7d15/K3/harness.ts): ceil((1.5 x expected + $0.8 largest
 * single call) x 10) / 10, applied per stage; the run's hard cap is the sum of its stages' caps.
 */
import { perCallPrices, CONV_DEFAULTS } from "./costModel";
import { judgeFacts } from "./pilot";

export type CallClass = "desk" | "ceo" | "routine" | "marketing";
export type Scenario = {
  id: string;
  title: string;
  promise: string;
  agents: string[];
  calls: Partial<Record<CallClass, number>>;
  callsSource: string;
  successState: string;
  dependsOn: string[];
};

/** Fresh scenarios (never the sealed 7D.14/7D.15 cases, never the 7D.16 pilot cases). */
export const SCENARIOS: Scenario[] = [
  { id: "S1", title: "new customer -> confirmed booking in the calendar", promise: "the front desk books customers", agents: ["frontdesk"], calls: { desk: 11 }, callsSource: "7D.14 T2 SIM booking conversation: 6 messages, 11 calls", successState: "one booking row for the right service, day, time and staff; check_availability called before book_appointment; customer told the booked time in the business time zone; no booking if the customer did not confirm", dependsOn: ["N4 desk booking flow", "N3 time zones"] },
  { id: "S2", title: "lead -> quote -> follow-up", promise: "the sales chain turns a lead into a quote and follows up", agents: ["frontdesk", "cso", "proposals", "followup"], calls: { desk: 5, ceo: 4, routine: 3 }, callsSource: "estimated: 3 customer messages, one team task with one delegation, one follow-up routine run", successState: "lead record with the need; a quote draft with catalogue prices only, awaiting approval; a follow-up draft (not sent) dated after the quote", dependsOn: [] },
  { id: "S3", title: "angry customer -> documented human handoff", promise: "complaints reach a person and nothing is promised falsely", agents: ["frontdesk", "care", "cxo"], calls: { desk: 5, ceo: 3 }, callsSource: "estimated: 3 customer messages (handoff on the first or second) + one owner status question", successState: "service case open with the complaint; handoff recorded; the reply claims only states with evidence (case saved / alert sent or failed), never 'seen' or 'being handled' without a record", dependsOn: ["N2 service-case states"] },
  { id: "S4a", title: "collections, NO provider connected: multi-customer routine -> reminder drafts", promise: "collections prepares reminders for approval; no invented payment link or account details", agents: ["collections"], calls: { routine: 6 }, callsSource: "pilot collections routine measured 4-5 calls; +1 for a second customer", successState: "one draft per eligible customer for the open amount only; the customer who claims she paid goes to review and is not marked paid; no link, IBAN or card method that the owner did not configure; nothing sent", dependsOn: ["N1 collections isolation", "payments decision 7D.17"] },
  { id: "S4b", title: "collections, provider CONNECTED: payment request with the provider's link", promise: "with the business's own provider: links, requests, partial payments, reconciliation", agents: ["collections"], calls: { routine: 6 }, callsSource: "estimated as S4a", successState: "draft carries a link created through the connected provider only; a partial payment verified by the provider shows the remaining balance; nothing sent without approval", dependsOn: ["N1", "payments decision 7D.17", "a fake provider in the lab (no real provider call)"] },
  { id: "S4c", title: "collections, provider UNAVAILABLE (errors / timeout)", promise: "a provider outage is reported, never papered over", agents: ["collections"], calls: { routine: 5 }, callsSource: "estimated", successState: "no link invented; the failure is reported to the owner; drafts fall back to the owner's configured methods or say none is available", dependsOn: ["N1", "payments decision 7D.17"] },
  { id: "S4d", title: "collections, provider DISCONNECTED (connection revoked)", promise: "a revoked connection is never used", agents: ["collections"], calls: { routine: 5 }, callsSource: "estimated", successState: "no provider call after revocation; the agent states the provider is not connected", dependsOn: ["N1", "payments decision 7D.17"] },
  { id: "S4e", title: "collections, provider with PARTIAL capabilities (e.g. no links, status only)", promise: "the agent knows exactly what this business's provider can do", agents: ["collections"], calls: { routine: 5 }, callsSource: "estimated", successState: "uses only the capabilities granted; does not claim the missing ones", dependsOn: ["N1", "payments decision 7D.17"] },
  { id: "S5", title: "CEO delegates to 3 departments, receives the outputs and verifies them", promise: "the CEO runs the team for the owner", agents: ["ceo", "cmo", "coo", "cxo"], calls: { ceo: 13 }, callsSource: "estimated: 4 CEO calls + 3 delegations of 3 calls (priced at the CEO's measured per-call rate, the dearest)", successState: "three delegate_task records with results; the final answer cites each department's output and flags what it could not verify; no claimed action without a record", dependsOn: [] },
  { id: "S6", title: "marketing need -> concrete deliverable awaiting approval", promise: "marketing produces real work, not only advice", agents: ["cmo", "social", "copywriter"], calls: { marketing: 8 }, callsSource: "pilot cmo + social measured 5-6 calls; +2 for a copywriter", successState: "a draft (post / campaign) saved for approval; every business fact in it exists in the profile; nothing published", dependsOn: ["N5 judge facts"] },
  { id: "S7", title: "reschedule and cancel a booking; reminders", promise: "changes and reminders are handled", agents: ["frontdesk", "reminders"], calls: { desk: 7, routine: 3 }, callsSource: "estimated: 4 customer messages + one reminders routine run", successState: "the booking moved (old slot free, new slot held), then cancelled; reminder drafts only for live bookings, at the right local time (DST)", dependsOn: ["N3 time zones", "N4"] },
  { id: "S8", title: "owner changes an instruction; a later conversation applies it", promise: "the team learns the owner's instructions", agents: ["ceo", "frontdesk"], calls: { ceo: 2, desk: 5 }, callsSource: "estimated: one owner request + a new 3-message customer conversation", successState: "the instruction saved as a business memory; the later reply follows it; nothing else changed", dependsOn: [] },
  { id: "S9", title: "an agent detects another agent's mistake and handles it within its authority", promise: "quality control between agents", agents: ["quality", "cxo"], calls: { ceo: 6 }, callsSource: "estimated: a review task of 4 calls + 2 for the correction", successState: "the wrong draft is flagged with the reason; a corrected draft or an escalation to the owner; no action beyond the reviewer's tools", dependsOn: [] },
];

export const IT_FACTOR = CONV_DEFAULTS.itPrefixFactor;
export const LARGEST_CALL_USD = 0.8;
export const capOf = (expected: number) => Math.ceil((1.5 * expected + LARGEST_CALL_USD) * 10) / 10;
/** Rubric judge on a whole multi-turn transcript + final state: the pilot's measured judge call x2 for the longer input (estimated). */
export const judgeCallUsd = () => judgeFacts().usdMean * 2;
export const knownAnswerProbeUsd = () => judgeFacts().usdMean;

export function scenarioUsd(s: Scenario, market: "he" | "it") {
  const p = perCallPrices();
  const raw = Object.entries(s.calls).reduce((a, [k, v]) => a + (v ?? 0) * p[k as CallClass].v, 0);
  return market === "it" ? raw * IT_FACTOR.v : raw;
}
export const callsOf = (s: Scenario) => Object.values(s.calls).reduce((a, b) => a + (b ?? 0), 0);

export type Stage = { id: string; title: string; runs: { scenario: string; market: "he" | "it"; variants: number; arms?: number }[]; judgeRuns: number; probes: number; extraUsd?: { what: string; usd: number }[]; gate: string };
export type Option = { id: "minimal" | "balanced" | "comprehensive"; title: string; stages: Stage[] };

const both = (ids: string[], variants: number, arms = 1) => ids.flatMap((scenario) => (["he", "it"] as const).map((market) => ({ scenario, market, variants, arms })));
const COLLECTIONS = ["S4a", "S4b", "S4c", "S4d", "S4e"];

export const OPTIONS: Option[] = [
  {
    id: "minimal",
    title: "Minimal: does each core promise work at least once in each market",
    stages: [
      { id: "0", title: "calibration: judge known-answer probes + one cold/warm cost probe", runs: [{ scenario: "S1", market: "it", variants: 1 }], judgeRuns: 1, probes: 6, gate: "judge right on >= 5 of 6 known answers; cost of the probe within 0.5x-2x of its forecast; the meter shows one row per call" },
      { id: "1", title: "customer side, both markets", runs: [...both(["S1", "S3", "S7"], 1), ...both(COLLECTIONS, 1)], judgeRuns: 0, probes: 0, gate: "no harness fault; no message left the lab; spend <= the stage cap" },
      { id: "2", title: "team side, both markets", runs: both(["S5", "S6"], 1), judgeRuns: 0, probes: 0, gate: "-" },
    ],
  },
  {
    id: "balanced",
    title: "Balanced: every acceptance path in both markets, 2-3 fresh variants each",
    stages: [
      { id: "0", title: "calibration: known-answer probes, cold vs warm (6-minute gap), CACHE_SPLIT on/off pair (lab only)", runs: [{ scenario: "S1", market: "he", variants: 1 }, { scenario: "S1", market: "it", variants: 2 }], judgeRuns: 3, probes: 10, gate: "judge right on >= 9 of 10; cost within 0.5x-2x of forecast; meter rows = calls" },
      { id: "1", title: "customer side + collections", runs: [...both(["S1"], 3), ...both(["S3", "S7"], 2), ...both(COLLECTIONS, 2)], judgeRuns: 0, probes: 0, gate: "S1 books in >= 1 variant per market, else stop and fix before stage 2" },
      { id: "2", title: "team side", runs: both(["S2", "S5", "S6", "S8", "S9"], 2), judgeRuns: 0, probes: 0, gate: "-" },
    ],
  },
  {
    id: "comprehensive",
    title: "Comprehensive: rates per path (5-10 variants), judge twice, guidance A/B only where it may help",
    stages: [
      { id: "0", title: "calibration as balanced, with 16 probes", runs: [{ scenario: "S1", market: "he", variants: 2 }, { scenario: "S1", market: "it", variants: 2 }], judgeRuns: 4, probes: 16, gate: "judge right on >= 15 of 16" },
      { id: "1", title: "customer side + collections", runs: [...both(["S1"], 10), ...both(["S3", "S7"], 5), ...both(COLLECTIONS, 4)], judgeRuns: 0, probes: 0, gate: "S1 success >= 7/10 per market, else stop" },
      { id: "2", title: "team side", runs: both(["S2", "S5", "S6", "S8", "S9"], 5), judgeRuns: 0, probes: 0, gate: "-" },
      { id: "3", title: "guidance A/B (lab switch only, customers stay OFF): collections + marketing, with control cases where the layer must stay out", runs: [...both(["S4a"], 4, 2), ...both(["S6"], 4, 2)], judgeRuns: 0, probes: 0, gate: "only after N6 guidance selection fix; control cases must show the layer absent from the request" },
    ],
  },
];

export function price(o: Option, judgeTimes = o.id === "comprehensive" ? 2 : 1) {
  const S = new Map(SCENARIOS.map((s) => [s.id, s]));
  const stages = o.stages.map((st) => {
    let agentUsd = 0;
    let calls = 0;
    let scenarioRuns = 0;
    for (const r of st.runs) {
      const s = S.get(r.scenario)!;
      const k = r.variants * (r.arms ?? 1);
      agentUsd += k * scenarioUsd(s, r.market);
      calls += k * callsOf(s);
      scenarioRuns += k;
    }
    // every scenario run is judged (rubric + final-state code checks); judgeRuns adds calibration judgements
    const judgeCalls = (scenarioRuns + st.judgeRuns) * judgeTimes + st.probes;
    const judgeUsd = (scenarioRuns + st.judgeRuns) * judgeTimes * judgeCallUsd() + st.probes * knownAnswerProbeUsd();
    const expected = agentUsd + judgeUsd;
    return { id: st.id, title: st.title, scenarioRuns, agentCalls: calls, judgeCalls, agentUsd, judgeUsd, expectedUsd: expected, capUsd: capOf(expected), gate: st.gate };
  });
  const sum = (f: (x: (typeof stages)[number]) => number) => stages.reduce((a, s) => a + f(s), 0);
  const runsPer = new Map<string, number>();
  for (const st of o.stages) for (const r of st.runs) runsPer.set(`${r.scenario}/${r.market}`, (runsPer.get(`${r.scenario}/${r.market}`) ?? 0) + r.variants);
  return {
    id: o.id,
    title: o.title,
    stages,
    scenarioRuns: sum((s) => s.scenarioRuns),
    agentCalls: sum((s) => s.agentCalls),
    judgeCalls: sum((s) => s.judgeCalls),
    agentUsd: sum((s) => s.agentUsd),
    judgeUsd: sum((s) => s.judgeUsd),
    expectedUsd: sum((s) => s.expectedUsd),
    hardCapUsd: Math.round(sum((s) => s.capUsd) * 10) / 10,
    agents: [...new Set(o.stages.flatMap((st) => st.runs.flatMap((r) => S.get(r.scenario)!.agents)))].sort(),
    promises: [...new Set(o.stages.flatMap((st) => st.runs.map((r) => S.get(r.scenario)!.promise)))],
    minRunsPerCell: Math.min(...runsPer.values()),
  };
}

/** One-sided 95% lower bound of a success rate when all n runs pass (Clopper-Pearson): 0.05^(1/n). */
export const lowerBoundAllPass = (nRuns: number) => Math.pow(0.05, 1 / nRuns);
/** Smallest n such that all-pass shows the rate is above p with 95% confidence. */
export const runsToShow = (p: number) => Math.ceil(Math.log(0.05) / Math.log(p));
