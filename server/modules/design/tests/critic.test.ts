/** 7D.2: the blind critic looks first without the rationale, and a score without visible evidence is dropped. Scripted model. */
import { describe, expect, it, vi } from "vitest";
const seen: { prompt: string; system: string; images: number; storedBefore?: unknown }[] = [];
vi.mock("../../../llm", async (orig) => {
  const real = (await orig()) as object;
  return {
    ...real,
    generateStructured: vi.fn(async (o: { prompt: string; system: string; images?: unknown[]; feature: string }) => {
      const { db: d } = await import("../../../db");
      // What is stored at the moment the critic is asked (step 2 must find the blind answer already saved).
      const storedBefore = d().prepare("SELECT blind, judgement FROM design_critiques").all();
      seen.push({ prompt: o.prompt, system: o.system, images: o.images?.length ?? 0, storedBefore });
      if (o.feature === "design_critic_blind")
        return { businessGuess: "a café", offerSeen: "coffee", audienceGuess: "locals", messageRead: "good morning", attention: "the headline", actionAsked: "none", feeling: "calm", unclear: ["no price"], subject: "a cup", readingOrder: ["headline", "cup"], textRead: ["בוקר טוב"], composition: "centered", color: "dark", typography: "bold", mood: "calm", firstImpression: "quiet dark poster", problemsSeen: [] };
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
    // 7D.3: the blind step asks the eight stranger questions and is saved before the brief is shown.
    for (const k of ["businessGuess", "offerSeen", "audienceGuess", "messageRead", "attention", "actionAsked", "feeling", "unclear"]) expect(seen[0].system).toContain(`(${k})`);
    expect(seen[0].system).not.toContain("morning post");
    expect(seen[0].storedBefore).toEqual([]);
    expect(seen[1].storedBefore).toEqual([{ blind: expect.stringContaining('"businessGuess":"a café"'), judgement: null }]);
    if (c.status !== "critiqued") return;
    expect(c.dropped).toEqual(["originality"]);
    expect(c.judgement.dimensions.find((d) => d.dimension === "originality")!.score).toBeNull();
    expect(rounds("w", "s")).toHaveLength(1);
    expect(db().prepare("SELECT count(*) AS n FROM design_critiques").get()).toEqual({ n: 1 });
  });
});
