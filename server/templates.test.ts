import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { AppSpecSchema, normalizeSpec, validateRecord } from "../shared/appSpec";
import { TEMPLATES, templatesFor } from "../shared/templates";
import { findPlaceholders } from "../shared/profile";
import { TOOL_CATALOG } from "./modules/tools";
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
    await call("/api/auth/register", { body: { name: "שירה", email: "s@test.com", password: "tramonto-verde-42", workspaceName: "סטודיו", locale: "he" } });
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
    expect((await call("/api/me")).json.workspace.business_description).toContain("[שם_העסק]");

    // A public form from the template works straight away once published.
    const app = (await call("/api/apps")).json[0];
    await call(`/api/apps/${app.id}`, { method: "PATCH", body: { published: true } });
    const pub = await call(`/api/public/apps/${app.slug}/requests`, { body: { full_name: "דנה", phone: "050-1234567" } });
    expect(pub.status).toBe(200);
  });

  it("refuses templates of another market and non-owners", async () => {
    expect((await call("/api/templates/it-nope/install", { body: {} })).status).toBe(404);
    const owner = db().prepare("SELECT workspace_id FROM members m JOIN users u ON u.id = m.user_id WHERE u.email = 's@test.com'").get() as { workspace_id: string };
    db().prepare("UPDATE members SET role = 'member' WHERE workspace_id = ?").run(owner.workspace_id);
    expect((await call("/api/templates/he-trades/install", { body: {} })).status).toBe(403);
  });
});


describe("templates (content rules)", () => {
  it("tool keys match the server catalog", () => {
    expect([...TOOL_KEYS].sort()).toEqual(TOOL_CATALOG.map((t) => t.key).sort());
  });

  it("has unique keys and Italian templates", () => {
    expect(new Set(TEMPLATES.map((t) => t.key)).size).toBe(TEMPLATES.length);
    expect(templatesFor("it").map((t) => t.key)).toEqual(["it-bnb", "it-agriturismo", "it-lessons", "it-fitness", "it-beauty", "it-trades", "it-professional"]);
    expect(templatesFor("he").map((t) => t.key)).toEqual(["he-beauty", "he-trades", "he-freelancer", "he-lessons", "he-fitness", "he-bnb", "he-farmstay"]);
  });

  for (const t of TEMPLATES) {
    describe(t.key, () => {
      it("apps are valid specs that need no repair", () => {
        for (const app of t.apps) {
          const parsed = AppSpecSchema.parse(app);
          expect(normalizeSpec(structuredClone(parsed), t.locale)).toEqual(parsed);
          for (const e of app.entities) {
            if (e.boardField) expect(e.fields.find((f) => f.key === e.boardField)?.type).toBe("select");
            expect(new Set(e.fields.map((f) => f.key)).size).toBe(e.fields.length);
          }
        }
      });

      it("public forms accept a typical submission", () => {
        for (const e of t.apps.flatMap((a) => a.entities).filter((e) => e.publicForm)) {
          const sample: Record<string, unknown> = {};
          for (const f of e.fields.filter((f) => f.required && f.key !== e.boardField)) {
            sample[f.key] = { text: "Giulia Rossi", email: "giulia@example.it", date: "2027-05-10", number: "2", select: f.options[0], phone: "333 123 4567" }[f.type as string] ?? "x";
          }
          // The server sets the board field (status) of a public submission to its first stage.
          if (e.boardField) sample[e.boardField] = e.fields.find((f) => f.key === e.boardField)!.options[0];
          const r = validateRecord(e, sample, { locale: t.locale });
          expect(r.ok ? [] : r.errors).toEqual([]);
          if (r.ok && "phone" in r.data) expect(r.data.phone).toMatch(/^\+?[\d ]+$/);
        }
      });

      it("has one manager, and routines name real agents", () => {
        expect(t.agents.filter((a) => a.role === "manager")).toHaveLength(1);
        const names = new Set(t.agents.map((a) => a.name));
        for (const r of t.routines ?? []) expect(names.has(r.agent)).toBe(true);
      });

      it("every placeholder appears in the docs, and greetings have none", () => {
        const docs = t.businessDescription + "\n" + t.docs.map((d) => d.body).join("\n") + t.agents.map((a) => a.instructions + a.rules).join("\n");
        for (const p of t.placeholders) expect(docs, p).toContain(`[${p}`);
        for (const a of t.agents) expect(a.greeting).not.toMatch(/\[/);
      });

      it("every [bracket] in the docs is a field the owner can see (80 characters at most)", () => {
        const text = [t.businessDescription, ...t.docs.map((d) => d.body)].join("\n");
        expect(findPlaceholders(text).length, t.key).toBe((text.match(/\[/g) ?? []).length);
      });

      it("examples live only inside [brackets], so they can't be read as facts", () => {
        const text = [t.businessDescription, ...t.docs.map((d) => d.body)].join("\n");
        const outside = text.replace(/\[[^[\]\n]*\]/g, "");
        expect(outside, t.key).not.toMatch(/\b(esempio|es\.|ad es|example|e\.g\.)|לדוגמה|למשל/i);
      });

      it("is written in its language only", () => {
        if (t.locale !== "he") expect(JSON.stringify(t)).not.toMatch(/[֐-׿]/);
      });
    });
  }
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
    await call("/api/auth/register", { name: "Giulia", email: "giulia@bnb.it", password: "tramonto-verde-42", workspaceName: "B&B Il Glicine", locale: "it" });
    expect((await call("/api/templates")).json.map((t: { key: string }) => t.key)).toEqual(["it-bnb", "it-agriturismo", "it-lessons", "it-fitness", "it-beauty", "it-trades", "it-professional"]);
    const res = await call("/api/templates/it-bnb/install", {});
    expect(res.status).toBe(200);
    expect((await call("/api/agents")).json.map((a: { name: string }) => a.name).sort()).toEqual(["Concierge", "Prenotazioni", "Recensioni"]);
    expect((await call("/api/brain/docs")).json.length).toBe(8);
    expect((await call("/api/routines")).json.length).toBe(3);
  });

  it("an Italian kickboxing gym is set up in one call, with paused routines", async () => {
    cookie = "";
    await call("/api/auth/register", { name: "Marco", email: "marco@fight.it", password: "tramonto-verde-42", workspaceName: "Fight Club Prato", locale: "it" });
    const res = await call("/api/templates/it-fitness/install", {});
    expect(res.status).toBe(200);
    expect((await call("/api/agents")).json.map((a: { name: string }) => a.name).sort()).toEqual(["Accoglienza", "Promemoria e rinnovi"]);
    expect((await call("/api/brain/docs")).json.length).toBe(4);
    const routines = (await call("/api/routines")).json as { enabled: number }[];
    expect(routines.length).toBe(2);
    expect(routines.every((r) => r.enabled === 0)).toBe(true);
    const app = (await call("/api/apps")).json[0];
    await fetch(`${base}/api/apps/${app.id}`, { method: "PATCH", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ published: true }) });
    const pub = await call(`/api/public/apps/${app.slug}/trials`, { full_name: "Luca Bianchi", phone: "333 123 4567", discipline: "Kickboxing" });
    expect(pub.status).toBe(200);
  });

  it("agent instructions hold only the intended fill-in fields, never bracketed examples", () => {
    // Anything in [brackets] is shown to the owner as a detail still missing, so it must be a real field.
    const intended: Record<string, string[]> = {
      "he-beauty": [],
      "he-trades": [],
      "he-freelancer": [],
      "he-lessons": [],
      "he-fitness": [],
      "he-bnb": ["זמן מענה", "קישור לביקורות בגוגל"],
      "he-farmstay": ["זמן מענה", "קישור לביקורות בגוגל"],
      "it-bnb": ["tempo di risposta", "link recensioni Google"],
      "it-agriturismo": ["tempo di risposta", "link recensioni Google"],
      "it-lessons": [],
      "it-fitness": [],
      "it-beauty": [],
      "it-trades": [],
      "it-professional": [],
    };
    for (const t of TEMPLATES) {
      const desc = new Set(findPlaceholders(t.businessDescription));
      const extra = [...new Set(t.agents.flatMap((a) => findPlaceholders(a.instructions)))].filter((x) => !desc.has(x));
      expect(extra.sort(), t.key).toEqual((intended[t.key] ?? []).sort());
    }
  });
});

describe("template parity between the markets", () => {
  // Same product in Israel and Italy: every template exists in both, with the same apps, fields and team shape.
  const SAME: Record<string, string> = { "he-freelancer": "it-professional", "he-farmstay": "it-agriturismo" };
  const shape = (t: (typeof TEMPLATES)[number]) => ({
    apps: t.apps.map((a) => a.entities.map((e) => ({ key: e.key, publicForm: e.publicForm, fields: e.fields.map((f) => `${f.key}:${f.type}`) }))),
    agents: t.agents.map((a) => `${a.role}:${[...a.tools].sort().join(",")}`),
    routines: (t.routines ?? []).length,
  });
  const he = templatesFor("he");
  const itT = templatesFor("it");
  it("every Hebrew template has an Italian twin and the other way round", () => {
    const twin = (k: string) => SAME[k] ?? k.replace(/^he-/, "it-");
    expect(he.map((t) => twin(t.key)).sort()).toEqual(itT.map((t) => t.key).sort());
  });
  it.each(he.map((t) => [t.key, t] as const))("%s has the same apps, fields, team and routines as its Italian twin", (key, t) => {
    const twin = itT.find((x) => x.key === (SAME[key] ?? key.replace(/^he-/, "it-")))!;
    expect(shape(t)).toEqual(shape(twin));
  });
});
