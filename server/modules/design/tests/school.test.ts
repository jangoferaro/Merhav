/** 7D.2: the design school: all 32 domains, every part present and valid, and retrieval that finds the right one. */
import { describe, expect, it } from "vitest";
import { domains, missingDomains, recallSchool, DOMAIN_KEYS } from "../school";

describe("design school", () => {
  it("has all 32 domains, each with principles, examples, exercises, failures and assessment", () => {
    expect(missingDomains()).toEqual([]);
    const ds = domains();
    expect(ds).toHaveLength(32);
    expect(ds.map((d) => d.key)).toEqual([...DOMAIN_KEYS]);
    for (const d of ds) {
      expect(d.principles.length).toBeGreaterThanOrEqual(4);
      expect(d.failures.length).toBeGreaterThanOrEqual(3);
      expect(d.assessment.some((a) => a.machine) || d.assessment.length >= 3).toBe(true);
    }
  });

  it("examples carry no links and no invented certainty level", () => {
    for (const d of domains()) for (const e of d.examples) {
      expect(JSON.stringify(e)).not.toMatch(/https?:\/\//);
      expect(["high", "medium"]).toContain(e.certainty);
    }
  });

  it("retrieval finds the domain the work needs (Hebrew type, contrast, critique), in Hebrew too", () => {
    expect(recallSchool("hebrew typography niqqud final letters").some((h) => h.domain === "hebrew_typography")).toBe(true);
    expect(recallSchool("contrast legibility accessibility").some((h) => h.domain === "accessibility_readability")).toBe(true);
    expect(recallSchool("critique evidence describe before judging").some((h) => h.domain === "critique")).toBe(true);
    expect(recallSchool("טיפוגרפיה עברית").some((h) => h.domain === "hebrew_typography")).toBe(true);
  });

  it("an Italian or Hebrew brief reaches the school and the English reference analyses (7D.3)", async () => {
    const { recallRefs } = await import("../library");
    for (const q of ["tipografia gerarchia manifesto", "colore contrasto leggibilità", "griglia impaginazione", "profumo lusso fotografia prodotto", "טיפוגרפיה היררכיה פוסטר", "הצבעים והניגודיות"]) {
      expect(recallSchool(q, 6, "it").length, q).toBeGreaterThanOrEqual(2);
      expect(recallRefs(q, 3).length, q).toBeGreaterThan(0);
    }
    expect(recallSchool("contrasto leggibilità", 6, "it").some((h) => h.domain === "accessibility_readability")).toBe(true);
  });
});
