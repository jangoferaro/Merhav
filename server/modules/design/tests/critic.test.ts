/** 7D.2: the blind critic looks first without the rationale, and a score without visible evidence is dropped. Scripted model. */
import { describe, expect, it, vi } from "vitest";
const seen: { prompt: string; images: number }[] = [];
vi.mock("../../../llm", async (orig) => {
  const real = (await orig()) as object;
  return {
    ...real,
    generateStructured: vi.fn(async (o: { prompt: string; images?: unknown[]; feature: string }) => {
      seen.push({ prompt: o.prompt, images: o.images?.length ?? 0 });
      if (o.feature === "design_critic_blind")
        return { subject: "a cup", readingOrder: ["headline", "cup"], textRead: ["בוקר טוב"], composition: "centered", color: "dark", typography: "bold", mood: "calm", firstImpression: "quiet dark poster", problemsSeen: [] };
      return {
        dimensions: [
          { dimension: "composition", score: 4, evidence: "headline top right balances the cup bottom left", fix: "" },
          { dimension: "originality", score: 5, evidence: "nice", fix: "" },
        ],
        intentGap: "reads as night, brief says morning",
        topFixes: ["warm the background"],
        verdict: "fix_first",
      };
    }),
  };
});
const { db, openDb, setDb } = await import("../../../db");
const { blindCritique, rounds } = await import("../blindCritic");

describe("blind critic", () => {
  it("step 1 sees only the picture; step 2 reads the rationale; thin evidence is not a score; the round is stored", async () => {
    setDb(openDb(":memory:"));
    const c = await blindCritique("w", { subject: "s", mediaId: "m1", picture: { mime: "image/png", data: Buffer.from([1, 2, 3]) }, brief: "morning post", rationale: "SECRET-RATIONALE", tech: [] });
    expect(c.status).toBe("critiqued");
    expect(seen[0].images).toBe(1);
    expect(seen[0].prompt).not.toContain("SECRET-RATIONALE");
    expect(seen[0].prompt).not.toContain("morning post");
    expect(seen[1].prompt).toContain("SECRET-RATIONALE");
    if (c.status !== "critiqued") return;
    expect(c.dropped).toEqual(["originality"]);
    expect(c.judgement.dimensions.find((d) => d.dimension === "originality")!.score).toBeNull();
    expect(rounds("w", "s")).toHaveLength(1);
    expect(db().prepare("SELECT count(*) AS n FROM design_critiques").get()).toEqual({ n: 1 });
  });
});
