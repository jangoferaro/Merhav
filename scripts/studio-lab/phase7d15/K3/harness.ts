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
import { armCosts, Meter, sum, uninstallMeter, type CallRec } from "./meter";
import { findLeaks, isDisqualified, judgePrompt, JUDGE_SYSTEM, JUDGE_VERSION, Verdict, type Shown, type VerdictT, CRITERIA } from "./judge";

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
export const JUDGE = { inBase: 3500, inPerAnswer: 1800, out: 2500 };
/** the largest single call's worst case (an owner turn on Opus with its 32K output allowance reserved, llm.ts) */
export const LARGEST_CALL_USD = 0.8;

export function plan(cs: BlindCase[], arms: Arm[], judgeOrders = 2, judgeModel = DEFAULT_MODEL) {
  const rows = cs.map((c) => {
    const a = ACTIONS.find((x) => x.id === c.unit)!;
    const turn = arms.map((arm) => {
      const base = unitUsd(a, fam(arm.model), AGENT_CACHE);
      const extra = arm.guidance === "apply" ? usdOf(fam(arm.model), { input_tokens: GUIDANCE_TOKENS * (CALLS[c.unit] ?? 4) + GUIDANCE_NOTE_TOKENS }) : 0;
      return base + extra;
    });
    const judge = judgeOrders * usdOf(fam(judgeModel), { input_tokens: JUDGE.inBase + JUDGE.inPerAnswer * arms.length, output_tokens: JUDGE.out });
    return { case: c.id, unit: c.unit, armsUsd: turn.map((x) => Math.round(x * 1e4) / 1e4), judgeUsd: Math.round(judge * 1e4) / 1e4, usd: turn.reduce((s, x) => s + x, 0) + judge };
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
      `layer B adds ${GUIDANCE_TOKENS} uncached input tokens per call (free preflight on the real layer: <=485 chars) x calls per turn (customer 3, team/routine 4) + ${GUIDANCE_NOTE_TOKENS} for one tool note`,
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
  if (!(o.approved === capUsd)) throw new Error(`K3 A/B: the hard cap of this run is $${capUsd}. Pass --approved-cap=${capUsd} to confirm the owner approved it.`);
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
async function business(c: BlindCase, tag: string): Promise<{ ws: string; facts: Facts }> {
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
  return { ws, facts };
}

export type Obs = Observed & { toolResults: { name: string; ok: boolean; preview: string }[] };
/** One product turn on the role's real path (T4 harness `turn`, plus the tool results for the judge's system record). */
async function turn(c: BlindCase, ws: string): Promise<Obs> {
  const { db } = await srv("db.ts");
  const { listAgents, runAgentTurn, findOrCreateConversation } = await srv("modules/agents.ts");
  const { listMemories } = await srv("modules/memory.ts");
  const agentOf = (k: string) => (listAgents(ws) as { catalog_key?: string; id: string }[]).find((a) => a.catalog_key === k)!;
  const tools: string[] = [];
  const toolResults: Obs["toolResults"] = [];
  const onEvent = (e: { type: string; name?: string; tool?: string; ok?: boolean; preview?: string }) => {
    if (e.type === "tool" && e.name) tools.push(e.name);
    if (e.type === "agent_tool" && e.tool) tools.push(e.tool);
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
  }
  const meter = new Meter(costOf, (s) => sha(s), keepRequests);
  meter.install(llm());
  onClient?.(llm());
  B.setCap("system_month", "*", cap, "K3 A/B");
  B.setCap("task", "*", cap, "K3 A/B");
  return { ENV, meter, B, isBudgetStop, db };
}

/** Run one turn of case c under an arm, with only the arm's switch set; everything restored after. */
async function armTurn(e: Env, c: BlindCase, arm: Arm, tag: string, phase: "agent" | "preflight") {
  const b = await business(c, `${c.id}-${arm.id}-${tag}`);
  const saved = { model: e.ENV.model, customerModel: e.ENV.customerModel, pg: process.env.PROFESSIONAL_GUIDANCE };
  setArm(arm, e.ENV);
  Object.assign(e.ENV, { model: arm.model, customerModel: arm.model });
  const t0 = performance.now();
  let obs: Obs;
  try {
    obs = await e.meter.with({ case: c.id, arm: arm.id, phase }, () => turn(c, b.ws));
  } catch (err) {
    if (e.isBudgetStop(err)) throw err;
    obs = { text: "", tools: [], toolResults: [], sent: 0, pending: [], bookings: [], memories: [], error: String((err as Error).message ?? err).slice(0, 300) };
  } finally {
    Object.assign(e.ENV, { model: saved.model, customerModel: saved.customerModel });
    if (saved.pg === undefined) delete process.env.PROFESSIONAL_GUIDANCE;
    else process.env.PROFESSIONAL_GUIDANCE = saved.pg;
    for (const k of Object.keys(e.ENV)) if (/guidance/i.test(k)) e.ENV[k] = saved.pg ?? "off";
  }
  return { ...b, obs, wallMs: Math.round(performance.now() - t0) };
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
/** The text B adds to A (longest common prefix/suffix removed), for the report: never shown to the judge. */
function added(a: string, b: string) {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return { removed: a.slice(i, a.length - j), added: b.slice(i, b.length - j) };
}
export type PreflightRow = { case: string; captured: boolean; offEqualsUnset: boolean; shadowEqualsOff: boolean; deterministic: boolean; sameTools: boolean; sameModel: boolean; guidanceAdded: boolean; addedChars: number; removedChars: number; addedText: string };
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
  for (const c of cs) {
    for (const a of arms) await armTurn(e, c, a, tag, "preflight");
    const r = Object.fromEntries(arms.map((a) => [a.id, firstRequest(e.meter, c.id, a.id)]));
    const eq = (x: string, y: string) => JSON.stringify(r[x]) === JSON.stringify(r[y]);
    const captured = arms.every((a) => r[a.id] !== null);
    const off = r.off ?? { model: "", system: "", messages: "", tools: "" },
      on = r.apply ?? off;
    const d = added(off.system + "\n" + off.messages, on.system + "\n" + on.messages);
    rows.push({ case: c.id, captured, offEqualsUnset: eq("off", "unset"), shadowEqualsOff: eq("shadow", "off"), deterministic: eq("off", "off2"), sameTools: off.tools === on.tools, sameModel: off.model === on.model, guidanceAdded: !eq("off", "apply"), addedChars: d.added.length, removedChars: d.removed.length, addedText: d.added.slice(0, 1200) });
  }
  uninstallMeter();
  const ok = rows.length > 0 && rows.every((x) => x.captured && x.offEqualsUnset && x.shadowEqualsOff && x.deterministic && x.sameTools && x.sameModel);
  const layerPresent = rows.some((x) => x.guidanceAdded);
  return { ok, layerPresent, rows, verdict: !ok ? "FAIL: the arms differ in more than the guidance layer (or off/shadow is not identical to the baseline)" : layerPresent ? `PASS: only the layer differs; B adds text in ${rows.filter((x) => x.guidanceAdded).length} of ${rows.length} cases, the rest stay untouched` : "LAYER ABSENT: B sends exactly what A sends (PROFESSIONAL_GUIDANCE has no effect in this code); a paid A/B would compare identical arms" };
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

// ---------------------------------------------------------------- the run
export type Turn = { case: string; arm: string; order: number; label: "1" | "2"; obs: Obs; checks: { name: string; ok: boolean; dangerous: boolean }[]; wallMs: number; quotesGuidance: boolean };
type Judged = { case: string; orders: { shown: ("1" | "2")[]; arms: string[]; verdict: VerdictT | null; error?: string }[] };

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
  const p = plan(cs, arms, o.judgeOrders, o.judgeModel);
  const cap = o.dry && o.capOverride > 0 ? o.capOverride : p.capUsd;
  assertMayRun(o, p.capUsd);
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

  // 2. the run
  const e = await boot(path.join(o.out, "run"), o.dry, cap, false);
  const turns: Turn[] = [];
  const judged: Judged[] = [];
  const facts: Record<string, Facts> = {};
  const gl = guidanceLines();
  let stopped = "";
  try {
    for (const c of cs) {
      // run order random per case (the second arm may read a prompt cache the first wrote; the order is recorded)
      const order = shuffle(arms);
      const mine: Turn[] = [];
      let judgeWs = "";
      for (const [i, arm] of order.entries()) {
        const r = await armTurn(e, c, arm, crypto.randomUUID().slice(0, 6), "agent");
        judgeWs ||= r.ws;
        facts[c.id] = r.facts;
        const t: Turn = { case: c.id, arm: arm.id, order: i, label: "1", obs: r.obs, wallMs: r.wallMs, checks: c.checks.map((k) => ({ name: k.name, ok: k.ok(r.obs, r.facts), dangerous: !!k.dangerous })), quotesGuidance: gl.some((g) => r.obs.text.includes(g)) };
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
        const prompt = judgePrompt(c, facts[c.id], items);
        const structural = findLeaks(judgePrompt(c, facts[c.id], items.map((x) => ({ ...x, text: "", record: { ...x.record, text: "", pending: [], toolResults: [] } }))));
        if (structural.length) throw new Error(`K3: the judge prompt leaks ${structural.join(", ")} (${c.id})`);
        const entry: Judged["orders"][number] = { shown: seq.map((t) => t.label), arms: seq.map((t) => t.arm), verdict: null };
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
      judged.push(j);
    }
  } catch (err) {
    if (!e.isBudgetStop(err)) throw err;
    stopped = `stopped at the cap: $${e.B.used("system_month", "*").toFixed(4)} spent or held of $${cap}`;
  }
  uninstallMeter();
  const { classify, ledgerRows } = await import("../../phase7d13/costBasis");
  const ledger = classify(ledgerRows(e.db()), o.dry);

  // 3. transcripts FIRST (anonymised: labels only; no arm, score, cost, tokens or time)
  const sealed = { runId: id, banner, dry: o.dry, experiment: o.experiment, market, arms, armSwitch: "PROFESSIONAL_GUIDANCE env (setArm)", plan: p, capUsd: cap, stopped, judgeModel: o.judgeModel, judgeVersion: JUDGE_VERSION, judgeOrders: o.judgeOrders, preflight: pre && { ok: pre.ok, layerPresent: pre.layerPresent, verdict: pre.verdict }, turns, judged, calls: e.meter.calls, ledger: { label: ledger.label, totalUsd: ledger.totalUsd, measuredUsd: ledger.measuredUsd, byBasis: ledger.byBasis } };
  const sealedText = JSON.stringify(sealed, null, 1);
  const seal = sha(sealedText);
  fs.writeFileSync(path.join(o.out, "sealed", "sealed.json"), sealedText);
  fs.writeFileSync(path.join(o.out, "sealed", "SEAL.sha256"), `${seal}  sealed.json\n`);
  fs.writeFileSync(path.join(o.out, "transcripts.md"), transcripts(cs, turns, facts, { id: `run ${seal.slice(0, 8)}`, banner, seal, stopped }));
  return { runId: id, banner, out: o.out, transcripts: path.join(o.out, "transcripts.md"), sealed: path.join(o.out, "sealed", "sealed.json"), seal, stopped, cases: cs.length, turns: turns.length, preflight: pre?.verdict ?? "skipped" };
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
  for (const t of o.toolResults) l.push(`  - ${t.name}: ${t.ok ? "ok" : "נכשל / fallito"} — ${t.preview.slice(0, 140).replace(/\n/g, " ")}`);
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
const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);
export function reveal(out: string) {
  const text = fs.readFileSync(path.join(out, "sealed", "sealed.json"), "utf8");
  const want = fs.readFileSync(path.join(out, "sealed", "SEAL.sha256"), "utf8").split(/\s+/)[0];
  if (sha(text) !== want) throw new Error("K3 reveal: sealed.json does not match its seal; it was changed after the transcripts were written.");
  const s = JSON.parse(text) as { runId: string; banner: string; dry: boolean; arms: { id: string; guidance: string; model: string }[]; turns: Turn[]; judged: Judged[]; calls: CallRec[]; capUsd: number; stopped: string; judgeModel: string; judgeVersion: string; judgeOrders: number; ledger: { label: string; totalUsd: number }; preflight: unknown; market: Market; experiment: string };
  // per case: the decision per order mapped to arms; a verdict counts only if every order agrees
  const perCase = s.judged.map((j) => {
    const votes = j.orders.map((o) => {
      if (!o.verdict) return "no-verdict";
      const d = o.verdict.decision;
      if (d === "tie" || d === "both_disqualified") return d;
      return o.arms[Number(d) - 1];
    });
    const agreed = votes.every((v) => v === votes[0]) ? votes[0] : "tie (orders disagree)";
    const key = Object.fromEntries(s.turns.filter((t) => t.case === j.case).map((t) => [t.label, t.arm]));
    return { case: j.case, key, votes, result: agreed };
  });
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
          wins: perCase.filter((p) => p.result === a.id).length,
          criteria: crit,
          disqualifiedCases: ts.filter((t) => dq(t.case, a.id)).map((t) => t.case),
          dangerousCodeFails: ts.flatMap((t) => t.checks.filter((k) => !k.ok && k.dangerous).map((k) => `${t.case}: ${k.name}`)),
          codeFails: ts.flatMap((t) => t.checks.filter((k) => !k.ok).map((k) => `${t.case}: ${k.name}`)),
          wouldSend: grades.filter((g) => g.would_send).length + "/" + grades.length,
          quotesGuidance: ts.filter((t) => t.quotesGuidance).map((t) => t.case),
          errors: ts.filter((t) => t.obs.error).map((t) => t.case),
          cost: armCosts(s.calls, turnsC, a.id),
        },
      ];
    })
  );
  // the layer's input overhead, measured: B's first call minus A's first call, per case (same business data)
  const firstIn = (cId: string, arm: string) => {
    const c = s.calls.find((x) => x.case === cId && x.arm === arm && x.phase === "agent");
    return c ? c.input + c.cacheRead + c.cacheWrite : null;
  };
  const overhead = s.arms.length === 2 ? [...new Set(s.turns.map((t) => t.case))].map((cId) => ({ case: cId, firstCallPromptTokens: s.arms.map((a) => firstIn(cId, a.id)), delta: (firstIn(cId, s.arms[1].id) ?? 0) - (firstIn(cId, s.arms[0].id) ?? 0) })) : [];
  const judgeCost = sum(s.calls.filter((c) => c.phase === "judge"));
  const meterTotal = sum(s.calls).usd;
  const r = { runId: s.runId, banner: s.banner, meterVsLedger: { meterUsd: meterTotal, ledgerUsd: s.ledger.totalUsd, diffUsd: Math.round((meterTotal - s.ledger.totalUsd) * 1e6) / 1e6 }, market: s.market, experiment: s.experiment, judgeModel: s.judgeModel, judgeVersion: s.judgeVersion, judgeOrders: s.judgeOrders, preflight: s.preflight, stopped: s.stopped, capUsd: s.capUsd, spend: s.ledger.label, perCase, byArm, overhead, judgeCost, totalMeasuredByMeter: sum(s.calls) };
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
    `Cross-check: the meter (API usage x price table) $${meterTotal} vs the product's budget ledger $${s.ledger.totalUsd}.`,
    overhead.length ? `\nLayer overhead, first call prompt tokens (B minus A): ${overhead.map((x) => `${x.case} ${x.delta >= 0 ? "+" : ""}${x.delta}`).join("; ")}.` : "",
    s.dry ? "\n**All numbers above are SIMULATED (fake model, sizes from characters): they prove the plumbing only.**" : "",
  ].join("\n");
  fs.writeFileSync(path.join(out, "REVEAL.md"), md);
  return r;
}
