import { db, now, newId, logActivity } from "../db";
import { isPaused } from "./pause";
import { ENV } from "../env";
import { UserError } from "../errors";
import { workspaceLocale, wsText } from "../locale";
import { localeInfo } from "../../shared/locale";
import { utcToZoned } from "../../shared/booking";
import { isOrdinaryNumber, normalizePhone } from "../../shared/phone";
import { hasAddon } from "./addons";
import { businessNumber, twilio } from "./phoneNumbers";
import { ended } from "./now";
import { notifyOwner } from "./ownerline";
import { usageCycle, workspacePlan } from "../plans";

/**
 * Lead callback (the "leadCallback" add-on): a visitor who asks to be called back, on the business's
 * page, gets a call from the business's own number within a couple of minutes. The front-desk agent
 * opens by saying who it is (an AI assistant, the call is transcribed) and why it calls, then the
 * conversation goes on like any incoming call. Only people who asked are ever called; outside
 * calling hours the call waits for the next window. No answer: one more try after 10 minutes, then
 * the owner is told.
 */

const RETRY_AFTER = 10 * 60e3;
const MAX_TRIES = 2;
const SAME_PHONE = 12 * 3600e3;

type Row = { id: string; workspace_id: string; name: string; phone: string; note: string; status: string; attempts: number; due_at: number; call_sid: string };

const zone = (ws: string) => localeInfo(workspaceLocale(ws)).timeZone;

/** Italy's national holidays (feste nazionali), plus Easter Monday: no callbacks on those days. */
const IT_HOLIDAYS = ["01-01", "01-06", "04-25", "05-01", "06-02", "08-15", "11-01", "12-08", "12-25", "12-26"];
function easterMonday(y: number) {
  // Anonymous Gregorian algorithm (Meeus/Jones/Butcher): Easter Sunday, then the day after.
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  const t = new Date(Date.UTC(y, month - 1, day + 1));
  return `${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}
export const italianHoliday = (date: string) => IT_HOLIDAYS.includes(date.slice(5)) || date.slice(5) === easterMonday(Number(date.slice(0, 4)));

/**
 * Israel's holidays by the Hebrew calendar: no callbacks on a holiday (Rosh Hashanah, Yom Kippur, the
 * first and last days of Sukkot and Pesach, Shavuot), and on its eve only until 13:00, like Friday.
 */
const HE_HOLIDAYS = ["1 Tishri", "2 Tishri", "10 Tishri", "15 Tishri", "22 Tishri", "15 Nisan", "21 Nisan", "6 Sivan"];
const HE_EVES = ["29 Elul", "9 Tishri", "14 Tishri", "21 Tishri", "14 Nisan", "20 Nisan", "5 Sivan"];
const hebrewDate = new Intl.DateTimeFormat("en-u-ca-hebrew", { timeZone: "UTC", day: "numeric", month: "long" });
function hebrewDay(date: string) {
  const parts = hebrewDate.formatToParts(new Date(`${date}T12:00:00Z`));
  return `${parts.find((p) => p.type === "day")?.value} ${parts.find((p) => p.type === "month")?.value}`;
}
export const israeliHoliday = (date: string) => HE_HOLIDAYS.includes(hebrewDay(date));
export const israeliHolidayEve = (date: string) => HE_EVES.includes(hebrewDay(date));

/** Hours a business may call back: weekdays 9–20; in Israel Friday and holiday eves until 13, never on Saturday or a holiday, in Italy never on Sunday, a national holiday or at lunch (13–15). */
export function inCallingHours(ws: string, at: number) {
  const { date, time, weekday } = utcToZoned(at, zone(ws));
  const h = Number(time.slice(0, 2)) + Number(time.slice(3)) / 60;
  if (workspaceLocale(ws) === "he") {
    if (weekday === 6 || israeliHoliday(date)) return false;
    if (weekday === 5 || israeliHolidayEve(date)) return h >= 9 && h < 13;
  } else {
    if (weekday === 0 || italianHoliday(date)) return false;
    // Italian shops and offices mostly don't answer at lunch.
    if (h >= 13 && h < 15) return false;
  }
  return h >= 9 && h < 20;
}

/** The next moment inside calling hours (now if already inside). */
export function nextCallTime(ws: string, at: number) {
  if (inCallingHours(ws, at)) return at;
  let t = Math.ceil(at / (15 * 60e3)) * 15 * 60e3;
  for (let i = 0; i < 4 * 24 * 4 && !inCallingHours(ws, t); i++) t += 15 * 60e3;
  return t;
}

/** Callback minutes this month, from the calls' first and last moments. */
export function callbackMinutesThisMonth(ws: string, at = now()) {
  const { start } = usageCycle(ws, at);
  return (
    db()
      .prepare("SELECT coalesce(sum(max(1, (last_at - started_at + 59999) / 60000)), 0) AS n FROM phone_calls WHERE workspace_id = ? AND kind = 'callback' AND started_at >= ?")
      .get(ws, start) as { n: number }
  ).n;
}

/** Whether this business calls leads back now: the add-on, a number to call from, Twilio, minutes left. */
export function callbackReady(ws: string) {
  if (!hasAddon(ws, "leadCallback") || !businessNumber(ws) || !ENV.twilioSid || !ENV.twilioToken || !ENV.publicUrl) return false;
  return callbackMinutesThisMonth(ws) < workspacePlan(ws).addons.leadCallback.quota;
}

/** A visitor asked to be called back. Returns when the call is due (now, or the next calling window). */
export function requestCallback(ws: string, input: { name: string; phone: string; note?: string; source?: string }, at = now()) {
  if (!callbackReady(ws)) throw new UserError("leadCallback.err.off", undefined, 404);
  const locale = workspaceLocale(ws);
  const phone = normalizePhone(input.phone, locale);
  // Only numbers in the business's own country: no calls abroad (premium numbers, toll fraud).
  if (!isOrdinaryNumber(phone, locale)) throw new UserError("err.invalidInput");
  // A ceiling per business per day, whatever the form is fed with.
  const today = (db().prepare("SELECT COUNT(*) AS n FROM lead_callbacks WHERE workspace_id = ? AND created_at > ?").get(ws, at - 864e5) as { n: number }).n;
  if (today >= Number(process.env.CALLBACKS_PER_DAY || 25)) throw new UserError("leadCallback.err.off", undefined, 429);
  const recent = db().prepare("SELECT due_at FROM lead_callbacks WHERE workspace_id = ? AND phone = ? AND created_at > ? ORDER BY created_at DESC LIMIT 1").get(ws, phone, at - SAME_PHONE) as
    | { due_at: number }
    | undefined;
  if (recent) return { due: recent.due_at, duplicate: true };
  const due = nextCallTime(ws, at);
  // The name is spoken on the call: letters only, so the form can't make the business say anything else.
  const name = input.name.replace(/[^\p{L}\p{M}' -]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  db()
    .prepare("INSERT INTO lead_callbacks (id, workspace_id, name, phone, note, source, status, attempts, due_at, call_sid, created_at) VALUES (?,?,?,?,?,?, 'queued', 0, ?, '', ?)")
    .run(newId(), ws, name, phone, (input.note ?? "").trim().slice(0, 300), input.source ?? "site", due, at);
  const later = due > at + 60e3;
  logActivity(ws, "phone", wsText(ws, later ? "leadCallback.activity.later" : "leadCallback.activity.new", { name: name || phone }), {});
  void notifyOwner(ws, wsText(ws, later ? "leadCallback.owner.later" : "leadCallback.owner.new", { name: name || "—", phone }));
  if (!later) void dueCallbacks(at).catch((e) => console.error("lead callback:", (e as Error).message));
  return { due, duplicate: false };
}

/** The front desk that takes the call (the agent the business number rings). */
function deskToken(ws: string) {
  const n = businessNumber(ws);
  const a = db().prepare("SELECT public_token FROM agents WHERE id = ?").get(n?.agent_id ?? "") as { public_token: string } | undefined;
  return a?.public_token ?? "";
}

/** Places the calls that are due. Runs from the scheduler, and right after a request. */
let busy = false;
export async function dueCallbacks(at = now()) {
  if (busy) return 0;
  busy = true;
  try {
    const rows = db().prepare("SELECT * FROM lead_callbacks WHERE status = 'queued' AND due_at <= ? ORDER BY due_at LIMIT 10").all(at) as Row[];
    let n = 0;
    for (const r of rows) {
      const ws = r.workspace_id;
      if (!callbackReady(ws)) {
        db().prepare("UPDATE lead_callbacks SET status = 'off' WHERE id = ?").run(r.id);
        continue;
      }
      if (!inCallingHours(ws, at)) {
        db().prepare("UPDATE lead_callbacks SET due_at = ? WHERE id = ?").run(nextCallTime(ws, at), r.id);
        continue;
      }
      // The owner paused the team: no AI call goes out; it waits until they switch back on.
      if (isPaused(ws)) {
        db().prepare("UPDATE lead_callbacks SET due_at = ? WHERE id = ?").run(at + 15 * 60e3, r.id);
        continue;
      }
      const token = deskToken(ws);
      const from = businessNumber(ws)!.number;
      db().prepare("UPDATE lead_callbacks SET status = 'calling', attempts = attempts + 1 WHERE id = ?").run(r.id);
      try {
        const call = await twilio<{ sid: string }>("/Calls.json", {
          form: {
            To: r.phone,
            From: from,
            Url: `${ENV.publicUrl}/hooks/voice/${token}/callback/${r.id}`,
            Method: "POST",
            StatusCallback: `${ENV.publicUrl}/hooks/voice/${token}/callback/${r.id}/status`,
            StatusCallbackMethod: "POST",
            Timeout: "25",
          },
        });
        db().prepare("UPDATE lead_callbacks SET call_sid = ? WHERE id = ?").run(call.sid, r.id);
        // Counted as callback minutes, not the receptionist's.
        db()
          .prepare("INSERT INTO phone_calls (call_sid, workspace_id, started_at, last_at, to_number, kind) VALUES (?,?,?,?,?, 'callback') ON CONFLICT(call_sid) DO UPDATE SET kind = 'callback'")
          .run(call.sid, ws, at, at, from);
        n++;
      } catch (e) {
        console.error("lead callback call:", (e as Error).message);
        callEnded(r.id, "failed", at);
      }
    }
    return n;
  } finally {
    busy = false;
  }
}

export function callbackRow(id: string) {
  return (db().prepare("SELECT * FROM lead_callbacks WHERE id = ?").get(id) as Row | undefined) ?? null;
}

/** What the assistant says first when the lead answers. */
export function callbackOpener(r: Row) {
  const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(r.workspace_id) as { name: string };
  const first = r.name.split(/\s+/)[0] ?? "";
  // The visitor's note stays for the assistant and the owner; the call never reads it out.
  return wsText(r.workspace_id, "leadCallback.opener", { name: first, business: w.name });
}

/** Twilio says how the call ended: answered, or try once more, or tell the owner. */
export function callEnded(id: string, status: string, at = now()) {
  const r = callbackRow(id);
  if (!r || r.status === "done" || r.status === "failed") return;
  const ws = r.workspace_id;
  if (status === "completed") {
    db().prepare("UPDATE lead_callbacks SET status = 'done' WHERE id = ?").run(id);
    logActivity(ws, "phone", wsText(ws, "leadCallback.activity.done", { name: r.name || r.phone }), {});
    ended(ws, { kind: "callback", title: r.name || r.phone }, true);
    return;
  }
  if (!["no-answer", "busy", "failed", "canceled"].includes(status)) return;
  // An unanswered call costs no minutes.
  if (r.call_sid) db().prepare("DELETE FROM phone_calls WHERE call_sid = ?").run(r.call_sid);
  if (r.attempts < MAX_TRIES) {
    db().prepare("UPDATE lead_callbacks SET status = 'queued', due_at = ? WHERE id = ?").run(nextCallTime(ws, at + RETRY_AFTER), id);
    return;
  }
  db().prepare("UPDATE lead_callbacks SET status = 'failed' WHERE id = ?").run(id);
  // The last try failed technically: say so, not "nobody answered".
  const said = wsText(ws, status === "failed" ? "leadCallback.owner.callFailed" : "leadCallback.owner.noAnswer", { name: r.name || "—", phone: r.phone });
  ended(ws, { kind: "callback", title: r.name || r.phone }, false, said);
  void notifyOwner(ws, said);
}

/** Recent requests, for the owner. */
export function recentCallbacks(ws: string) {
  return db().prepare("SELECT id, name, phone, note, status, attempts, due_at, created_at FROM lead_callbacks WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 20").all(ws);
}
