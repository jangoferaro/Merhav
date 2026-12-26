import { z } from "zod";
import { pdb } from "./payments";
import { db, now, logActivity } from "../db";
import { generateStructured } from "../llm";
import { workspaceLocale, wsText } from "../locale";
import { languageName, localeInfo } from "../../shared/locale";
import { parseProfile } from "../../shared/profile";
import { OUTSIDE_NOTICE, appendMessages, findOrCreateConversation } from "./agents";
import { notifyOwner, ownerPhones, teamLead } from "./ownerline";
import { channelsPrompt } from "./social";
import { lapsedRegulars } from "./customers";
import { getLaunch, hasCustomers, launchBriefStep, nextLaunchStep } from "./launch";
import { customerCards } from "./customers";
import { getBookingSettings } from "./booking";
import { getApprovals } from "../approvals";
import { isPaused } from "./pause";
import { givenLine } from "./given";
import { chancesOn, toTell } from "./chances";

/**
 * The morning brief: one short message a day instead of many pings. What happened since yesterday,
 * what is waiting for the owner, today's bookings, and (with the full team) one content idea the
 * owner can approve with a word. Shown on the dashboard and sent on the owner's WhatsApp line.
 */
const DAY = 864e5;

function localParts(workspaceId: string, t = now()) {
  const tz = localeInfo(workspaceLocale(workspaceId)).timeZone;
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false, weekday: "short" });
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, tz, weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday) };
}

export function briefNumbers(workspaceId: string) {
  const since = now() - DAY;
  const n = (sql: string, ...args: number[]) => (db().prepare(sql).get(workspaceId, ...args) as { n: number }).n;
  const { tz } = localParts(workspaceId);
  const todayBookings = (
    db().prepare("SELECT starts_at, customer_name, service FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') AND starts_at BETWEEN ? AND ? ORDER BY starts_at").all(workspaceId, now(), now() + DAY) as {
      starts_at: number;
      customer_name: string;
      service: string;
    }[]
  ).map((b) => `${new Date(b.starts_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz })} ${b.customer_name}${b.service ? ` (${b.service})` : ""}`);
  return {
    conversations: n("SELECT count(*) AS n FROM conversations WHERE workspace_id = ? AND channel IN ('widget','whatsapp','email','phone') AND created_at > ?", since),
    waitingForYou: n("SELECT count(*) AS n FROM conversations WHERE workspace_id = ? AND mode = 'human'"),
    newRecords: n("SELECT count(*) AS n FROM records WHERE workspace_id = ? AND created_at > ? AND created_by != 'user'", since),
    // Failed sends wait for the owner too (fix and resend, or discard): never hidden from the count.
    toApprove: n("SELECT count(*) AS n FROM outbox WHERE workspace_id = ? AND status IN ('pending','failed')"),
    // 7D.12: booking requests waiting for the owner's confirmation wait for the owner too.
    bookingRequests: n("SELECT count(*) AS n FROM bookings WHERE workspace_id = ? AND status = 'pending' AND starts_at > ?", now()),
    todayBookings,
    // 7D.13: a customer said they paid and nobody checked it: only the owner can confirm (payments.ts).
    paymentClaims: (pdb().prepare("SELECT count(*) AS n FROM biz_pay_requests WHERE workspace_id = ? AND claim <> '' AND cancelled = 0").get(workspaceId) as { n: number }).n,
    lapsedRegulars: lapsedRegulars(workspaceId).map((c) => c.name || c.phone),
  };
}

/** Last week in numbers, and at most one suggestion: the first that applies, in order of what helps most. */
export function weeklySummary(workspaceId: string, at = now()) {
  const since = at - 7 * DAY;
  const n = (sql: string, ...args: unknown[]) => (db().prepare(sql).get(workspaceId, ...(args as number[])) as { n: number }).n;
  const numbers = {
    conversations: n("SELECT count(*) AS n FROM conversations WHERE workspace_id = ? AND channel IN ('widget','whatsapp','email','phone') AND created_at > ?", since),
    bookings: n("SELECT count(*) AS n FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending','completed') AND created_at > ?", since),
    cancelled: n("SELECT count(*) AS n FROM bookings WHERE workspace_id = ? AND status = 'cancelled' AND starts_at > ?", since),
    filled: n("SELECT count(*) AS n FROM waitlist WHERE workspace_id = ? AND status = 'booked' AND offered_at > ?", since),
    handoffs: n("SELECT count(*) AS n FROM conversations WHERE workspace_id = ? AND handoff_at > ?", since),
  };
  const { settings } = getBookingSettings(workspaceId);
  const regulars = customerCards(workspaceId, at).filter((c) => c.visits >= 2).length;
  const toApprove = n("SELECT count(*) AS n FROM outbox WHERE workspace_id = ? AND status = 'pending' AND created_at > ?", since);
  let tip: { key: "weekly.tip.booking" | "weekly.tip.answers" | "weekly.tip.recall" | "weekly.tip.waitlist" | "weekly.tip.approvals"; vars: Record<string, number> } | null = null;
  if (isPaused(workspaceId)) tip = null;
  else if (!settings.enabled && numbers.conversations >= 3) tip = { key: "weekly.tip.booking", vars: {} };
  else if (numbers.handoffs >= 3) tip = { key: "weekly.tip.answers", vars: { n: numbers.handoffs } };
  else if (settings.enabled && !settings.recall && regulars >= 3) tip = { key: "weekly.tip.recall", vars: { n: regulars } };
  else if (settings.enabled && settings.waitlist === false && numbers.cancelled >= 2) tip = { key: "weekly.tip.waitlist", vars: { n: numbers.cancelled } };
  else if (toApprove >= 10 && getApprovals(workspaceId).reminders !== "auto") tip = { key: "weekly.tip.approvals", vars: { n: toApprove } };
  return { numbers, tip };
}

const Idea = z.object({
  topic: z.string().describe("one concrete idea for today's content, specific to this business and this week (season, holiday, a service worth showing); one short sentence"),
  where: z.string().describe("where it goes, only among the places this business has (e.g. Instagram, the Google profile, WhatsApp Status); a few words, as a bare noun phrase with no leading preposition"),
  why: z.string().describe("why it fits now, in a few words"),
});

/** 7D.13 E: exported for the brief experiment (E3); the product calls it from composeBrief only. */
export async function contentIdea(workspaceId: string) {
  const locale = workspaceLocale(workspaceId);
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(workspaceId) as { name: string; business_description: string; profile: string };
  const recent = (db().prepare("SELECT title FROM media WHERE workspace_id = ? AND kind IN ('image','video') ORDER BY created_at DESC LIMIT 8").all(workspaceId) as { title: string }[]).map((r) => r.title);
  return generateStructured({
    workspaceId,
    feature: "brief",
    schema: Idea,
    system: `You are the head of marketing of a small business. Suggest one idea for today's content and where it goes. Write in ${languageName(locale)}, briefly. Do not repeat recent topics. Never invent offers or prices. ${await channelsPrompt(workspaceId)}`,
    prompt: `Business: ${w.name}\n${w.business_description}${givenLine(workspaceId)}\nServices: ${parseProfile(w.profile).services.map((s) => s.name).join(", ")}\nToday: ${localParts(workspaceId).date}\nRecent posts: ${recent.join(" | ") || "none"}`,
  });
}

export async function composeBrief(workspaceId: string) {
  const x = briefNumbers(workspaceId);
  const owner = db()
    .prepare("SELECT u.name FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.role = 'owner' ORDER BY u.created_at LIMIT 1")
    .get(workspaceId) as { name: string } | undefined;
  const lines = [wsText(workspaceId, "brief.title", { name: (owner?.name ?? "").split(" ")[0] }).replace(/\s+\*/, "*")];
  // Before the first customers there is nothing to report: only the step of the plan the owner chose.
  const early = !hasCustomers(workspaceId);
  // A quiet day is one line, not a list of zeros.
  const quiet = !x.conversations && !x.newRecords && !x.waitingForYou && !x.toApprove && !x.bookingRequests && !x.paymentClaims && !x.todayBookings.length;
  if (isPaused(workspaceId)) lines.push(wsText(workspaceId, "pause.briefNote"));
  if (early) {
    /* nothing yet */
  } else if (quiet) lines.push(wsText(workspaceId, "brief.quiet"));
  else if (x.conversations) lines.push(wsText(workspaceId, "brief.conversations", { n: x.conversations }));
  if (x.newRecords) lines.push(wsText(workspaceId, "brief.newRecords", { n: x.newRecords }));
  if (x.waitingForYou) lines.push(wsText(workspaceId, "brief.waitingForYou", { n: x.waitingForYou }));
  if (x.toApprove) lines.push(wsText(workspaceId, "brief.toApprove", { n: x.toApprove }));
  if (x.bookingRequests) lines.push(wsText(workspaceId, "brief.bookingRequests", { n: x.bookingRequests }));
  if (x.paymentClaims) lines.push(wsText(workspaceId, "brief.paymentClaims", { n: x.paymentClaims }));
  // Regulars who stopped coming: once a week (Sunday in Israel, Monday in Italy), not every morning.
  if (x.lapsedRegulars.length && !chancesOn(workspaceId) && localParts(workspaceId).weekday === (workspaceLocale(workspaceId) === "it" ? 1 : 0))
    lines.push(
      wsText(workspaceId, x.lapsedRegulars.length === 1 ? "brief.lapsedOne" : "brief.lapsed", {
        n: x.lapsedRegulars.length,
        names: x.lapsedRegulars.slice(0, 4).join(", "),
      })
    );
  // Once a week, the same day: last week in one line, and one thing worth doing (or nothing).
  if (!early && localParts(workspaceId).weekday === (workspaceLocale(workspaceId) === "it" ? 1 : 0)) {
    const w = weeklySummary(workspaceId);
    if (Object.values(w.numbers).some((n) => Number(n) > 0)) lines.push("", wsText(workspaceId, "weekly.line", w.numbers));
    if (w.tip) lines.push(wsText(workspaceId, w.tip.key, w.tip.vars));
  }
  if (!quiet && !early) lines.push(x.todayBookings.length ? wsText(workspaceId, "brief.bookings", { list: x.todayBookings.slice(0, 8).join(", ") }) : wsText(workspaceId, "brief.noBookings"));
  let idea: { topic: string; why: string; where: string } | null = null;
  const lead = teamLead(workspaceId);
  // A new business without customers: today's step to its first customers, instead of a content idea
  // (one action a day, not two).
  let step: Awaited<ReturnType<typeof launchBriefStep>> = null;
  if (lead) step = await launchBriefStep(workspaceId).catch((e) => (console.error("launch step:", (e as Error).message), null));
  // Where money waits (chances.ts): one thing a day at most, ready on the home page. It stands in for the idea of the day.
  const chance = step || early || isPaused(workspaceId) ? null : toTell(workspaceId);
  if (step) {
    if (!early) lines.push("");
    lines.push(wsText(workspaceId, "brief.launchStep", { day: step.day, task: step.task }));
    if (step.text) lines.push(wsText(workspaceId, step.isPost ? "brief.launchPost" : "brief.launchText"), step.text);
    lines.push(wsText(workspaceId, "brief.launchDone"));
  } else if (chance) {
    lines.push("", wsText(workspaceId, "brief.chance", { title: chance.title, why: chance.why, link: chance.link }));
  } else if (lead?.department === "ceo" && !early) {
    try {
      idea = await contentIdea(workspaceId);
      lines.push("", wsText(workspaceId, "brief.idea", { topic: idea.topic, why: idea.why, where: idea.where }));
    } catch {
      idea = null;
    }
  }
  return { text: lines.join("\n"), idea, numbers: x };
}

/** Today's brief for the dashboard, if one was made. */
export function todaysBrief(workspaceId: string) {
  return (db().prepare("SELECT text, created_at FROM briefs WHERE workspace_id = ? AND day = ?").get(workspaceId, localParts(workspaceId).date) as { text: string; created_at: number } | undefined) ?? null;
}

export async function sendBrief(workspaceId: string) {
  const day = localParts(workspaceId).date;
  const b = await composeBrief(workspaceId);
  db().prepare("INSERT OR REPLACE INTO briefs (workspace_id, day, text, created_at) VALUES (?,?,?,?)").run(workspaceId, day, b.text, now());
  // In the owner's conversation with the team, so a reply ("yes, make it") has the context.
  const lead = teamLead(workspaceId);
  const phones = ownerPhones(workspaceId);
  if (lead && phones.length) {
    const conv = findOrCreateConversation(workspaceId, lead.id, "agent", "owner_whatsapp", `whatsapp:${phones[0]}`, wsText(workspaceId, "ownerLine.title"));
    appendMessages(conv, [
      { role: "user", content: wsText(workspaceId, "brief.trigger") },
      { role: "assistant", content: [{ type: "text", text: b.text }] },
    ], OUTSIDE_NOTICE);
  }
  // 7B F23: "sent" only when it reached the owner. Otherwise it waits on the dashboard, said and recorded.
  const sent = await notifyOwner(workspaceId, b.text, { recorded: true }).catch(() => false);
  logActivity(workspaceId, "brief", wsText(workspaceId, sent ? "activity.briefSent" : "activity.briefNotSent"), {});
  if (!sent) {
    const { recordAction } = await import("../actionResults");
    recordAction({ workspaceId, kind: "brief.send", status: "FAILED", failure: "not_connected", reason: "the morning brief could not reach the owner on WhatsApp (no verified number, or WhatsApp did not take it)", recovery: "it waits on the dashboard; link or check the owner's WhatsApp number in Settings", needsHuman: true, idemKey: `brief:${day}` });
  }
  return b;
}

/** Called by the scheduler: from 8:00 local time, once a day, for businesses that want it. */
export async function dueBriefs(limit = 5) {
  const rows = db().prepare("SELECT id FROM workspaces WHERE morning_brief = 1").all() as { id: string }[];
  let sent = 0;
  for (const { id } of rows) {
    if (sent >= limit) break;
    const { date, hour } = localParts(id);
    if (hour < 8) continue;
    if (db().prepare("SELECT 1 FROM briefs WHERE workspace_id = ? AND day = ?").get(id, date)) continue;
    // Only businesses that are actually using the platform: some agent and some activity this week.
    const active = db().prepare("SELECT 1 FROM activity WHERE workspace_id = ? AND created_at > ? LIMIT 1").get(id, now() - 7 * DAY);
    if (!active || !teamLead(id)) continue;
    // Nothing to say before customers come in, unless the owner chose the first-customers plan.
    if (!hasCustomers(id) && !(getLaunch(id) && nextLaunchStep(id))) continue;
    await sendBrief(id).catch((e) => console.error("brief failed:", (e as Error).message));
    sent++;
  }
}
