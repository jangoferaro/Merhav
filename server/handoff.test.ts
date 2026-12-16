import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { setFetch } from "./channels";
import { appendMessages, findOrCreateConversation, saveAgent } from "./modules/agents";
import { handoffTool } from "./modules/handoff";
import { createApp } from "./index";

setDb(openDb(":memory:"));

let server: Server;
let base: string;
let cookie = "";
const call = async (path: string, opts: { method?: string; body?: unknown; anon?: boolean } = {}) => {
  const res = await fetch(base + path, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: { "content-type": "application/json", ...(cookie && !opts.anon ? { cookie } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const set = res.headers.get("set-cookie");
  if (set && !opts.anon) cookie = set.split(";")[0];
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
};

beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

describe("hand-off to a person", () => {
  it("the agent's tool hands the conversation to the team; the AI stays out until it's given back", async () => {
    await call("/api/auth/register", { body: { name: "דנה", email: "d@test.com", password: "tramonto-verde-42", workspaceName: "סטודיו", locale: "he" } });
    const ws = (await call("/api/me")).json.workspace.id as string;
    const agent = saveAgent(ws, { name: "נוי", role: "manager", tools: [], description: "", instructions: "", rules: "", widget_enabled: true, greeting: "" });
    const visitor = "visitor-12345678";
    const conv = findOrCreateConversation(ws, agent.id, "agent", "widget", visitor, "רוצה החזר");
    appendMessages(conv, [
      { role: "user", content: "קניתי מנוי ואני רוצה החזר" },
      { role: "assistant", content: [{ type: "text", text: "מבינה." }] },
    ]);

    // The agent decides a person is needed.
    const tool = handoffTool(ws, conv, "נוי");
    const out = await tool.run({ reason: "בקשת החזר כספי", summary: "דנה כהן, 050-1234567, רוצה החזר על מנוי חודשי" });
    expect(out).toContain("Handed off");

    // The owner sees it first, with the summary.
    const list = (await call("/api/inbox")).json;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: conv, mode: "human", channel: "widget" });
    expect((await call("/api/overview")).json.counts.needsHuman).toBe(1);
    const detail = (await call(`/api/inbox/${conv}`)).json;
    expect(detail.handoff_summary).toContain("בקשת החזר כספי");

    // The customer writes again: stored for the team, the AI does not answer (no model call happens).
    const sse = await call(`/api/public/agents/${agent.public_token}/chat`, { body: { message: "מישהו שם?", visitor }, anon: true });
    expect(sse.json).toContain('"type":"handoff"');
    expect((await call(`/api/inbox`)).json[0].waiting).toBe(true);

    // The owner answers; the widget picks it up as the team's message.
    expect((await call(`/api/inbox/${conv}/reply`, { body: { text: "היי דנה, כאן גל. אטפל בזה היום." } })).json).toEqual({ delivered: "stored" });
    const thread = (await call(`/api/inbox/${conv}`)).json.thread as { from: string; text: string }[];
    expect(thread.map((m) => m.from)).toEqual(["customer", "ai", "customer", "team"]);
    const widget = (await call(`/api/public/agents/${agent.public_token}/history?visitor=${visitor}`, { anon: true })).json;
    expect(widget.mode).toBe("human");
    expect(widget.messages.at(-1).text).toBe("היי דנה, כאן גל. אטפל בזה היום.");

    // Given back to the AI.
    await call(`/api/inbox/${conv}/mode`, { body: { mode: "ai" } });
    expect((await call("/api/inbox")).json).toHaveLength(0);
    expect((await call("/api/inbox?filter=all")).json).toHaveLength(1);
  });

  it("a team reply on WhatsApp goes out through Twilio when connected", async () => {
    Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+14155238886" });
    const sent: string[] = [];
    setFetch((async (_url: string, init: RequestInit) => {
      sent.push(new URLSearchParams(String(init.body)).get("To")!);
      return new Response(JSON.stringify({ sid: "SM1" }), { status: 201 });
    }) as typeof fetch);
    const ws = (await call("/api/me")).json.workspace.id as string;
    const agent = db().prepare("SELECT id FROM agents WHERE workspace_id = ?").get(ws) as { id: string };
    const conv = findOrCreateConversation(ws, agent.id, "agent", "whatsapp", "whatsapp:+972501234567", "שאלה");
    appendMessages(conv, [{ role: "user", content: "שאלה" }]);
    expect((await call(`/api/inbox/${conv}/reply`, { body: { text: "תשובה מהצוות" } })).json).toEqual({ delivered: "sent" });
    expect(sent).toEqual(["whatsapp:+972501234567"]);
    expect((await call(`/api/inbox/${conv}`)).json.mode).toBe("human");
  });

  it("another business can't see or answer the conversation", async () => {
    const mine = (await call("/api/inbox?filter=all")).json[0].id;
    const saved = cookie;
    cookie = "";
    await call("/api/auth/register", { body: { name: "ב", email: "b@test.com", password: "olive-tree-mango-7", workspaceName: "אחר" } });
    expect((await call(`/api/inbox/${mine}`)).status).toBe(404);
    expect((await call(`/api/inbox/${mine}/reply`, { body: { text: "x" } })).status).toBe(404);
    expect((await call("/api/inbox?filter=all")).json).toHaveLength(0);
    cookie = saved;
  });
});
