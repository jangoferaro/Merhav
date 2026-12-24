import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db, newId, now } from "./db";
import { hashPassword, verifyPassword } from "./auth";
import { buildFtsQuery, chunkText, addDocument, searchKnowledge } from "./modules/brain";
import { normalizeSpec, validateRecord, type AppSpec } from "../shared/appSpec";
import { toChatView } from "./modules/agents";
import { createApp } from "./index";

setDb(openDb(":memory:"));

const spec: AppSpec = normalizeSpec({
  name: "CRM",
  description: "",
  color: "#123456",
  publicIntro: "",
  entities: [
    {
      key: "leads",
      name: "לידים",
      singular: "ליד",
      icon: "users",
      boardField: "status",
      publicForm: true,
      fields: [
        { key: "name", label: "שם", type: "text", required: true, options: [], showInList: true },
        { key: "email", label: "מייל", type: "email", required: false, options: [], showInList: true },
        { key: "budget", label: "תקציב", type: "currency", required: false, options: [], showInList: true },
        { key: "status", label: "סטטוס", type: "select", required: false, options: ["חדש", "סגור"], showInList: true },
      ],
    },
  ],
});

describe("app spec", () => {
  it("validates and coerces records", () => {
    const e = spec.entities[0];
    expect(validateRecord(e, { name: "דני", budget: "1,500 ₪", status: "חדש" })).toEqual({
      ok: true,
      data: { name: "דני", budget: 1500, status: "חדש" },
    });
    const bad = validateRecord(e, { email: "nope", status: "אחר" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors).toHaveLength(3);
    expect(validateRecord(e, { status: "סגור" }, { partial: true }).ok).toBe(true);
  });

  it("repairs bad keys, duplicate keys and a board field that is not a select", () => {
    const fixed = normalizeSpec({
      ...spec,
      color: "red",
      entities: [{ ...spec.entities[0], key: "Bad Key", boardField: "name", fields: [spec.entities[0].fields[0], spec.entities[0].fields[0]] }],
    });
    expect(fixed.color).toBe("#4f46e5");
    expect(fixed.entities[0].key).toBe("entity_1");
    expect(fixed.entities[0].boardField).toBe("");
    expect(new Set(fixed.entities[0].fields.map((f) => f.key)).size).toBe(2);
  });
});

describe("business brain", () => {
  it("chunks long text", () => {
    const text = Array.from({ length: 30 }, (_, i) => `פסקה מספר ${i} `.repeat(10)).join("\n\n");
    const chunks = chunkText(text, 500);
    expect(chunks.length).toBeGreaterThan(5);
    expect(chunks.every((c) => c.length <= 500)).toBe(true);
  });

  it("strips Hebrew prefixes in queries and finds documents", () => {
    expect(buildFtsQuery("והמחירים")).toContain('"מחירים"*');
    db().prepare("INSERT INTO workspaces (id, name, created_at) VALUES ('w1','x',0), ('w2','y',0)").run();
    addDocument("w1", "מחירון", "שיעור ניסיון עולה 50 שקלים. מנוי חודשי 380.");
    addDocument("w2", "סוד", "מחירים של עסק אחר");
    const hits = searchKnowledge("w1", "כמה עולה המנוי?");
    expect(hits[0]?.title).toBe("מחירון");
    expect(searchKnowledge("w1", "מחירים של עסק אחר").every((h) => h.title !== "סוד")).toBe(true);
  });
});

describe("auth helpers", () => {
  it("hashes and verifies passwords", () => {
    const h = hashPassword("secret123");
    expect(verifyPassword("secret123", h)).toBe(true);
    expect(verifyPassword("wrong", h)).toBe(false);
  });
});

describe("chat view", () => {
  it("merges assistant turns and hides tool results", () => {
    const view = toChatView([
      { role: "user", content: "שלום" },
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "search_knowledge", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "..." }] },
      { role: "assistant", content: [{ type: "text", text: "היי!" }] },
    ]);
    expect(view).toEqual([
      { role: "user", text: "שלום", tools: [] },
      { role: "assistant", text: "היי!", tools: ["search_knowledge"] },
    ]);
  });
});

describe("HTTP API", () => {
  let server: Server;
  let base: string;
  let cookie = "";
  const call = async (path: string, opts: { method?: string; body?: unknown; auth?: string } = {}) => {
    const res = await fetch(base + path, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: {
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
        ...(opts.auth ? { authorization: `Bearer ${opts.auth}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };

  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it("registers, isolates workspaces and serves public forms", async () => {
    expect((await call("/api/overview")).status).toBe(401);
    const reg = await call("/api/auth/register", { body: { name: "א", email: "a@test.com", password: "tramonto-verde-42", workspaceName: "עסק א" } });
    expect(reg.status).toBe(200);
    const me = await call("/api/me");
    expect(me.json.workspace.name).toBe("עסק א");
    const wsId = me.json.workspace.id;

    const appId = newId();
    db()
      .prepare("INSERT INTO apps (id, workspace_id, slug, name, spec, published, created_at, updated_at) VALUES (?,?,?,?,?,0,?,?)")
      .run(appId, wsId, "crm-test", "CRM", JSON.stringify(spec), now(), now());

    const created = await call(`/api/apps/${appId}/records`, { body: { entity: "leads", data: { name: "דני", status: "חדש" } } });
    expect(created.status).toBe(200);
    const invalid = await call(`/api/apps/${appId}/records`, { body: { entity: "leads", data: { status: "חדש" } } });
    expect(invalid.status).toBe(400);
    const moved = await call(`/api/records/${created.json.id}`, { method: "PATCH", body: { status: "סגור" } });
    expect(moved.json.data).toMatchObject({ name: "דני", status: "סגור" });

    // Unpublished apps are hidden from the public.
    expect((await call("/api/public/apps/crm-test")).status).toBe(404);
    await call(`/api/apps/${appId}`, { method: "PATCH", body: { published: true } });
    const pub = await call("/api/public/apps/crm-test");
    expect(pub.json.forms[0].key).toBe("leads");
    expect(pub.json.forms[0].fields.map((f: { key: string }) => f.key)).not.toContain("status");
    expect((await call("/api/public/apps/crm-test/leads", { body: { name: "מבקר", status: "סגור" } })).status).toBe(200);
    const leads = await call(`/api/apps/${appId}/records?entity=leads&search=מבקר`);
    expect(leads.json[0].data.status).toBe("חדש");

    // API key access.
    db().prepare("UPDATE users SET email_verified = 1").run();
    const key = await call("/api/keys", { body: { name: "zap" } });
    const savedCookie = cookie;
    cookie = "";
    const viaKey = await call(`/api/apps/${appId}/records?entity=leads`, { auth: key.json.key });
    expect(viaKey.json).toHaveLength(2);

    // A second business cannot see the first one's data.
    await call("/api/auth/register", { body: { name: "ב", email: "b@test.com", password: "olive-tree-mango-7", workspaceName: "עסק ב" } });
    expect((await call(`/api/apps/${appId}`)).status).toBe(404);
    expect((await call(`/api/records/${created.json.id}`, { method: "PATCH", body: { status: "חדש" } })).status).toBe(404);
    cookie = savedCookie;
    expect((await call(`/api/apps/${appId}`)).json.name).toBe("CRM");
  });
});

describe("serial", () => {
  it("runs tasks in order and does not leave unhandled rejections", async () => {
    const { serial } = await import("./routes/util");
    const order: number[] = [];
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on("unhandledRejection", onUnhandled);
    const a = serial("k", async () => {
      await new Promise((r) => setTimeout(r, 20));
      order.push(1);
      throw new Error("boom");
    });
    const b = serial("k", async () => {
      order.push(2);
      return "ok";
    });
    await expect(a).rejects.toThrow("boom");
    await expect(b).resolves.toBe("ok");
    await new Promise((r) => setTimeout(r, 20));
    process.off("unhandledRejection", onUnhandled);
    expect(order).toEqual([1, 2]);
    expect(unhandled).toEqual([]);
  });
});

describe("AI disclosure", () => {
  it("is part of the prompt on customer channels only", async () => {
    const { buildSystemPrompt } = await import("./modules/agents");
    db().prepare("INSERT OR IGNORE INTO workspaces (id, name, created_at) VALUES ('wd','סטודיו',0)").run();
    const agent = { id: "a", workspace_id: "wd", name: "נוי", role: "manager", parent_id: null, description: "", instructions: "", tools: [], rules: "", public_token: "t", widget_enabled: true, greeting: "", department: "", avatar: "", created_at: 0 } as const;
    expect(buildSystemPrompt({ ...agent, tools: [] }, "widget", [])).toContain("Never claim or imply that you are a human");
    expect(buildSystemPrompt({ ...agent, tools: [] }, "web", [])).not.toContain("Never claim or imply that you are a human");
  });
});

describe("app dashboard", () => {
  it("counts records, recent ones, select breakdowns and currency totals", async () => {
    const { appDashboard } = await import("./modules/dashboard");
    db().prepare("INSERT OR IGNORE INTO workspaces (id, name, created_at) VALUES ('wdash','x',0)").run();
    db().prepare("INSERT INTO apps (id, workspace_id, slug, name, spec, created_at, updated_at) VALUES ('adash','wdash','dash','CRM',?,0,0)").run(JSON.stringify(spec));
    const at = Date.parse("2026-12-07T12:00:00Z");
    const rec = (data: object, when: number) =>
      db().prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)").run(Math.random().toString(36), "adash", "wdash", "leads", JSON.stringify(data), when, when);
    rec({ name: "a", status: "חדש", budget: 1000 }, at - 864e5);
    rec({ name: "b", status: "סגור", budget: 500 }, at - 2 * 864e5);
    rec({ name: "c", status: "חדש" }, at - 60 * 864e5);
    const [leads] = appDashboard("adash", spec, at);
    expect(leads).toMatchObject({ total: 3, last30: 2 });
    expect(leads.breakdowns[0].values).toEqual([{ value: "חדש", n: 2 }, { value: "סגור", n: 1 }]);
    expect(leads.totals.find((t) => t.field === "budget")).toMatchObject({ sum: 1500, recentSum: 1500, count: 2 });
    expect(leads.daily.reduce((s, d) => s + d.n, 0)).toBe(2);
  });
});
