import { describe, it, expect } from "vitest";
import { z } from "zod";
import { parsePlainJson, schemaTooComplex } from "../llm";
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
  });
  it("the art judgement schema can be written out for the plain request", () => {
    const t = JSON.stringify(z.toJSONSchema(ArtJudgement, { io: "input", unrepresentable: "any" }));
    expect(t).toContain("dimensions");
    const answer = { dimensions: [{ dimension: "originality", score: 4, evidence: "e", fix: "f" }], intentGap: "", topFixes: [], verdict: "fix_first", forOwner: "x" };
    expect(parsePlainJson(ArtJudgement.omit({ comparison: true }), JSON.stringify(answer)).ok).toBe(true);
  });
});
