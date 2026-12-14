/**
 * F27: knowledge search and web search. The audit found no swallowed failure: a search error reaches
 * the agent, and an empty result says so. One gap: a query with no searchable words (one letter,
 * punctuation) was never searched yet answered "No matching documents.", which reads as "we checked".
 * This test keeps both: errors are not swallowed, and an unsearched query is said to be unsearched.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("./errands.setup");
const { buildTools } = await import("../modules/tools");

type Tool = { name: string; run: (x: object) => Promise<string> };
const search = (ws: string, query: string) => (buildTools(ws, ["knowledge"], "x", undefined, true) as unknown as Tool[]).find((t) => t.name === "search_knowledge")!.run({ query });

beforeEach(() => freshDb());

describe("F27 knowledge search", () => {
  it("a query with nothing to search for is said plainly, not 'no matching documents' (he)", async () => {
    expect(await search("he1", "?")).toMatch(/nothing searchable/i);
  });
  it("an empty result is explicit (it)", async () => {
    expect(await search("it1", "orari di apertura")).toBe("No matching documents.");
  });
  it("a search error is not swallowed", async () => {
    db().exec("DROP TABLE chunks_fts");
    await expect(search("he1", "מחירים")).rejects.toThrow();
  });
});
