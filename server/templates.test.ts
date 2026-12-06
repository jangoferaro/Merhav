import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { AppSpecSchema, normalizeSpec, validateRecord } from "../shared/appSpec";
import { TEMPLATES } from "../shared/templates";
import { TOOL_KEYS } from "../shared/tools";
import { LOCALE_CODES } from "../shared/locale";
import { createApp } from "./index";

setDb(openDb(":memory:"));

describe("template data", () => {
  it.each(TEMPLATES.map((t) => [t.key, t] as const))("%s is well-formed", (_key, t) => {
    expect(LOCALE_CODES).toContain(t.locale);
    expect(t.agents.filter((a) => a.role === "manager")).toHaveLength(1);
    for (const a of t.agents) for (const tool of a.tools) expect(TOOL_KEYS).toContain(tool);
    for (const r of t.routines ?? []) {
      expect(t.agents.map((a) => a.name)).toContain(r.agent);
      expect(r.every_minutes).toBeGreaterThanOrEqual(15);
    }
    for (const spec of t.apps) {
      AppSpecSchema.parse(spec);
      // A template must not depend on normalizeSpec to repair it.
      expect(normalizeSpec(spec, t.locale)).toEqual(spec);
    }
  });

  it("has unique keys", () => {
    expect(new Set(TEMPLATES.map((t) => t.key)).size).toBe(TEMPLATES.length);
  });
});

describe("template install", () => {
  let server: Server;
  let base: string;
  let cookie = "";
  const call = async (path: string, opts: { method?: string; body?: unknown } = {}) => {
    const res = await fetch(base + path, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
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

  it("installs apps, a team under one manager, docs and paused routines", async () => {
    await call("/api/auth/register", { body: { name: "שירה", email: "s@test.com", password: "password1", workspaceName: "סטודיו", locale: "he" } });
    const list = await call("/api/templates");
    expect(list.json.map((t: { key: string }) => t.key)).toContain("he-beauty");
    expect(list.json.every((t: { key: string }) => t.key.startsWith("he-"))).toBe(true);

    const res = await call("/api/templates/he-beauty/install", { body: {} });
    expect(res.status).toBe(200);
    expect(res.json.apps).toHaveLength(1);
    expect(res.json.placeholders.length).toBeGreaterThan(0);

    const agents = (await call("/api/agents")).json as { id: string; role: string; parent_id: string | null; widget_enabled: boolean }[];
    const manager = agents.find((a) => a.role === "manager")!;
    expect(manager.widget_enabled).toBe(true);
    expect(agents.filter((a) => a.role === "specialist").every((a) => a.parent_id === manager.id)).toBe(true);

    expect((await call("/api/brain/docs")).json.length).toBe(4);
    const routines = (await call("/api/routines")).json as { enabled: number }[];
    expect(routines.length).toBe(2);
    expect(routines.every((r) => r.enabled === 0)).toBe(true);
    expect((await call("/api/me")).json.workspace.business_description).toContain("{שם_העסק}");

    // A public form from the template works straight away once published.
    const app = (await call("/api/apps")).json[0];
    await call(`/api/apps/${app.id}`, { method: "PATCH", body: { published: true } });
    const pub = await call(`/api/public/apps/${app.slug}/leads`, { body: { full_name: "דנה", phone: "050-1234567" } });
    expect(pub.status).toBe(200);
  });

  it("refuses templates of another market and non-owners", async () => {
    expect((await call("/api/templates/it-nope/install", { body: {} })).status).toBe(404);
    const owner = db().prepare("SELECT workspace_id FROM members m JOIN users u ON u.id = m.user_id WHERE u.email = 's@test.com'").get() as { workspace_id: string };
    db().prepare("UPDATE members SET role = 'member' WHERE workspace_id = ?").run(owner.workspace_id);
    expect((await call("/api/templates/he-trades/install", { body: {} })).status).toBe(403);
  });
});

describe("Italian hospitality templates", () => {
  const italian = TEMPLATES.filter((t) => t.locale === "it");

  it("are listed", () => {
    expect(italian.map((t) => t.key)).toEqual(["it-bnb", "it-agriturismo"]);
  });

  it.each(italian.map((t) => [t.key, t] as const))("%s: public forms accept a typical guest request", (_k, t) => {
    for (const e of t.apps.flatMap((a) => a.entities).filter((e) => e.publicForm)) {
      const sample: Record<string, unknown> = {};
      for (const f of e.fields.filter((f) => f.required)) {
        sample[f.key] = ({ text: "Giulia Rossi", email: "giulia@example.it", date: "2027-05-10", number: "2", select: f.options[0], phone: "333 123 4567" } as Record<string, string>)[f.type] ?? "x";
      }
      const r = validateRecord(e, sample, { locale: t.locale });
      expect(r.ok ? [] : r.errors).toEqual([]);
    }
  });

  it.each(italian.map((t) => [t.key, t] as const))("%s: placeholders are in the docs, greetings have none, no Hebrew", (_k, t) => {
    const text = t.docs.map((d) => d.body).join("\n") + t.agents.map((a) => a.instructions + a.rules).join("\n");
    for (const p of t.placeholders) expect(text, p).toContain(p.slice(0, -1));
    for (const a of t.agents) expect(a.greeting).not.toMatch(/[{}]/);
    expect(JSON.stringify(t)).not.toMatch(/[֐-׿]/);
  });
});

describe("Italian template install", () => {
  let server: Server;
  let base: string;
  let cookie = "";
  const call = async (path: string, body?: unknown) => {
    const res = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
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

  it("an Italian B&B is set up in one call", async () => {
    await call("/api/auth/register", { name: "Giulia", email: "giulia@bnb.it", password: "password1", workspaceName: "B&B Il Glicine", locale: "it" });
    expect((await call("/api/templates")).json.map((t: { key: string }) => t.key)).toEqual(["it-bnb", "it-agriturismo"]);
    const res = await call("/api/templates/it-bnb/install", {});
    expect(res.status).toBe(200);
    expect((await call("/api/agents")).json.map((a: { name: string }) => a.name).sort()).toEqual(["Concierge", "Prenotazioni", "Recensioni"]);
    expect((await call("/api/brain/docs")).json.length).toBe(8);
    expect((await call("/api/routines")).json.length).toBe(3);
  });
});
