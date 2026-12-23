// Agents upgrade: these baselines are the requests before the craft layer; AGENT_CRAFT=off must keep them byte for byte.
process.env.AGENT_CRAFT = "off";
/**
 * DESIGN_TOOLKIT off = byte-identical to before. This file imports NOTHING from the toolkit, so it runs unchanged on
 * the commit before the toolkit (ff4c801): run there with KIT_BASELINE_WRITE=<file> it writes the hashes of every
 * request the toolkit could touch; here (switch unset, and switch set to a non-on value) the same requests must hash
 * the same. Covered, in both markets:
 *  - every one of the 31 catalog agents, the owner's direct chat (system prompt, tool names, tool descriptions and
 *    input schemas, the model and web search), plus the CEO's delegation route and a customer channel;
 *  - the tool RESULTS the toolkit wraps when on: rewrite_site_page and publish_business_page (CEO);
 *  - the page writer's three requests (generateSiteContent), the app builder's request, the art critic's judge.
 * Scripted model only: no network, no money, no key.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

type Call = { feature: string; system: string; prompt?: string; tools?: string; model?: string; webSearch?: boolean };
const probe = vi.hoisted(() => ({ calls: [] as Call[], script: null as null | ((tools: { name: string; run: (x: object) => Promise<string> }[]) => Promise<void>), results: [] as string[] }));

vi.mock("../../llm", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    runToolLoop: vi.fn(async (o: { feature: string; system: string; systemTail?: string; model: string; webSearch?: boolean; tools: { name: string; description: string; inputSchema: unknown; run: (x: object) => Promise<string> }[] }) => {
      probe.calls.push({ feature: o.feature.replace(/^agent:[^:]+/, "agent"), system: o.system + (o.systemTail ?? ""), tools: JSON.stringify(o.tools.map((t) => [t.name, t.description, t.inputSchema])), model: o.model, webSearch: !!o.webSearch });
      if (probe.script) await probe.script(o.tools);
      return { appended: [], text: "ok" };
    }),
    generateStructured: vi.fn(async (o: { feature: string; system: string; prompt: string }) => {
      probe.calls.push({ feature: o.feature, system: o.system, prompt: o.prompt });
      if (o.feature === "site" || o.feature === "site:rewrite" || o.feature === "site:edit")
        return { headline: "הלחם של שישי נאפה ביום רביעי", sub: "תנור עצים, שלושה סוגי לחם.", ctaLabel: "להזמנה", benefits: [{ icon: "clock", title: "נאפה בבוקר", text: "יוצא מהתנור בשבע." }], storyTitle: "מהתנור של סבא", story: "התחלתי לאפות בגיל עשרים.", steps: [{ title: "שולחים הודעה", text: "עד חמישי בצהריים" }], closingTitle: "נתראה בשישי", closingText: "אפשר לבטל עד חמישי.", style: "warm", heroPrompt: "a bakery", galleryPrompts: ["bread"] };
      if (o.feature === "site:critic") return { generic: [{ field: "sub", text: "תנור עצים", why: "vague" }] };
      if (o.feature === "app_builder") return { name: "Orders", entities: [{ key: "orders", name: "Orders", fields: [{ key: "name", label: "Name", type: "text", required: true }] }] };
      if (o.feature === "design_critic_blind") return { firstImpression: "a loaf", textRead: [], focal: "loaf", order: [], feed: "", mood: "", doesItStop: "no" };
      throw new Error(`scripted: stop after ${o.feature}`);
    }),
  };
});

const { db, openDb, setDb } = await import("../../db");
const { ENV } = await import("../../env");
const { installTeam } = await import("../../modules/team");
const { runAgentTurn, getAgent } = await import("../../modules/agents");
const { TEAM_HE } = await import("../../../shared/team/he");
const { TEAM_IT } = await import("../../../shared/team/it");
const { resetCatalog } = await import("../../upgrades/catalog");
const { resetSharedRules } = await import("../../upgrades/coreRules");
const { generateSiteContent, saveSiteContent, getSiteContent } = await import("../../modules/site");
const { generateApp } = await import("../../modules/apps");
const { blindCritique } = await import("../../modules/design/blindCritic");
const sharp = (await import("sharp")).default;
const { asBeforeLucaLabel } = await import("../../tests/lucaLabel");

// Round 2 (owner decision): Luca's new label reaches new Italian installs; mapped back (tests/lucaLabel.ts), nothing else changed.
const h = (s: unknown) => crypto.createHash("sha256").update(asBeforeLucaLabel(typeof s === "string" ? s : JSON.stringify(s))).digest("hex").slice(0, 24);
// 23 Dec 2026 (owner's bugs): rewrite_site_page names the place where the page is switched on today (the menu, not the
// settings); the two "ceo:page-tools" hashes were taken again for that sentence alone, every other one is as it was.
const FIXTURE = path.join(import.meta.dirname, "offBaseline.json");

function fresh() {
  Object.assign(ENV, { publicUrl: "https://app.example" });
  (ENV as { market?: unknown }).market = null;
  resetCatalog();
  resetSharedRules();
  setDb(openDb(":memory:"));
  const prof = (hours: string, cur: string) => JSON.stringify({ services: [{ name: "Service", price: `200 ${cur}`, duration: "45", notes: "" }], hours, address: "Via 1", phone: "050", paymentMethods: "cash" });
  db()
    .prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile, site_slug, business_description) VALUES ('he1','מאפיית הדגמה','he','business',0,?,'he1','מאפייה'), ('it1','Forno Demo','it','business',0,?,'it1','Forno')")
    .run(prof("א-ה 7-14", "₪"), prof("lun-ven 7-14", "€"));
  installTeam("he1");
  installTeam("it1");
}
const byKey = (ws: string, key: string) => (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as { id: string }).id;

async function collect(): Promise<Record<string, string>> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T09:00:00Z"));
  fresh();
  const out: Record<string, string> = {};
  for (const [ws, team] of [["he1", TEAM_HE], ["it1", TEAM_IT]] as const) {
    for (const m of team.members) {
      probe.calls.length = 0;
      await runAgentTurn({ agent: getAgent(ws, byKey(ws, m.key))!, channel: "web", history: [], userText: "probe", byOwner: true } as never).catch((e) => probe.calls.push({ feature: "error", system: String((e as Error).message) }));
      out[`${ws}:${m.key}:owner`] = h(probe.calls);
    }
    // the front desk on a customer channel
    probe.calls.length = 0;
    await runAgentTurn({ agent: getAgent(ws, byKey(ws, "frontdesk"))!, channel: "widget", history: [], userText: "probe", conversationId: `c-${ws}` } as never).catch((e) => probe.calls.push({ feature: "error", system: String((e as Error).message) }));
    out[`${ws}:frontdesk:customer`] = h(probe.calls);
    // the CEO's page tools: their results, through the real tools
    probe.calls.length = 0;
    probe.results = [];
    probe.script = async (tools) => {
      for (const [name, input] of [["rewrite_site_page", {}], ["publish_business_page", { live: true }]] as const) {
        const t = tools.find((x) => x.name === name);
        if (t) probe.results.push(await t.run(input));
      }
    };
    await runAgentTurn({ agent: getAgent(ws, byKey(ws, "ceo"))!, channel: "web", history: [], userText: "page", byOwner: true } as never);
    probe.script = null;
    out[`${ws}:ceo:page-tools`] = h({ calls: probe.calls, results: probe.results });
    // the page writer, the app builder, the critic's judge
    probe.calls.length = 0;
    saveSiteContent(ws, { ...getSiteContent(ws), brief: { story: "story", praise: "praise", different: "different", detail: "detail" } });
    await generateSiteContent(ws, { images: false });
    out[`${ws}:site-writer`] = h(probe.calls.map((c) => [c.feature, c.system, c.prompt]));
    probe.calls.length = 0;
    await generateApp(ws, "an orders board", "a bakery").catch(() => null);
    out[`${ws}:app-builder`] = h(probe.calls.map((c) => [c.feature, c.system, c.prompt]));
    probe.calls.length = 0;
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#c33" } }).png().toBuffer();
    await blindCritique(ws, { subject: "s", mediaId: "m1", picture: { mime: "image/png", data: png }, brief: "b", rationale: "r", tech: [] }).catch(() => null);
    out[`${ws}:critic-judge`] = h(probe.calls.filter((c) => c.feature === "design_critic_judge").map((c) => [c.system, c.prompt]));
  }
  vi.useRealTimers();
  return out;
}

describe("DESIGN_TOOLKIT off: every request the toolkit can touch is byte-identical to the commit before it", () => {
  let now: Record<string, string>;
  beforeAll(async () => {
    delete process.env.DESIGN_TOOLKIT;
    now = await collect();
    if (process.env.KIT_BASELINE_WRITE) fs.writeFileSync(process.env.KIT_BASELINE_WRITE, JSON.stringify(now, null, 1));
  }, 240_000);

  it("covers every catalog agent in both markets plus the page, app and critic paths, each with a real request", () => {
    expect(Object.keys(now).length).toBe(TEAM_HE.members.length + TEAM_IT.members.length + 2 * 5);
    expect(Object.values(now)).not.toContain(h([]));
    expect(Object.values(now)).not.toContain(h(probe.calls.filter(() => false).map((c) => [c.system, c.prompt])));
  });
  it("unset: every hash equals the pre-toolkit baseline", () => {
    if (process.env.KIT_BASELINE_WRITE) return;
    const base = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as Record<string, string>;
    expect(now).toEqual(base);
  });
  it("set to a value that is not on (off, shadow, 0): still identical", async () => {
    if (process.env.KIT_BASELINE_WRITE) return;
    const base = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as Record<string, string>;
    for (const v of ["off", "shadow", "0"]) {
      process.env.DESIGN_TOOLKIT = v;
      expect(await collect()).toEqual(base);
    }
    delete process.env.DESIGN_TOOLKIT;
  }, 600_000);
  it("on (apply): ONLY the roles and paths with a real use change; every other agent and the customer channel stay identical", async () => {
    if (process.env.KIT_BASELINE_WRITE) return;
    const base = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as Record<string, string>;
    process.env.DESIGN_TOOLKIT = "apply";
    const on = await collect();
    delete process.env.DESIGN_TOOLKIT;
    const changed = Object.keys(base).filter((k) => on[k] !== base[k]).sort();
    const want = ["he1", "it1"]
      .flatMap((ws) => [...["designer", "ceo", "cmo", "copywriter", "social", "ads", "quality"].map((r) => `${ws}:${r}:owner`), `${ws}:ceo:page-tools`, `${ws}:site-writer`, `${ws}:app-builder`, `${ws}:critic-judge`])
      .sort();
    expect(changed).toEqual(want);
  }, 600_000);
});
