import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { TEAM_HE } from "../shared/team/he";
import { TEAM_IT } from "../shared/team/it";
import { DEPARTMENTS } from "../shared/team/types";
import { TOOL_KEYS } from "../shared/tools";
import { shownRole } from "../shared/team/shown";
import { createApp } from "./index";

setDb(openDb(":memory:"));

describe.each([TEAM_HE, TEAM_IT].map((t) => [t.locale, t] as const))("team data (%s)", (_locale, team) => {
  it("is one company: a CEO, department heads under it, specialists under the heads, 31 in all", () => {
    const m = team.members;
    expect(m).toHaveLength(31);
    expect(new Set(m.map((x) => x.key)).size).toBe(31);
    expect(m.filter((x) => x.reportsTo === null).map((x) => x.key)).toEqual(["ceo"]);
    const level = (key: string): number => {
      const x = m.find((y) => y.key === key)!;
      return x.reportsTo ? 1 + level(x.reportsTo) : 0;
    };
    for (const x of m) {
      expect(DEPARTMENTS).toContain(x.department);
      expect(level(x.key)).toBeLessThanOrEqual(2);
      // Everyone appears after their manager, so the installer can create them in order.
      if (x.reportsTo) expect(m.findIndex((y) => y.key === x.reportsTo)).toBeLessThan(m.indexOf(x));
      for (const t of x.tools) expect(TOOL_KEYS).toContain(t);
      expect(x.instructions).not.toMatch(/\[[^\]]+\]/);
    }
    expect(m.filter((x) => x.frontDesk)).toHaveLength(1);
    for (const r of team.routines) expect(m.map((x) => x.key)).toContain(r.member);
  });

  it("is written in its own language only", () => {
    if (team.locale !== "he") expect(JSON.stringify(team)).not.toMatch(/[\u0590-\u05FF]/);
  });
});

it("the Italian team mirrors the Hebrew chart: same keys, departments, managers and tools", () => {
  const shape = (t: typeof TEAM_HE) => t.members.map((x) => [x.key, x.department, x.reportsTo, x.tools.join(","), !!x.frontDesk]);
  expect(shape(TEAM_IT)).toEqual(shape(TEAM_HE));
  expect(TEAM_IT.routines.map((r) => [r.member, r.every_minutes])).toEqual(TEAM_HE.routines.map((r) => [r.member, r.every_minutes]));
});

describe("installing the team", () => {
  let server: Server;
  let base: string;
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
  const register = (who: string) =>
    call(who, "/api/auth/register", { body: { name: who, email: `${who}@team.test`, password: "tramonto-verde-42", workspaceName: who, locale: "he" } });
  const wsOf = async (who: string) => (await call(who, "/api/me")).json.workspace.id as string;

  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it("sets up the whole chart in one call, routines paused, and only once", async () => {
    await register("a");
    expect((await call("a", "/api/aiteam")).json).toMatchObject({ available: true, installed: false });
    const r = await call("a", "/api/aiteam/install", { method: "POST", body: {} });
    expect(r.status).toBe(200);
    const chart = (await call("a", "/api/aiteam")).json;
    expect(chart.installed).toBe(true);
    expect(chart.agents).toHaveLength(31);
    const byId = new Map(chart.agents.map((x: { id: string }) => [x.id, x]));
    const ceo = byId.get(chart.ceo) as { role: string; department: string };
    expect(ceo).toMatchObject({ role: "manager", department: "ceo" });
    const heads = chart.agents.filter((x: { parent_id: string }) => x.parent_id === chart.ceo);
    expect(heads.map((x: { department: string }) => x.department).sort()).toEqual(["marketing", "operations", "sales", "service"]);
    expect(chart.agents.filter((x: { widget_enabled: boolean }) => x.widget_enabled)).toHaveLength(1);
    const routines = (await call("a", "/api/routines")).json as { enabled: number }[];
    expect(routines.length).toBe(TEAM_HE.routines.length);
    expect(routines.every((x) => !x.enabled)).toBe(true);
    expect((await call("a", "/api/aiteam/install", { method: "POST", body: {} })).status).toBe(409);
  });

  it("keeps the business's own agents: they join customer service, and its site chat stays", async () => {
    await register("b");
    await call("b", "/api/templates/he-fitness/install", { method: "POST", body: {} });
    await call("b", "/api/aiteam/install", { method: "POST", body: {} });
    const chart = (await call("b", "/api/aiteam")).json;
    expect(chart.agents).toHaveLength(32); // 30 new (no second front desk) + the template's 2
    const service = chart.agents.find((x: { parent_id: string; department: string }) => x.parent_id === chart.ceo && x.department === "service");
    const coach = chart.agents.find((x: { name: string }) => x.name === "מאמן הקבלה");
    expect(coach).toMatchObject({ role: "specialist", parent_id: service.id, department: "service", widget_enabled: true });
    expect(chart.agents.filter((x: { widget_enabled: boolean }) => x.widget_enabled)).toHaveLength(1);
    // A template installed later joins the team too.
    await call("b", "/api/templates/he-lessons/install", { method: "POST", body: {} });
    const after = (await call("b", "/api/aiteam")).json;
    expect(after.agents.filter((x: { parent_id: string | null }) => !x.parent_id)).toHaveLength(1);
  });

  it("needs a plan with room for the team", async () => {
    await register("c");
    db().prepare("UPDATE workspaces SET plan = 'starter', trial_ends_at = 0 WHERE id = ?").run(await wsOf("c"));
    expect((await call("c", "/api/aiteam/install", { method: "POST", body: {} })).status).toBe(402);
    expect((await call("c", "/api/aiteam")).json.installed).toBe(false);
  });

  it("an Italian business gets the Italian team, and its template receptionist keeps the site chat", async () => {
    await call("it", "/api/auth/register", { body: { name: "Marco", email: "marco@team.test", password: "tramonto-verde-42", workspaceName: "Fight Club", locale: "it" } });
    await call("it", "/api/templates/it-fitness/install", { method: "POST", body: {} });
    expect((await call("it", "/api/aiteam/install", { method: "POST", body: {} })).status).toBe(200);
    const chart = (await call("it", "/api/aiteam")).json;
    expect(chart.agents).toHaveLength(32);
    expect(chart.agents.find((x: { id: string }) => x.id === chart.ceo).name).toBe("Chiara · Direttrice");
    const reception = chart.agents.find((x: { name: string }) => x.name === "Accoglienza");
    expect(reception).toMatchObject({ department: "service", widget_enabled: true });
    expect(chart.agents.filter((x: { widget_enabled: boolean }) => x.widget_enabled)).toHaveLength(1);
    const routines = (await call("it", "/api/routines")).json as { name: string; enabled: number }[];
    expect(routines.some((r) => r.name === "Il punto settimanale della direttrice")).toBe(true);
    expect(routines.every((r) => !r.enabled)).toBe(true);
  });

  it("never nests deeper than CEO, head, specialist", async () => {
    const chart = (await call("a", "/api/aiteam")).json;
    const specialist = chart.agents.find((x: { name: string }) => x.name === "עדי · קופירייטינג");
    const r = await call("a", "/api/agents", { body: { name: "עוזר לקופירייטר", role: "specialist", parent_id: specialist.id } });
    expect(r.json.parent_id).toBeNull();
  });
});

describe("team names", () => {
  it("every Hebrew member has a first name and a role label, all different", () => {
    const names = TEAM_HE.members.map((m) => m.person);
    expect(names.every(Boolean)).toBe(true);
    expect(new Set(names).size).toBe(31);
  });

  it("on the screen, a member with a woman's name does things as a woman, and nobody else's text is touched", () => {
    const women = ["ceo", "social", "seo", "email", "qualifier", "retention", "cxo", "frontdesk", "reminders", "collections", "pricing", "research", "hr"];
    const changed = TEAM_HE.members.filter((m) => shownRole(m.description) !== m.description);
    expect(changed.map((m) => m.key)).toEqual(TEAM_HE.members.map((m) => m.key).filter((k) => women.includes(k)));
    for (const m of changed) expect(shownRole(m.description)).toMatch(/^(מנהלת|מתכננת|כותבת|מכינה|בודקת|מחזירה|אחראית|עונה|מזכירה|עוקבת|חוקרת) /);
    expect(shownRole("מנהל את כל הצוות, בדרך שלי")).toBe("מנהל את כל הצוות, בדרך שלי");
  });

  it("every Italian member has an Italian first name and a role label, all different", () => {
    const names = TEAM_IT.members.map((m) => m.person);
    expect(names.every((n) => n && /^[A-Z][a-zàèéìòù]+$/.test(n))).toBe(true);
    expect(new Set(names).size).toBe(31);
    expect(TEAM_IT.members.every((m) => m.roleShort && m.roleShort.length <= 32)).toBe(true);
    expect(TEAM_IT.members.find((m) => m.key === "ceo")?.roleShort).toBe("Direttrice");
  });
});
