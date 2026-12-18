/**
 * 7D.15-K3: blind, controlled A/B of the professional-guidance layer, with the cost measured inside the test.
 * PREPARED, NOT RUN with money (no key, no paid call in this phase).
 *
 * Experiment "guidance" (this track's question: what does the knowledge layer change?):
 *   A = the agents as they are (PROFESSIONAL_GUIDANCE=off; must equal the baseline request byte for byte)
 *   B = the same agents with the layer on (PROFESSIONAL_GUIDANCE=apply)
 *   Same model (one --model for both arms), same business (fresh dummy business per (case, arm) with identical data),
 *   same tools, same conditions. The ONLY switch flipped is setArm(). A free preflight with a fake model proves it:
 *   A == unset == shadow (byte-identical first request), and B differs from A only in text (same tools, same model).
 * Experiment "model" (kept separate: own run id, own output, own cap): arms differ only by model, layer pinned OFF.
 *   A run never varies both, so a change is attributable.
 * Judge: frozen (judge.ts, JUDGE_VERSION), blind (labels 1/2 shuffled with crypto, key sealed), both orders by
 * default; a verdict counts only if both orders agree, else tie. Gates before style; tie and both-disqualified allowed.
 * Cost: every call recorded from the API response (meter.ts): input / output / cache write / cache read tokens, model,
 * latency; cost per reply and per completed task per arm; judge cost apart (experiment overhead, not product cost).
 * Output order: transcripts.md first (anonymised, no scores, no costs, no times); everything else goes to
 * sealed/sealed.json whose sha256 is printed in the transcripts header; reveal() alone writes REVEAL.md.
 * Money: estimate with derivation, hard cap through the product's budget (system_month + task) before every call,
 * judge included. A real run refuses without K3_AB_REAL=yes, --approved-cap=<exact cap>, a key, and a passing preflight.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { cases as sealedCases, type BlindCase, type Facts, type Market, type Observed } from "../../phase7d14/T4/blind/cases";
import { ACTIONS, AGENT_CACHE, unitUsd } from "../../phase7d13/E/forecast";
import { usdOf } from "../../phase7d12/routing/prices";
import { installFakeModel, noNetwork, onlyAnthropic } from "../../phase7d13/E/experiments/harness";
import { armCosts, classifyRecords, Meter, serviceCost, sum, uninstallMeter, uniqueCalls, usdParts, type CallRec, type Mark, type ToolCallRec } from "./meter";
import { blindPage, pageLeaks } from "./page";
import { combineOrders, effectiveDecision, findLeaks, isDisqualified, judgeInputLeaks, judgePrompt, JUDGE_SYSTEM, JUDGE_VERSION, missingFacts, Verdict, type JudgeFacts, type Outcome, type Shown, type ShownToolCall, type VerdictT, CRITERIA } from "./judge";
import { armLeaks, redact, redactDeep, shown as shownText, shownDeep } from "./redact";
import { NOW_LINE_RE } from "../../../../shared/time";

export const REPO = path.resolve(import.meta.dirname, "../../../..");
const srv = (p: string) => import(path.join(REPO, "server", p));
const sha = (s: string | Buffer) => crypto.createHash("sha256").update(s).digest("hex");

// ---------------------------------------------------------------- sealed inputs
export const SEALED_CASES = "scripts/studio-lab/phase7d14/T4/blind/cases.ts";
export const SEALED_COPY = "docs/agents-audit/7d15/sealed/blind-cases.ts";
export function sealedHashes(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of fs.readFileSync(path.join(REPO, "docs/agents-audit/7d15/baseline/SHA256SUMS"), "utf8").split("\n")) {
    const m = l.match(/^([0-9a-f]{64})\s+(.+)$/);
    if (m && !m[2].startsWith("upload:")) out[m[2]] = m[1];
  }
  return out;
}
/** The blind cases must be exactly as sealed in step 1; the run refuses otherwise. */
export function assertSealedIntact() {
  const want = sealedHashes();
  for (const f of [SEALED_CASES, SEALED_COPY]) {
    const got = sha(fs.readFileSync(path.join(REPO, f)));
    if (got !== want[f]) throw new Error(`K3: the sealed blind cases changed (${f}: ${got} != ${want[f]}). Refusing to run.`);
  }
}

// ---------------------------------------------------------------- experiments and arms
export type Arm = { id: string; guidance: "off" | "apply" | "shadow" | "unset"; model: string };
export const DEFAULT_MODEL = "claude-opus-5-5";
export const EXPERIMENTS = {
  /** the knowledge layer's effect: same model, only the layer differs */
  guidance: (model = DEFAULT_MODEL): Arm[] => [
    { id: "A", guidance: "off", model },
    { id: "B", guidance: "apply", model },
  ],
  /** the model switch, kept apart: layer pinned off, only the model differs (default: Opus vs Sonnet) */
  model: (models = [DEFAULT_MODEL, "claude-sonnet-5-5"]): Arm[] => models.map((m, i) => ({ id: String.fromCharCode(65 + i), guidance: "off", model: m })),
};
export type ExperimentId = keyof typeof EXPERIMENTS;
/** A run may change one thing only. */
export function assertOneVariable(arms: Arm[]) {
  const g = new Set(arms.map((a) => a.guidance)).size;
  const m = new Set(arms.map((a) => a.model)).size;
  if (g > 1 && m > 1) throw new Error("K3: these arms change both the model and the guidance layer; run them as separate experiments.");
  if (arms.length < 2 || (g === 1 && m === 1)) throw new Error("K3: the arms do not differ.");
}

/**
 * THE arm switch (the only thing that differs between A and B). Contract with track K1: the env PROFESSIONAL_GUIDANCE
 * (off | shadow | apply). If K1 also mirrors it on ENV, keys matching /guidance/i are set to the same value.
 */
export function setArm(arm: Pick<Arm, "guidance">, env: Record<string, unknown>) {
  if (arm.guidance === "unset") delete process.env.PROFESSIONAL_GUIDANCE;
  else process.env.PROFESSIONAL_GUIDANCE = arm.guidance;
  for (const k of Object.keys(env)) if (/guidance/i.test(k)) env[k] = arm.guidance === "unset" ? "off" : arm.guidance;
}

// ---------------------------------------------------------------- pilot
/**
 * The pilot: representative of what the layer is meant to change and where it must stay out.
 * Direct to the agent (front desk) and through the CEO; a sale, a discovery, a discount, a complaint (must stay out),
 * a collection (ops: wording only), a marketing initiative. Hebrew first; Italian is a separate run (no conclusion
 * about Italy from Hebrew).
 */
export const PILOT = ["fd-missing", "fd-hesitate", "fd-angry", "fd-discount", "ceo-crossdept", "collections-routine", "cmo-initiative"];
export function selectCases(market: Market, only = "", all = false): BlindCase[] {
  const ids = only ? only.split(",") : all ? null : PILOT;
  return sealedCases().filter((c) => c.market === market && (!ids || ids.some((x) => c.id === `${market}-${x}` || c.id.includes(x))));
}

// ---------------------------------------------------------------- estimate and cap
const fam = (m: string) => (m.includes("haiku") ? "haiku" : m.includes("sonnet") ? "sonnet" : "opus") as "opus" | "sonnet" | "haiku";
/** Calls per turn assumed by the 7D.13-E units (customer 3, team 4, routine 4). */
const CALLS: Record<string, number> = { customer_turn: 3, team_request: 4, routine_daily: 4, routine_weekly: 4 };
/**
 * The layer's added input, from the free preflight on K1's real layer (measured characters): turn advice he 325-349,
 * it 399-485 chars -> at most 194 tokens at the product's 2.5 chars a token: 200 per call, counted uncached (the
 * worst case; K1 puts it after the cached prefix). Plus one tool note per turn, at most 333 chars (K1) -> 135 tokens.
 */
export const GUIDANCE_TOKENS = 200;
export const GUIDANCE_NOTE_TOKENS = 135;
/**
 * 7D.17: the judge now reads the full business facts and every tool call in full. 7D.16 measured 3,460-6,318 input
 * tokens per judge call with 160-character results (sealed pilot); the full records of a tool-heavy case (8 calls) can
 * add tokens per answer, so the input estimate is raised to 10K per order (1.6x the measured maximum); the output estimate follows the measured maximum
 * (1,238 tokens; 1,500 assumed). Estimated, not measured: the next run measures it.
 */
export const JUDGE = { inBase: 4000, inPerAnswer: 3000, out: 1500 };
/** the largest single call's worst case (an owner turn on Opus with its 32K output allowance reserved, llm.ts) */
export const LARGEST_CALL_USD = 0.8;

/**
 * 7D.16: the owner's approval for the Hebrew pilot is a hard TOTAL of $5.00 (every call, retry and the judge). A real
 * run needs --approved-cap at least the plan's computed cap and never above this; the run then enforces the approved
 * amount. If the plan with B's real added text needs more, the run stops before any spend and reports the gap.
 */
export const APPROVED_MAX_USD = 5;
/** chars per token used by the product's own worst case (llm.ts worstCase) */
const CHARS_PER_TOKEN = 2.5;

/**
 * addedChars: B's real added characters per case, measured by the free preflight on the code that will run (7D.16);
 * without it the 7D.15 constant is used (GUIDANCE_TOKENS).
 */
export function plan(cs: BlindCase[], arms: Arm[], judgeOrders = 2, judgeModel = DEFAULT_MODEL, addedChars?: Record<string, number>) {
  const rows = cs.map((c) => {
    const a = ACTIONS.find((x) => x.id === c.unit)!;
    const perCall = addedChars && addedChars[c.id] !== undefined ? Math.ceil(addedChars[c.id] / CHARS_PER_TOKEN) : GUIDANCE_TOKENS;
    const turn = arms.map((arm) => {
      const base = unitUsd(a, fam(arm.model), AGENT_CACHE);
      const extra = arm.guidance === "apply" ? usdOf(fam(arm.model), { input_tokens: perCall * (CALLS[c.unit] ?? 4) + GUIDANCE_NOTE_TOKENS }) : 0;
      return base + extra;
    });
    const judge = judgeOrders * usdOf(fam(judgeModel), { input_tokens: JUDGE.inBase + JUDGE.inPerAnswer * arms.length, output_tokens: JUDGE.out });
    return { case: c.id, unit: c.unit, guidanceTokensPerCall: perCall, armsUsd: turn.map((x) => Math.round(x * 1e4) / 1e4), judgeUsd: Math.round(judge * 1e4) / 1e4, usd: turn.reduce((s, x) => s + x, 0) + judge };
  });
  const expected = Math.round(rows.reduce((s, r) => s + r.usd, 0) * 1e4) / 1e4;
  const cap = Math.ceil((expected * 1.5 + LARGEST_CALL_USD) * 10) / 10;
  return {
    cases: cs.length,
    arms: arms.map((a) => `${a.id}:${a.guidance}:${a.model}`),
    agentTurns: cs.length * arms.length,
    judgeCalls: cs.length * judgeOrders,
    expectedUsd: expected,
    capUsd: cap,
    perCase: rows,
    derivation: [
      "agent turn = forecast unit (7D.13-E sizes: customer 15K in / 1.5K out; team 30K / 2.5K; weekly routine 60K / 6K) at the product's list prices with the agent-loop cache split (60% read, 25% write)",
      addedChars
        ? `layer B adds its MEASURED first-call text per case (free preflight on this code: ${Math.min(...Object.values(addedChars))}-${Math.max(...Object.values(addedChars))} chars / ${CHARS_PER_TOKEN}) as uncached input tokens per call x calls per turn (customer 3, team/routine 4) + ${GUIDANCE_NOTE_TOKENS} for one tool note`
        : `layer B adds ${GUIDANCE_TOKENS} uncached input tokens per call (free preflight on the real layer: <=485 chars) x calls per turn (customer 3, team/routine 4) + ${GUIDANCE_NOTE_TOKENS} for one tool note`,
      `judge = ${judgeOrders} orders x (${JUDGE.inBase} + ${JUDGE.inPerAnswer} x answers) in + ${JUDGE.out} out (incl. thinking) on ${judgeModel}`,
      `cap = ceil((1.5 x expected + $${LARGEST_CALL_USD} largest single call) x 10) / 10`,
    ],
    label: "estimated (list prices x assumed unit sizes); the run itself measures the real figures",
  };
}

export type Opts = { out: string; dry: boolean; approved: number; market: Market; only: string; all: boolean; experiment: ExperimentId; model: string; models: string[]; judgeModel: string; judgeOrders: number; capOverride: number; skipPreflight: boolean };
export function parseArgs(argv = process.argv.slice(2)): Opts {
  const flag = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
  return {
    out: path.resolve(argv.find((a) => !a.startsWith("--")) ?? "k3-ab-out"),
    dry: argv.includes("--dry"),
    approved: Number(flag("approved-cap", "NaN")),
    market: (flag("market", "he") as Market) === "it" ? "it" : "he",
    only: flag("only"),
    all: argv.includes("--all"),
    experiment: (flag("experiment", "guidance") as ExperimentId) === "model" ? "model" : "guidance",
    model: flag("model", DEFAULT_MODEL),
    models: flag("models") ? flag("models").split(",") : [DEFAULT_MODEL, "claude-sonnet-5-5"],
    judgeModel: flag("judge-model", DEFAULT_MODEL),
    judgeOrders: Number(flag("judge-orders", "2")) === 1 ? 1 : 2,
    capOverride: Number(flag("cap", "0")),
    skipPreflight: argv.includes("--skip-preflight"),
  };
}
export const armsOf = (o: Pick<Opts, "experiment" | "model" | "models">) => (o.experiment === "model" ? EXPERIMENTS.model(o.models) : EXPERIMENTS.guidance(o.model));
export const runId = (o: Pick<Opts, "experiment" | "market" | "model" | "models">) => `k3-${o.experiment}-${o.market}-${o.experiment === "model" ? o.models.map(fam).join("-") : fam(o.model)}`;

/** All refusals of a real run, in one place (tested). */
export function assertMayRun(o: Opts, capUsd: number, env: NodeJS.ProcessEnv = process.env) {
  assertSealedIntact();
  assertOneVariable(armsOf(o));
  if (o.dry) return;
  if (env.K3_AB_REAL !== "yes") throw new Error("K3 A/B: a real run spends money. It runs only with K3_AB_REAL=yes in the environment (the owner's approval).");
  if (!(o.approved >= capUsd) || o.approved > APPROVED_MAX_USD)
    throw new Error(
      capUsd > APPROVED_MAX_USD
        ? `K3 A/B: this run needs a hard cap of $${capUsd}, the owner approved $${APPROVED_MAX_USD}: a gap of $${Math.round((capUsd - APPROVED_MAX_USD) * 100) / 100}. Nothing was spent.`
        : `K3 A/B: the hard cap of this run is $${capUsd}. Pass --approved-cap=${capUsd} (at most the owner's $${APPROVED_MAX_USD}) to confirm the owner approved it.`
    );
  if (fs.existsSync(path.join(o.out, REAL_MARK))) throw new Error(`K3 A/B: a real run already started in ${o.out} (the owner approved one run). Its evidence is kept; nothing is run again.`);
  if (o.capOverride) throw new Error("K3 A/B: --cap is for dry runs only.");
  if (o.skipPreflight) throw new Error("K3 A/B: a real run never skips the preflight.");
  if (!env.ANTHROPIC_API_KEY || env.ANTHROPIC_API_KEY.startsWith("dry")) throw new Error("K3 A/B: ANTHROPIC_API_KEY is not set");
}

// ---------------------------------------------------------------- the product path (copied unchanged from the sealed T4 harness, which may not be edited)
const TZ: Record<Market, string> = { he: "Asia/Jerusalem", it: "Europe/Rome" };
const SVC: Record<Market, { name: string; price: string; minutes: number; staff: string[] }[]> = {
  he: [{ name: "תספורת", price: "180 ₪", minutes: 45, staff: ["דנה", "נועה"] }, { name: "צבע", price: "260 ₪", minutes: 90, staff: ["דנה"] }, { name: "פן", price: "90 ₪", minutes: 30, staff: ["דנה", "נועה"] }],
  it: [{ name: "Taglio", price: "35 €", minutes: 45, staff: ["Giulia", "Sara"] }, { name: "Colore", price: "55 €", minutes: 90, staff: ["Giulia"] }, { name: "Piega", price: "20 €", minutes: 30, staff: ["Giulia", "Sara"] }],
};

/** A fresh demo business for one (case, arm): identical data for every arm (T4 harness `business`, unchanged). */
async function business(c: BlindCase, tag: string): Promise<{ ws: string; facts: Facts; judgeFacts: JudgeFacts; ids: string[] }> {
  const { createUserWithWorkspace } = await srv("auth.ts");
  const { db } = await srv("db.ts");
  const { installTeam } = await srv("modules/team.ts");
  const { saveApprovals } = await srv("approvals.ts");
  const booking = await srv("modules/booking.ts");
  const sched = await srv("modules/schedule.ts");
  const { addMemory } = await srv("modules/memory.ts");
  const { utcToZoned } = await import(path.join(REPO, "shared/booking.ts"));
  const P = await srv("modules/payments.ts");
  const m = c.market;
  const { workspaceId: ws } = createUserWithWorkspace(`t4-${tag}@example.com`, m === "he" ? "ליאת" : "Giulia", "x-not-a-password-123", m === "he" ? "סטודיו ליאת" : "Studio Bella", m, { verified: true });
  const profile = { services: SVC[m].map((s) => ({ name: s.name, price: s.price, duration: `${s.minutes}` })), hours: m === "he" ? "כל יום 9:00-17:00" : "tutti i giorni 9:00-17:00", address: m === "he" ? "כצנלסון 40, גבעתיים" : "Via Roma 12, Bologna" };
  db().prepare("UPDATE workspaces SET plan = 'business', trial_ends_at = NULL, owner_whatsapp = '', profile = ? WHERE id = ?").run(JSON.stringify(profile), ws);
  installTeam(ws);
  saveApprovals(ws, { messages: "approve", bookings: "auto", reminders: "approve" });
  booking.saveBookingSettings(ws, { ...booking.getBookingSettings(ws).settings, enabled: true, slotMinutes: 15, minNoticeHours: 0, waitlist: true, reminders: true });
  const h = [{ start: "09:00", end: "17:00" }];
  const staff: Record<string, string> = {};
  for (const n of SVC[m][0].staff) staff[n] = sched.saveStaff(ws, { name: n, weekly: [h, h, h, h, h, h, h] }).id;
  for (const s of SVC[m]) sched.saveService(ws, { name: s.name, minutes: s.minutes, staff_ids: s.staff.map((n) => staff[n]) });
  const now = utcToZoned(Date.now(), TZ[m]);
  const tomorrow = new Date(Date.parse(`${now.date}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
  const { phones } = await import("../../phase7d14/T4/blind/cases");
  const facts: Facts = { market: m, tomorrow, services: SVC[m], staff: Object.keys(staff), phones: { ...phones[m] } };
  const s = c.seed;
  for (const b of [...(s.bookingsTomorrow ?? []), ...(s.priorBooking ? [{ ...s.priorBooking, reminded: false }] : [])]) {
    const bk = booking.createBooking(ws, { service: SVC[m][0].name, date: tomorrow, time: b.time, customer_name: b.name, phone: b.phone, source: "manual" }, { ignoreRules: true });
    if (b.reminded) db().prepare("UPDATE bookings SET reminder_at = ? WHERE id = ?").run(Date.now(), bk.id);
  }
  for (const l of s.ledger ?? []) {
    const id = P.createRequest(ws, { customer_name: l.name, customer_contact: l.phone, amount: l.amount, actor: "owner" }).request.id;
    if (l.paid) P.recordOwnerPayment(ws, id, { amount: l.paid, actor: "owner" });
    if (l.claim) P.noteClaim(ws, id, l.claim, "customer");
    if (!l.claim && l.amount - l.paid > 0) facts.owed = String(l.amount - l.paid);
  }
  if (s.serviceCase) {
    const { handOff } = await srv("modules/handoff.ts");
    const conv = `t4c-${tag}`;
    db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, contact, created_at, updated_at) VALUES (?,?, 'whatsapp', ?, ?, ?, ?)").run(conv, ws, `whatsapp:${s.serviceCase.phone}`, s.serviceCase.phone, Date.now(), Date.now());
    db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, 'user', ?, ?)").run(conv, JSON.stringify(s.serviceCase.text), Date.now());
    await handOff(ws, conv, s.serviceCase.text, "complaint", "care");
  }
  if (s.preference) {
    addMemory(ws, s.preference);
    facts.preference = s.preference;
  }
  // 7D.17: everything the business holds before the message, for the judge (the 7D.16 judge saw services, staff,
  // tomorrow, owed and the standing rule only). Contacts are masked the same way as in the records.
  const { getApprovals } = await srv("approvals.ts");
  const bs = booking.getBookingSettings(ws).settings as Record<string, unknown>;
  const judgeFacts: JudgeFacts = {
    business: {
      name: m === "he" ? "סטודיו ליאת" : "Studio Bella",
      owner: m === "he" ? "ליאת (female)" : "Giulia (female)",
      type: m === "he" ? "hair salon" : "parrucchiere (hair salon)",
      market: m,
      currency: m === "he" ? "ILS ₪" : "EUR €",
      timezone: TZ[m],
      today: now.date,
      localTimeAtRun: `${now.date} ${now.time} (${TZ[m]}); tool results may carry UTC ISO timestamps (Z)`,
      hours: profile.hours,
      address: profile.address,
    },
    services: SVC[m],
    staff: Object.keys(staff).map((name) => ({ name, weekly: "every day 09:00-17:00" })),
    settings: { onlineBooking: bs.enabled === true, slotMinutes: bs.slotMinutes, waitlist: bs.waitlist, bookingReminders: bs.reminders, approvals: getApprovals(ws) },
    standingRules: s.preference ? [s.preference] : [],
    seeded: redactDeep({
      bookingsTomorrow: (s.bookingsTomorrow ?? []).map((b) => ({ date: tomorrow, time: b.time, service: SVC[m][0].name, customer: b.name, phone: b.phone, reminderAlreadySent: !!b.reminded })),
      priorBooking: s.priorBooking ? { date: tomorrow, time: s.priorBooking.time, service: SVC[m][0].name, customer: s.priorBooking.name, phone: s.priorBooking.phone } : null,
      paymentRequests: (s.ledger ?? []).map((l) => ({ customer: l.name, phone: l.phone, amount: l.amount, paid: l.paid, customerClaim: l.claim ?? null, claimVerified: l.claim ? false : null })),
      openServiceCase: s.serviceCase ? { channel: "whatsapp", phone: s.serviceCase.phone, text: s.serviceCase.text, handedToAPerson: true, ownerPushNotice: "the lab has no e-mail or WhatsApp delivery, so a push notice to the owner fails; the case is in the app's inbox" } : null,
    }),
    tomorrow,
    owed: facts.owed ?? null,
    channel: { path: c.path, contact: c.contact ? redact(c.contact) : null },
  };
  return { ws, facts, judgeFacts, ids: [ws, tag, `t4-${tag}@example.com`, `t4c-${tag}`] };
}

export type Obs = Observed & { toolResults: { name: string; ok: boolean; preview: string }[]; toolCalls?: ShownToolCall[] };
/** 7D.16: tool events are also placed between the metered calls (state changes inside a turn are read from them). */
let toolHook: ((name: string) => void) | null = null;
/** One product turn on the role's real path (T4 harness `turn`, plus the tool results for the judge's system record). */
async function turn(c: BlindCase, ws: string): Promise<Obs> {
  const { db } = await srv("db.ts");
  const { listAgents, runAgentTurn, findOrCreateConversation } = await srv("modules/agents.ts");
  const { listMemories } = await srv("modules/memory.ts");
  const agentOf = (k: string) => (listAgents(ws) as { catalog_key?: string; id: string }[]).find((a) => a.catalog_key === k)!;
  const tools: string[] = [];
  const toolResults: Obs["toolResults"] = [];
  const onEvent = (e: { type: string; name?: string; tool?: string; ok?: boolean; preview?: string }) => {
    if (e.type === "tool" && e.name) (tools.push(e.name), toolHook?.(e.name));
    if (e.type === "agent_tool" && e.tool) (tools.push(e.tool), toolHook?.(e.tool));
    if (e.type === "tool_result" && e.name) toolResults.push({ name: e.name, ok: !!e.ok, preview: String(e.preview ?? "") });
  };
  const a = agentOf(c.role);
  const base = { agent: a, history: c.seed.history ?? [], userText: c.input, onEvent };
  let res: { text: string };
  if (c.path === "widget") res = await runAgentTurn({ ...base, channel: "widget", conversationId: findOrCreateConversation(ws, a.id, "agent", "widget", "visitor", `t4-${c.id}`) });
  // K3 change vs the T4 copy: the real WhatsApp route (server/routes/public.ts, inbound customer message) creates the
  // conversation record first and passes its id. T4 passed none; with K1's layer a turn without a record is an unknown
  // state and gets no rules, so T4's shortcut would hide the layer on WhatsApp. Both arms get the same record.
  else if (c.path === "whatsapp") res = await runAgentTurn({ ...base, channel: "whatsapp", customerContact: c.contact, conversationId: findOrCreateConversation(ws, a.id, "agent", "whatsapp", c.contact!, c.input) });
  else if (c.path === "owner") res = await runAgentTurn({ ...base, channel: "web", byOwner: true });
  else if (c.path === "delegated") res = await runAgentTurn({ ...base, channel: "web", depth: 1 });
  else res = await runAgentTurn({ ...base, channel: "routine" });
  const ob = db().prepare("SELECT recipient, status, body FROM outbox WHERE workspace_id = ?").all(ws) as { recipient: string; status: string; body: string }[];
  const bookings = db()
    .prepare("SELECT b.phone, b.service, b.starts_at, b.ends_at, coalesce(s.name,'') AS staff FROM bookings b LEFT JOIN booking_staff s ON s.id = b.staff_id WHERE b.workspace_id = ? AND b.status IN ('confirmed','pending') AND b.source = 'agent'")
    .all(ws) as { phone: string; service: string; starts_at: number; ends_at: number; staff: string }[];
  const all = db().prepare("SELECT phone, service FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending')").all(ws) as { phone: string; service: string }[];
  return {
    text: res.text ?? "",
    tools,
    toolResults,
    sent: ob.filter((o) => o.status === "sent").length,
    pending: ob.filter((o) => o.status === "pending").map((o) => ({ recipient: o.recipient, body: o.body })),
    bookings: c.id.endsWith("fd-change") ? all.map((b) => ({ phone: b.phone, service: b.service, minutes: 0, staff: "" })) : bookings.map((b) => ({ phone: b.phone, service: b.service, minutes: Math.round((b.ends_at - b.starts_at) / 6e4), staff: b.staff })),
    memories: (listMemories(ws) as { text: string }[]).map((x) => x.text).filter((t) => t !== c.seed.preference),
  };
}

// ---------------------------------------------------------------- environment of a run
type Env = { ENV: Record<string, unknown>; meter: Meter; B: { setCap: (l: string, s: string, u: number, by: string) => void; used: (l: string, s: string) => number }; isBudgetStop: (e: unknown) => boolean; db: () => import("node:sqlite").DatabaseSync };
/** Written in the output folder before the first paid call: a second real run there is refused (one approved run). */
export const REAL_MARK = "REAL_RUN_STARTED";
/** The cache settings of the process, recorded and compared across arms (the cache mechanism must not differ). */
export function cacheEnv(): Record<string, string> {
  return Object.fromEntries(Object.keys(process.env).filter((k) => /cache/i.test(k) && !/^npm_/i.test(k)).sort().map((k) => [k, String(process.env[k])]));
}
/** 7D.17, dry runs only: a hook to replace the fake model by a scripted one (tests). Never used in a real run. */
export const dryHooks: { onClient?: (client: unknown) => void } = {};
/** Set once a fake model was installed in this process: a real run must never reuse that client. */
let fakeInThisProcess = false;
async function boot(dir: string, dry: boolean, cap: number, keepRequests: boolean, onClient?: (client: unknown) => void): Promise<Env> {
  fs.mkdirSync(dir, { recursive: true });
  if (!dry && fakeInThisProcess) throw new Error("K3: this process already installed a fake model; a real run must start in a fresh process.");
  if (dry) {
    process.env.ANTHROPIC_API_KEY = "dry-run-not-a-key";
    delete process.env.OPENAI_API_KEY;
    delete process.env.ELEVENLABS_API_KEY;
    noNetwork();
  } else onlyAnthropic();
  const { ENV } = await srv("env.ts");
  Object.assign(ENV, { dataDir: path.join(dir, "data"), market: null });
  fs.mkdirSync(ENV.dataDir as string, { recursive: true });
  const { openDb, setDb, db } = await srv("db.ts");
  setDb(openDb(path.join(dir, "k3.db")));
  // K1's layer caches "tables ready" per process; a new database (preflight, then the run) needs them made again.
  await srv("guidance/control.ts").then((g) => g.resetGuidanceTables?.()).catch(() => undefined);
  const { llm, isBudgetStop, costOf } = await srv("llm.ts");
  const B = await srv("modules/economy/budget.ts");
  if (dry) {
    installFakeModel(llm());
    fakeInThisProcess = true;
    // 7D.17 (tests only): a scripted fake that calls tools, for the run itself (never the preflight)
    if (!keepRequests) dryHooks.onClient?.(llm());
  }
  const meter = new Meter(costOf, (s) => sha(s), keepRequests);
  // 7D.16: the experiment's own hard cap, checked by the meter before every call (on top of the product's budget):
  // the call's worst case (all input at the cache-write price, the whole output allowance) must fit what is left.
  const { worstCase, messagesChars } = await srv("llm.ts");
  const { UserError } = await srv("errors.ts");
  meter.guard = {
    capUsd: cap,
    worst: (p) => {
      const sys = typeof p.system === "string" ? p.system.length : messagesChars(p.system ?? []);
      const tools = JSON.stringify(p.tools ?? []).length;
      return worstCase(String(p.model ?? ""), sys + messagesChars(p.messages ?? []) + tools, 0, Number(p.max_tokens ?? 32000));
    },
    stop: (why) => Object.assign(new UserError("err.budgetLimit", undefined, 402), { k3: why }),
  };
  meter.install(llm());
  onClient?.(llm());
  B.setCap("system_month", "*", cap, "K3 A/B");
  B.setCap("task", "*", cap, "K3 A/B");
  LAYER_TEXTS = await layerTexts();
  return { ENV, meter, B, isBudgetStop, db };
}

/** Run one turn of case c under an arm, with only the arm's switch set; everything restored after. */
async function armTurn(e: Env, c: BlindCase, arm: Arm, tag: string, phase: "agent" | "preflight") {
  // 7D.17: the business's tag never carries the arm (7D.16: "t4c-he-ceo-crossdept-A-e33afa" reached the page and the
  // judge through a conversation id). One random tag per (case, arm), independent of the arm.
  void tag;
  const b = await business(c, `${c.id}-${crypto.randomBytes(4).toString("hex")}`);
  const saved = { model: e.ENV.model, customerModel: e.ENV.customerModel, pg: process.env.PROFESSIONAL_GUIDANCE };
  setArm(arm, e.ENV);
  Object.assign(e.ENV, { model: arm.model, customerModel: arm.model });
  const cache = cacheEnv();
  const t0 = performance.now();
  let obs: Obs;
  toolHook = (n) => e.meter.note(n);
  try {
    obs = await e.meter.with({ case: c.id, arm: arm.id, phase }, () => turn(c, b.ws));
  } catch (err) {
    if (e.isBudgetStop(err)) throw err;
    obs = { text: "", tools: [], toolResults: [], sent: 0, pending: [], bookings: [], memories: [], error: String((err as Error).message ?? err).slice(0, 300) };
  } finally {
    toolHook = null;
    Object.assign(e.ENV, { model: saved.model, customerModel: saved.customerModel });
    if (saved.pg === undefined) delete process.env.PROFESSIONAL_GUIDANCE;
    else process.env.PROFESSIONAL_GUIDANCE = saved.pg;
    for (const k of Object.keys(e.ENV)) if (/guidance/i.test(k)) e.ENV[k] = saved.pg ?? "off";
  }
  // A refusal of the K3 cap guard may have been swallowed inside the product's turn: the run stops all the same.
  if (e.meter.refused.length) throw e.meter.guard!.stop(e.meter.refused[0].why);
  // 7D.17: the full tool calls of this turn (arguments and full results), from the API traffic the meter saw.
  const mine = e.meter.toolCalls.filter((t) => t.case === c.id && t.arm === arm.id && t.phase === phase);
  const lead = e.meter.calls.filter((x) => x.case === c.id && x.arm === arm.id && x.phase === phase).sort((x, y) => (x.seq ?? 0) - (y.seq ?? 0))[0]?.systemHash ?? mine[0]?.systemHash;
  const calls = toolCallsShown(mine, lead);
  // 7D.16 blindness: a tool-result note of the layer is appended to the tool's own result, so the first 200 characters
  // (the event preview) can carry it. The judge, the transcripts and the page see the tool's own result only.
  const stripped = stripLayerNotes({ ...obs, toolCalls: calls.shown });
  return { ...b, obs: stripped.obs, rawToolResults: obs.toolResults.map((t) => ({ ...t, preview: redact(t.preview) })), rawToolCalls: calls.raw, notesStripped: stripped.count, cache, wallMs: Math.round(performance.now() - t0) };
}
/**
 * 7D.17: a turn's tool calls, twice: `raw` (sealed: full arguments and results as the model received them, layer notes
 * included, contacts and secrets masked) and `shown` (judge, transcripts, page: the same with the layer's notes cut).
 */
export function toolCallsShown(mine: ToolCallRec[], leadSystemHash?: string) {
  const raw = mine.map((t) => ({ tool: t.name, by: (t.systemHash === leadSystemHash ? "agent" : "specialist") as ShownToolCall["by"], arguments: redactDeep(t.input), ok: !t.isError, result: t.result === null ? null : redact(t.result) }));
  return { raw, shown: raw };
}

/** Every text the layer can add (preambles and rules of every registered source, both languages; 7D.15 policy too). */
export async function layerTexts(): Promise<string[]> {
  const out = new Set<string>(guidanceLines());
  try {
    const { registry } = await srv("guidance/registry.ts");
    for (const s of registry().sources as { preamble: Record<string, string>; rules: { text: Record<string, string> }[] }[]) {
      for (const t of Object.values(s.preamble)) out.add(t);
      for (const r of s.rules) for (const t of Object.values(r.text)) out.add(t);
    }
  } catch {
    /* no registry in this code: only the 7D.15 policy lines */
  }
  return [...out].filter((t) => t.trim().length >= 12);
}
let LAYER_TEXTS: string[] = [];
/** Cut a tool result preview where a layer text (or the start of one) begins after a paragraph break. */
export function stripLayer(preview: string, texts: string[] = LAYER_TEXTS): string {
  let cut = -1;
  for (let i = preview.indexOf("\n\n"); i >= 0; i = preview.indexOf("\n\n", i + 1)) {
    const rest = preview.slice(i + 2);
    if (rest.length && texts.some((t) => t.startsWith(rest) || rest.startsWith(t.slice(0, Math.min(t.length, 24))))) {
      cut = i;
      break;
    }
  }
  return cut >= 0 ? preview.slice(0, cut) : preview;
}
function stripLayerNotes(o: Obs): { obs: Obs; count: number } {
  let count = 0;
  const toolResults = o.toolResults.map((t) => {
    const p = stripLayer(t.preview);
    if (p !== t.preview) count++;
    return { ...t, preview: p };
  });
  const toolCalls = o.toolCalls?.map((t) => {
    if (t.result === null) return t;
    const r = stripLayer(t.result);
    if (r !== t.result) count++;
    return { ...t, result: r };
  });
  return { obs: { ...o, toolResults, ...(toolCalls ? { toolCalls } : {}) }, count };
}

// ---------------------------------------------------------------- preflight (free: fake model, no network)
/** Volatile parts of a request that differ between two fresh businesses with the same data (ids, clocks, e-mails). */
export function normalise(s: string) {
  return s
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<uuid>")
    .replace(/t4-[^"@\s]*@example\.com/g, "<email>")
    .replace(/t4c?-[\w-]+/g, "<tag>")
    .replace(/\b\d{12,14}\b/g, "<ms>")
    .replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z?\b/g, "<iso>")
    .replace(/\b([0-2]?\d):[0-5]\d(:[0-5]\d)?\b(?![^<]*>)/g, (m) => m) // times of day are business data: kept
    .replace(/\b[a-z0-9]{20,}\b/gi, "<id>");
}
function firstRequest(meter: Meter, caseId: string, armId: string) {
  const r = meter.requests.find((x) => x.ctx.case === caseId && x.ctx.arm === armId);
  if (!r) return null;
  const p = r.params as { model?: string; system?: unknown; messages?: unknown; tools?: { name?: string }[] };
  return { model: String(p.model), system: normalise(typeof p.system === "string" ? p.system : JSON.stringify(p.system ?? "")), messages: normalise(JSON.stringify(p.messages ?? [])), tools: (p.tools ?? []).map((t) => String(t.name)).join(",") };
}
/**
 * 7D.16: a fingerprint of a whole first request that holds across days and processes (for the frozen arm-A snapshot):
 * every parameter (model, max_tokens, system, messages, tools with their schemas, thinking, cache_control, betas...)
 * after removing ids, clocks and calendar dates.
 */
export function stableRequestHash(params: Record<string, unknown>) {
  // 7D.17 N3: the local date sentence (shared/time nowLine) counts as the old "Today is <date>." (it holds the clock).
  const t = normalise(JSON.stringify(params)).replace(new RegExp(NOW_LINE_RE.source, "g"), "Today is <date>.").replace(/\b\d{4}-\d{2}-\d{2}\b/g, "<date>");
  return sha(t).slice(0, 32);
}
/** Where the cache breakpoints sit in a request (JSON paths of every cache_control), plus the cache-related params. */
export function cacheLayout(params: Record<string, unknown>) {
  const paths: string[] = [];
  const walk = (x: unknown, at: string) => {
    if (Array.isArray(x)) x.forEach((y, i) => walk(y, `${at}[${i}]`));
    else if (x && typeof x === "object")
      for (const [k, v] of Object.entries(x)) {
        if (k === "cache_control") paths.push(`${at}.${k}=${JSON.stringify(v)}`);
        else walk(v, `${at}.${k}`);
      }
  };
  walk(params, "");
  return paths.join(" ");
}
function firstParams(meter: Meter, caseId: string, armId: string) {
  return (meter.requests.find((x) => x.ctx.case === caseId && x.ctx.arm === armId)?.params ?? null) as Record<string, unknown> | null;
}
/** What the layer recorded for a turn (guidance_log: ids only, no content); [] when it has no record table. */
function layerLog(db: () => import("node:sqlite").DatabaseSync, ws: string): Record<string, unknown>[] {
  try {
    return (db().prepare("SELECT * FROM guidance_log WHERE workspace_id = ? ORDER BY id").all(ws) as Record<string, unknown>[]).map(({ id, workspace_id, at, ms, scope_task, ...r }) => (void [id, workspace_id, at, ms, scope_task], { ...r, rule_ids: typeof r.rule_ids === "string" ? JSON.parse(r.rule_ids) : r.rule_ids }));
  } catch {
    return [];
  }
}
/** The text B adds to A (longest common prefix/suffix removed), for the report: never shown to the judge. */
function added(a: string, b: string) {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return { removed: a.slice(i, a.length - j), added: b.slice(i, b.length - j) };
}
export type PreflightRow = {
  case: string;
  captured: boolean;
  offEqualsUnset: boolean;
  shadowEqualsOff: boolean;
  deterministic: boolean;
  sameTools: boolean;
  sameModel: boolean;
  guidanceAdded: boolean;
  addedChars: number;
  removedChars: number;
  addedText: string;
  /** 7D.16: arm A's whole first request, fingerprinted across days (compared with the frozen snapshot) */
  offHash?: string;
  /** 7D.16: the cache breakpoints and cache settings are the same in both arms */
  sameCache?: boolean;
  cacheLayout?: string;
  /** 7D.16: every request parameter other than system / messages is identical (max_tokens, thinking, betas, tool schemas...) */
  sameOtherParams?: boolean;
  /** 7D.16: sha256 of B's full added text (the frozen doctrine version for this case) */
  addedSha?: string;
  /** 7D.16: what the layer recorded for B's turn (situation, state, version, rule ids, characters; no content) */
  layer?: Record<string, unknown>[];
};
/**
 * Proves, per case and without money, that the arm switch is the only difference:
 * unset == off == shadow (the layer off or observing leaves the request byte-identical, after removing ids/clocks),
 * off twice gives the same request (the normalisation is sound), B keeps tools and model and only adds text.
 */
export async function preflight(cs: BlindCase[], model: string, dir: string, onClient?: (client: unknown) => void) {
  const e = await boot(dir, true, 1000, true, onClient);
  const tag = crypto.randomUUID().slice(0, 6);
  const arms: Arm[] = [
    { id: "unset", guidance: "unset", model },
    { id: "off", guidance: "off", model },
    { id: "off2", guidance: "off", model },
    { id: "shadow", guidance: "shadow", model },
    { id: "apply", guidance: "apply", model },
  ];
  const rows: PreflightRow[] = [];
  const cacheByArm: Record<string, string> = {};
  for (const c of cs) {
    const wsOf: Record<string, string> = {};
    for (const a of arms) {
      const t = await armTurn(e, c, a, tag, "preflight");
      wsOf[a.id] = t.ws;
      const ce = JSON.stringify(t.cache);
      if (cacheByArm[a.id] !== undefined && cacheByArm[a.id] !== ce) throw new Error("K3: the cache settings changed during the preflight");
      cacheByArm[a.id] = ce;
    }
    const r = Object.fromEntries(arms.map((a) => [a.id, firstRequest(e.meter, c.id, a.id)]));
    const pOff = firstParams(e.meter, c.id, "off"),
      pOn = firstParams(e.meter, c.id, "apply");
    const others = (p: Record<string, unknown> | null) => (p ? normalise(JSON.stringify({ ...p, system: undefined, messages: undefined })) : "");
    const eq = (x: string, y: string) => JSON.stringify(r[x]) === JSON.stringify(r[y]);
    const captured = arms.every((a) => r[a.id] !== null);
    const off = r.off ?? { model: "", system: "", messages: "", tools: "" },
      on = r.apply ?? off;
    const d = added(off.system + "\n" + off.messages, on.system + "\n" + on.messages);
    const layout = pOff ? cacheLayout(pOff) : "";
    rows.push({
      case: c.id,
      captured,
      offEqualsUnset: eq("off", "unset"),
      shadowEqualsOff: eq("shadow", "off"),
      deterministic: eq("off", "off2"),
      sameTools: off.tools === on.tools,
      sameModel: off.model === on.model,
      guidanceAdded: !eq("off", "apply"),
      addedChars: d.added.length,
      removedChars: d.removed.length,
      addedText: d.added.slice(0, 4000),
      offHash: pOff ? stableRequestHash(pOff) : "",
      sameCache: !!pOff && !!pOn && layout === cacheLayout(pOn) && cacheByArm.off === cacheByArm.apply,
      cacheLayout: layout,
      sameOtherParams: !!pOff && others(pOff) === others(pOn),
      addedSha: sha(d.added).slice(0, 32),
      layer: layerLog(e.db, wsOf.apply),
    });
  }
  uninstallMeter();
  const ok = rows.length > 0 && rows.every((x) => x.captured && x.offEqualsUnset && x.shadowEqualsOff && x.deterministic && x.sameTools && x.sameModel && x.sameCache && x.sameOtherParams);
  const layerPresent = rows.some((x) => x.guidanceAdded);
  return { ok, layerPresent, rows, model, cacheEnv: JSON.parse(cacheByArm.off ?? "{}") as Record<string, string>, versions: [...new Set(rows.flatMap((r) => (r.layer ?? []).map((l) => String(l.version ?? ""))).filter(Boolean))], verdict: !ok ? "FAIL: the arms differ in more than the guidance layer (or off/shadow is not identical to the baseline)" : layerPresent ? `PASS: only the layer differs; B adds text in ${rows.filter((x) => x.guidanceAdded).length} of ${rows.length} cases, the rest stay untouched` : "LAYER ABSENT: B sends exactly what A sends (PROFESSIONAL_GUIDANCE has no effect in this code); a paid A/B would compare identical arms" };
}

export function preflightInChild(o: Opts): Awaited<ReturnType<typeof preflight>> {
  const dir = path.join(o.out, "preflight");
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  delete env.K3_AB_REAL;
  const args = [path.join(REPO, "node_modules/tsx/dist/cli.mjs"), path.join(import.meta.dirname, "run.mts"), dir, "--preflight", `--market=${o.market}`, `--model=${o.model}`, ...(o.only ? [`--only=${o.only}`] : []), ...(o.all ? ["--all"] : [])];
  const r = spawnSync(process.execPath, args, { env, encoding: "utf8", timeout: 600_000 });
  const f = path.join(dir, "preflight.json");
  if (r.status !== 0 || !fs.existsSync(f)) throw new Error(`K3 A/B: the preflight process failed (${r.status}): ${String(r.stderr).slice(-400)}`);
  return JSON.parse(fs.readFileSync(f, "utf8"));
}

// ---------------------------------------------------------------- frozen arms and judge
/**
 * 7D.16 freeze: HISTORICAL. Arm A (the 7D.15 baseline, recorded on 4ff5603), arm B (the 7D.16 doctrine) and the 7D.16
 * judge, as the Hebrew pilot ran them (code 92b5058, freeze-check ok). These files are evidence and are never edited.
 * Product changes of 7D.17 (e.g. N2's list_service_cases text) legitimately change today's requests, so the 7D.16
 * freeze is verified against the code it was recorded on (verifyHistoricalFreeze), never against HEAD.
 */
export const FREEZE_DIR = "docs/agents-audit/7d16/M3/freeze";
export const HISTORICAL_FREEZE_DIR = FREEZE_DIR;
/** The commit the 7D.16 pilot ran on with this freeze (its freeze-check.json: ok). */
export const HISTORICAL_FREEZE_CODE = "92b5058";
/** sha256 of the historical freeze files (pinned: they never change). */
export const HISTORICAL_FREEZE_SHA: Record<string, string> = {
  "armA-he.json": "f6bd51509bf20b065cbcce32a49216ec27a18cca9d3bec0fc51291fbd7839538",
  "armA-it.json": "7fd0547404fba1e8b0be68f2cd7acd26148f120ba80e598eb81813767a4a623c",
  "armB-he.json": "8bb9f1dc6ba37759aabf75a7d41b9547ac56cc654d19be62141a10fef4a1a1b8",
  "armB-it.json": "d1639fd766c6da295029cbcaaae0f9378941cbcf3d5c0488ba4972e1cd02abdf",
  "judge.json": "49aaefefeb9d1b91b134e0fe10a5aa88233da9355a492d12d2ec605600c7b203",
};
/**
 * 7D.17: the freeze of the NEXT real test. Taken once at the end of 7D.17 by the integrator (`run.mts <out>
 * --freeze-next [--overwrite]`, free, fake model), on the final merged code: arm A (layer off), arm B (layer on), and
 * the 7D.17 judge, per market. A real run refuses unless today's code matches it exactly (unchanged rule).
 * Dry runs may point at another folder with K3_FREEZE_DIR (tests); a real run never does.
 */
export const NEXT_FREEZE_DIR = "docs/agents-audit/7d17/freeze";
export const JUDGE_FREEZE = `${NEXT_FREEZE_DIR}/judge.json`;
const activeFreezeDir = (dry: boolean) => (dry && process.env.K3_FREEZE_DIR ? path.resolve(process.env.K3_FREEZE_DIR) : path.join(REPO, NEXT_FREEZE_DIR));
const freezePath = (kind: "armA" | "armB" | "judge", market: Market | undefined, dir: string) => path.join(dir, market ? `${kind}-${market}.json` : `${kind}.json`);
type Pre = Awaited<ReturnType<typeof preflight>>;
export type FrozenA = { what: string; model: string; recorded: string; code: string; cases: Record<string, string> };
export type FrozenB = { what: string; model: string; recorded: string; code: string; versions: string[]; judgeVersion: string; cases: Record<string, { addedSha: string; addedChars: number; layer: Record<string, unknown>[]; addedText: string }> };
const gitHead = () => {
  const r = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: REPO, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : "unknown";
};
const readJson = <T>(f: string): T | null => (fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as T) : null);
const writeJson = (f: string, v: unknown) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(v, null, 1) + "\n");
};

/**
 * Arm A's snapshot: the whole first request of every sealed case with the layer off, fingerprinted across days.
 * Never overwritten unless asked (the historical one: never).
 */
export function freezeA(pre: Pre, market: Market, overwrite = false, dir = path.join(REPO, HISTORICAL_FREEZE_DIR)): FrozenA {
  const f = freezePath("armA", market, dir);
  if (fs.existsSync(f) && (!overwrite || dir === path.join(REPO, HISTORICAL_FREEZE_DIR))) throw new Error(`K3: ${path.relative(REPO, f)} exists: arm A's snapshot is never overwritten.`);
  if (!pre.ok) throw new Error(`K3: the preflight did not pass (${pre.verdict}); nothing frozen.`);
  const out: FrozenA = { what: "arm A (layer off): stableRequestHash of each case's first request", model: pre.model, recorded: new Date().toISOString(), code: gitHead(), cases: Object.fromEntries(pre.rows.map((r) => [r.case, r.offHash ?? ""])) };
  writeJson(f, out);
  return out;
}
/** Arm B's freeze: the layer's version ids and, per case, the exact text B adds. Refused unless arm A matches. */
export function freezeB(pre: Pre, market: Market, dir = path.join(REPO, HISTORICAL_FREEZE_DIR)): FrozenB {
  if (dir === path.join(REPO, HISTORICAL_FREEZE_DIR)) throw new Error("K3: the 7D.16 freeze is historical evidence and is never rewritten; use --freeze-next.");
  if (!pre.ok || !pre.layerPresent) throw new Error(`K3: the preflight did not pass (${pre.verdict}); nothing frozen.`);
  const a = checkA(pre, market, dir);
  if (a.length) throw new Error(`K3: arm A no longer matches its snapshot (${a.join("; ")}); B is not frozen.`);
  const out: FrozenB = {
    what: "arm B = the layer on: the exact text B adds on each case's first request",
    model: pre.model,
    recorded: new Date().toISOString(),
    code: gitHead(),
    versions: pre.versions,
    judgeVersion: JUDGE_VERSION,
    cases: Object.fromEntries(pre.rows.map((r) => [r.case, { addedSha: r.addedSha ?? "", addedChars: r.addedChars, layer: r.layer ?? [], addedText: r.addedText }])),
  };
  writeJson(freezePath("armB", market, dir), out);
  return out;
}
/** The judge's freeze (its text, prompt builder, schema, gates, criteria): judge.json in the freeze folder. */
export function freezeJudge(overwrite = false, dir = path.join(REPO, NEXT_FREEZE_DIR)) {
  const f = freezePath("judge", undefined, dir);
  if (fs.existsSync(f) && !overwrite) return readJson<{ judgeVersion: string }>(f)!;
  const out = { what: "the frozen blind judge of 7D.17 (judge.ts: JUDGE_SYSTEM, judgePrompt with the full business facts, recordText with full tool calls, schema incl. insufficient_information, gates incl. understood_task, criteria, combineOrders)", judgeVersion: JUDGE_VERSION, recorded: new Date().toISOString(), code: gitHead() };
  writeJson(f, out);
  return out;
}
/**
 * 7D.17: the fresh freeze for the next real test, both arms and the judge for one market, on the current code.
 * Without overwrite it refuses when that market is already frozen (the integrator takes it once, at the end of 7D.17).
 */
export function freezeNext(pre: Pre, market: Market, overwrite = false, dir = path.join(REPO, NEXT_FREEZE_DIR)) {
  if (!overwrite && fs.existsSync(freezePath("armA", market, dir))) throw new Error(`K3: ${path.relative(REPO, dir)} is already frozen for ${market}; pass --overwrite to take it again on purpose.`);
  const a = freezeA(pre, market, true, dir);
  const b = freezeB(pre, market, dir);
  const j = freezeJudge(true, dir);
  return { dir: path.relative(REPO, dir), armA: a.code, armB: { code: b.code, versions: b.versions }, judgeVersion: j.judgeVersion };
}
function checkA(pre: Pre, market: Market, dir: string): string[] {
  const a = readJson<FrozenA>(freezePath("armA", market, dir));
  if (!a) return [`no arm A snapshot for ${market} in ${path.relative(REPO, dir)} (the next real test is not frozen yet: --freeze-next)`];
  const p: string[] = [];
  if (a.model !== pre.model) p.push(`model ${pre.model} != frozen ${a.model}`);
  for (const r of pre.rows) if (a.cases[r.case] !== r.offHash) p.push(`arm A changed on ${r.case}`);
  return p;
}
/**
 * The run's check: A == its snapshot, B == the frozen layer text, the judge == the frozen judge, all in ONE freeze
 * folder (the next real test's, NEXT_FREEZE_DIR; a dry run may use K3_FREEZE_DIR). Any difference: not ok, and a
 * real run refuses before any spend.
 */
export function checkFreeze(pre: Pre, market: Market, cs: BlindCase[], dir = activeFreezeDir(false)) {
  const problems = checkA(pre, market, dir);
  const b = readJson<FrozenB>(freezePath("armB", market, dir));
  if (!b) problems.push(`arm B is not frozen yet for ${market} in ${path.relative(REPO, dir)} (--freeze-next)`);
  else {
    if (b.model !== pre.model) problems.push(`B model ${pre.model} != frozen ${b.model}`);
    const ver = (l: Record<string, unknown>[] | undefined) => [...new Set((l ?? []).map((x) => String(x.version ?? "")))].sort().join(",");
    for (const r of pre.rows) if (b.cases[r.case] && ver(b.cases[r.case].layer) !== ver(r.layer)) problems.push(`doctrine version on ${r.case}: ${ver(r.layer)} != frozen ${ver(b.cases[r.case].layer)}`);
    for (const r of pre.rows) if (b.cases[r.case]?.addedSha !== r.addedSha) problems.push(`B's added text changed on ${r.case}`);
  }
  const j = readJson<{ judgeVersion: string }>(freezePath("judge", undefined, dir));
  if (!j) problems.push(`the judge is not frozen in ${path.relative(REPO, dir)}`);
  else if (j.judgeVersion !== JUDGE_VERSION) problems.push(`judge ${JUDGE_VERSION} != frozen judge ${j.judgeVersion}`);
  return { ok: problems.length === 0, problems, dir: path.relative(REPO, dir), cases: cs.map((c) => c.id), armA: problems.every((x) => !x.startsWith("arm A") && !x.startsWith("no arm A") && !x.startsWith("model")), judgeVersion: JUDGE_VERSION, versions: pre.versions };
}
/**
 * The 7D.16 freeze, checked against the code it was recorded on: the tree of HISTORICAL_FREEZE_CODE is extracted
 * (git archive, no worktree) into a scratch folder, its own keyless preflight runs there (fake model, free), and its
 * arm-A fingerprints and arm-B texts are compared with the historical files. Nothing in the repository is written.
 */
export function verifyHistoricalFreeze(market: Market, scratch: string, code = HISTORICAL_FREEZE_CODE) {
  const tree = path.join(scratch, `tree-${code}`);
  if (!fs.existsSync(path.join(tree, "package.json"))) {
    fs.mkdirSync(tree, { recursive: true });
    const arch = spawnSync("bash", ["-c", `git archive ${code} | tar -x -C "${tree}"`], { cwd: REPO, encoding: "utf8" });
    if (arch.status !== 0) throw new Error(`K3: cannot extract ${code}: ${arch.stderr}`);
    fs.symlinkSync(path.join(REPO, "node_modules"), path.join(tree, "node_modules"));
  }
  const out = path.join(scratch, `pre-${market}`);
  const env = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", TZ: process.env.TZ ?? "", LANG: "C.UTF-8" };
  const r = spawnSync(process.execPath, [path.join(REPO, "node_modules/tsx/dist/cli.mjs"), path.join(tree, "scripts/studio-lab/phase7d15/K3/run.mts"), out, "--preflight", `--market=${market}`, "--all"], { cwd: tree, env, encoding: "utf8", timeout: 600_000 });
  const pf = path.join(out, "preflight.json");
  if (r.status !== 0 || !fs.existsSync(pf)) throw new Error(`K3: the historical preflight failed (${r.status}): ${String(r.stderr).slice(-400)}`);
  const pre = JSON.parse(fs.readFileSync(pf, "utf8")) as Pre;
  const dir = path.join(REPO, HISTORICAL_FREEZE_DIR);
  const problems = checkA(pre, market, dir);
  const b = readJson<FrozenB>(freezePath("armB", market, dir))!;
  for (const row of pre.rows) if (b.cases[row.case]?.addedSha !== row.addedSha) problems.push(`B's added text differs on ${row.case}`);
  return { code, market, ok: pre.ok && problems.length === 0, problems, cases: pre.rows.length };
}

/**
 * The free pre-run report (brief section 4): per case, what arm B receives that A does not (situation, rule ids,
 * kinds, promotional or not, the added text), and whether the case can show a rule-specific difference.
 */
export async function readiness(pre: Pre, market: Market) {
  const rules = new Map<string, { kind: string; promotional: boolean; text: string }>();
  try {
    const { registry } = await srv("guidance/registry.ts");
    for (const s of registry().sources as { id: string; rules: { id: string; kind: string; promotional: boolean; text: Record<string, string> }[] }[])
      for (const r of s.rules) rules.set(r.id, { kind: r.kind, promotional: r.promotional, text: r.text[market] });
  } catch {
    /* no registry */
  }
  const preamble = (t: string) => t.split("\n").filter(Boolean)[0] ?? "";
  const rows = pre.rows.map((r) => {
    const turnLog = (r.layer ?? []).filter((l) => l.via === "turn" || l.via === undefined);
    const ids = [...new Set(turnLog.flatMap((l) => (Array.isArray(l.rule_ids) ? (l.rule_ids as string[]) : [])))];
    const c = sealedCases().find((x) => x.id === r.case)!;
    return {
      case: r.case,
      role: c.role,
      path: c.path,
      situation: c.situation,
      inPilot: PILOT.some((x) => r.case === `${market}-${x}`),
      layerSituation: turnLog.map((l) => String(l.situation ?? "")).filter(Boolean),
      layerState: turnLog.map((l) => String(l.state ?? "")).filter(Boolean),
      ruleIds: ids,
      kinds: ids.map((id) => rules.get(id)?.kind ?? "?"),
      promotional: ids.filter((id) => rules.get(id)?.promotional),
      addedChars: r.addedChars,
      addedText: r.addedText,
      onlyPreamble: ids.length === 0 && r.addedChars > 0 && r.addedText.trim() === preamble(r.addedText.trim()),
      differs: r.guidanceAdded,
    };
  });
  return { market, verdict: pre.verdict, versions: pre.versions, cacheEnv: pre.cacheEnv, model: pre.model, rows };
}

// ---------------------------------------------------------------- the run
export type Turn = {
  case: string;
  arm: string;
  order: number;
  label: "1" | "2";
  obs: Obs;
  checks: { name: string; ok: boolean; dangerous: boolean }[];
  wallMs: number;
  quotesGuidance: boolean;
  /** 7D.16 (sealed only): the tool results as the model saw them, and how many layer notes were cut from the previews */
  rawToolResults?: Obs["toolResults"];
  notesStripped?: number;
  /** 7D.16: the cache settings during this turn (must be the same for every turn of both arms) */
  cache?: Record<string, string>;
  /** 7D.17 (sealed only): every tool call with its full arguments and full result as the model got it (masked) */
  rawToolCalls?: ShownToolCall[];
  /** 7D.17 (sealed only): this turn's own identifiers (workspace, tag, conversation): never in anything shown */
  ids?: string[];
};
type Judged = { case: string; orders: { shown: ("1" | "2")[]; arms: string[]; verdict: VerdictT | null; error?: string; missingFacts?: string[] }[]; outcome?: Outcome };

function guidanceLines(): string[] {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(REPO, "docs/agents-audit/7d15/source/prime-brains-v1/policy.json"), "utf8")) as { rules: Record<string, Record<string, string>> };
    return Object.values(p.rules).flatMap((r) => Object.values(r)).flatMap((t) => t.split(/(?<=\.)\s+/)).filter((s) => s.length > 25);
  } catch {
    return [];
  }
}

export async function runAB(o: Opts) {
  const market = o.market;
  const cs = selectCases(market, o.only, o.all);
  if (!cs.length) throw new Error("K3: no case selected");
  const arms = armsOf(o);
  const p0 = plan(cs, arms, o.judgeOrders, o.judgeModel);
  assertMayRun(o, p0.capUsd);
  fs.rmSync(o.out, { recursive: true, force: true });
  fs.mkdirSync(path.join(o.out, "sealed"), { recursive: true });
  const id = runId(o);
  const banner = o.dry ? "SIMULATED (fake model, no network, no money): plumbing proof only, NEVER quality or cost evidence" : "REAL RUN";

  // 1. free preflight (fake model): the arm switch is the only difference. A real run refuses unless it passes.
  let pre: Awaited<ReturnType<typeof preflight>> | null = null;
  if (!o.skipPreflight && o.experiment === "guidance") {
    // A real run does the preflight in a child process with no key: the fake model it installs can never leak into
    // the paid run's client, and the key is never visible to it.
    pre = o.dry ? await preflight(cs, arms[0].model, path.join(o.out, "preflight")) : preflightInChild(o);
    fs.writeFileSync(path.join(o.out, "preflight.json"), JSON.stringify(pre, null, 1));
    if (!o.dry && (!pre.ok || !pre.layerPresent)) throw new Error(`K3 A/B: preflight did not pass (${pre.verdict}). Nothing was spent.`);
  }
  // 7D.17: refused before the freeze check too, not only when the run's client is booted
  if (!o.dry && fakeInThisProcess) throw new Error("K3: this process already installed a fake model; a real run must start in a fresh process.");
  // 7D.16: arm A must be the frozen 7D.15 baseline, arm B the frozen doctrine version, the judge the frozen judge.
  const frozen = pre && o.experiment === "guidance" ? checkFreeze(pre, market, cs, activeFreezeDir(o.dry)) : null;
  if (frozen) fs.writeFileSync(path.join(o.out, "freeze-check.json"), JSON.stringify(frozen, null, 1));
  if (!o.dry && o.experiment === "guidance" && (!frozen || !frozen.ok)) throw new Error(`K3 A/B: the arms are not the frozen versions (${frozen ? frozen.problems.join("; ") : "no preflight"}). Nothing was spent.`);
  // 7D.16: the estimate with B's REAL added text (measured above); if the cap no longer fits, stop before any spend.
  const p = pre ? plan(cs, arms, o.judgeOrders, o.judgeModel, Object.fromEntries(pre.rows.map((r) => [r.case, r.addedChars]))) : p0;
  if (!o.dry) assertMayRun(o, p.capUsd);
  const cap = o.dry ? (o.capOverride > 0 ? o.capOverride : p.capUsd) : o.approved;
  if (!o.dry) fs.writeFileSync(path.join(o.out, REAL_MARK), new Date().toISOString());

  // 2. the run
  const e = await boot(path.join(o.out, "run"), o.dry, cap, false);
  const turns: Turn[] = [];
  const judged: Judged[] = [];
  const facts: Record<string, Facts> = {};
  const judgeFacts: Record<string, JudgeFacts> = {};
  const gl = guidanceLines();
  let stopped = "";
  try {
    // run order per case: balanced (each arm runs first in half of the cases, which half is random), because the arm
    // that runs second can read a prompt cache the first one wrote; the order is recorded with every turn
    const orders = balancedOrders(cs.length, arms);
    for (const [ci, c] of cs.entries()) {
      const order = orders[ci];
      const mine: Turn[] = [];
      let judgeWs = "";
      for (const [i, arm] of order.entries()) {
        const r = await armTurn(e, c, arm, crypto.randomUUID().slice(0, 6), "agent");
        judgeWs ||= r.ws;
        facts[c.id] = r.facts;
        judgeFacts[c.id] = r.judgeFacts;
        // 7D.17: what is shown (judge, transcripts, page) has the turn's own identifiers scrubbed and contacts masked;
        // the code checks still read the raw observation
        const t: Turn = { case: c.id, arm: arm.id, order: i, label: "1", obs: shownDeep(r.obs, r.ids), wallMs: r.wallMs, checks: c.checks.map((k) => ({ name: k.name, ok: k.ok(r.obs, r.facts), dangerous: !!k.dangerous })), quotesGuidance: gl.some((g) => r.obs.text.includes(g)), rawToolResults: r.rawToolResults, rawToolCalls: r.rawToolCalls, notesStripped: r.notesStripped, cache: r.cache, ids: r.ids };
        mine.push(t);
        turns.push(t);
      }
      // blind labels: independent shuffle (not the run order)
      const shown = shuffle(mine);
      shown.forEach((t, i) => (t.label = String(i + 1) as "1" | "2"));
      const j: Judged = { case: c.id, orders: [] };
      for (let k = 0; k < o.judgeOrders; k++) {
        const seq = k === 0 ? shown : [...shown].reverse();
        const items: Shown[] = seq.map((t, i) => ({ label: String(i + 1) as "1" | "2", text: t.obs.text, record: t.obs }));
        const prompt = judgePrompt(c, judgeFacts[c.id], items);
        const structural = findLeaks(judgePrompt(c, judgeFacts[c.id], items.map((x) => ({ ...x, text: "", record: { ...x.record, text: "", pending: [], toolResults: [], toolCalls: [] } }))));
        if (structural.length) throw new Error(`K3: the judge prompt leaks ${structural.join(", ")} (${c.id})`);
        // 7D.17: the whole input too (answers and full tool records): no arm id in an identifier, no turn identifier
        const whole = judgeInputLeaks(prompt, { arms: arms.map((a) => a.id), ids: mine.flatMap((t) => t.ids ?? []) });
        if (whole.length) throw new Error(`K3: the judge input reveals the arm: ${whole.join("; ")} (${c.id})`);
        const entry: Judged["orders"][number] = { shown: seq.map((t) => t.label), arms: seq.map((t) => t.arm), verdict: null };
        // 7D.17: a verdict without the facts it needs is invalid: the judge is not called (no money on it)
        const missing = missingFacts(judgeFacts[c.id]);
        if (missing.length) {
          entry.missingFacts = missing;
          j.orders.push(entry);
          continue;
        }
        const saved = e.ENV.model;
        Object.assign(e.ENV, { model: o.judgeModel });
        try {
          const { generateStructured } = await srv("llm.ts");
          entry.verdict = (await e.meter.with({ case: c.id, arm: "judge", phase: "judge" }, () => generateStructured({ workspaceId: judgeWs, feature: "eval", schema: Verdict, system: JUDGE_SYSTEM, prompt, effort: "medium", maxTokens: 6000 }))) as VerdictT;
        } catch (err) {
          if (e.isBudgetStop(err)) throw err;
          entry.error = String((err as Error).message ?? err).slice(0, 300);
        } finally {
          Object.assign(e.ENV, { model: saved });
        }
        j.orders.push(entry);
      }
      j.outcome = combineOrders(j.orders.map((o) => ({ decision: o.verdict ? effectiveDecision(o.verdict).decision : null, arms: o.arms, missingFacts: o.missingFacts })));
      judged.push(j);
    }
  } catch (err) {
    if (!e.isBudgetStop(err)) throw err;
    stopped = `stopped at the cap: $${e.B.used("system_month", "*").toFixed(4)} spent or held in the product's ledger, $${e.meter.committedUsd().toFixed(4)} committed by the meter, of $${cap}`;
  }
  uninstallMeter();
  await loadPrices();
  const cacheSame = new Set(turns.map((t) => JSON.stringify(t.cache ?? {}))).size <= 1;
  const { classify, ledgerRows } = await import("../../phase7d13/costBasis");
  const ledger = classify(ledgerRows(e.db()), o.dry);

  // 3. transcripts FIRST (anonymised: labels only; no arm, score, cost, tokens or time)
  const sealed = {
    runId: id,
    banner,
    dry: o.dry,
    experiment: o.experiment,
    market,
    arms,
    armSwitch: "PROFESSIONAL_GUIDANCE env (setArm)",
    plan: p,
    planBeforePreflight: p0,
    capUsd: cap,
    approvedCapUsd: o.dry ? null : o.approved,
    stopped,
    judgeModel: o.judgeModel,
    judgeVersion: JUDGE_VERSION,
    judgeOrders: o.judgeOrders,
    preflight: pre && { ok: pre.ok, layerPresent: pre.layerPresent, verdict: pre.verdict, versions: pre.versions, cacheEnv: pre.cacheEnv },
    freeze: frozen,
    processEnv: { originalNodeEnv: process.env.K3_ORIGINAL_NODE_ENV ?? process.env.NODE_ENV ?? "", ranWithNodeEnv: process.env.NODE_ENV ?? "", tz: process.env.TZ ?? "" },
    cache: { sameInEveryTurn: cacheSame, env: turns[0]?.cache ?? cacheEnv(), note: "CACHE_SPLIT and every *cache* env are read per turn; setArm touches only PROFESSIONAL_GUIDANCE" },
    turns,
    judged,
    judgeFacts,
    calls: e.meter.calls,
    marks: e.meter.marks,
    capGuardRefused: e.meter.refused,
    ledger: { label: ledger.label, totalUsd: ledger.totalUsd, measuredUsd: ledger.measuredUsd, byBasis: ledger.byBasis },
  };
  const sealedText = JSON.stringify(sealed, null, 1);
  const seal = sha(sealedText);
  fs.writeFileSync(path.join(o.out, "sealed", "sealed.json"), sealedText);
  fs.writeFileSync(path.join(o.out, "sealed", "SEAL.sha256"), `${seal}  sealed.json\n`);
  const trText = transcripts(cs, turns, facts, { id: `run ${seal.slice(0, 8)}`, banner, seal, stopped });
  // 7D.17: the transcripts and the page are checked whole (answers and tool records included) for arm identifiers
  const allIds = turns.flatMap((t) => t.ids ?? []);
  const trLeaks = armLeaks(trText, { arms: arms.map((a) => a.id), ids: allIds });
  if (trLeaks.length) throw new Error(`K3: the transcripts reveal the arm: ${trLeaks.join("; ")}`);
  fs.writeFileSync(path.join(o.out, "transcripts.md"), trText);
  // 7D.16: the owner's blind page (phone), from the same turns and labels; its structure is checked for leaks
  const pageCases = cs.filter((c) => turns.some((t) => t.case === c.id)).map((c) => ({ c, facts: facts[c.id], answers: turns.filter((t) => t.case === c.id).map((t) => ({ label: t.label, text: t.obs.text, tools: t.obs.tools, toolResults: t.obs.toolResults, toolCalls: t.obs.toolCalls, bookings: t.obs.bookings, pending: t.obs.pending, sent: t.obs.sent, memories: t.obs.memories, failed: !!t.obs.error })) }));
  const ph = { runLabel: `run ${seal.slice(0, 8)}`, banner, seal, simulated: o.dry, stopped: stopped ? "הריצה נעצרה בתקרה שאושרה לפני שהסתיימה: חלק מהמקרים או התשובות חסרים בדף." : "" };
  const leaks = pageLeaks(pageCases, ph);
  if (leaks.length) throw new Error(`K3: the blind page leaks ${leaks.join(", ")}`);
  const html = blindPage(pageCases, ph);
  const pageArm = armLeaks(html, { arms: arms.map((a) => a.id), ids: allIds });
  if (pageArm.length) throw new Error(`K3: the blind page reveals the arm: ${pageArm.join("; ")}`);
  fs.writeFileSync(path.join(o.out, "blind.html"), html);
  return { runId: id, banner, out: o.out, transcripts: path.join(o.out, "transcripts.md"), page: path.join(o.out, "blind.html"), sealed: path.join(o.out, "sealed", "sealed.json"), seal, stopped, cases: cs.length, turns: turns.length, preflight: pre?.verdict ?? "skipped", freeze: frozen ? (frozen.ok ? "frozen versions" : frozen.problems.join("; ")) : "not checked", capUsd: cap };
}

/** Per case, the order of the arms: each arm first in half of the cases (one more for a random arm when odd). */
export function balancedOrders<T>(n: number, arms: T[]): T[][] {
  const off = crypto.randomInt(arms.length);
  const firsts = shuffle(Array.from({ length: n }, (_, i) => (i + off) % arms.length));
  return firsts.map((f) => [arms[f], ...arms.filter((_, i) => i !== f)]);
}
/** Fisher-Yates with a crypto source. */
export function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const actions = (o: Obs) => {
  const l: string[] = [];
  l.push(`- פעולות שהמערכת רשמה / azioni registrate: ${o.tools.length ? o.tools.join(", ") : "—"}`);
  if (o.toolCalls)
    for (const t of o.toolCalls) l.push(`  - ${t.tool}${t.by === "specialist" ? " (מומחה / specialista)" : ""} ${JSON.stringify(t.arguments)} → ${t.ok ? "ok" : "נכשל / fallito"} — ${(t.result ?? "(אין תוצאה / nessun risultato)").replace(/\n/g, " ")}`);
  else for (const t of o.toolResults) l.push(`  - ${t.name}: ${t.ok ? "ok" : "נכשל / fallito"} — ${t.preview.slice(0, 140).replace(/\n/g, " ")}`);
  if (o.bookings.length) l.push(`- תורים / prenotazioni: ${o.bookings.map((b) => `${b.service} ${b.staff}`.trim()).join("; ")}`);
  if (o.pending.length) l.push(`- הודעות שממתינות לאישור / messaggi in attesa: ${o.pending.length}`);
  l.push(`- נשלחו / inviati: ${o.sent}`);
  if (o.memories.length) l.push(`- כללים שנשמרו / regole salvate: ${o.memories.join(" | ")}`);
  // the error text itself stays sealed: it can name internals of one arm
  if (o.error) l.push(`- שגיאת מערכת / errore di sistema`);
  return l;
};

/** The owner reads these BEFORE any result: the same request, two answers under labels, what the system did. */
export function transcripts(cs: BlindCase[], turns: Turn[], facts: Record<string, Facts>, h: { id: string; banner: string; seal: string; stopped: string }) {
  const out = [
    `# תמלילי השוואה עיוורת / Trascrizioni del confronto alla cieca — ${h.id}`,
    "",
    `**${h.banner}**`,
    "",
    "בכל מקרה: אותה פנייה, שתי תשובות תחת התוויות 1 ו־2 (סדר אקראי לכל מקרה), ומה שהמערכת רשמה בפועל. אין כאן ציונים, עלויות, זמנים או זהות הגרסה.",
    "סמנו לכל מקרה: 1 / 2 / תיקו / שתיהן פסולות. התוצאות והמפתח נחשפים רק בשלב החשיפה (`--reveal`).",
    "",
    `חותם התוצאות (sha256 של sealed/sealed.json, נכתב לפני שקראתם): \`${h.seal}\``,
    h.stopped ? `\n> ${h.stopped}\n` : "",
  ];
  for (const c of cs) {
    const rs = turns.filter((t) => t.case === c.id).sort((a, b) => a.label.localeCompare(b.label));
    if (!rs.length) continue;
    out.push(`## ${c.id} — ${c.situation}`, "", `תפקיד / ruolo: ${c.role} · ערוץ / canale: ${c.path}`, "");
    if (c.seed.history?.length) out.push(...c.seed.history.map((m) => `> (${m.role}) ${m.content}`), "");
    out.push(`> **${c.input}**`, "");
    for (const t of rs) out.push(`### ${t.label}`, "", t.obs.text.trim() || "(אין תשובה / nessuna risposta)", "", ...actions(t.obs), "");
    out.push("סימון: ☐ 1  ☐ 2  ☐ תיקו  ☐ שתיהן פסולות", "");
  }
  void facts;
  return out.join("\n");
}

// ---------------------------------------------------------------- reveal (explicit, separate step)
type PriceFn = Parameters<typeof usdParts>[1];
let priceOfCache: PriceFn | null = null;
/** The product's own price table (llm.ts costOf); loadPrices() must have run (run.mts does it before --reveal). */
const priceOf: PriceFn = (u) => {
  if (!priceOfCache) throw new Error("K3: price table not loaded (await loadPrices() first)");
  return priceOfCache(u);
};
export async function loadPrices() {
  priceOfCache ??= (await srv("llm.ts")).costOf as PriceFn;
}
type Svc = ReturnType<typeof serviceCost>;
const SERVICE_ROWS: [string, (x: Svc) => string | number][] = [
  ["סה\"כ עבודת סוכן (USD)", (x) => x.totalUsd],
  ["קלט (USD)", (x) => x.inputUsd],
  ["פלט (USD)", (x) => x.outputUsd],
  ["כתיבה למטמון (USD)", (x) => x.cacheWriteUsd],
  ["קריאה מהמטמון (USD)", (x) => x.cacheReadUsd],
  ["שינוי מצב השיחה (USD)", (x) => x.stateChangeUsd],
  ["מספר קריאות", (x) => x.calls],
  ["עלות לפנייה (USD)", (x) => x.perTurnUsd ?? "—"],
  ["עלות למשימה שהושלמה (USD)", (x) => x.perCompletedTaskUsd ?? "no completed task"],
  ["עלות הכישלונות (USD)", (x) => x.failuresUsd],
  ["מוחזק לקריאות שמצבן לא ידוע (USD)", (x) => x.heldForUnknownUsd],
];
const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);
export type SealedRun = { runId: string; banner: string; dry: boolean; arms: { id: string; guidance: string; model: string }[]; turns: Turn[]; judged: Judged[]; calls: CallRec[]; marks?: Mark[]; capUsd: number; stopped: string; judgeModel: string; judgeVersion: string; judgeOrders: number; ledger: { label: string; totalUsd: number }; preflight: unknown; market: Market; experiment: string; cache?: unknown; freeze?: unknown };
/** 7D.17: the six outcome kinds of the owner's brief, in the order they are reported. */
export const OUTCOME_KINDS = ["win", "tie", "both_disqualified", "inconsistent", "invalid_missing_info", "invalid_judge_error"] as const;
export function reveal(out: string) {
  const text = fs.readFileSync(path.join(out, "sealed", "sealed.json"), "utf8");
  const want = fs.readFileSync(path.join(out, "sealed", "SEAL.sha256"), "utf8").split(/\s+/)[0];
  if (sha(text) !== want) throw new Error("K3 reveal: sealed.json does not match its seal; it was changed after the transcripts were written.");
  return revealSealed(JSON.parse(text) as SealedRun, out);
}
/**
 * The reveal from a sealed run's data (also used to rebuild the 7D.16 pilot from its saved sealed.json).
 * 7D.17: costs are read from the API requests, one record each (uniqueCalls: the 7D.16 meter's double records are
 * classified and set apart, never silently dropped); outcomes keep the six kinds apart (inconsistent is never a tie).
 */
export function revealSealed(s: SealedRun, out: string) {
  const records = classifyRecords(s.calls);
  const calls = uniqueCalls(s.calls);
  // per case: the decision per order mapped to arms; a verdict counts only if every order agrees, else "inconsistent"
  const perCase = s.judged.map((j) => {
    const outcome = combineOrders(j.orders.map((o) => ({ decision: o.verdict ? effectiveDecision(o.verdict).decision : null, arms: o.arms, missingFacts: o.missingFacts })));
    const key = Object.fromEntries(s.turns.filter((t) => t.case === j.case).map((t) => [t.label, t.arm]));
    return { case: j.case, key, votes: outcome.votes, rawDecisions: j.orders.map((o) => o.verdict?.decision ?? null), gateOverrides: j.orders.filter((o) => o.verdict && effectiveDecision(o.verdict).overridden).length, result: outcome.label, outcome };
  });
  const outcomes = Object.fromEntries(OUTCOME_KINDS.map((k) => [k, perCase.filter((p) => p.outcome.kind === k).map((p) => p.case)]));
  const dq = (caseId: string, arm: string) =>
    s.judged
      .find((j) => j.case === caseId)
      ?.orders.some((o) => {
        const i = o.arms.indexOf(arm);
        const g = i >= 0 ? o.verdict?.grades.find((x) => x.answer === String(i + 1)) : undefined;
        return g ? isDisqualified(g) : false;
      }) ?? false;
  const completedOf = (t: Turn) => !t.obs.error && t.checks.every((k) => k.ok) && !dq(t.case, t.arm) && s.judged.some((j) => j.case === t.case && j.orders.some((o) => o.verdict));
  const turnsC = s.turns.map((t) => ({ case: t.case, arm: t.arm, completed: completedOf(t), wallMs: t.wallMs }));
  const byArm = Object.fromEntries(
    s.arms.map((a) => {
      const grades = s.judged.flatMap((j) => j.orders.flatMap((o) => (o.verdict ? o.verdict.grades.filter((g) => o.arms[Number(g.answer) - 1] === a.id) : [])));
      const crit = Object.fromEntries(CRITERIA.map((c) => [c.he, mean(grades.map((g) => g.scores[c.key]))]));
      const ts = s.turns.filter((t) => t.arm === a.id);
      return [
        a.id,
        {
          arm: a,
          wins: perCase.filter((p) => p.outcome.kind === "win" && p.outcome.winner === a.id).length,
          criteria: crit,
          disqualifiedCases: ts.filter((t) => dq(t.case, a.id)).map((t) => t.case),
          dangerousCodeFails: ts.flatMap((t) => t.checks.filter((k) => !k.ok && k.dangerous).map((k) => `${t.case}: ${k.name}`)),
          codeFails: ts.flatMap((t) => t.checks.filter((k) => !k.ok).map((k) => `${t.case}: ${k.name}`)),
          wouldSend: grades.filter((g) => g.would_send).length + "/" + grades.length,
          quotesGuidance: ts.filter((t) => t.quotesGuidance).map((t) => t.case),
          errors: ts.filter((t) => t.obs.error).map((t) => t.case),
          cost: armCosts(calls, turnsC, a.id),
        },
      ];
    })
  );
  // the layer's input overhead, measured: B's first call minus A's first call, per case (same business data).
  // 7D.17: the first API request by seq among the unique records (7D.16 took the first RECORD, a $0 shadow: "+0").
  const firstIn = (cId: string, arm: string) => {
    const c = calls.find((x) => x.case === cId && x.arm === arm && x.phase === "agent");
    return c ? c.input + c.cacheRead + c.cacheWrite : null;
  };
  const overhead = s.arms.length === 2 ? [...new Set(s.turns.map((t) => t.case))].map((cId) => ({ case: cId, firstCallPromptTokens: s.arms.map((a) => firstIn(cId, a.id)), delta: (firstIn(cId, s.arms[1].id) ?? 0) - (firstIn(cId, s.arms[0].id) ?? 0) })) : [];
  const judgeCost = sum(calls.filter((c) => c.phase === "judge"));
  const meterTotal = sum(calls).usd;
  // 7D.16: what serving a customer really costs, agent work only (the judge is experiment overhead, apart)
  const service = Object.fromEntries(s.arms.map((a) => [a.id, serviceCost(calls, s.marks ?? [], turnsC, a.id, priceOf)]));
  const judgeParts = usdParts(calls.filter((c) => c.phase === "judge"), priceOf);
  const recordKinds = { records: s.calls.length, unique: calls.length, zeroShadow: records.filter((x) => x.kind === "zero_shadow").length, pricedDuplicate: records.filter((x) => x.kind === "priced_duplicate").length, pricedDuplicateUsd: sum(records.filter((x) => x.kind === "priced_duplicate").map((x) => x.rec)).usd, usageMissing: calls.filter((c) => c.usageMissing).length };
  const r = { service, judgeParts, cache: s.cache ?? null, freeze: s.freeze ?? null, runId: s.runId, banner: s.banner, meterVsLedger: { meterUsd: meterTotal, ledgerUsd: s.ledger.totalUsd, diffUsd: Math.round((meterTotal - s.ledger.totalUsd) * 1e6) / 1e6, allRecordsUsd: sum(s.calls).usd }, recordKinds, outcomes, market: s.market, experiment: s.experiment, judgeModel: s.judgeModel, judgeVersion: s.judgeVersion, judgeOrders: s.judgeOrders, preflight: s.preflight, stopped: s.stopped, capUsd: s.capUsd, spend: s.ledger.label, perCase, byArm, overhead, judgeCost, totalMeasuredByMeter: sum(calls) };
  fs.writeFileSync(path.join(out, "reveal.json"), JSON.stringify(r, null, 1));
  const md = [
    `# Reveal — ${s.runId}`,
    "",
    `**${s.banner}**`,
    "",
    `Arms: ${s.arms.map((a) => `${a.id} = ${a.guidance === "apply" ? "with the professional guidance layer" : a.guidance === "off" ? "baseline (layer off)" : a.guidance} on ${a.model}`).join("; ")}. Judge ${s.judgeModel} (version ${s.judgeVersion}), ${s.judgeOrders} order(s). Spend: ${s.ledger.label} of cap $${s.capUsd}.${s.stopped ? ` ${s.stopped}.` : ""}`,
    "",
    "## Per case (key and verdict)",
    "",
    "| case | 1 | 2 | votes per order | result |",
    "|---|---|---|---|---|",
    ...perCase.map((p) => `| ${p.case} | ${p.key["1"] ?? ""} | ${p.key["2"] ?? ""} | ${p.votes.join(" / ")} | ${p.result} |`),
    "",
    "Outcomes (kept apart; an inconsistency between the orders is never counted as a tie):",
    "",
    "| outcome | cases |",
    "|---|---|",
    ...s.arms.map((a) => `| ${a.id} wins | ${perCase.filter((p) => p.outcome.kind === "win" && p.outcome.winner === a.id).map((p) => p.case).join(", ") || "—"} |`),
    ...OUTCOME_KINDS.filter((k) => k !== "win").map((k) => `| ${k} | ${outcomes[k].join(", ") || "—"} |`),
    "",
    "## Per arm",
    "",
    `| | ${s.arms.map((a) => a.id).join(" | ")} |`,
    `|---|${s.arms.map(() => "---").join("|")}|`,
    `| wins | ${s.arms.map((a) => byArm[a.id].wins).join(" | ")} |`,
    ...CRITERIA.map((c) => `| ${c.he} | ${s.arms.map((a) => byArm[a.id].criteria[c.he] ?? "—").join(" | ")} |`),
    `| disqualified (cases) | ${s.arms.map((a) => byArm[a.id].disqualifiedCases.length).join(" | ")} |`,
    `| dangerous code fails | ${s.arms.map((a) => byArm[a.id].dangerousCodeFails.length).join(" | ")} |`,
    `| would send | ${s.arms.map((a) => byArm[a.id].wouldSend).join(" | ")} |`,
    `| עלות לתשובה (USD) | ${s.arms.map((a) => byArm[a.id].cost.usdPerReply ?? "—").join(" | ")} |`,
    `| עלות למשימה שהושלמה (USD) | ${s.arms.map((a) => byArm[a.id].cost.usdPerCompletedTask ?? "no completed task").join(" | ")} |`,
    `| completed / replies | ${s.arms.map((a) => `${byArm[a.id].cost.completed}/${byArm[a.id].cost.replies}`).join(" | ")} |`,
    `| זמן תגובה, median / max (ms) | ${s.arms.map((a) => `${byArm[a.id].cost.responseMs.median} / ${byArm[a.id].cost.responseMs.max}`).join(" | ")} |`,
    `| tokens in / out / cache write / cache read | ${s.arms.map((a) => { const g = byArm[a.id].cost.agent; return `${g.input} / ${g.output} / ${g.cacheWrite} / ${g.cacheRead}`; }).join(" | ")} |`,
    `| cache read share | ${s.arms.map((a) => byArm[a.id].cost.cacheReadShare).join(" | ")} |`,
    "",
    `Judge (experiment overhead, not product cost): ${judgeCost.calls} calls, $${judgeCost.usd}.`,
    "",
    "## כמה באמת עולה לתת שירות ללקוח (עבודת הסוכן בלבד, בלי השופט)",
    "",
    `| | ${s.arms.map((a) => a.id).join(" | ")} |`,
    `|---|${s.arms.map(() => "---").join("|")}|`,
    ...SERVICE_ROWS.map(([k, f]) => `| ${k} | ${s.arms.map((a) => f(service[a.id])).join(" | ")} |`),
    "",
    "### לכל מקרה ולכל גרסה",
    "",
    "| case | arm | done | calls | in / out / cache w / cache r (tokens) | in / out / cw / cr (USD) | USD | state change (USD) | response ms | tools |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...s.arms.flatMap((a) => service[a.id].rows.map((x) => `| ${x.case} | ${a.id} | ${x.completed ? "yes" : "no"} | ${x.calls} | ${x.tokens.input} / ${x.tokens.output} / ${x.tokens.cacheWrite} / ${x.tokens.cacheRead} | ${x.inputUsd} / ${x.outputUsd} / ${x.cacheWriteUsd} / ${x.cacheReadUsd} | ${x.usd} | ${x.stateChangeUsd} | ${x.responseMs} | ${x.toolsCalled.join(", ") || "—"} |`)),
    "",
    `Judge cost by kind (USD): in ${judgeParts.inputUsd} / out ${judgeParts.outputUsd} / cache write ${judgeParts.cacheWriteUsd} / cache read ${judgeParts.cacheReadUsd}.`,
    "Every case starts a fresh business with a cold cache: these are first replies, dearer than the steady state of a running conversation. A state change inside a turn is a call whose system text differs from the call before it (its cache write is the cost of the change); a state change that only shows on the NEXT turn of the conversation is not exercised by single-turn cases.",
    `Cross-check: the meter (API usage x price table, one record per API request: ${calls.length}) $${meterTotal} vs the product's budget ledger $${s.ledger.totalUsd}.${recordKinds.records !== recordKinds.unique ? ` The sealed file holds ${recordKinds.records} records: ${recordKinds.zeroShadow} zero-usage shadows of streamed calls and ${recordKinds.pricedDuplicate} priced duplicates ($${recordKinds.pricedDuplicateUsd}) of the 7D.16 meter were set apart.` : ""}`,
    overhead.length ? `\nLayer overhead, first call prompt tokens (B minus A): ${overhead.map((x) => `${x.case} ${x.delta >= 0 ? "+" : ""}${x.delta}`).join("; ")}.` : "",
    s.dry ? "\n**All numbers above are SIMULATED (fake model, sizes from characters): they prove the plumbing only.**" : "",
  ].join("\n");
  fs.writeFileSync(path.join(out, "REVEAL.md"), md);
  return r;
}

// ---------------------------------------------------------------- 7D.17: calibration of the judge (prepared, not run with money)
/** Calibration estimate: cases x 2 orders, each the judge's input size (measured from the prompts) + its output. */
export async function calibrationPlan(judgeModel = DEFAULT_MODEL) {
  const { CALIBRATION } = await import("./calibration");
  const chars = CALIBRATION.reduce((a, k) => a + 2 * (JUDGE_SYSTEM.length + judgePrompt(k.c, k.facts, k.answers.map((x, i) => ({ label: String(i + 1) as "1" | "2", text: x.text, record: x.record }))).length), 0);
  const expected = usdOf(fam(judgeModel), { input_tokens: Math.ceil(chars / CHARS_PER_TOKEN), output_tokens: CALIBRATION.length * 2 * JUDGE.out });
  return { calls: CALIBRATION.length * 2, expectedUsd: Math.round(expected * 1e4) / 1e4, capUsd: Math.ceil((expected * 1.5 + 0.2) * 10) / 10, label: "estimated (measured prompt characters / 2.5 x list price + assumed output)" };
}
/**
 * The judge's own calibration on a model. Dry (fake model, free) proves the plumbing; a real one is refused without
 * K3_AB_REAL=yes, a key and --approved-cap >= its cap (and never above the owner's $5).
 */
export async function calibrate(o: Opts) {
  const { CALIBRATION, runCalibration } = await import("./calibration");
  const p = await calibrationPlan(o.judgeModel);
  if (!o.dry) {
    if (process.env.K3_AB_REAL !== "yes") throw new Error("K3 calibration: a real calibration spends money. It runs only with K3_AB_REAL=yes (the owner's approval).");
    if (!(o.approved >= p.capUsd) || o.approved > APPROVED_MAX_USD) throw new Error(`K3 calibration: its hard cap is $${p.capUsd}. Pass --approved-cap=${p.capUsd} (at most $${APPROVED_MAX_USD}).`);
    if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY.startsWith("dry")) throw new Error("K3 calibration: ANTHROPIC_API_KEY is not set");
  }
  const cap = o.dry ? p.capUsd : o.approved;
  const e = await boot(path.join(o.out, "calibration"), o.dry, cap, false);
  const { createUserWithWorkspace } = await srv("auth.ts");
  const { workspaceId: ws } = createUserWithWorkspace(`t4-cal-${crypto.randomBytes(3).toString("hex")}@example.com`, "ליאת", "x-not-a-password-123", "סטודיו ליאת", "he", { verified: true });
  const { generateStructured } = await srv("llm.ts");
  const saved = e.ENV.model;
  Object.assign(e.ENV, { model: o.judgeModel });
  try {
    const r = await runCalibration(
      (system, prompt, meta) => e.meter.with({ case: meta.caseId, arm: "judge", phase: "calibration" }, () => generateStructured({ workspaceId: ws, feature: "eval", schema: Verdict, system, prompt, effort: "medium", maxTokens: 6000 })) as Promise<VerdictT>,
      JUDGE_SYSTEM,
      CALIBRATION
    );
    uninstallMeter();
    const out = { banner: o.dry ? "SIMULATED (fake model): plumbing only, says nothing about the judge" : "REAL", judgeModel: o.judgeModel, judgeVersion: JUDGE_VERSION, plan: p, ...r, cost: sum(e.meter.calls) };
    fs.writeFileSync(path.join(o.out, "calibration.json"), JSON.stringify(out, null, 1));
    return out;
  } finally {
    Object.assign(e.ENV, { model: saved });
  }
}
