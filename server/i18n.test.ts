import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { he } from "../shared/i18n/he";
import { it as itDict } from "../shared/i18n/it";
import { fmtMoney, fmtNumber, translate } from "../shared/i18n";
import { answerLanguageRule, asLocale, localeForHost } from "../shared/locale";
import { brandFor } from "../shared/brand";
import { normalizeSpec, parseAmount, validateRecord } from "../shared/appSpec";
import { buildSystemPrompt, saveAgent } from "./modules/agents";
import { createApp } from "./index";
import { ENV } from "./env";
import { applyMarketToHtml } from "../shared/marketHtml";

setDb(openDb(":memory:"));

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("dictionaries", () => {
  it("Italian has every key, nothing empty, same placeholders as Hebrew", () => {
    expect(Object.keys(itDict).sort()).toEqual(Object.keys(he).sort());
    for (const [k, v] of Object.entries(he)) {
      const itText = itDict[k as keyof typeof he];
      expect(itText.trim(), k).not.toBe("");
      expect(placeholders(itText), k).toEqual(placeholders(v));
    }
  });

  it("Italian strings contain no Hebrew", () => {
    for (const [k, v] of Object.entries(itDict)) expect(/[֐-׿]/.test(v), k).toBe(false);
  });

  it("translates with placeholders and falls back to Hebrew for unknown locales", () => {
    expect(translate("it", "dashboard.hello", { name: "Giulia" })).toBe("Ciao Giulia");
    expect(translate("xx", "dashboard.hello", { name: "דנה" })).toBe("שלום דנה");
  });
});

describe("market formats", () => {
  it("formats money and numbers per locale", () => {
    expect(fmtMoney("it", 15000)).toMatch(/^15\.000\s€$/);
    expect(fmtMoney("it", 12.5)).toMatch(/^12,50\s€$/);
    expect(fmtMoney("he", 1500)).toContain("₪");
    expect(fmtNumber("it", 1234567)).toBe("1.234.567");
  });

  it("maps hosts and brands to the Italian market", () => {
    expect(localeForHost("aigenti.it")).toBe("it");
    expect(localeForHost("WWW.AIGENTI.IT:443")).toBe("it");
    expect(localeForHost("example.com")).toBeUndefined();
    expect(brandFor("it").name).toBe("AIGENTI.it");
    expect(brandFor("he").name).toBe("BEESNESS.ai");
    expect(asLocale("fr")).toBe("he");
    expect(answerLanguageRule("it")).toContain("Italian");
  });
});

describe("record validation per locale", () => {
  const entity = normalizeSpec({
    name: "Prenotazioni",
    description: "",
    color: "#123456",
    publicIntro: "",
    entities: [
      {
        key: "bookings", name: "Prenotazioni", singular: "Prenotazione", icon: "", boardField: "", publicForm: true,
        fields: [
          { key: "name", label: "Nome", type: "text", required: true, options: [], showInList: true },
          { key: "deposit", label: "Acconto", type: "currency", required: false, options: [], showInList: true },
          { key: "terrace", label: "Terrazza", type: "boolean", required: false, options: [], showInList: true },
        ],
      },
    ],
  }).entities[0];

  it("reads Italian amounts and 'sì'", () => {
    expect(parseAmount("1.500,50 €", "it")).toBe(1500.5);
    expect(parseAmount("1.500", "it")).toBe(1500);
    expect(parseAmount("12.5", "it")).toBe(12.5);
    expect(parseAmount("1,500 ₪", "he")).toBe(1500);
    expect(Number.isNaN(parseAmount("", "it"))).toBe(true);
    const v = validateRecord(entity, { name: "Marco", deposit: "€ 1.200,00", terrace: "Sì" }, { locale: "it" });
    expect(v).toEqual({ ok: true, data: { name: "Marco", deposit: 1200, terrace: true } });
  });

  it("explains errors in the workspace language", () => {
    const it = validateRecord(entity, { deposit: "molto" }, { locale: "it" });
    expect(it.ok).toBe(false);
    if (!it.ok) expect(it.errors).toEqual(['Il campo "Nome" è obbligatorio', '"Acconto" deve essere un numero']);
    const he = validateRecord(entity, {});
    if (!he.ok) expect(he.errors[0]).toBe('השדה "Nome" חובה');
  });
});

describe("migration", () => {
  it("adds workspaces.locale to an old database, and reopening is safe", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beesness-mig-"));
    const file = path.join(dir, "old.db");
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    const old = new DatabaseSync(file);
    old.exec("CREATE TABLE workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, business_description TEXT NOT NULL DEFAULT '', plan TEXT NOT NULL DEFAULT 'free', created_at INTEGER NOT NULL)");
    old.prepare("INSERT INTO workspaces (id, name, created_at) VALUES ('w1', 'Old', 1)").run();
    old.close();

    openDb(file).close();
    const again = openDb(file);
    expect((again.prepare("SELECT locale FROM workspaces WHERE id = 'w1'").get() as { locale: string }).locale).toBe("he");
    again.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("workspace locale over HTTP", () => {
  let server: Server;
  let base: string;
  let cookie = "";
  const call = async (p: string, opts: { method?: string; body?: unknown } = {}) => {
    const res = await fetch(base + p, {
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

  it("chooses the language at signup, changes it in settings, and rejects unknown ones", async () => {
    const bad = await call("/api/auth/register", { body: { name: "X", email: "x@test.it", password: "tramonto-verde-42", workspaceName: "X", locale: "fr" } });
    expect(bad.status).toBe(400);

    expect((await call("/api/auth/register", { body: { name: "Giulia", email: "g@test.it", password: "tramonto-verde-42", workspaceName: "Trattoria Da Giulia", locale: "it" } })).status).toBe(200);
    const me = await call("/api/me");
    expect(me.json.workspace.locale).toBe("it");
    const wsId = me.json.workspace.id;

    // Agents in an Italian workspace default to Italian and the Italian brand.
    const agent = saveAgent(wsId, { name: "Sofia", role: "manager", parent_id: null, description: "", instructions: "", rules: "", tools: [], widget_enabled: true, greeting: "Ciao!" });
    const prompt = buildSystemPrompt(agent, "widget", []);
    expect(prompt).toContain("answer in Italian");
    expect(prompt).toContain("AIGENTI.it");
    expect(prompt).not.toContain("usually Hebrew");

    // The public widget tells the page which language to use.
    const pub = await call(`/api/public/agents/${agent.public_token}`);
    expect(pub.json).toMatchObject({ locale: "it", brand: "AIGENTI.it", business: "Trattoria Da Giulia" });

    // Saving settings without a locale keeps it; with one changes it.
    await call("/api/workspace", { method: "PATCH", body: { name: "Trattoria Da Giulia", business_description: "" } });
    expect((await call("/api/me")).json.workspace.locale).toBe("it");
    expect((await call("/api/workspace", { method: "PATCH", body: { name: "T", business_description: "", locale: "xx" } })).status).toBe(400);
    await call("/api/workspace", { method: "PATCH", body: { name: "T", business_description: "", locale: "he" } });
    expect((db().prepare("SELECT locale FROM workspaces WHERE id = ?").get(wsId) as { locale: string }).locale).toBe("he");

    // Signing up without a locale keeps today's behaviour (Hebrew).
    cookie = "";
    await call("/api/auth/register", { body: { name: "דנה", email: "d@test.co.il", password: "tramonto-verde-42", workspaceName: "סטודיו" } });
    expect((await call("/api/me")).json.workspace.locale).toBe("he");
  });

  it("a single-market instance (MARKET=it) makes every workspace Italian", async () => {
    ENV.market = "it";
    try {
      cookie = "";
      expect((await call("/api/me")).json.market).toBe("it");
      await call("/api/auth/register", { body: { name: "Luca", email: "l@aigenti.it", password: "tramonto-verde-42", workspaceName: "B&B Il Glicine", locale: "he" } });
      const me = await call("/api/me");
      expect(me.json).toMatchObject({ market: "it", workspace: { locale: "it" } });
      await call("/api/workspace", { method: "PATCH", body: { name: "B&B Il Glicine", business_description: "", locale: "he" } });
      expect((await call("/api/me")).json.workspace.locale).toBe("it");
    } finally {
      ENV.market = null;
    }
  });
});

describe("server messages follow the language", () => {
  let server: Server;
  let base: string;
  const post = async (p: string, body: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    return { status: res.status, json: await res.json(), cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "" };
  };
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it("translates login errors by browser language, or by the instance market", async () => {
    const he = await post("/api/auth/login", { email: "nobody@x.it", password: "wrongpass" });
    expect(he.json.error).toBe("מייל או סיסמה שגויים");
    const it = await post("/api/auth/login", { email: "nobody@x.it", password: "wrongpass" }, { "accept-language": "it-IT,it;q=0.9" });
    expect(it.json.error).toBe("Email o password errate");
    ENV.market = "it";
    try {
      expect((await post("/api/auth/login", { email: "nobody@x.it", password: "wrongpass" })).json.error).toBe("Email o password errate");
      // A schema message that is a key becomes the translated error.
      const short = await post("/api/auth/register", { name: "A", email: "a@x.it", password: "short", workspaceName: "A" });
      expect(short.status).toBe(400);
      expect(short.json.error).toBe("La password deve avere almeno 8 caratteri");
    } finally {
      ENV.market = null;
    }
  });

  it("an Italian workspace gets Italian errors and an Italian activity log", async () => {
    const reg = await post("/api/auth/register", { name: "Anna", email: "anna@x.it", password: "tramonto-verde-42", workspaceName: "Agriturismo Le Querce", locale: "it" });
    const get = async (p: string) => {
      const res = await fetch(base + p, { headers: { cookie: reg.cookie } });
      return { status: res.status, json: await res.json() };
    };
    const missing = await get("/api/apps/does-not-exist");
    expect(missing.status).toBe(404);
    expect(missing.json.error).toBe("Non trovato");
    const wsId = (await get("/api/me")).json.workspace.id;
    saveAgent(wsId, { name: "Giulia", role: "manager", parent_id: null, description: "", instructions: "", rules: "", tools: [], widget_enabled: false, greeting: "" });
    const activity = (await get("/api/activity")).json as { summary: string }[];
    expect(activity[0].summary).toBe("Nuovo assistente creato: Giulia");
  });
});

describe("market html", () => {
  const html = '<!doctype html>\n<html lang="he" dir="rtl">\n<head><title>מבנה</title></head></html>';
  it("rewrites language, direction and title for a market, and leaves it alone otherwise", () => {
    const it = applyMarketToHtml(html, "it");
    expect(it).toContain('<html lang="it" dir="ltr" data-market="it" data-brand="aiuto">');
    expect(it).toContain('href="/brand/aiuto/favicon.svg?v=2"');
    expect(it).toContain("<title>AIGENTI.it</title>");
    const he = applyMarketToHtml(html, "he");
    expect(he).toContain('<html lang="he" dir="rtl" data-market="he" data-brand="beesness">');
    expect(he).toContain('href="/brand/beesness/favicon.ico?v=2"');
    expect(he).toContain("<title>BEESNESS.ai</title>");
    expect(he).not.toContain("aiuto");
    // The bar of a phone's browser takes the colour of the page.
    expect([it, he].map((h) => /name="theme-color" content="(#\w+)"/.exec(h)?.[1])).toEqual(["#fefaf3", "#f7f4ee"]);
    expect(applyMarketToHtml(html, null)).toBe(html);
  });
});
