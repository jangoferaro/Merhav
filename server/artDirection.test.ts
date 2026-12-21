import { describe, expect, it } from "vitest";
import { AD_CHECKS, AXES_LIST, LAYOUT_916, layoutFaults, sameCopy } from "./modules/studio/artDirection";

const box = (role: string, text: string, x0: number, x1: number, y0: number, y1: number) => ({ role, text, x0, x1, y0, y1 });
const good = [box("headline", "הגלגל חוזר לקו.", 400, 828, 200, 300), box("action", "", 0, 900, 450, 1210), box("end", "הביאו את האופניים לבדיקה", 200, 828, 1300, 1370)];

describe("Art direction checks", () => {
  it("holds sixteen single-variable experiments, each with two levels and a question", () => {
    expect(AXES_LIST).toHaveLength(16);
    for (const a of AXES_LIST) {
      expect(a.levels).toHaveLength(2);
      expect(a.levels[0]).not.toBe(a.levels[1]);
      expect(a.question).toMatch(/\?$/);
    }
    expect(AD_CHECKS.join(" ")).toMatch(/180 px/);
  });

  it("passes a frame whose type sits in its zones inside the margins", () => {
    expect(layoutFaults(good, LAYOUT_916)).toEqual([]);
  });

  it("catches a closing line that wrapped out of its zone, text past the margin, and text over the action", () => {
    expect(layoutFaults([good[0], good[1], box("end", "x", 330, 828, 1252, 1428)])[0]).toMatch(/closing line out of its zone/);
    expect(layoutFaults([box("headline", "x", 40, 828, 200, 300)])[0]).toMatch(/headline out of its zone or margins/);
    expect(layoutFaults([box("headline", "x", 100, 828, 200, 300), box("action", "", 0, 900, 280, 1000)]).join(" ")).toMatch(/overlaps the action|action out of its band/);
  });

  it("requires the same copy in both versions of a pair", () => {
    expect(sameCopy(good, good.map((b) => ({ ...b, x0: b.x0 + 5 })))).toBe(true);
    expect(sameCopy(good, [good[0], good[1], { ...good[2], text: "הביאו אופניים" }])).toBe(false);
  });
});
