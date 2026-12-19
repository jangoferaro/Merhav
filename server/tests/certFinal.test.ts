import { describe, expect, it } from "vitest";
import { requirementProblems } from "../../scripts/tamar/cert/guards";
import { shownToOwner } from "../../scripts/tamar/cert/blind";

const c = (mustAppear: string[], background: string[] = []) =>
  ({ dir: "", brief: "פוסט: עוגת שקדים ₪180, איסוף עד 13:00", followup: null, photo: null, business: { market: "he", name: "X", phone: "050-0000000" }, meta: { id: "c1", mustAppear, background } }) as never;

describe("final acceptance harness", () => {
  it("a must-appear fact the designer was never given refuses the case", () => {
    expect(requirementProblems([c(["₪180", "13:00", "050-0000000"])])).toEqual([]);
    expect(requirementProblems([c(["14:00"])])[0]).toMatch(/must-appear fact "14:00" is not in/);
    expect(requirementProblems([c(["₪180"], ["₪180"])])[0]).toMatch(/both a must-appear fact and background/);
  });
  it("the blind page shows what the owner saw: the reply, else the product's error, never the harness's own cap", () => {
    expect(shownToOwner({ reply: "done", error: "" })).toBe("done");
    expect(shownToOwner({ reply: "", error: "הפעולה נעצרה לפני שהתחילה" })).toBe("הפעולה נעצרה לפני שהתחילה");
    expect(shownToOwner({ reply: "", error: "budget: cap" })).toBe("");
  });
});
