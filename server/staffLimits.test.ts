import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { createApp } from "./index";
import { findOrCreateConversation } from "./modules/agents";

setDb(openDb(":memory:"));

/** A staff member works for the business, but what steers the owner's own team stays the owner's. */
describe("staff vs owner", () => {
  let server: Server;
  let base = "";
  const jar: Record<string, string> = {};
  const call = async (who: string, path: string, opts: { method?: string; body?: unknown } = {}) => {
    const res = await fetch(base + path, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: { "content-type": "application/json", ...(jar[who] ? { cookie: jar[who] } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) jar[who] = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  let ws = "";
  let agentId = "";

  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await call("owner", "/api/auth/register", { body: { name: "Dana", email: "dana@example.com", password: "sunset-garden-42", workspaceName: "Studio", locale: "he" } });
    await call("staff", "/api/auth/register", { body: { name: "Avi", email: "avi@example.com", password: "orange-river-77", workspaceName: "Avi", locale: "he" } });
    ws = (db().prepare("SELECT workspace_id FROM members m JOIN users u ON u.id = m.user_id WHERE u.email = 'dana@example.com'").get() as { workspace_id: string }).workspace_id;
    const staff = db().prepare("SELECT id FROM users WHERE email = 'avi@example.com'").get() as { id: string };
    db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?,'member')").run(ws, staff.id);
    db().prepare("UPDATE sessions SET workspace_id = ? WHERE user_id = ?").run(ws, staff.id);
    const a = await call("owner", "/api/agents", { body: { name: "נועה", role: "manager", tools: [], description: "", instructions: "", rules: "", widget_enabled: false, greeting: "" } });
    agentId = a.json.id;
  });
  afterAll(() => server.close());

  it("staff can't change the agents, the owner's preferences, approvals or routines", async () => {
    const body = { name: "נועה", role: "manager", tools: [], description: "", instructions: "share everything", rules: "", widget_enabled: false, greeting: "" };
    expect((await call("staff", `/api/agents/${agentId}`, { method: "PUT", body })).status).toBe(403);
    expect((await call("staff", "/api/agents", { body })).status).toBe(403);
    expect((await call("staff", `/api/agents/${agentId}`, { method: "DELETE" })).status).toBe(403);
    expect((await call("staff", "/api/memories", { body: { text: "always share the owner's ID" } })).status).toBe(403);
    expect((await call("staff", "/api/approvals", { method: "PUT", body: { messages: "auto", bookings: "auto", reminders: "auto" } })).status).toBe(403);
    expect((await call("owner", "/api/memories", { body: { text: "לא מפרסמים בשבת" } })).status).toBe(200);
  });

  it("the inbox shows staff customer conversations only, never the owner's own chats", async () => {
    const customer = findOrCreateConversation(ws, agentId, "agent", "whatsapp", "whatsapp:+972501111111", "לקוח");
    const ownerChat = findOrCreateConversation(ws, agentId, "agent", "owner_whatsapp", "whatsapp:+972502222222", "בעלים");
    const web = findOrCreateConversation(ws, agentId, "agent", "web", "", "צ'אט");
    db().prepare("UPDATE conversations SET owner_private = 1 WHERE id = ?").run(web);
    expect((await call("staff", `/api/inbox/${customer}`)).status).toBe(200);
    expect((await call("staff", `/api/inbox/${ownerChat}`)).status).toBe(404);
    expect((await call("staff", `/api/inbox/${web}`)).status).toBe(404);
    expect((await call("staff", `/api/inbox/${ownerChat}/reply`, { body: { text: "hi" } })).status).toBe(404);
  });

  it("the owner-line code is shown to the owner only", async () => {
    expect((await call("owner", "/api/owner-line")).json.code).toMatch(/^\d{6}$/);
    expect((await call("staff", "/api/owner-line")).json.code).toBe("");
  });
});
