import { db, now } from "../db";
import { workspaceLocale, wsText } from "../locale";
import { fmtDay } from "../../shared/i18n";
import { isUnlimited } from "../../shared/plans";
import { usageCycle, aiRepliesThisMonth, mediaThisMonth, phoneMinutesThisMonth, recordingsThisMonth, teamTasksThisMonth, workspacePlan } from "../plans";
import { callbackMinutesThisMonth } from "./leadCallback";
import { videoMinutesThisMonth } from "./videoAgent";
import { sentThisMonth } from "./broadcast";
import { videosThisMonth } from "./twin";
import { notifyOwner } from "./ownerline";
import { errandsThisMonth } from "./errands";

/** One monthly allowance, in the owner's units: what was used, the limit, what is left. */
export type Meter = { key: MeterKey; unit: "replies" | "tasks" | "minutes" | "media" | "recordings" | "messages" | "videos" | "calls"; used: number; limit: number; left: number };
export type MeterKey = "aiReplies" | "teamTasks" | "phoneMinutes" | "callbackMinutes" | "videoMinutes" | "broadcast" | "twin" | "media" | "recordings" | "assistantCalls";

/** Every allowance this business has this month, the ones it does not have left out. */
export function meters(ws: string): Meter[] {
  const p = workspacePlan(ws);
  const out: Meter[] = [];
  const add = (key: MeterKey, unit: Meter["unit"], used: number, limit: number) => {
    if (limit <= 0 || isUnlimited(limit)) return;
    out.push({ key, unit, used, limit, left: Math.max(0, limit - used) });
  };
  add("aiReplies", "replies", aiRepliesThisMonth(ws), p.limits.aiReplies);
  add("teamTasks", "tasks", teamTasksThisMonth(ws), p.limits.teamTasks);
  // No phone line on this server yet (Twilio not set up): no minutes to count down.
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) add("phoneMinutes", "minutes", phoneMinutesThisMonth(ws), p.limits.phoneMinutes);
  if (p.addons.leadCallback.active) add("callbackMinutes", "minutes", callbackMinutesThisMonth(ws), p.addons.leadCallback.quota);
  if (p.addons.videoAgent.active) add("videoMinutes", "minutes", videoMinutesThisMonth(ws), p.addons.videoAgent.quota);
  if (p.addons.broadcast.active) add("broadcast", "messages", sentThisMonth(ws), p.addons.broadcast.quota);
  if (p.addons.twin.active) add("twin", "videos", videosThisMonth(ws), p.addons.twin.quota);
  if (p.addons.assistantCalls.active) add("assistantCalls", "calls", errandsThisMonth(ws), p.addons.assistantCalls.quota);
  add("media", "media", mediaThisMonth(ws), p.limits.media);
  add("recordings", "recordings", recordingsThisMonth(ws), p.limits.recordings);
  return out;
}

/** When the allowances start again: the same day next month as the plan was bought. */
export function renewsAt(ws: string, at = now()) {
  return usageCycle(ws, at).end;
}

const LEVELS = [100, 80] as const;
let lastAlerts = 0;

/**
 * Tells the owner on WhatsApp once a month per allowance when it reaches 80% and when it runs out,
 * so nothing stops by surprise. Runs at most once an hour.
 */
export async function dueMeterAlerts(at = now(), force = false) {
  if (!force && at - lastAlerts < 3600e3) return;
  lastAlerts = at;
  const rows = db().prepare("SELECT id FROM workspaces").all() as { id: string }[];
  for (const { id: ws } of rows) {
    const cycle = usageCycle(ws, at);
    const month = new Date(cycle.start).toISOString().slice(0, 10);
    for (const m of meters(ws)) {
      const pct = (m.used / m.limit) * 100;
      const level = LEVELS.find((l) => pct >= l);
      if (!level) continue;
      const done = db().prepare("INSERT OR IGNORE INTO meter_alerts (workspace_id, meter, month, level, created_at) VALUES (?,?,?,?,?)").run(ws, m.key, month, level, at);
      if (!done.changes) continue;
      // Reaching 100% also covers the 80% note: one message, not two.
      if (level === 100) db().prepare("INSERT OR IGNORE INTO meter_alerts (workspace_id, meter, month, level, created_at) VALUES (?,?,?,?,?)").run(ws, m.key, month, 80, at);
      const what = wsText(ws, `meters.${m.key}`);
      const text = level === 100 ? wsText(ws, "meters.alert.out", { what, limit: m.limit, date: fmtDay(workspaceLocale(ws), cycle.end) }) : wsText(ws, "meters.alert.near", { what, used: m.used, limit: m.limit, left: m.left });
      await notifyOwner(ws, text);
    }
  }
}
