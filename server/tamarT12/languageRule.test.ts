/**
 * T12, Giada review I-10: the shared language rule carried the Hebrew grammar clause (with Hebrew words) into every
 * Italian agent's prompt. Version 2 of the rule (coreTexts.ts) keeps only the market's own clause, for Italy only.
 * This is the documented diff of the request baselines: every agent and channel of both markets (the same matrix as
 * server/economy7d14/requests.test.ts), version 1 (every business from before; the stored baselines) against the
 * state of a new business (initCoreTexts) or one the release moved.
 *  - Italian: every request changes, in `system` only, by exactly the removal of the Hebrew clause (305 characters);
 *    tools and messages are byte-identical.
 *  - Hebrew: every request is byte-identical (a new Hebrew business stays on version 1).
 * T12_EVIDENCE=1 writes docs/agents-audit/tamar/T12/language-rule-diff.json.
 */
import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("../db");
const { installFakeModel, sha } = await import("../economy7d14/capture");
const { NOW_LINE_RE } = await import("../../shared/time");
const { GRAMMAR_CLAUSES, answerLanguageRule } = await import("../../shared/locale");
const { initCoreTexts } = await import("../upgrades/coreTexts");

let sink: Record<string, unknown>[] = [];
beforeAll(async () => {
  setDb(openDb(":memory:"));
  sink = await installFakeModel();
});

async function captureAll(market: "he" | "it", id: string, fresh: boolean) {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(id, "Studio Demo", market, "business");
  if (fresh) initCoreTexts(id, market);
  const { installTeam } = await import("../modules/team");
  installTeam(id);
  const { listAgents, runAgentTurn } = await import("../modules/agents");
  const out: Record<string, Record<string, unknown>> = {};
  for (const a of listAgents(id)) {
    const chans = a.widget_enabled ? ["whatsapp", "widget"] : !a.parent_id ? ["web"] : ["web", "routine"];
    for (const ch of chans) {
      sink.length = 0;
      await runAgentTurn({ agent: a, channel: ch, history: [], userText: "שלום / buongiorno", byOwner: ch === "web" && !a.parent_id, conversationId: ch === "whatsapp" || ch === "widget" ? "conv1" : undefined, customerContact: ch === "whatsapp" ? "+972500000001" : undefined });
      const req = sink[0];
      out[`${market}:${a.catalog_key}:${ch}`] = { ...req, system: String(req.system).replace(NOW_LINE_RE, "Today is DATE.") };
    }
  }
  return out;
}

describe("I-10: the language rule is market-aware (version 2, Italy only)", () => {
  it("the rule text: version 1 is byte-identical to before; Italian v2 has no Hebrew; Hebrew has no v2", () => {
    const v1 =
      "Answer in the language the person writes in. If that is unclear, answer in Italian." +
      " When writing Hebrew: refer to yourself in one grammatical gender for the whole conversation (masculine, unless your name is clearly feminine), and address the customer in the plural form (ספרו, תכתבו, תגיעו), never with slashes like ספר/י, unless they told you their gender." +
      " When writing Italian: agree adjectives about yourself with your name's gender, mirror the customer's tu or Lei for the whole conversation, and never use slash forms like caro/a.";
    expect(answerLanguageRule("it")).toBe(v1);
    expect(answerLanguageRule("he")).toBe(v1.replace("answer in Italian.", "answer in Hebrew."));
    expect(answerLanguageRule("it", "market")).toBe(v1.replace(GRAMMAR_CLAUSES.he, ""));
    expect(answerLanguageRule("it", "market")).not.toMatch(/[\u0590-\u05FF]/);
  });

  it("every Italian request changes only by the Hebrew clause; every Hebrew request is byte-identical", async () => {
    const diff: Record<string, unknown> = {};
    for (const market of ["he", "it"] as const) {
      const old = await captureAll(market, `old_${market}`, false);
      const nw = await captureAll(market, `new_${market}`, true);
      expect(Object.keys(nw)).toEqual(Object.keys(old));
      for (const k of Object.keys(old)) {
        const a = old[k];
        const b = nw[k];
        expect(JSON.stringify(b.tools), k).toBe(JSON.stringify(a.tools));
        expect(JSON.stringify(b.messages), k).toBe(JSON.stringify(a.messages));
        if (market === "he") {
          expect(sha(b), k).toBe(sha(a));
          continue;
        }
        expect(b.system, k).toBe(String(a.system).replace(GRAMMAR_CLAUSES.he, ""));
        expect(String(a.system).split(GRAMMAR_CLAUSES.he).length, k).toBe(2);
        expect(String(b.system), k).not.toContain("When writing Hebrew");
        diff[k] = { part: "system", before: String(a.system).length, after: String(b.system).length, removed: GRAMMAR_CLAUSES.he.trim(), sha: [sha(a), sha(b)] };
      }
      if (market === "he") diff[`${market}:*`] = { keys: Object.keys(old).length, changed: 0 };
    }
    const itKeys = Object.keys(diff).filter((k) => k.startsWith("it:"));
    expect(itKeys.length).toBeGreaterThan(50);
    if (process.env.T12_EVIDENCE === "1") {
      const out = path.resolve(import.meta.dirname, "../../docs/agents-audit/tamar/T12/language-rule-diff.json");
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, JSON.stringify({ clauseChars: GRAMMAR_CLAUSES.he.length, italianKeysChanged: itKeys.length, hebrewKeysChanged: 0, keys: diff }, null, 1));
    }
  }, 300_000);
});
