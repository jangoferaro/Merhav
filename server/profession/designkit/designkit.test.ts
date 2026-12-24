/**
 * The design toolkit, embedded (DESIGN_TOOLKIT=apply), proved through the product's real work paths with a scripted
 * model (no network, no money, no key): the agent turn (runAgentTurn -> runTurn: the prompt and the tool list as the
 * model receives them, and the tools actually run), the designer's render_still (real headless Chromium render), the
 * CEO's rewrite_site_page / publish_business_page / set_page_signature, the page writer, the public page, the art
 * critic's judge and the app builder. Both markets. offIdentity.test.ts proves the off switch and that every other
 * agent gets nothing. This proves wiring and code decisions, never design quality.
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/** With KIT_PROOF_OUT=<dir>, what each agent actually received is written there (docs/design-toolkit/proof). */
const PROOF: Record<string, string> = {};
const keep = (k: string, v: string) => void (PROOF[k] = v);

type Tool = { name: string; description: string; run: (x: object) => Promise<string> };
const probe = vi.hoisted(() => ({
  seen: [] as { feature: string; system: string; tools: string[] }[],
  script: null as null | ((tools: Tool[], o: { feature: string }) => Promise<void>),
  gen: [] as { feature: string; system: string; prompt: string }[],
  page: null as null | Record<string, unknown>,
}));

vi.mock("../../llm", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    runToolLoop: vi.fn(async (o: { feature: string; system: string; systemTail?: string; tools: Tool[] }) => {
      probe.seen.push({ feature: o.feature, system: o.system + (o.systemTail ?? ""), tools: o.tools.map((t) => t.name) });
      if (probe.script) await probe.script(o.tools, o);
      return { appended: [], text: "ok" };
    }),
    generateStructured: vi.fn(async (o: { feature: string; system: string; prompt: string }) => {
      probe.gen.push({ feature: o.feature, system: o.system, prompt: o.prompt });
      if (o.feature === "site" || o.feature === "site:rewrite" || o.feature === "site:edit") return probe.page;
      if (o.feature === "site:critic") return { generic: [] };
      if (o.feature === "app_builder") return { name: "Orders", entities: [{ key: "orders", name: "Orders", fields: [{ key: "name", label: "Name", type: "text", required: true }] }] };
      if (o.feature === "design_critic_blind") return { firstImpression: "x", textRead: [], focal: "x", order: [], feed: "", mood: "", doesItStop: "no" };
      throw new Error(`scripted: stop after ${o.feature}`);
    }),
  };
});

const { db, openDb, setDb } = await import("../../db");
const { ENV } = await import("../../env");
(ENV as { market?: unknown }).market = null;
const { installTeam } = await import("../../modules/team");
const { runAgentTurn, getAgent } = await import("../../modules/agents");
const { resetCatalog } = await import("../../upgrades/catalog");
const { resetSharedRules } = await import("../../upgrades/coreRules");
const { getSiteContent, saveSiteContent, publicSite, saveSiteSettings } = await import("../../modules/site");
const { generateApp } = await import("../../modules/apps");
const { blindCritique } = await import("../../modules/design/blindCritic");
const { saveBookingSettings } = await import("../../modules/booking").catch(() => ({ saveBookingSettings: null }));
const { auditKnowledge, marketLeaks } = await import("../core");
const { CORE, CARDS, UNSLOP_CREDIT } = await import("./core");
const { LOCALES, PROBLEMS, cardsFor } = await import("./locale");
const { selectKit, CORE_CAP } = await import("./retrieve");
const { checkStill, checkCopy, checkPage, bannedGradient } = await import("./check");
const { ROLES, kitTrace, clearKitTrace } = await import("./agent");
const { HAIRLINE_FIGURES } = await import("../../../shared/hairline");
const sharp = (await import("sharp")).default;

const PAGE = (market: "he" | "it", proof = false) =>
  market === "he"
    ? { headline: "הלחם של שישי נאפה ביום רביעי בבוקר המוקדם מאוד", sub: "תנור עצים, שלושה סוגי לחם.", ctaLabel: "להזמנה", benefits: [{ icon: "clock", title: "נאפה בבוקר", text: proof ? "מעל 500 לקוחות מרוצים כל שבוע." : "יוצא מהתנור בשבע." }], storyTitle: "מהתנור של סבא", story: "התחלתי לאפות בגיל עשרים.", steps: [{ title: "שולחים הודעה", text: "עד חמישי" }], closingTitle: "נתראה בשישי", closingText: "אפשר לבטל עד חמישי.", style: "warm", heroPrompt: "a bakery", galleryPrompts: ["bread"] }
    : { headline: "Il pane del sabato nasce il giovedì mattina presto nel forno", sub: "Forno a legna, tre impasti.", ctaLabel: "Ordina", benefits: [{ icon: "clock", title: "Sfornato all’alba", text: proof ? "Oltre 300 clienti soddisfatti ogni settimana." : "Esce dal forno alle sette." }], storyTitle: "Dal forno del nonno", story: "Ho iniziato a vent’anni.", steps: [{ title: "Scrivi", text: "entro giovedì" }], closingTitle: "Ci vediamo sabato", closingText: "Si può disdire fino a giovedì.", style: "warm", heroPrompt: "a bakery", galleryPrompts: ["bread"] };

const WS = { he: "kh", it: "ki" } as const;
function fresh() {
  Object.assign(ENV, { publicUrl: "https://app.example" });
  resetCatalog();
  resetSharedRules();
  setDb(openDb(":memory:"));
  const ins = db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile, site_slug, business_description) VALUES (?,?,?,'business',0,?,?,?)");
  // Israel: online booking on (book anatomy). Italy: address and hours, no booking (visit anatomy).
  ins.run(WS.he, "מאפיית בדיקה", "he", JSON.stringify({ services: [{ name: "כיכר שאור", price: "32 ₪" }], hours: "א-ה 7-14", address: "רחוב 1", bookingLink: "https://book.example/x" }), "kit-he", "מאפייה שכונתית");
  ins.run(WS.it, "Forno Prova", "it", JSON.stringify({ services: [{ name: "Pagnotta", price: "4,50 €" }], hours: "lun-ven 7-14", address: "Via Roma 1" }), "kit-it", "Forno di quartiere");
  ins.run("kp", "Personal", "he", "{}", "kit-personal", "");
  db().prepare("UPDATE workspaces SET kind = 'personal' WHERE id = 'kp'").run();
  installTeam(WS.he);
  installTeam(WS.it);
  for (const ws of [WS.he, WS.it]) saveSiteContent(ws, { ...getSiteContent(ws), brief: { story: "story", praise: "praise", different: "different", detail: "detail" } });
}
const byKey = (ws: string, key: string) => (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as { id: string }).id;
async function turn(ws: string, key: string, script: (tools: Tool[]) => Promise<void>, o: Record<string, unknown> = { channel: "web", byOwner: true }) {
  probe.seen.length = 0;
  probe.script = async (tools) => script(tools);
  await runAgentTurn({ agent: getAgent(ws, byKey(ws, key))!, history: [], userText: "work", ...o } as never);
  probe.script = null;
  return probe.seen[0];
}
const call = (tools: Tool[], name: string, input: object) => {
  const t = tools.find((x) => x.name === name);
  if (!t) throw new Error(`no tool ${name} (have ${tools.map((x) => x.name).join(", ")})`);
  return t.run(input);
};
const HEB = /[\u05D0-\u05EA]/;

beforeAll(() => {
  fresh();
  process.env.DESIGN_TOOLKIT = "apply";
});
afterAll(() => {
  const dir = process.env.KIT_PROOF_OUT;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  for (const [k, v] of Object.entries(PROOF)) fs.writeFileSync(path.join(dir, `${k}.txt`), v);
});
afterEach(() => {
  process.env.DESIGN_TOOLKIT = "apply";
  delete process.env.DESIGN_TOOLKIT_LOCALES;
});

// ------------------------------------------------------------------------------------------------ the shared core
describe("the toolkit in the shared profession core, with a native layer per market", () => {
  it("no drift between the core and the two locale layers (the runtime refuses to send on drift)", () => {
    expect(PROBLEMS).toEqual([]);
    expect(CORE.profession).toBe("designkit");
  });
  it("no market reaches the other's text, and every Unslop adaptation carries the CC BY credit", () => {
    const markers = { he: LOCALES.he.markers, it: LOCALES.it.markers };
    const pieces = (["he", "it"] as const).flatMap((m) => cardsFor(m).map((c) => ({ id: `${m}:${c.id}`, scope: { markets: [m] }, text: () => c.text })));
    expect(auditKnowledge(pieces, markers)).toEqual([]);
    expect(cardsFor("it").some((c) => HEB.test(c.text))).toBe(false);
    for (const m of ["he", "it"] as const) {
      const unslop = cardsFor(m).filter((c) => c.refs.some((r) => r.startsWith("unslop:")));
      expect(unslop.length).toBeGreaterThan(3);
      const r = selectKit({ market: m, stage: "copy", signals: ["copy", `${m}_market`, "prices"] });
      expect(r.cards.some((c) => c.refs.some((x) => x.startsWith("unslop:")))).toBe(true);
    }
    expect(UNSLOP_CREDIT).toMatch(/Damir Sokolovsky.*CC BY 4\.0.*github\.com\/heydamir\/unslop/);
  });
  it("retrieval is focused: never the whole library, at most 3 core cards and 1 local card per call", () => {
    expect(CARDS.length).toBeGreaterThan(15);
    for (const m of ["he", "it"] as const)
      for (const stage of ["still", "site", "copy", "critique", "admin", "figure"] as const) {
        const all = ["still", "site", "copy", "critique", "admin", "figure", "booking_on", "visit_info", "contact_only", "owner_photos", "no_photos", "prices", `${m}_market`];
        const r = selectKit({ market: m, stage, signals: all });
        expect(r.cards.filter((c) => !c.local).length).toBeLessThanOrEqual(CORE_CAP);
        expect(r.cards.filter((c) => c.local).length).toBeLessThanOrEqual(1);
        expect(r.cards.every((c) => c.stage === stage)).toBe(true);
      }
    // an unverified signal is dropped before matching
    expect(selectKit({ market: "he", stage: "site", signals: ["made_up"] }).cards).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------ the local checks
describe("the local checks (Hallmark Floor and Unslop signs, in our code): advice, per market", () => {
  it("a still: purple-to-blue gradient, coloured glow, tracked caps, tight Hebrew leading, Heebo-only, emoji, invented proof", () => {
    expect(bannedGradient("#7c3aed, #2563eb")).toBe("purple-to-blue");
    expect(bannedGradient("#1d1a17, #3a2f25")).toBeNull();
    const bad = `<style>.b{background:linear-gradient(135deg,#7c3aed,#2563eb)} .t{text-transform:uppercase;letter-spacing:.2em} h1{font:800 96px/1.0 Heebo;box-shadow:0 0 30px #a855f7}</style><div class="b"><span class="t">חדש</span><h1>לחם טרי 🔥</h1><p>מעל 500 לקוחות מרוצים!</p></div>`;
    const rules = checkStill(bad, "he", "כיכר 32 ₪").map((f) => f.rule);
    for (const r of ["hallmark.floor11.gradient", "unslop.glow", "hallmark.floor9.tracked_caps", "he.line_height", "he.default_face", "copy.emoji", "copy.exclamation", "truth.proof"]) expect(rules).toContain(r);
    const good = `<style>h1{font:500 96px/1.2 "Frank Ruhl Libre";color:#2b241d} body{background:#f2ebe0}</style><h1>לחם שאור ב-32 ₪</h1>`;
    expect(checkStill(good, "he", "כיכר 32 ₪")).toEqual([]);
  });
  it("a proof number the business HAS is not flagged; one it does not have is", () => {
    expect(checkCopy("12 anni di esperienza", "it", "Apriamo dal 2014, 12 anni di esperienza").map((f) => f.rule)).not.toContain("truth.proof");
    expect(checkCopy("Oltre 300 clienti soddisfatti", "it", "Forno").map((f) => f.rule)).toContain("truth.proof");
  });
  it("Hebrew copy: slash gender form and a prefix glued to a number; Italian: two kinds of quotes and E'", () => {
    const he = checkCopy("הירשם/י עכשיו ב 2026 לסדנה", "he").map((f) => f.rule);
    expect(he).toEqual(expect.arrayContaining(["he.gender_slash", "he.prefix_hyphen"]));
    const it = checkCopy("«Buono» e “caldo”. E' pronto.", "it").map((f) => f.rule);
    expect(it).toEqual(expect.arrayContaining(["it.quotes", "it.accented_capital"]));
    expect(checkCopy("Pane caldo alle sette.", "it")).toEqual([]);
  });
  it("a page: a long hero headline and a long button are flagged by field", () => {
    const f = checkPage({ ...PAGE("he"), ctaLabel: "לחצו כאן כדי להזמין עכשיו." } as never, "he").map((x) => `${x.rule}:${x.detail.split(":")[0]}`);
    expect(f).toEqual(expect.arrayContaining(["hallmark.floor13.hero:headline", "copy.action:button \"לחצו כאן כדי להזמין עכשיו.\""]));
  });
});

// ------------------------------------------------------------------------------------------------ the agents
describe("each role with a real use gets ITS slice during the work (agent turn -> design_toolkit tool), both markets", () => {
  for (const market of ["he", "it"] as const) {
    const ws = WS[market];
    for (const [role, stages] of Object.entries(ROLES)) {
      it(`${market} ${role}: the role note in the system prompt, the tool, and only its own tasks (${stages.join(", ")})`, async () => {
        const results: Record<string, string> = {};
        const seen = await turn(ws, role, async (tools) => {
          for (const s of [...stages, "check_copy"]) results[s] = await call(tools, "design_toolkit", s === "check_copy" ? { task: s, text: market === "he" ? "הירשם/י עכשיו! הכי טוב בעיר ✨" : "Esperienza indimenticabile! Prenota ora ✨" } : { task: s });
          results.outside = await call(tools, "design_toolkit", { task: role === "ceo" ? "critique" : "site" });
        });
        keep(`${market}-${role}`, [`tools: ${seen.tools.join(", ")}`, "", "--- system prompt (toolkit part) ---", seen.system.slice(seen.system.lastIndexOf("toolkit") - 400 > 0 ? seen.system.search(/(Design|Copy) toolkit|Toolkit for/) : 0).slice(0, 2500), ...Object.entries(results).map(([k, v]) => `\n--- design_toolkit ${k} ---\n${v}`)].join("\n"));
        expect(seen.tools).toContain("design_toolkit");
        expect(seen.tools.includes("set_page_signature")).toBe(role === "ceo");
        expect(seen.system).toMatch(/toolkit/i);
        expect(seen.system).toContain(LOCALES[market].truth);
        for (const s of stages) {
          expect(results[s]).toContain(LOCALES[market].heads.cards);
          expect(results[s]).toMatch(new RegExp(`\\[kit\\.${s}\\.`));
          expect(HEB.test(results[s])).toBe(market === "he");
          if (/\[kit\.[a-z]+\.[a-z_]+\][^\n]*/.test(results[s]) && cardsFor(market).some((c) => results[s].includes(`[${c.id}]`) && c.refs.some((r) => r.startsWith("unslop:")))) expect(results[s]).toContain(UNSLOP_CREDIT);
        }
        expect(results.check_copy).toContain(LOCALES[market].heads.checks);
        expect(results.check_copy).toMatch(/copy\.hype|copy\.exclamation/);
        expect(results.check_copy).toContain("copy.emoji");
        if (market === "he") expect(results.check_copy).toContain("he.gender_slash");
        expect(results.outside).toMatch(/^Not part of your work/);
      });
    }
  }

  it("the copywriter gets it on a task handed down by the CEO through the CMO (the real delegation route)", async () => {
    probe.seen.length = 0;
    const route = [getAgent(WS.he, byKey(WS.he, "cmo"))!.name, getAgent(WS.he, byKey(WS.he, "copywriter"))!.name];
    probe.script = async (tools) => {
      const del = tools.find((t) => t.name === "delegate_task");
      if (del && route.length) await del.run({ specialist: route.shift()!, task: "a caption" });
      else if (tools.some((t) => t.name === "design_toolkit") && !tools.some((t) => t.name === "delegate_task")) probe.page = { note: await call(tools, "design_toolkit", { task: "copy" }) };
    };
    await runAgentTurn({ agent: getAgent(WS.he, byKey(WS.he, "ceo"))!, channel: "web", history: [], userText: "work", byOwner: true } as never);
    probe.script = null;
    const cw = probe.seen.find((s) => s.feature === `agent:${byKey(WS.he, "copywriter")}`)!;
    expect(cw.tools).toContain("design_toolkit");
    expect(String((probe.page as { note: string }).note)).toContain("[kit.copy.plain]");
    expect(String((probe.page as { note: string }).note)).toContain("[he.copy.hebrew_copy]");
  });

  it("nothing on a customer channel, for a personal account, for the CEO not talking with the owner, or for Alon/Luca (creative)", async () => {
    for (const market of ["he", "it"] as const) {
      const ws = WS[market];
      expect((await turn(ws, "frontdesk", async () => {}, { channel: "widget", conversationId: `c-${ws}` })).tools).not.toContain("design_toolkit");
      expect((await turn(ws, "ceo", async () => {}, { channel: "routine" })).tools).not.toContain("design_toolkit");
      const creative = await turn(ws, "creative", async () => {});
      expect(creative.tools).not.toContain("design_toolkit");
      expect(creative.system).not.toMatch(/design toolkit/i);
    }
    clearKitTrace();
    const { kitForTurn } = await import("./agent");
    expect(kitForTurn({ ws: "kp", role: "designer", customer: false, personal: true, ownerDirect: true })).toBeNull();
    expect(kitTrace()).toEqual([]);
  });

  it("a market can be held off (DESIGN_TOOLKIT_LOCALES=he): Italy gets nothing", async () => {
    process.env.DESIGN_TOOLKIT_LOCALES = "he";
    expect((await turn(WS.it, "copywriter", async () => {})).tools).not.toContain("design_toolkit");
    expect((await turn(WS.he, "copywriter", async () => {})).tools).toContain("design_toolkit");
  });
});

describe("Tamar / Giada: render_still carries the toolkit's still check of the HTML she rendered (real Chromium render)", () => {
  const html = {
    he: `<div style="width:1080px;height:1080px;background:linear-gradient(135deg,#7c3aed,#2563eb);position:relative;font-family:Heebo"><h1 style="position:absolute;top:200px;right:90px;left:90px;margin:0;font-size:110px;line-height:1.0;color:#fff">כיכר שאור טרייה</h1><p style="position:absolute;top:600px;right:90px;margin:0;font-size:48px;color:#fff">כיכר שאור 32 ₪</p></div>`,
    it: `<div style="width:1080px;height:1080px;background:linear-gradient(135deg,#7c3aed,#2563eb);position:relative;font-family:'DM Sans'"><h1 style="position:absolute;top:200px;left:90px;right:90px;margin:0;font-size:100px;color:#fff">Pagnotta del forno!</h1><p style="position:absolute;top:600px;left:90px;margin:0;font-size:48px;color:#fff">Pagnotta 4,50 €</p></div>`,
  };
  for (const market of ["he", "it"] as const)
    it(`${market}: on, the result carries the check; off, the same render's result does not`, async () => {
      const ws = WS[market];
      let on = "";
      await turn(ws, "designer", async (tools) => {
        on = await call(tools, "render_still", { format: "post", subject: `kit ${market} on`, request: "a post", html: html[market], rationale: "a test of the check" });
      });
      expect(on).toMatch(/^Rendered post \(piece /);
      expect(on).toContain(LOCALES[market].heads.checks);
      expect(on).toContain("hallmark.floor11.gradient");
      if (market === "he") expect(on).toMatch(/he\.line_height|he\.default_face/);
      else expect(on).toContain("copy.exclamation");
      expect(on).not.toMatch(/blocked by the toolkit/i);
      process.env.DESIGN_TOOLKIT = "off";
      let off = "";
      await turn(ws, "designer", async (tools) => {
        off = await call(tools, "render_still", { format: "post", subject: `kit ${market} off`, request: "a post", html: html[market], rationale: "a test of the check" });
      });
      keep(`${market}-designer-render_still`, `--- ON ---\n${on.replace(/\[media:[^\]]*\]/g, "")}\n\n--- OFF ---\n${off}`);
      expect(off).toMatch(/^Rendered post \(piece /);
      expect(off).not.toContain(LOCALES[market].heads.checks);
      expect(off).not.toMatch(/hallmark\.|unslop\./);
    }, 120_000);
});

describe("Maya / Chiara and the page: anatomy from real records, the page check, the Hairline signature", () => {
  for (const market of ["he", "it"] as const)
    it(`${market}: rewrite_site_page -> the writer gets the anatomy of THIS business; the result carries the page check (an invented proof number flagged)`, async () => {
      const ws = WS[market];
      probe.page = PAGE(market, true);
      probe.gen.length = 0;
      let rewrite = "", publish = "", toolkit = "";
      await turn(ws, "ceo", async (tools) => {
        toolkit = await call(tools, "design_toolkit", { task: "site" });
        rewrite = await call(tools, "rewrite_site_page", {});
        publish = await call(tools, "publish_business_page", { live: true });
      });
      const writer = probe.gen.find((g) => g.feature === "site")!;
      const anatomy = market === "he" ? "kit.site.anatomy_book" : "kit.site.anatomy_visit";
      expect(writer.system).toContain(`[${anatomy}]`);
      expect(writer.system).not.toContain(market === "he" ? "[kit.site.anatomy_visit]" : "[kit.site.anatomy_book]");
      expect(writer.system).toContain(LOCALES[market].truth);
      expect(toolkit).toContain(`[${anatomy}]`);
      expect(rewrite).toMatch(/^Page rewritten\./);
      expect(rewrite).toContain("truth.proof");
      expect(rewrite).toContain("hallmark.floor13.hero");
      keep(`${market}-ceo-page`, `--- page writer system (end) ---\n${writer.system.slice(-3500)}\n\n--- rewrite_site_page ---\n${rewrite}\n\n--- publish_business_page ---\n${publish}`);
      expect(publish).toMatch(/^The page is live/);
      expect(publish).toContain(LOCALES[market].heads.checks);
      saveSiteSettings(ws, { enabled: false });
    });

  it("the signature: listed by the toolkit, set only with set_page_signature, shown on the public page only while the toolkit is on", async () => {
    const ws = WS.he;
    let list = "", set = "";
    await turn(ws, "ceo", async (tools) => {
      list = await call(tools, "design_toolkit", { task: "figure" });
      set = await call(tools, "set_page_signature", { figure: "phone" });
    });
    for (const f of HAIRLINE_FIGURES) expect(list).toContain(`- ${f}:`);
    expect(list).toContain("[kit.figure.signature]");
    expect(set).toContain("phone");
    expect(getSiteContent(ws).figure).toBe("phone");
    expect(publicSite(ws).content.figure).toBe("phone");
    process.env.DESIGN_TOOLKIT = "off";
    expect(publicSite(ws).content.figure).toBeUndefined();
    expect(JSON.stringify(publicSite(ws).content)).not.toContain("figure");
    process.env.DESIGN_TOOLKIT = "apply";
    await turn(ws, "ceo", async (tools) => void (await call(tools, "set_page_signature", { figure: "none" })));
    expect(getSiteContent(ws).figure).toBeUndefined();
    // only a curated figure: anything else is refused by the schema
    let bad = "";
    await turn(ws, "ceo", async (tools) => void (bad = await call(tools, "set_page_signature", { figure: "terrain" })));
    expect(bad).toMatch(/^Not understood/);
  });
});

describe("code paths that are not agents: the art critic's judge and the app builder", () => {
  for (const market of ["he", "it"] as const) {
    it(`${market}: the critic's judge gets the AI-signs / template / intent cards in the market's words`, async () => {
      probe.gen.length = 0;
      const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#c33" } }).png().toBuffer();
      await blindCritique(WS[market], { subject: "k", mediaId: "m1", picture: { mime: "image/png", data: png }, brief: "b", rationale: "r", tech: [] }).catch(() => null);
      const judge = probe.gen.find((g) => g.feature === "design_critic_judge")!;
      for (const id of ["kit.critique.ai_signs", "kit.critique.template_look", "kit.critique.intent"]) expect(judge.prompt).toContain(`[${id}]`);
      expect(HEB.test(judge.prompt)).toBe(market === "he");
      keep(`${market}-critic-judge`, judge.prompt.slice(judge.prompt.indexOf("Measured technical findings")));
      const blind = probe.gen.find((g) => g.feature === "design_critic_blind")!;
      expect(blind.prompt + blind.system).not.toContain("[kit.");
    });
    it(`${market}: the app builder gets the Astryx principles (forms, empty states, direction) and the market's convention`, async () => {
      probe.gen.length = 0;
      await generateApp(WS[market], "an orders board", "a bakery").catch(() => null);
      const b = probe.gen.find((g) => g.feature === "app_builder")!;
      keep(`${market}-app-builder`, b.system);
      for (const id of ["kit.admin.forms", "kit.admin.empty", "kit.admin.direction", market === "he" ? "he.admin.rtl" : "it.admin.formats"]) expect(b.system).toContain(`[${id}]`);
    });
  }
});

describe("never any spending or sending from the toolkit", () => {
  it("the toolkit's own tools make no model call", async () => {
    probe.gen.length = 0;
    await turn(WS.it, "quality", async (tools) => {
      await call(tools, "design_toolkit", { task: "critique" });
      await call(tools, "design_toolkit", { task: "check_copy", text: "Oltre 300 clienti soddisfatti!" });
    });
    expect(probe.gen).toEqual([]);
    expect(marketLeaks("Oltre 300 clienti", "it", { he: LOCALES.he.markers, it: LOCALES.it.markers })).toEqual([]);
  });
});

void saveBookingSettings;
