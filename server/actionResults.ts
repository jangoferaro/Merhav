/**
 * One record for every business action an agent asks the system to do (a call, a message, a booking,
 * a picture, a calendar event...), written by the server code that did the action, never by the model.
 *
 * Why: an agent's own text is not proof. A tool that failed quietly, or half way, used to leave the
 * agent (and the owner) believing it worked. Here the status is set only by the code that saw the
 * provider's answer; the model only reads it. A status never goes up without proof: SUCCESS needs a
 * provider id or a row id, and DELIVERED needs a delivery receipt (accepted by the provider is not
 * delivered). The record carries what failed, why, what can be done and whether a person is needed.
 *
 * It also follows the delegation chain (Maya -> department head -> specialist): every result recorded
 * inside a specialist's run goes up with the run, so the head and the CEO see it as data, not as
 * whatever the specialist chose to write. Results never cross businesses.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { db } from "./db";

export const STATUSES = [
  "CREATED",
  "DRAFT",
  "PENDING_APPROVAL",
  "QUEUED",
  "IN_PROGRESS",
  "PARTIAL_SUCCESS",
  "SUCCESS",
  "FAILED",
  "BLOCKED",
  "CANCELLED",
  "UNKNOWN",
] as const;
export type ActionStatus = (typeof STATUSES)[number];

/** For sends: the provider took it (accepted) is not the person got it (delivered). */
export type Delivery = "none" | "accepted" | "delivered" | "undelivered";

/** Why it did not work; each kind has its own recovery rule (recoveryFor). */
export const FAILURES = ["temporary", "permanent", "no_permission", "not_connected", "missing_info", "unknown_outcome", "over_budget", "partial"] as const;
export type FailureKind = (typeof FAILURES)[number];

export interface ActionResult {
  id: string;
  workspaceId: string;
  kind: string;
  /** The agent that ran the tool, and the one that delegated the task to it (if any). */
  agentId: string | null;
  delegatedBy: string | null;
  status: ActionStatus;
  delivery: Delivery;
  /** Ids the provider or the database gave back (message sid, event id, row id). Never personal data. */
  proof: Record<string, string>;
  failure: FailureKind | null;
  reason: string;
  /** What can be done about it (for the owner and the agent), and the next step the system takes. */
  recovery: string;
  next: string;
  needsHuman: boolean;
  /** For a partial result: how many of how many. */
  done?: number;
  total?: number;
  at: number;
  updatedAt: number;
}

const TERMINAL: ActionStatus[] = ["SUCCESS", "FAILED", "CANCELLED", "BLOCKED"];
const GOOD: ActionStatus[] = ["SUCCESS", "PARTIAL_SUCCESS"];

// ---- Privacy: reasons are for people, but never carry phone numbers, e-mails or secrets --------

export function redact(text: string) {
  return String(text ?? "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/\+?\d[\d\s-]{6,}\d/g, "[number]")
    .replace(/\b(sk|pk|rk|AC|SK)[-_]?[A-Za-z0-9]{12,}\b/g, "[secret]")
    .replace(/(token|key|password|secret)=\S+/gi, "$1=[secret]")
    .slice(0, 300);
}

/** Only ids: short, no spaces, no personal data. Anything else is dropped. */
function cleanProof(p: Record<string, unknown> = {}) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(p)) {
    const s = String(v ?? "");
    if (/^[\w:.#/-]{1,120}$/.test(s) && !/@/.test(s) && !/^\+?\d{7,}$/.test(s)) out[k.slice(0, 40)] = s;
  }
  return out;
}

// ---- Storage -----------------------------------------------------------------------------------

export function ensureActionTable() {
  db().exec(`CREATE TABLE IF NOT EXISTS action_results (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    agent_id TEXT,
    delegated_by TEXT,
    status TEXT NOT NULL,
    delivery TEXT NOT NULL DEFAULT 'none',
    proof TEXT NOT NULL DEFAULT '{}',
    failure TEXT,
    reason TEXT NOT NULL DEFAULT '',
    recovery TEXT NOT NULL DEFAULT '',
    next TEXT NOT NULL DEFAULT '',
    needs_human INTEGER NOT NULL DEFAULT 0,
    done INTEGER,
    total INTEGER,
    idem_key TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS action_results_idem ON action_results(workspace_id, idem_key) WHERE idem_key IS NOT NULL;
  CREATE INDEX IF NOT EXISTS action_results_ws ON action_results(workspace_id, created_at);`);
}

type Row = {
  id: string; workspace_id: string; kind: string; agent_id: string | null; delegated_by: string | null; status: ActionStatus; delivery: Delivery;
  proof: string; failure: FailureKind | null; reason: string; recovery: string; next: string; needs_human: number; done: number | null; total: number | null;
  created_at: number; updated_at: number;
};
const fromRow = (r: Row): ActionResult => ({
  id: r.id, workspaceId: r.workspace_id, kind: r.kind, agentId: r.agent_id, delegatedBy: r.delegated_by, status: r.status, delivery: r.delivery,
  proof: JSON.parse(r.proof || "{}"), failure: r.failure, reason: r.reason, recovery: r.recovery, next: r.next, needsHuman: !!r.needs_human,
  ...(r.total != null ? { done: r.done ?? 0, total: r.total } : {}), at: r.created_at, updatedAt: r.updated_at,
});

export function getAction(id: string, workspaceId: string): ActionResult | null {
  ensureActionTable();
  const r = db().prepare("SELECT * FROM action_results WHERE id = ? AND workspace_id = ?").get(id, workspaceId) as Row | undefined;
  return r ? fromRow(r) : null;
}

export function listActions(workspaceId: string, opts: { open?: boolean; limit?: number } = {}) {
  ensureActionTable();
  const rows = db()
    .prepare(`SELECT * FROM action_results WHERE workspace_id = ? ${opts.open ? "AND (needs_human = 1 OR status IN ('FAILED','PARTIAL_SUCCESS','UNKNOWN','BLOCKED'))" : ""} ORDER BY created_at DESC, rowid DESC LIMIT ?`)
    .all(workspaceId, opts.limit ?? 50) as Row[];
  return rows.map(fromRow);
}

export interface RecordInput {
  workspaceId: string;
  kind: string;
  status: ActionStatus;
  agentId?: string | null;
  delegatedBy?: string | null;
  delivery?: Delivery;
  proof?: Record<string, unknown>;
  failure?: FailureKind | null;
  reason?: string;
  recovery?: string;
  next?: string;
  needsHuman?: boolean;
  done?: number;
  total?: number;
  /** The same key twice in one business is the same action: the second call gets the first record. */
  idemKey?: string;
  at?: number;
}

function check(status: ActionStatus, delivery: Delivery, proof: Record<string, string>) {
  if (!STATUSES.includes(status)) throw new Error(`unknown action status ${status}`);
  // A success needs something the provider or the database gave back.
  if (status === "SUCCESS" && !Object.keys(proof).length) throw new Error("SUCCESS needs proof (a provider or row id)");
  if (delivery === "delivered" && !proof.receipt) throw new Error("delivered needs a delivery receipt");
}

/** Writes the record (server code only: no tool exposes this to a model). Returns it. */
export function recordAction(input: RecordInput): ActionResult {
  ensureActionTable();
  const run = runStore.getStore();
  // A run belongs to one business: a record for another business is a bug, never shared up.
  if (run && run.workspaceId !== input.workspaceId) throw new Error("action recorded for another business inside this run");
  const proof = cleanProof(input.proof);
  const delivery = input.delivery ?? "none";
  check(input.status, delivery, proof);
  if (input.idemKey) {
    const old = db().prepare("SELECT * FROM action_results WHERE workspace_id = ? AND idem_key = ?").get(input.workspaceId, input.idemKey) as Row | undefined;
    if (old) return fromRow(old);
  }
  const at = input.at ?? Date.now();
  const r: ActionResult = {
    id: randomUUID(),
    workspaceId: input.workspaceId,
    kind: input.kind,
    agentId: input.agentId ?? run?.agentId ?? null,
    delegatedBy: input.delegatedBy ?? run?.delegatedBy ?? null,
    status: input.status,
    delivery,
    proof,
    failure: input.failure ?? null,
    reason: redact(input.reason ?? ""),
    recovery: redact(input.recovery ?? ""),
    next: redact(input.next ?? ""),
    needsHuman: !!input.needsHuman,
    ...(input.total != null ? { done: input.done ?? 0, total: input.total } : {}),
    at,
    updatedAt: at,
  };
  db()
    .prepare(
      "INSERT INTO action_results (id, workspace_id, kind, agent_id, delegated_by, status, delivery, proof, failure, reason, recovery, next, needs_human, done, total, idem_key, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
    )
    .run(r.id, r.workspaceId, r.kind, r.agentId, r.delegatedBy, r.status, r.delivery, JSON.stringify(r.proof), r.failure, r.reason, r.recovery, r.next, r.needsHuman ? 1 : 0, r.done ?? null, r.total ?? null, input.idemKey ?? null, r.at, r.updatedAt);
  run?.results.push(r);
  return r;
}

/**
 * Moves a record on (QUEUED -> IN_PROGRESS -> SUCCESS, accepted -> delivered...). A finished record
 * stays finished, except FAILED/UNKNOWN that a later check proves; nothing goes up without proof.
 */
export function updateAction(id: string, workspaceId: string, patch: Partial<Omit<RecordInput, "workspaceId" | "kind" | "idemKey">>) {
  const old = getAction(id, workspaceId);
  if (!old) throw new Error("no such action");
  const proof = { ...old.proof, ...cleanProof(patch.proof) };
  const status = patch.status ?? old.status;
  const delivery = patch.delivery ?? old.delivery;
  if (TERMINAL.includes(old.status) && status !== old.status && !(old.status === "FAILED" && GOOD.includes(status) && patch.proof))
    throw new Error(`action ${old.status} is final`);
  check(status, delivery, proof);
  const next: ActionResult = {
    ...old,
    status,
    delivery,
    proof,
    failure: patch.failure !== undefined ? patch.failure : GOOD.includes(status) && status === "SUCCESS" ? null : old.failure,
    reason: patch.reason !== undefined ? redact(patch.reason) : old.reason,
    recovery: patch.recovery !== undefined ? redact(patch.recovery) : old.recovery,
    next: patch.next !== undefined ? redact(patch.next) : old.next,
    needsHuman: patch.needsHuman ?? old.needsHuman,
    ...(patch.total != null ? { done: patch.done ?? 0, total: patch.total } : {}),
    updatedAt: patch.at ?? Date.now(),
  };
  db()
    .prepare("UPDATE action_results SET status = ?, delivery = ?, proof = ?, failure = ?, reason = ?, recovery = ?, next = ?, needs_human = ?, done = ?, total = ?, updated_at = ? WHERE id = ? AND workspace_id = ?")
    .run(next.status, next.delivery, JSON.stringify(next.proof), next.failure, next.reason, next.recovery, next.next, next.needsHuman ? 1 : 0, next.done ?? null, next.total ?? null, next.updatedAt, id, workspaceId);
  const run = runStore.getStore();
  if (run && run.workspaceId === workspaceId) {
    const i = run.results.findIndex((r) => r.id === id);
    if (i >= 0) run.results[i] = next;
    else run.results.push(next);
  }
  return next;
}

// ---- Recovery: what to do for each kind of failure ----------------------------------------------

export interface Recovery {
  /** retry: safe to try again by itself; check_first: look at the real state before any retry. */
  action: "retry" | "check_first" | "ask_owner" | "connect" | "stop";
  maxAttempts: number;
  needsHuman: boolean;
}

/**
 * The rule per failure kind. A retry is allowed only when the action is idempotent (a repeat cannot
 * send, book, charge or call twice); an unknown outcome is checked before anything else.
 */
export function recoveryFor(kind: FailureKind, opts: { idempotent: boolean; attempts?: number }): Recovery {
  const attempts = opts.attempts ?? 0;
  switch (kind) {
    case "temporary":
      return opts.idempotent && attempts < 2 ? { action: "retry", maxAttempts: 2, needsHuman: false } : { action: "ask_owner", maxAttempts: 0, needsHuman: true };
    case "unknown_outcome":
      return { action: "check_first", maxAttempts: opts.idempotent ? 1 : 0, needsHuman: !opts.idempotent };
    case "partial":
      // Only the parts that failed, and only if each part has its own key.
      return opts.idempotent && attempts < 1 ? { action: "retry", maxAttempts: 1, needsHuman: false } : { action: "ask_owner", maxAttempts: 0, needsHuman: true };
    case "not_connected":
      return { action: "connect", maxAttempts: 0, needsHuman: true };
    case "missing_info":
      return { action: "ask_owner", maxAttempts: 0, needsHuman: true };
    case "no_permission":
    case "over_budget":
    case "permanent":
      return { action: "stop", maxAttempts: 0, needsHuman: true };
  }
}

// ---- The delegation chain -----------------------------------------------------------------------

interface Run {
  workspaceId: string;
  agentId: string | null;
  delegatedBy: string | null;
  results: ActionResult[];
}
const runStore = new AsyncLocalStorage<Run>();

/**
 * Runs an agent's turn with its own result list. What a specialist recorded goes up to the run that
 * delegated to it (and from there to the CEO), so a failure deep in the chain reaches the top.
 */
export async function withAgentRun<T>(ctx: { workspaceId: string; agentId: string | null; delegatedBy?: string | null }, fn: () => Promise<T>) {
  const parent = runStore.getStore();
  const run: Run = { workspaceId: ctx.workspaceId, agentId: ctx.agentId, delegatedBy: ctx.delegatedBy ?? null, results: [] };
  try {
    const value = await runStore.run(run, fn);
    return { value, results: run.results };
  } finally {
    if (parent && parent.workspaceId === run.workspaceId) for (const r of run.results) if (!parent.results.some((p) => p.id === r.id)) parent.results.push(r);
  }
}

export const currentRun = () => runStore.getStore() ?? null;

/** The results worth telling the agent above: anything that is not a plain success. */
export const needsAttention = (rs: ActionResult[]) => rs.filter((r) => r.status !== "SUCCESS" || r.needsHuman);

/**
 * A fixed, machine-written block for the agent above (not the specialist's words). The model may
 * repeat it; it may not change it. Empty when everything succeeded.
 */
export function resultsBlock(rs: ActionResult[]) {
  const bad = needsAttention(rs);
  if (!bad.length) return "";
  const lines = bad.map((r) => {
    const parts = [`[${r.status}] ${r.kind}`];
    if (r.total != null) parts.push(`${r.done}/${r.total}`);
    if (r.failure) parts.push(`failure=${r.failure}`);
    if (r.reason) parts.push(`reason: ${r.reason}`);
    if (r.recovery) parts.push(`recovery: ${r.recovery}`);
    if (r.needsHuman) parts.push("needs the owner");
    parts.push(`action ${r.id.slice(0, 8)}`);
    return `- ${parts.join(" · ")}`;
  });
  return `\n\n[System-verified action results. Written by the server, not by the specialist. Do not change them, do not report these as done; tell the owner plainly.]\n${lines.join("\n")}`;
}

// ---- The owner's words ---------------------------------------------------------------------------

/** Round 3: the Italian kind words that are feminine (i18n/it.ts action.kind.*), and the statuses that agree with them. */
const IT_FEM_KINDS = new Set(["studio", "image", "booking", "call", "other"]);
const IT_FEM_STATUS: Record<string, string> = { FAILED: "non riuscita", PARTIAL_SUCCESS: "riuscita solo in parte", BLOCKED: "fermata", UNKNOWN: "non si sa se è riuscita", QUEUED: "non ancora fatta", SUCCESS: "fatta" };

/** Which plain word names an action kind for the owner. */
function kindWord(kind: string) {
  if (/image|carousel|studio/.test(kind)) return kind.includes("image") ? "image" : "studio";
  if (/owner\.whatsapp/.test(kind)) return "whatsapp";
  if (/^message/.test(kind)) return "message";
  if (/calendar/.test(kind)) return "calendar";
  if (/handoff/.test(kind)) return "handoff";
  if (/broadcast/.test(kind)) return "broadcast";
  if (/booking/.test(kind)) return "booking";
  if (/errand|call/.test(kind)) return "call";
  return "other";
}

/**
 * The note the owner reads under the team's answer, in their language, built only from the records
 * (never from the model's words). Empty when nothing needs their attention.
 */
export async function ownerNotice(workspaceId: string, rs: ActionResult[]) {
  const bad = needsAttention(rs).filter((r) => r.status !== "PENDING_APPROVAL");
  if (!bad.length) return "";
  const { wsText, workspaceLocale } = await import("./locale");
  const t = (k: string, v?: Record<string, string | number>) => wsText(workspaceId, k as never, v);
  // Round 3 (external Italian review, section F; CREATIVE_FREEDOM only): the status agrees with an Italian feminine
  // noun ("grafica dello studio: riuscita solo in parte", not "riuscito"). Off: exactly as before.
  const fem = workspaceLocale(workspaceId) === "it" && (await import("./profession/creative/switches")).creativeFreedom();
  const lines = bad.slice(0, 6).map((r) => {
    const count = r.total != null ? ` (${r.done}/${r.total})` : "";
    const fix = r.failure ? ` ${t(`action.fix.${r.failure}`)}` : "";
    const kw = kindWord(r.kind);
    const status = fem && IT_FEM_KINDS.has(kw) && IT_FEM_STATUS[r.status] ? IT_FEM_STATUS[r.status] : t(`action.status.${r.status}`);
    return `• ${t(`action.kind.${kw}`)}: ${status}${count}.${fix}`;
  });
  return `${t("action.notice.title")}\n${lines.join("\n")}`;
}
