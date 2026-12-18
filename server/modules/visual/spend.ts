/**
 * 7D.4 money for pictures. A paid picture (generate or AI edit) needs an approved request first:
 *  - the agent asks with the estimate and what the picture is for; the answer is "awaiting approval";
 *  - the owner (or the business's monthly allowance, if the owner set one; 0 by default) approves;
 *  - the approved request is used once, for at most its amount; the real cost is written after.
 * Every line is appended and flushed to disk before the call goes out, so a crash never loses a charge
 * (a request still "reserved" after a restart counts as spent until settled).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ENV } from "../../env";

/**
 * T14: `spec` is the brief the request was planned for (the checked shot or edit spec). The owner approves THAT
 * picture: reserve() refuses another spec on the same request. Requests written before T14 have none (not checked).
 */
export type SpendRequest = { id: string; ws: string; action: "generate" | "edit"; estimateUsd: number; summary: string; status: "awaiting_approval" | "approved" | "declined" | "reserved" | "settled"; costUsd?: number; at: string; by?: string; spec?: unknown };

const file = (ws: string) => {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(ws)) throw new Error("bad workspace id");
  const d = path.join(ENV.dataDir, "visual", ws);
  fs.mkdirSync(d, { recursive: true });
  return path.join(d, "_spend.jsonl");
};

function append(ws: string, line: Record<string, unknown>) {
  const fd = fs.openSync(file(ws), "a");
  try {
    fs.writeSync(fd, JSON.stringify({ ...line, at: new Date().toISOString() }) + "\n");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** Current state of every request (the log replayed). */
export function requests(ws: string): SpendRequest[] {
  const f = file(ws);
  if (!fs.existsSync(f)) return [];
  const map = new Map<string, SpendRequest>();
  for (const l of fs.readFileSync(f, "utf8").split("\n")) {
    if (!l.trim()) continue;
    let o: Partial<SpendRequest> & { id: string };
    try {
      o = JSON.parse(l);
    } catch {
      continue; // a torn last line after a crash
    }
    map.set(o.id, { ...(map.get(o.id) ?? ({} as SpendRequest)), ...o } as SpendRequest);
  }
  return [...map.values()];
}

const monthKey = (iso: string) => iso.slice(0, 7);
/** Spent this month: settled costs, plus the full estimate of anything reserved and not settled. */
export function spentThisMonth(ws: string) {
  const m = monthKey(new Date().toISOString());
  return requests(ws)
    .filter((r) => monthKey(r.at) === m && (r.status === "settled" || r.status === "reserved"))
    .reduce((s, r) => s + (r.status === "settled" ? r.costUsd ?? 0 : r.estimateUsd), 0);
}

/** The owner's monthly allowance for pictures without asking each time (0 = always ask). */
export function allowance(ws: string): number {
  const f = path.join(path.dirname(file(ws)), "_allowance.json");
  if (!fs.existsSync(f)) return 0;
  return Number(JSON.parse(fs.readFileSync(f, "utf8")).monthlyUsd) || 0;
}
export function setAllowance(ws: string, monthlyUsd: number, by: string) {
  if (!(monthlyUsd >= 0 && monthlyUsd <= 500)) throw new Error("allowance must be 0-500 USD a month");
  fs.writeFileSync(path.join(path.dirname(file(ws)), "_allowance.json"), JSON.stringify({ monthlyUsd, by, at: new Date().toISOString() }));
}

/** Ask for money for one picture. Approved at once only inside the owner's allowance. */
export function requestSpend(ws: string, action: SpendRequest["action"], estimateUsd: number, summary: string, o: { askFirst?: boolean; spec?: unknown } = {}): SpendRequest {
  if (!(estimateUsd > 0 && estimateUsd < 50)) throw new Error("estimate out of range");
  const id = crypto.randomBytes(8).toString("hex");
  // 7D.12: an owner who said to be asked before any spend is asked, even inside the standing allowance.
  const auto = !o.askFirst && spentThisMonth(ws) + estimateUsd <= allowance(ws);
  const r: SpendRequest = { id, ws, action, estimateUsd: Math.round(estimateUsd * 10000) / 10000, summary: summary.slice(0, 300), status: auto ? "approved" : "awaiting_approval", at: new Date().toISOString(), by: auto ? "allowance" : undefined, ...(o.spec !== undefined ? { spec: o.spec } : {}) };
  append(ws, r);
  return r;
}

/** The owner's answer (from the owner's screen or chat; never from an agent). */
export function decideSpend(ws: string, id: string, approve: boolean, by: string) {
  const r = requests(ws).find((x) => x.id === id);
  if (!r) throw new Error("no such request");
  if (r.status !== "awaiting_approval") throw new Error(`request is ${r.status}`);
  append(ws, { id, status: approve ? "approved" : "declined", by });
}

/**
 * Just before the paid call: the approved request becomes a reservation (single use).
 * T14: with the spec of this call, a request planned for another brief is refused (the owner approved that picture,
 * not any picture up to its amount). The refusal carries the approved spec, so the planned picture can be made.
 */
export function reserve(ws: string, id: string, maxUsd: number, spec?: unknown) {
  const r = requests(ws).find((x) => x.id === id);
  if (!r) throw new Error("no such spend request");
  if (r.status !== "approved") throw new Error(`spend request is ${r.status}, not approved`);
  if (r.spec !== undefined && spec !== undefined && JSON.stringify(r.spec) !== JSON.stringify(spec))
    throw new Error(`spend request ${id} was approved for another picture (${r.summary}). Make the approved one with exactly this spec: ${JSON.stringify(r.spec).slice(0, 1500)}; or plan the new picture and ask the owner again`);
  if (maxUsd > r.estimateUsd * 1.0001) throw new Error(`this call may cost up to $${maxUsd.toFixed(4)}, above the approved $${r.estimateUsd}`);
  append(ws, { id, status: "reserved" });
}

export function settle(ws: string, id: string, costUsd: number) {
  append(ws, { id, status: "settled", costUsd: Math.round(costUsd * 1e6) / 1e6 });
}
