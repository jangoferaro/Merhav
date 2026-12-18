/**
 * 7D.17-N4: a multi-message front-desk harness. Free: a scripted fake model (regression-agents/fakeSdk), no network,
 * no key, no money. Everything else is the REAL product path: the team's front desk from the market catalog
 * (installTeam), the real turn handler (runAgentTurn), the real booking / availability / calendar tools, customer
 * memory (customerContext), the WhatsApp inbound handler (answerWhatsApp, provider mocked) and the site chat widget
 * route (POST /api/public/agents/:token/chat over HTTP, SSE).
 *
 * The "model" is a script: for each customer message it plays a list of steps; a step sees the real request (system
 * prompt, tools, the real tool results of this turn) and returns a tool call or the reply text. Steps choose slots
 * FROM the real check_availability output, so the mechanics are exercised end to end. What a real model would do
 * with the same request is NOT tested here (see RESULTS: a fake model cannot prove real-model behaviour).
 */
import { vi } from "vitest";

export type Req = { system?: string | { text: string }[]; messages: { role: string; content: unknown }[]; tools?: { name: string; description?: string; input_schema?: unknown }[] };
export type Act = { tool: string; input: Record<string, unknown> } | { text: string };
export type Ctx = { req: Req; system: string; tools: string[]; last: string; results: string[]; userText: string; turn: number };
export type Step = (c: Ctx) => Act;

const sysText = (r: Req) => (typeof r.system === "string" ? r.system : (r.system ?? []).map((b) => b.text).join("\n\n"));
const blocks = (m: { content: unknown }) => (Array.isArray(m.content) ? (m.content as { type: string; text?: string; content?: unknown }[]) : [{ type: "text", text: String(m.content) }]);
const resultText = (b: { content?: unknown }) => (typeof b.content === "string" ? b.content : Array.isArray(b.content) ? (b.content as { text?: string }[]).map((x) => x.text ?? "").join("") : "");

/** A conversation script: one list of steps per customer message, in order. */
export function scripted(turns: Step[][]) {
  const seen: { turn: number; system: string; tools: string[]; results: string[] }[] = [];
  const brain = (req: Req) => {
    // The customer messages of the conversation: user messages that are not only tool results.
    const userIdx = req.messages.map((m, i) => (m.role === "user" && blocks(m).some((b) => b.type === "text") ? i : -1)).filter((i) => i >= 0);
    const turn = userIdx.length - 1;
    const since = req.messages.slice(userIdx[turn] + 1);
    const results = since.filter((m) => m.role === "user").flatMap((m) => blocks(m).filter((b) => b.type === "tool_result").map(resultText));
    const step = results.length; // one tool call per step
    const steps = turns[turn] ?? [];
    const userText = blocks(req.messages[userIdx[turn]]).filter((b) => b.type === "text").map((b) => b.text).join("");
    const c: Ctx = { req, system: sysText(req), tools: (req.tools ?? []).map((t) => t.name), last: results[results.length - 1] ?? "", results, userText, turn };
    seen.push({ turn, system: c.system, tools: c.tools, results });
    const s = steps[Math.min(step, steps.length - 1)];
    const act = s ? s(c) : { text: "(no script)" };
    if ("tool" in act) return { stop_reason: "tool_use", content: [{ type: "tool_use", id: `tu_${turn}_${step}`, name: act.tool, input: act.input }] };
    return { stop_reason: "end_turn", content: [{ type: "text", text: act.text }] };
  };
  return { brain, seen };
}

/** Free times listed by a check_availability result: ["2027-01-12 10:00", ...]. */
export const slotsIn = (out: string) => [...out.matchAll(/(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/g)].map((m) => `${m[1]} ${m[2]}`);
export const idIn = (out: string) => /id (\S+?)[,:)\s]/.exec(out)?.[1] ?? "";

/** The business for a market: the real team (its front desk from the catalog), three services, online booking on. */
export async function business(market: "he" | "it") {
  const { db } = await import("../db");
  const ws = `fd_${market}`;
  const services =
    market === "he"
      ? [
          { name: "תספורת", price: "180 ₪", duration: "45 דקות" },
          { name: "צבע", price: "260 ₪", duration: "90 דקות" },
          { name: "פן", price: "90 ₪", duration: "30 דקות" },
        ]
      : [
          { name: "Taglio", price: "35 €", duration: "45 min" },
          { name: "Colore", price: "60 €", duration: "90 min" },
          { name: "Piega", price: "20 €", duration: "30 min" },
        ];
  db()
    .prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile, owner_whatsapp) VALUES (?,?,?,?,0,?,?)")
    .run(ws, market === "he" ? "סטודיו ליאת" : "Studio Giulia", market, "business", JSON.stringify({ services, hours: market === "he" ? "א'-ה' 9:00-18:00, ו' 9:00-13:00" : "lun-ven 9:00-18:00, sab 9:00-13:00", address: market === "he" ? "הרצל 10, תל אביב" : "Via Roma 10, Milano" }), market === "he" ? "+972501110000" : "+393331110000");
  db().prepare("INSERT OR IGNORE INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('owner','o@example.test','o','h',0,1)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?, 'owner', 'owner')").run(ws);
  const { installTeam } = await import("../modules/team");
  installTeam(ws);
  const booking = await import("../modules/booking");
  booking.saveBookingSettings(ws, { ...booking.getBookingSettings(ws).settings, enabled: true, stepMinutes: 30, minNoticeHours: 2, reminders: true, waitlist: true });
  const { listAgents } = await import("../modules/agents");
  const desk = listAgents(ws).find((a) => a.widget_enabled)!;
  return { ws, desk, services: services.map((s) => s.name) };
}

export function setClock(ms: number) {
  vi.setSystemTime(new Date(ms));
}
