import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SITES, inventory } from "./modules/economy/callSites";
import { ROUTES, route, routeOf } from "./modules/economy/routing";
import { ENV } from "./env";

const ROOT = path.resolve(import.meta.dirname, "..");
function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [p] : [];
  });
}
const SRC = files(path.join(ROOT, "server")).map((f) => ({ file: path.relative(ROOT, f), text: fs.readFileSync(f, "utf8") }));

/** Files that name a paid host without making a paid model call (with the reason). */
const NOT_A_CALL_SITE: Record<string, string> = {
  "server/modules/studio/budget.ts": "the experiment spending guard's host list",
  "server/routes/core.ts": "ElevenLabs account status and voice lists (free endpoints); TTS itself is tts.ts",
  "server/routes/voice.ts": "a link to the ElevenLabs agent page",
  "server/modules/meeting.ts": "names the TTS engine for the meeting replica",
  "server/modules/studio/director/sound.ts": "lab copy of the sfx call (route sfx)",
  "server/modules/atelier/talk.ts": "the conversation the page's designer and the film's director share; who asks names the route (site:build, film:make)",
};

describe("7D.13 every model call site has a named route", () => {
  const known = new Set(SITES.flatMap((s) => [s.route, ...(s.features ?? [])]));

  it("every feature literal in the code resolves to a route and is in the inventory", () => {
    const missing: string[] = [];
    for (const { file, text } of SRC) {
      if (file.endsWith("economy/routing.ts") || file.endsWith("economy/callSites.ts")) continue;
      // (a type union such as plans.ts `feature: "whatsapp" | "email"` is not a call)
      for (const m of text.matchAll(/feature: "([^"]+)"(?!\s*\|)/g)) {
        const f = m[1];
        if (!ROUTES[routeOf(f)]) missing.push(`${file}: ${f} (no route)`);
        if (!known.has(f) && !known.has(routeOf(f))) missing.push(`${file}: ${f} (not in callSites)`);
      }
      for (const m of text.matchAll(/(?:call|ask)\(\s*"(film-[a-z-]+)"/g)) if (!ROUTES[m[1]] || !known.has(m[1])) missing.push(`${file}: ${m[1]}`);
    }
    expect(missing).toEqual([]);
  });

  it("every file that calls a model or a paid AI service is in the inventory", () => {
    const listed = new Set(SITES.map((s) => s.file));
    const missing = SRC.filter(({ file, text }) =>
      /api\.openai\.com|api\.elevenlabs\.io|tavusapi\.com|llm\(\)\.(beta\.)?messages\.(create|parse|stream)|\b(generateStructured|runToolLoop|writeContent)\(\{/.test(text)
    )
      .map((f) => f.file)
      .filter((f) => !listed.has(f) && !NOT_A_CALL_SITE[f] && f !== "server/llm.ts" && f !== "server/writing.ts");
    // Call sites that reach the model through writeContent are listed by their own feature (blog, carousel, ...).
    const viaWriting = SRC.filter(({ text }) => /writeContent\(\{/.test(text)).map((f) => f.file);
    expect(missing.filter((f) => !viaWriting.includes(f))).toEqual([]);
  });

  it("every inventory row names a route that exists, and its class follows its risk", () => {
    for (const s of SITES) {
      expect(ROUTES[s.route], s.route).toBeDefined();
      // customer-facing words, money, actions, legal and judgement are advanced unless proven
      if (s.risk.some((r) => r !== "public")) expect(s.class, s.route).toBe("advanced");
    }
    const inv = inventory();
    expect(inv.sites).toBe(SITES.length);
    expect(inv.cheap + inv.advanced).toBe(SITES.length);
  });
});

describe("7D.13 naming the routes changed no model", () => {
  let saved: string | undefined;
  beforeEach(() => {
    saved = process.env.ROUTES_PROVEN;
    delete process.env.ROUTES_PROVEN;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.ROUTES_PROVEN;
    else process.env.ROUTES_PROVEN = saved;
  });

  it("every route that picks a model picks the main model at effort high until proven", () => {
    for (const [name, d] of Object.entries(ROUTES)) {
      const r = route(name);
      expect(r.model, name).toBe(ENV.model);
      expect(r.effort, name).toBe("high");
      if (d.model) expect(r.active, name).toBe(false);
    }
    for (const f of ["agent:a1", "blog:edit", "gbp:reply:edit", "no-such-feature"]) {
      expect(route(f).model).toBe(ENV.model);
      expect(route(f).effort).toBe("high");
    }
  });

  it("a proven route switches only itself", () => {
    process.env.ROUTES_PROVEN = "niqqud";
    expect(route("niqqud").model).toBe("claude-haiku-5-5");
    expect(route("brief").model).toBe(ENV.model);
    expect(route("agent:x").model).toBe(ENV.model);
  });

  it("aliases: agent turns by channel, editor passes", () => {
    expect(routeOf("agent:a", "whatsapp")).toBe("agent-customer");
    expect(routeOf("agent:a", "phone")).toBe("agent-phone");
    expect(routeOf("agent:a", "routine")).toBe("agent-routine");
    expect(routeOf("agent:a", "web")).toBe("agent-team");
    expect(routeOf("agent:a")).toBe("agent-team");
    expect(routeOf("blog:edit")).toBe("copy-edit");
    expect(routeOf("launch:facts")).toBe("copy-facts");
    expect(routeOf("blog")).toBe("blog");
  });
});
