// Agents upgrade: these baselines are the requests before the craft layer; AGENT_CRAFT=off must keep them byte for byte.
process.env.AGENT_CRAFT = "off";
/**
 * The two local embeddings together and apart (owner, Studio close-out: "בדוק את שתי ההטמעות יחד ובנפרד, כשהמתגים
 * דלוקים וכבויים"): SHOTS_KNOWLEDGE (the photography library) x DESIGN_TOOLKIT (the design toolkit), each off / on.
 *
 * Off is measured against claude/studio-staging-55 (the Studio staging the two embeddings were merged into), not
 * against production: this file imports NOTHING from either embedding, so it runs unchanged on that commit. There,
 * with MATRIX_BASELINE_WRITE=<file>, it writes the hashes of every request it makes (fixtures/staging55-requests.json);
 * here the same requests must hash the same with both switches unset and with every value that is not "on".
 *
 * Covered, in both markets (scripted model: no network, no money, no key):
 *  - every installed agent on each of its channels (owner chat, routine, WhatsApp, site widget): the whole request
 *    (system prompt, tools with descriptions and schemas, messages, model);
 *  - the CEO's page tools run by the real loop (rewrite_site_page, publish_business_page): their results, in the
 *    request that follows;
 *  - the page writer's requests (generateSiteContent), the app builder's (generateApp) and the art critic's
 *    (blindCritique: the blind viewer and the judge).
 * On: each switch changes only its own roles and paths; both on = the union, and a request only one of them touches
 * is the same as with that one alone.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("../db");
const { NOW_LINE_RE } = await import("../../shared/time");
const { asBeforeLucaLabel } = await import("./lucaLabel");
const { llm } = await import("../llm");

type Req = Record<string, unknown>;
// 23 Dec 2026 (owner's bugs): rewrite_site_page names the place where the page is switched on today (the menu, not the
// settings); the two "ceo:page-tools" hashes were taken again for that sentence alone, every other one is as it was.
const FIXTURE = path.join(import.meta.dirname, "fixtures", "staging55-requests.json");
// Round 2 (owner decision): Luca's new label reaches new Italian installs; mapped back (tests/lucaLabel.ts), nothing else changed.
const h = (x: unknown) => crypto.createHash("sha256").update(asBeforeLucaLabel(JSON.stringify(x))).digest("hex").slice(0, 16);
const norm = (r: Req) => JSON.parse(JSON.stringify(r).replace(new RegExp(NOW_LINE_RE.source, "g"), "Today is DATE.")) as Req;

// The scripted model: every request kept; the agent's turn answers "ok" unless a script says otherwise; a structured
// call gets the smallest object its schema allows (the page writer and the critic only need to have asked).
let sink: Req[] = [];
let script: ((p: Req, n: number) => Record<string, unknown>) | null = null;
function minimal(s: Record<string, unknown>, root = s, key = ""): unknown {
  if (s.$ref) return minimal(((root.$defs ?? {}) as Record<string, Record<string, unknown>>)[String(s.$ref).split("/").pop()!] ?? {}, root, key);
  if (s.anyOf) return minimal(((s.anyOf as Record<string, unknown>[]).find((x) => x.type !== "null") ?? (s.anyOf as Record<string, unknown>[])[0]), root, key);
  if (s.enum) return (s.enum as unknown[])[0];
  const t = Array.isArray(s.type) ? (s.type as string[]).find((x) => x !== "null") : s.type;
  if (t === "object") return Object.fromEntries(Object.entries((s.properties ?? {}) as Record<string, Record<string, unknown>>).map(([k, v]) => [k, minimal(v, root, k)]));
  if (t === "array") return Array.from({ length: Math.max(Number(s.minItems ?? 1), 1) }, () => minimal((s.items ?? {}) as Record<string, unknown>, root, key));
  if (t === "integer" || t === "number") return Math.max(Number(s.minimum ?? 0), 1);
  if (t === "boolean") return false;
  return "x".repeat(Math.max(Number(s.minLength ?? 0), 12));
}
beforeAll(() => {
  setDb(openDb(":memory:"));
  const c = llm() as unknown as Record<string, Record<string, unknown>> & { beta: { messages: Record<string, unknown> } };
  const usage = { input_tokens: 10, output_tokens: 10 };
  const stream = (p: Req) => {
    sink.push(JSON.parse(JSON.stringify(p)) as Req);
    const r = script ? script(p, sink.length) : { content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" };
    const msg = { id: `m${sink.length}`, type: "message", role: "assistant", model: p.model, usage, ...r };
    return { on: () => undefined, finalMessage: async () => msg, abort: () => undefined, currentMessage: msg };
  };
  const create = async (p: Req) => {
    sink.push(JSON.parse(JSON.stringify(p)) as Req);
    const schema = (p.output_config as { format?: { schema?: Record<string, unknown> } } | undefined)?.format?.schema;
    return { id: "c", type: "message", role: "assistant", model: p.model, usage, stop_reason: "end_turn", content: [{ type: "text", text: schema ? JSON.stringify(minimal(schema)) : "ok" }] };
  };
  // generateStructured asks with messages.parse: the parsed answer is the smallest object its schema allows.
  const parse = async (p: Req) => {
    const r = await create(p);
    return { ...r, parsed_output: JSON.parse(r.content[0].text) as unknown };
  };
  for (const t of [c.messages, c.beta.messages]) Object.assign(t, { stream, create, parse });
});
afterEach(() => {
  delete process.env.SHOTS_KNOWLEDGE;
  delete process.env.DESIGN_TOOLKIT;
  script = null;
});

const SWITCHES = ["SHOTS_KNOWLEDGE", "DESIGN_TOOLKIT"] as const;
const set = (env: Partial<Record<(typeof SWITCHES)[number], string>>) => {
  for (const k of SWITCHES) delete process.env[k];
  Object.assign(process.env, env);
};

let seq = 0;
async function collect(env: Partial<Record<(typeof SWITCHES)[number], string>>): Promise<Record<string, string>> {
  set(env);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T09:00:00Z"));
  const { installTeam } = await import("../modules/team");
  const { listAgents, runAgentTurn } = await import("../modules/agents");
  const { generateSiteContent, saveSiteContent, getSiteContent } = await import("../modules/site");
  const { blindCritique } = await import("../modules/design/blindCritic");
  const { generateApp } = await import("../modules/apps");
  const sharp = (await import("sharp")).default;
  const out: Record<string, string> = {};
  try {
    for (const market of ["he", "it"] as const) {
      // A fresh business per collection (same name, profile and team), so nothing of an earlier run is read.
      const ws = `mx${++seq}_${market}`;
      const profile = JSON.stringify({ services: [{ name: "Service", price: market === "he" ? "₪200" : "200 €", duration: "45", notes: "" }], hours: "9-17", address: "Via 1", phone: "050", paymentMethods: "cash" });
      db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile, site_slug, business_description) VALUES (?,?,?,'business',0,?,?,?)").run(ws, "Studio Demo", market, profile, ws, "a studio");
      installTeam(ws);
      const strip = (r: Req) => h(norm(JSON.parse(JSON.stringify(r).split(ws).join("WS")) as Req));
      for (const a of listAgents(ws)) {
        const chans = a.widget_enabled ? ["whatsapp", "widget"] : !a.parent_id ? ["web"] : ["web", "routine"];
        for (const ch of chans) {
          sink.length = 0;
          await runAgentTurn({ agent: a, channel: ch, history: [], userText: "שלום / buongiorno", byOwner: ch === "web" && !a.parent_id, conversationId: ch === "whatsapp" || ch === "widget" ? "conv1" : undefined, customerContact: ch === "whatsapp" ? "+972500000001" : undefined } as never).catch((e) => sink.push({ error: String((e as Error).message) }));
          out[`${market}:${a.catalog_key}:${ch}`] = h(sink.map(strip));
        }
      }
      // The CEO's page tools, run by the real loop: their results are in the request after the call.
      const ceo = listAgents(ws).find((a) => a.catalog_key === "ceo")!;
      sink.length = 0;
      script = (_p, n) => (n === 1 ? { content: [{ type: "tool_use", id: "tu_1", name: "rewrite_site_page", input: {} }, { type: "tool_use", id: "tu_2", name: "publish_business_page", input: { live: true } }], stop_reason: "tool_use" } : { content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });
      await runAgentTurn({ agent: ceo, channel: "web", history: [], userText: "page", byOwner: true } as never).catch((e) => sink.push({ error: String((e as Error).message) }));
      script = null;
      out[`${market}:ceo:page-tools`] = h(sink.map(strip));
      // The page writer and the art critic.
      sink.length = 0;
      saveSiteContent(ws, { ...getSiteContent(ws), brief: { story: "story", praise: "praise", different: "different", detail: "detail" } } as never);
      await generateSiteContent(ws, { images: false } as never).catch(() => null);
      out[`${market}:site-writer`] = h(sink.map(strip));
      sink.length = 0;
      await generateApp(ws, "an orders board", "a studio").catch(() => null);
      out[`${market}:app-builder`] = h(sink.map(strip));
      sink.length = 0;
      const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#c33" } }).png().toBuffer();
      await blindCritique(ws, { subject: "s", mediaId: "m1", picture: { mime: "image/png", data: png }, brief: "b", rationale: "r", tech: [] } as never).catch(() => null);
      out[`${market}:critic`] = h(sink.map(strip));
    }
  } finally {
    vi.useRealTimers();
  }
  return out;
}

const changed = (a: Record<string, string>, b: Record<string, string>) => Object.keys(a).filter((k) => a[k] !== b[k]).sort();

describe("the two embeddings, together and apart, switches off and on", () => {
  let off: Record<string, string>;
  beforeAll(async () => {
    off = await collect({});
    if (process.env.MATRIX_BASELINE_WRITE) fs.writeFileSync(process.env.MATRIX_BASELINE_WRITE, JSON.stringify(off, null, 1));
  }, 300_000);

  it("the collection is real: every agent and channel in both markets, plus the page tools, the page writer and the critic", () => {
    const keys = Object.keys(off);
    expect(keys.length).toBeGreaterThan(60);
    for (const m of ["he", "it"]) for (const k of ["ceo:web", "designer:web", "frontdesk:widget", "ceo:page-tools", "site-writer", "app-builder", "critic"]) expect(keys, `${m}:${k}`).toContain(`${m}:${k}`);
    expect(new Set(Object.values(off)).size).toBeGreaterThan(keys.length / 2);
  });

  it("both switches unset (the default): every request is byte-identical to claude/studio-staging-55", () => {
    if (process.env.MATRIX_BASELINE_WRITE) return;
    expect(off).toEqual(JSON.parse(fs.readFileSync(FIXTURE, "utf8")));
  });

  it("every value that is not on, for each switch and both together: still identical to studio-staging-55", async () => {
    if (process.env.MATRIX_BASELINE_WRITE) return;
    const base = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as Record<string, string>;
    // "apply" turns the toolkit on but is NOT the photography switch's on value ("on"): for SHOTS_KNOWLEDGE it is off.
    for (const env of [{ SHOTS_KNOWLEDGE: "off" }, { SHOTS_KNOWLEDGE: "apply" }, { DESIGN_TOOLKIT: "off" }, { DESIGN_TOOLKIT: "shadow" }, { SHOTS_KNOWLEDGE: "0", DESIGN_TOOLKIT: "0" }])
      expect(changed(await collect(env), base), JSON.stringify(env)).toEqual([]);
  }, 900_000);

  it("on: each switch changes only its own roles and paths (never a customer channel); both on = the union, and what only one touches is as with that one alone", async () => {
    if (process.env.MATRIX_BASELINE_WRITE) return;
    const shots = await collect({ SHOTS_KNOWLEDGE: "on" });
    const kit = await collect({ DESIGN_TOOLKIT: "apply" });
    const both = await collect({ SHOTS_KNOWLEDGE: "on", DESIGN_TOOLKIT: "apply" });
    const S = changed(shots, off);
    const D = changed(kit, off);
    const B = changed(both, off);
    const roles = (ks: string[]) => [...new Set(ks.map((k) => k.split(":").slice(1).join(":")))].sort();
    // The photography library's roles (photography/agent.ts AGENT_ROLES), on the owner's chat and their routines.
    expect(roles(S)).toEqual(["ads:routine", "ads:web", "ceo:page-tools", "ceo:web", "cmo:routine", "cmo:web", "creative:routine", "creative:web", "designer:routine", "designer:web", "quality:routine", "quality:web", "social:routine", "social:web"]);
    // The toolkit's roles and paths (as offIdentity.test.ts measures them against production), routines included.
    expect(roles(D)).toEqual(["ads:routine", "ads:web", "app-builder", "ceo:page-tools", "ceo:web", "cmo:routine", "cmo:web", "copywriter:routine", "copywriter:web", "critic", "designer:routine", "designer:web", "quality:routine", "quality:web", "site-writer", "social:routine", "social:web"]);
    for (const k of [...S, ...D]) expect(k, k).not.toMatch(/:(whatsapp|widget)$/);
    for (const m of ["he", "it"]) for (const r of roles(S)) expect(S).toContain(`${m}:${r}`);
    for (const m of ["he", "it"]) for (const r of roles(D)) expect(D).toContain(`${m}:${r}`);
    expect(B).toEqual([...new Set([...S, ...D])].sort());
    for (const k of S.filter((x) => !D.includes(x))) expect(both[k], k).toBe(shots[k]);
    for (const k of D.filter((x) => !S.includes(x))) expect(both[k], k).toBe(kit[k]);
    for (const k of S.filter((x) => D.includes(x))) expect(new Set([both[k], shots[k], kit[k]]).size, k).toBe(3);
  }, 900_000);
});
