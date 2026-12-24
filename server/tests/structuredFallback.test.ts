import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, it, expect, vi } from "vitest";
import { z } from "zod";
import { db, openDb, setDb } from "../db";
import { generateStructured, parsePlainJson, schemaTooComplex } from "../llm";
import { ArtJudgement } from "../modules/design/blindCritic";

describe("structured answer when the API will not compile the schema", () => {
  it("recognises the compile refusal and nothing else", () => {
    expect(schemaTooComplex({ status: 400, message: "400 The compiled grammar is too large, which would cause performance issues. Simplify your tool schemas" })).toBe(true);
    expect(schemaTooComplex({ status: 400, message: "Schema is too complex for compilation." })).toBe(true);
    expect(schemaTooComplex({ status: 400, message: "max_tokens: too large" })).toBe(false);
    expect(schemaTooComplex({ status: 500, message: "grammar is too large" })).toBe(false);
  });
  it("reads one JSON object and checks it against the same zod schema", () => {
    const S = z.object({ a: z.number().int().min(1).max(5), b: z.string().optional() });
    expect(parsePlainJson(S, '```json\n{"a":3}\n```')).toEqual({ ok: true, value: { a: 3 } });
    expect(parsePlainJson(S, '{"a":9}').ok).toBe(false);
    expect(parsePlainJson(S, "no json").ok).toBe(false);
    // What is only too much is cut to the limit (a text at the end of a word); what is missing or wrong is not made up.
    const L = z.object({ title: z.string().max(12), ideas: z.array(z.object({ name: z.string().max(5) })).max(2), week: z.array(z.string()).min(2) });
    const said = { title: "קרמיקה עם נועה בפרדס חנה", ideas: [{ name: "אחתשתיים" }, { name: "ב" }, { name: "ג" }], week: ["א", "ב"] };
    expect(parsePlainJson(L, JSON.stringify(said))).toEqual({ ok: true, value: { title: "קרמיקה עם", ideas: [{ name: "אחתשת" }, { name: "ב" }], week: ["א", "ב"] } });
    expect(parsePlainJson(L, JSON.stringify({ ...said, title: "קרמיקה יפה מאוד" }))).toMatchObject({ value: { title: "קרמיקה יפה" } });
    expect(parsePlainJson(L, JSON.stringify({ ...said, week: ["א"] }))).toMatchObject({ ok: false, why: expect.stringContaining("week") });
  });
  it("the art judgement schema can be written out for the plain request", () => {
    const t = JSON.stringify(z.toJSONSchema(ArtJudgement, { io: "input", unrepresentable: "any" }));
    expect(t).toContain("dimensions");
    const answer = { dimensions: [{ dimension: "originality", score: 4, evidence: "e", fix: "f" }], intentGap: "", topFixes: [], verdict: "fix_first", forOwner: "x" };
    expect(parsePlainJson(ArtJudgement.omit({ comparison: true }), JSON.stringify(answer)).ok).toBe(true);
  });
});

/** The whole way, with a stand-in for the API on this computer. */
describe("a structured answer that breaks a limit", () => {
  let api: Server, reply = "";
  beforeAll(async () => {
    setDb(openDb(":memory:"));
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','Cafe','he','pro',0)").run();
    api = http.createServer((req, res) => {
      req.resume();
      req.on("end", () => {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "end_turn", stop_sequence: null, content: [{ type: "text", text: reply }], usage: { input_tokens: 1000, output_tokens: 200 } }));
      });
    }).listen(0, "127.0.0.1");
    await new Promise((r) => api.once("listening", r));
    vi.stubEnv("ANTHROPIC_API_KEY", "x");
    vi.stubEnv("ANTHROPIC_BASE_URL", `http://127.0.0.1:${(api.address() as AddressInfo).port}`);
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    api.close();
  });
  const schema = z.object({ title: z.string().max(12), week: z.array(z.string()).length(2) });
  const ask = () => generateStructured({ workspaceId: "w", feature: "launch", system: "s", prompt: "p", schema });
  const spent = () => (db().prepare("SELECT count(*) n, coalesce(sum(cost_usd), 0) usd FROM usage WHERE workspace_id = 'w'").get() as { n: number; usd: number });

  it("is cut to the limit, not thrown away", async () => {
    reply = JSON.stringify({ title: "קרמיקה עם נועה בפרדס חנה", week: ["א", "ב"] });
    expect(await ask()).toEqual({ title: "קרמיקה עם", week: ["א", "ב"] });
  });
  it("and one that can't be mended says so plainly, with its cost written down", async () => {
    const before = spent();
    reply = JSON.stringify({ title: "קפה", week: ["א"] });
    await expect(ask()).rejects.toMatchObject({ key: "err.aiInvalid", status: 502 });
    expect(spent().n).toBe(before.n + 1);
    expect(spent().usd).toBeGreaterThan(before.usd);
    reply = '{"title": "קפה", "we';
    await expect(ask()).rejects.toMatchObject({ key: "err.aiInvalid", status: 502 });
  });
});
