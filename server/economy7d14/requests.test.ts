// Agents upgrade: these baselines are the requests before the craft layer; AGENT_CRAFT=off must keep them byte for byte.
process.env.AGENT_CRAFT = "off";
/**
 * 7D.14 T3: what each agent turn sends, measured on the real assembled request (fake model, no network, no money).
 *  - CACHE_SPLIT off: the request is exactly as before (system one string); checked byte for byte against the
 *    hashes in docs/agents-audit/7d14/T3/requests-before.json, captured from the code before this change.
 *  - CACHE_SPLIT=1: system = [stable part with a cache breakpoint, tail]; nothing volatile (the date, a customer's
 *    details, the owner's open items) before the breakpoint; the stable prefix is byte-identical for two customers
 *    and across days; the tail and the stable part together hold the same sentences as before.
 * MEASURE_OUT=<file> writes the measured sizes (characters) per agent and channel.
 */
import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("../db");
const { installFakeModel, partsOf, sha } = await import("./capture");
const { asBeforeLucaLabel } = await import("../tests/lucaLabel");
// 7D.17 N3: the date sentence is now the local one (shared/time nowLine); it is normalised exactly as the old
// "Today is <UTC date>." was, so everything else is still checked byte for byte against the 7D.14 capture.
const { NOW_LINE_RE } = await import("../../shared/time");

let sink: Record<string, unknown>[] = [];
beforeAll(async () => {
  setDb(openDb(":memory:"));
  sink = await installFakeModel();
});

async function business(market: "he" | "it", id: string) {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(id, "Studio Demo", market, "business");
  const { installTeam } = await import("../modules/team");
  installTeam(id);
  const { listAgents } = await import("../modules/agents");
  return listAgents(id);
}

/** One turn per agent and channel: customer channels for the front desk, the owner on the web for the CEO, a routine for everyone else. */
async function captureAll(prefix: string) {
  const { runAgentTurn } = await import("../modules/agents");
  const out: { key: string; req: Record<string, unknown> }[] = [];
  for (const market of ["he", "it"] as const) {
    const agents = await business(market, `${prefix}_${market}`);
    for (const a of agents) {
      const chans = a.widget_enabled ? ["whatsapp", "widget"] : !a.parent_id ? ["web"] : ["web", "routine"];
      for (const ch of chans) {
        sink.length = 0;
        await runAgentTurn({ agent: a, channel: ch, history: [], userText: "שלום / buongiorno", byOwner: ch === "web" && !a.parent_id, conversationId: ch === "whatsapp" || ch === "widget" ? "conv1" : undefined, customerContact: ch === "whatsapp" ? "+972500000001" : undefined });
        out.push({ key: `${market}:${a.catalog_key}:${ch}`, req: sink[0] });
      }
    }
  }
  return out;
}

const BEFORE = path.resolve(import.meta.dirname, "../tests/fixtures/release/requests-before-7d14.json");

describe("CACHE_SPLIT off: every agent request is byte-identical to the code before 7D.14", () => {
  it("system, tools and messages hash the same for every agent and channel in both markets", async () => {
    delete process.env.CACHE_SPLIT;
    const now = await captureAll("off");
    // Round 2 (owner decision): Luca's new label reaches new Italian installs; mapped back (tests/lucaLabel.ts), nothing else changed.
    const hashes = Object.fromEntries(now.map(({ key, req }) => [key, sha(JSON.parse(asBeforeLucaLabel(JSON.stringify({ ...req, system: String(req.system).replace(NOW_LINE_RE, "Today is DATE.") }))))]));
    if (process.env.WRITE_BEFORE === "1") fs.writeFileSync(BEFORE, JSON.stringify(hashes, null, 1));
    const before = JSON.parse(fs.readFileSync(BEFORE, "utf8")) as Record<string, string>;
    expect(Object.keys(hashes).length).toBeGreaterThan(50);
    expect(hashes).toEqual(before);
    for (const { req } of now) expect(typeof req.system).toBe("string");
    // The whole team, twice: on a busy computer that takes longer than the usual five seconds.
  }, 60_000);
});

describe("CACHE_SPLIT=1: a stable cached prefix, the changing part after it", () => {
  it("system is [stable + breakpoint, tail]; the date and the customer's details are only in the tail; the same sentences as before", async () => {
    process.env.CACHE_SPLIT = "1";
    try {
      const on = await captureAll("on");
      delete process.env.CACHE_SPLIT;
      const off = await captureAll("off2");
      const offBy = new Map(off.map(({ key, req }) => [key, req]));
      const sizes: Record<string, unknown> = {};
      for (const { key, req } of on) {
        const old = offBy.get(key)!;
        // The designer's requests (frozen studio, its own staged loop) are never split: the same as before.
        if (key.includes(":designer:")) {
          expect(sha(req)).toBe(sha(old));
          continue;
        }
        const sys = req.system as { type: string; text: string; cache_control?: { type: string } }[];
        expect(Array.isArray(sys)).toBe(true);
        expect(sys[0].cache_control).toEqual({ type: "ephemeral" });
        expect(sys.slice(1).every((b) => !b.cache_control)).toBe(true);
        expect(sys[0].text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
        expect(sys[1].text.startsWith("Today is ")).toBe(true);
        expect(sys[1].text.match(NOW_LINE_RE)?.index).toBe(0);
        expect(req.cache_control).toEqual({ type: "ephemeral" });
        // Same sentences, re-ordered only: every paragraph of the old prompt is in the new one, nothing added but the date line.
        const paras = (t: string) => t.replace(new RegExp(` ${NOW_LINE_RE.source}`), "").split("\n\n").filter(Boolean).sort();
        const newParas = paras(sys.map((b) => b.text).join("\n\n")).filter((x) => !/^Today is /.test(x));
        expect(newParas).toEqual(paras(String(old.system)));
        expect(JSON.stringify(req.tools)).toBe(JSON.stringify(old.tools));
        sizes[key] = { off: partsOf(old), on: partsOf(req) };
      }
      if (process.env.MEASURE_OUT) fs.writeFileSync(process.env.MEASURE_OUT, JSON.stringify(sizes, null, 1));
    } finally {
      delete process.env.CACHE_SPLIT;
    }
  });

  it("two customers of the same business share the stable prefix byte for byte; a known customer's details stay in the tail", async () => {
    process.env.CACHE_SPLIT = "1";
    try {
      const agents = await business("he", "two");
      const fd = agents.find((a) => a.widget_enabled)!;
      const { runAgentTurn } = await import("../modules/agents");
      // A known customer: their details are in the prompt (customerContext).
      db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, created_at) VALUES ('k1','two','cut','Dana Demo','+972500000009',?,?,0)").run(Date.now() + 864e5, Date.now() + 864e5 + 36e5);
      const reqs: Record<string, unknown>[] = [];
      for (const [conv, who] of [["c1", "+972500000001"], ["c2", "+972500000009"]]) {
        sink.length = 0;
        await runAgentTurn({ agent: fd, channel: "whatsapp", history: [], userText: "hi", conversationId: conv, customerContact: who });
        reqs.push(sink[0]);
      }
      const [a, b] = reqs.map((r) => r.system as { text: string }[]);
      expect(a[0].text).toBe(b[0].text);
      expect(JSON.stringify(reqs[0].tools)).toBe(JSON.stringify(reqs[1].tools));
      expect(a[0].text).not.toContain("Dana Demo");
      expect(b[1].text).toContain("Dana Demo");
      expect(a[1].text).not.toContain("Dana Demo");
    } finally {
      delete process.env.CACHE_SPLIT;
    }
  });
});
