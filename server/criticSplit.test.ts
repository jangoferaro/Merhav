/**
 * 7D.5 part 8: a fix that asks for a contact the business does not have is removed; one it has is kept.
 */
import { describe, expect, it } from "vitest";
const { contactGuard } = await import("./modules/design/blindCritic");

const j = (fixes: string[], one: string) => ({
  dimensions: [{ dimension: "commercial_clarity" as const, score: 3, evidence: "no call to action at the bottom", fix: fixes[0] ?? "" }],
  intentGap: "none",
  topFixes: fixes,
  verdict: "fix_first" as const,
  ad: { idea: "x", reaction: "x", desirable: "x", professional: "x", brandFit: "x", tooSimilar: "no", publishable: false, oneChange: one },
});

describe("contact guard", () => {
  it("removes a fix that would add a phone number the business does not have (Instagram post)", () => {
    const r = contactGuard(j(["Add a phone number under the price", "Warm the light on the pot"], "add the phone number"), ["Instagram DM / comments on the post (the publishing channel)"]);
    expect(r.judgement.topFixes).toEqual(["Warm the light on the pot"]);
    expect(r.judgement.dimensions[0].fix).toBe("");
    expect(r.judgement.ad!.oneChange).toMatch(/removed: it asked for a contact the business does not have/);
    expect(r.removed).toHaveLength(3); // the top fix, the dimension's fix and the one change
  });
  it("keeps it when the business really has that contact, and in Hebrew and Italian too", () => {
    expect(contactGuard(j(["Add the phone number under the price"], "x"), ["phone 050-0000000"]).judgement.topFixes).toHaveLength(1);
    expect(contactGuard(j(["הוסיפי מספר טלפון בתחתית"], "x"), ["Instagram DM"]).judgement.topFixes).toHaveLength(0);
    expect(contactGuard(j(["Aggiungi il numero di telefono"], "x"), ["Instagram DM"]).judgement.topFixes).toHaveLength(0);
    expect(contactGuard(j(["Make the headline larger"], "x"), []).judgement.topFixes).toHaveLength(1);
  });
});
