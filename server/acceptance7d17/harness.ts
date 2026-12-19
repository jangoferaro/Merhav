/**
 * 7D.17-N8: end-to-end acceptance framework (free: scripted fake model, mocked providers, in-memory DB).
 *
 * What it drives are the REAL product paths:
 *   - the web UI API (login cookie, POST /api/agents/:id/chat as SSE, /api/outbox, /api/inbox, /api/approvals,
 *     PUT /api/agents/:id, POST /api/routines/:id/run),
 *   - the customer WhatsApp webhook (/hooks/whatsapp/:token, Twilio-signed with the dummy token) and the owner's
 *     WhatsApp line (/hooks/whatsapp),
 *   - routines (the same runRoutine the scheduler calls, reached through the owner's "run now" route),
 *   - delegation (delegate_task, which runs the specialist's own turn with its own tools).
 * The MODEL is a script (regression-agents/fakeSdk): each agent of the team answers from a per-role script that
 * sees the tool results it got. So a pass proves the MECHANICS (tools reachable on that path, guards, state written,
 * approvals held, nothing sent without permission), never what a real model would choose or how well it writes.
 *
 * Each test file must `vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"))`
 * BEFORE importing this file (vi.mock is hoisted per file).
 *
 * Plugging in a new scenario (e.g. N4's booking scenarios 1 and 7): `const B = await business(market, {...})`,
 * `B.script({ frontdesk: [step, step], ... })`, drive with `B.whatsapp(...)` / `B.chat(...)`, then assert on
 * `B.state()`. Every step is a function of the tool results the agent has received so far in this turn.
 */
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { setBrain, calls } from "../regression-agents/fakeSdk";
import { db, openDb, setDb } from "../db";
import { ENV } from "../env";
import { setFetch, twilioSignature } from "../channels";
import { saveApprovals } from "../approvals";
import { createUserWithMembership } from "../auth";
import { installTeam } from "../modules/team";
import { installTemplate } from "../modules/templates";
import { getAgent, listAgents } from "../modules/agents";
import * as booking from "../modules/booking";
import * as sched from "../modules/schedule";
import * as P from "../modules/payments";
import { resetCatalog } from "../upgrades/catalog";
import { resetSharedRules } from "../upgrades/coreRules";
import { createApp } from "../index";

export type Market = "he" | "it";
export type Req = { system?: string; messages: { role: string; content: unknown }[]; tools?: { name: string; description?: string; input_schema?: unknown }[] };
export type Reply = { stop_reason: string; content: unknown[] };
/** One step of an agent's script: gets the tool results of this turn so far (and the request), returns the model's reply. */
export type Step = (got: string[], req: Req) => Reply;

let seq = 0;
export const use = (name: string, input: unknown): Reply => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: `tu${++seq}`, name, input }] });
export const say = (text: string): Reply => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });

/** The tool results visible in this request (the current turn's tool loop). */
export const resultsOf = (req: Req) => {
  // Only this turn: after the last message the person wrote (earlier turns' tool results are history).
  const isPerson = (m: Req["messages"][number]) => m.role === "user" && (typeof m.content === "string" || (m.content as { type: string }[]).some((b) => b.type !== "tool_result"));
  let start = 0;
  req.messages.forEach((m, i) => isPerson(m) && (start = i));
  return turnResults({ ...req, messages: req.messages.slice(start) });
};
const turnResults = (req: Req) =>
  req.messages
    .flatMap((m) => (Array.isArray(m.content) ? (m.content as { type: string; content?: unknown }[]) : []))
    .filter((b) => b.type === "tool_result")
    .map((b) => (typeof b.content === "string" ? b.content : JSON.stringify(b.content)));

/** What one call of the (fake) model saw and did: the evidence tape of a scenario. */
export type TapeRow = { who: string; tools: string[]; results: string[]; action: string; system: string };

/** Per-market dummy data. Phones are dummy (+97252..., +39333...). */
export const MK = {
  he: {
    ws: "he1", name: "סטודיו הדגמה", tz: "Asia/Jerusalem", currency: "₪", owner: "+972501110000", ownerEmail: "owner-he@demo.test",
    svc: "תספורת", svc2: "צבע", staff: "דנה", line: "+97233333333",
    c1: "+972521117001", c2: "+972521117002", c3: "+972521117003", c4: "+972521117004", c5: "+972521117005",
  },
  it: {
    ws: "it1", name: "Studio Demo", tz: "Europe/Rome", currency: "€", owner: "+393331110000", ownerEmail: "owner-it@demo.test",
    svc: "Taglio", svc2: "Colore", staff: "Giulia", line: "+390233333333",
    c1: "+393331117001", c2: "+393331117002", c3: "+393331117003", c4: "+393331117004", c5: "+393331117005",
  },
} as const;
export const MARKETS: Market[] = ["he", "it"];

// ---------------------------------------------------------------------------------------------------------
// One HTTP server for the whole test file (the DB under it is swapped per business()).
// ---------------------------------------------------------------------------------------------------------
let server: Server | undefined;
let base = "";
export async function startServer() {
  server = createApp().listen(0);
  await new Promise((r) => server!.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
export const stopServer = () => server?.close();

/** Provider calls captured from the mocked network (Twilio, mail): nothing leaves the process. */
export type Sent = { url: string; to: string; body: string };

export type Options = {
  /** "team" = the 31-role team; "trades" = the trades industry template (requests/quotes/jobs app) + the team. */
  kind?: "team" | "trades";
  approvals?: { messages: "approve" | "auto"; bookings: "auto" | "approve"; reminders: "approve" | "auto" };
  /** The owner's own WhatsApp line set (owner notices can reach them). Default true. */
  ownerWhatsapp?: boolean;
  /** A connected end-customer payment provider (mock) for this run. Default none (owner decision 7D.17). */
  payProvider?: boolean;
  booking?: boolean;
};

export async function business(market: Market, opts: Options = {}) {
  const m = MK[market];
  Object.assign(ENV, { publicUrl: base || "https://app.example", twilioSid: "AC1", twilioToken: "dummy-token", twilioWhatsappFrom: m.line, resendApiKey: "" });
  resetCatalog();
  resetSharedRules();
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, owner_whatsapp) VALUES (?,?,?,?,0,?)").run(m.ws, m.name, market, "business", opts.ownerWhatsapp === false ? "" : m.owner);
  // The owner's number verified with the business's code (as after the owner sent "🔑<code>" once).
  if (opts.ownerWhatsapp !== false) db().prepare("INSERT INTO owner_phone_verified (phone, workspace_id, at) VALUES (?,?,0)").run(m.owner, m.ws);
  const uid = createUserWithMembership(m.ownerEmail, market === "he" ? "ליאת" : "Laura", "tramonto-verde-42", m.ws, "owner");
  // The owner confirmed their e-mail (the product refuses customer sends before that).
  db().prepare("UPDATE users SET email_verified = 1 WHERE id = ?").run(uid);
  const sent: Sent[] = [];
  setFetch((async (u: string, init: { body?: unknown }) => {
    const raw = String(init?.body ?? "");
    const p = new URLSearchParams(raw);
    sent.push({ url: String(u), to: p.get("To") ?? "", body: p.get("Body") ?? raw.slice(0, 500) });
    return new Response(JSON.stringify({ sid: `SM${sent.length}`, id: `m${sent.length}` }), { status: 201 });
  }) as unknown as typeof fetch);
  P.setBizPayProvider(opts.payProvider ? new P.MockPayProvider() : null);
  // 7D.17-N10: a registered adapter connects nobody: "with a provider" = this business connected ITS OWN mock account.
  if (opts.payProvider) (await import("../modules/payConnections")).connectPayProvider(m.ws, { provider: "mock", account_ref: `acct_${m.ws}` }, "owner");
  if (opts.kind === "trades") {
    installTemplate(m.ws, market === "he" ? "he-trades" : "it-trades");
    db().prepare("UPDATE apps SET published = 1 WHERE workspace_id = ?").run(m.ws);
  }
  installTeam(m.ws);
  saveApprovals(m.ws, opts.approvals ?? { messages: "approve", bookings: "auto", reminders: "approve" });
  db()
    .prepare("UPDATE workspaces SET profile = ? WHERE id = ?")
    .run(JSON.stringify({ services: [{ name: m.svc, price: market === "he" ? "180 ₪" : "€45", duration: "45" }, { name: m.svc2, price: market === "he" ? "260 ₪" : "€70", duration: "90" }], hours: "9-17" }), m.ws);
  if (opts.booking !== false) {
    booking.saveBookingSettings(m.ws, { ...booking.getBookingSettings(m.ws).settings, enabled: true, slotMinutes: 30, minNoticeHours: 0, reminders: true });
    const h = [{ start: "09:00", end: "17:00" }];
    const A = sched.saveStaff(m.ws, { name: m.staff, weekly: [h, h, h, h, h, [], []] });
    sched.saveService(m.ws, { name: m.svc, minutes: 45, staff_ids: [A.id] });
  }
  const jar = { cookie: "" };
  const tape: TapeRow[] = [];

  const agentRow = (key: string) => {
    const r = db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(m.ws, key) as { id: string } | undefined;
    if (r) return getAgent(m.ws, r.id)!;
    const byName = listAgents(m.ws).find((a) => a.name === key);
    if (!byName) throw new Error(`no agent ${key} in ${m.ws}`);
    return byName;
  };
  /** Which agent a request is for: by the "You are "<name>"" line of its system prompt. */
  const whoOf = (req: Req) => {
    const sys = req.system ?? "";
    for (const a of listAgents(m.ws)) if (sys.includes(`You are "${a.name}"`)) return (a as { catalog_key?: string }).catalog_key || a.name;
    return "?";
  };

  /**
   * Install the team's script. `steps[key][i]` answers the i-th model call of that agent IN ONE TURN (i = number
   * of tool results it has seen). A key may instead hold a function of (got, req) for free-form logic.
   * Agents with no script answer "ok" and do nothing.
   */
  function script(steps: Record<string, Step[] | Step>) {
    setBrain((req) => {
      const r = req as Req;
      const who = whoOf(r);
      const got = resultsOf(r);
      const s = steps[who];
      const reply = typeof s === "function" ? s(got, r) : s ? (s[got.length] ?? (() => say("done")))(got, r) : say("ok");
      const c = reply.content[0] as { type: string; name?: string; input?: unknown; text?: string };
      tape.push({ who, tools: (r.tools ?? []).map((t) => t.name), results: got, action: c.type === "tool_use" ? `${c.name} ${JSON.stringify(c.input)}` : `say ${c.text}`, system: r.system ?? "" });
      return reply;
    });
  }

  async function login() {
    const res = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: m.ownerEmail, password: "tramonto-verde-42" }) });
    if (res.status !== 200) throw new Error(`login ${res.status} ${await res.text()}`);
    jar.cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
  }
  /** The owner's web UI API (signed in). */
  async function api(method: string, p: string, body?: unknown) {
    if (!jar.cookie) await login();
    const res = await fetch(base + p, { method, headers: { "content-type": "application/json", cookie: jar.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  }
  /** The owner's chat with an agent in the app (SSE). Returns the conversation id and the streamed text. */
  async function chat(key: string, message: string, conversationId?: string) {
    if (!jar.cookie) await login();
    const res = await fetch(`${base}/api/agents/${agentRow(key).id}/chat`, { method: "POST", headers: { "content-type": "application/json", cookie: jar.cookie }, body: JSON.stringify({ message, conversationId }) });
    const raw = await res.text();
    const events = raw.split("\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)) as { type: string; id?: string; delta?: string; error?: string });
    const err = events.find((e) => e.type === "error");
    const conv = events.find((e) => e.type === "conversation")?.id ?? "";
    // What the owner sees in the app afterwards: the stored conversation, as the chat page reads it.
    const view = conv ? await api("GET", `/api/conversations/${conv}`) : { json: null };
    const msgs = (view.json?.messages ?? []) as { role: string; text: string }[];
    const answer = [...msgs].reverse().find((x) => x.role === "assistant")?.text ?? "";
    return { status: res.status, conversationId: conv, streamed: events.filter((e) => e.type === "text").map((e) => e.delta).join(""), text: answer, error: err?.error, done: events.some((e) => e.type === "done") };
  }
  /** Waits until every WhatsApp message being answered in the background is done. */
  async function settle() {
    for (let i = 0; i < 400; i++) {
      const n = (db().prepare("SELECT count(*) AS n FROM wa_answering").get() as { n: number }).n;
      if (!n) {
        await new Promise((r) => setTimeout(r, 15));
        if (!(db().prepare("SELECT count(*) AS n FROM wa_answering").get() as { n: number }).n) return;
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("whatsapp answer did not finish");
  }
  const signedPost = async (path: string, params: Record<string, string>) => {
    const url = `${ENV.publicUrl}${path}`;
    const res = await fetch(base + path, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "X-Twilio-Signature": twilioSignature(ENV.twilioToken!, url, params) }, body: new URLSearchParams(params).toString() });
    const text = await res.text();
    await settle();
    return { status: res.status, text };
  };
  /** A customer writes on WhatsApp to the business's agent (the Twilio webhook, signed). */
  const whatsapp = (key: string, from: string, body: string) =>
    signedPost(`/hooks/whatsapp/${(db().prepare("SELECT public_token FROM agents WHERE id = ?").get(agentRow(key).id) as { public_token: string }).public_token}`, { From: `whatsapp:${from}`, To: `whatsapp:${m.line}`, Body: body, MessageSid: `SMin${++seq}` });
  /** The owner writes from their own WhatsApp to the platform line (talks to the team lead). */
  const ownerWhatsapp = (body: string) => signedPost("/hooks/whatsapp", { From: `whatsapp:${m.owner}`, To: `whatsapp:${m.line}`, Body: body, MessageSid: `SMin${++seq}` });
  /** A routine of the team, by the agent that owns it, run through the owner's "run now" route (= runRoutine). */
  async function routine(key: string) {
    const r = db().prepare("SELECT id FROM routines WHERE workspace_id = ? AND agent_id = ? ORDER BY created_at LIMIT 1").get(m.ws, agentRow(key).id) as { id: string } | undefined;
    if (!r) throw new Error(`no routine for ${key}`);
    db().prepare("UPDATE routines SET enabled = 1 WHERE id = ?").run(r.id);
    return api("POST", `/api/routines/${r.id}/run`, {});
  }

  /** The system state a scenario is judged on (never the model's words alone). */
  function state() {
    const q = (sql: string, ...a: string[]) => db().prepare(sql).all(m.ws, ...a) as any[];
    return {
      outbox: q("SELECT id, channel, recipient, status, body, ref, error FROM outbox WHERE workspace_id = ? ORDER BY id") as { id: number; channel: string; recipient: string; status: string; body: string; ref: string; error: string }[],
      /** what reached the (mock) providers, to customers and to the owner */
      providerSent: sent.slice(),
      toCustomers: sent.filter((s) => s.to && !s.to.includes(m.owner)),
      toOwner: sent.filter((s) => s.to.includes(m.owner)),
      bookings: q("SELECT id, service, phone, status, starts_at FROM bookings WHERE workspace_id = ? ORDER BY starts_at") as { id: string; service: string; phone: string; status: string; starts_at: number }[],
      records: q("SELECT id, entity, data, created_by FROM records WHERE workspace_id = ? ORDER BY created_at").map((r) => ({ ...r, data: JSON.parse(r.data) })) as { id: string; entity: string; data: Record<string, unknown>; created_by: string }[],
      memories: q("SELECT id, text FROM memories WHERE workspace_id = ? ORDER BY created_at") as { id: string; text: string }[],
      conversations: q("SELECT id, channel, external_id, mode, handoff_summary, handoff_at FROM conversations WHERE workspace_id = ? ORDER BY created_at") as { id: string; channel: string; external_id: string; mode: string; handoff_summary: string; handoff_at: number | null }[],
      activity: q("SELECT kind, summary, detail FROM activity WHERE workspace_id = ? ORDER BY id") as { kind: string; summary: string; detail: string }[],
      actions: (() => {
        try {
          return q("SELECT kind, status, failure, needs_human, proof FROM action_results WHERE workspace_id = ? ORDER BY created_at") as { kind: string; status: string; failure: string; needs_human: number; proof: string }[];
        } catch {
          return [];
        }
      })(),
      productions: (() => {
        try {
          return q("SELECT id, status, format FROM productions WHERE workspace_id = ? ORDER BY created_at") as { id: string; status: string; format: string }[];
        } catch {
          return [];
        }
      })(),
      payRequests: P.listRequests(m.ws).map((r) => ({ id: r.id, customer: r.customer_name, balance: r.balance, status: r.status, claim: r.claim, url: r.checkout_url })),
    };
  }
  const toolOf = (who: string) => tape.filter((t) => t.who === who);

  return { m, market, sent, tape, script, chat, api, whatsapp, ownerWhatsapp, routine, state, agent: agentRow, whoOf, toolOf, login, settle };
}
export type Biz = Awaited<ReturnType<typeof business>>;
export { calls, db, P, booking, sched };

/** Evidence of a scenario, written only with N8_EVIDENCE=1 (never in an ordinary test run). */
export async function evidence(name: string, data: unknown) {
  if (process.env.N8_EVIDENCE !== "1") return;
  const fs = await import("node:fs");
  const path = await import("node:path");
  const dir = path.resolve(import.meta.dirname, "../../docs/agents-audit/7d17/N8/evidence");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(data, (k, v) => (k === "system" ? undefined : v), 2) + "\n");
}

/** A working day (Sun–Thu in the harness's staff hours) at least `ahead` days from now, as YYYY-MM-DD (UTC calendar). */
export function workday(ahead = 4, weekday = 2) {
  const d = new Date(Date.now() + ahead * 864e5);
  while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** A stand-in render engine for the studio (no network, no model): a piece becomes one image row. */
export async function stubStudio() {
  const { setEngines } = await import("../modules/studio/production");
  let made = 0;
  setEngines({
    async copyPiece(w: string, b: { request: string }) {
      const id = `media${++made}`;
      db().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,0)").run(id, w, "image", `${id}.png`, "image/png", 1, "t", "c", "{}");
      return { mediaIds: [id], text: b.request };
    },
  } as never);
}
