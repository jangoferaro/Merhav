/**
 * 7D.13 E: who a model call worked for. Set around an agent turn (agents.ts) or a routine (scheduler.ts); read when the
 * call is recorded (llm.ts recordUsage: the usage row) and reserved (budget.ts reserve: the ledger row's agent).
 * Nested scopes add to the outer one: a delegation inside a turn is recorded under the agent that did the work, in the
 * same budget task. Recording only: nothing here changes a cap, a reservation, a settle amount or a model.
 *
 * The usage row then carries: workspace, agent id + catalog key, channel, task (the budget task id), task type, route,
 * model, tokens (input / output / cache read / cache write), cost and its basis:
 *   measured            the provider reported the tokens and the model is in the price table (list price x tokens)
 *   estimated_price     tokens reported, but the model is not in the price table: priced as the main model
 * Ledger-only money (a failed try counted at its worst case, a crash, an open reservation, a picture with no usage) is
 * estimated and is reported as such by costReport.ts.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { routeOf } from "./routing";

export type Meter = { workspaceId?: string; agentId?: string; agentKey?: string; channel?: string; taskType?: string };
const meterScope = new AsyncLocalStorage<Meter>();

export function withMeter<T>(m: Meter, fn: () => T): T {
  const set = Object.fromEntries(Object.entries(m).filter(([, v]) => v)) as Meter;
  return meterScope.run({ ...(meterScope.getStore() ?? {}), ...set }, fn);
}
export const currentMeter = (): Meter => meterScope.getStore() ?? {};

export type MeterRow = { agent_id: string; agent_key: string; channel: string; task: string; task_type: string; route: string };
/** The extra columns of one usage row, from the scope and the feature. */
export function meterRow(feature: string, task = ""): MeterRow {
  const m = currentMeter();
  const route = routeOf(feature, m.channel);
  return { agent_id: m.agentId ?? "", agent_key: m.agentKey ?? "", channel: m.channel ?? "", task, task_type: m.taskType || route, route };
}

/** The usage table's metering columns (additive migration, db.ts). */
export const USAGE_METER_COLUMNS: [string, string][] = [
  ["agent_id", "TEXT NOT NULL DEFAULT ''"],
  ["agent_key", "TEXT NOT NULL DEFAULT ''"],
  ["channel", "TEXT NOT NULL DEFAULT ''"],
  ["task", "TEXT NOT NULL DEFAULT ''"],
  ["task_type", "TEXT NOT NULL DEFAULT ''"],
  ["route", "TEXT NOT NULL DEFAULT ''"],
  // NULL on rows written before 7D.13: the report prices those from their tokens.
  ["cost_usd", "REAL"],
  ["basis", "TEXT NOT NULL DEFAULT ''"],
  // Paid services without tokens (serviceMeter.ts): how many units (characters, minutes, pictures) were billed.
  ["service_units", "REAL NOT NULL DEFAULT 0"],
  ["service_unit", "TEXT NOT NULL DEFAULT ''"],
];
