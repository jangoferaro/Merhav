import { describe, expect, it } from "vitest";
import { lintCopy, styleFor, contentRules } from "../shared/style";

describe("house style", () => {
  const he = styleFor("he");
  it("flags clichés, too many emojis, slash gender forms and !!", () => {
    expect(lintCopy("שיעור ניסיון ב-30 ₪. מחכים לכם.", he, { maxEmoji: 2 })).toEqual([]);
    const p = lintCopy("בעולם של היום, הכל במקום אחד!! ספר/י לנו 🎉🎉🎉", he, { maxEmoji: 2 });
    expect(p.join(" ")).toContain("בעולם של היום");
    expect(p.join(" ")).toContain("at most 2 emoji");
    expect(p.join(" ")).toContain("slash");
    expect(p.join(" ")).toContain("exclamation");
  });
  it("flags Italian slash gender forms too", () => {
    expect(lintCopy("Benvenuto/a nel nostro studio", styleFor("it"), { maxEmoji: 2 }).join(" ")).toContain("caro/a");
    expect(lintCopy("Benvenuti nel nostro studio, 24/7", styleFor("it"), { maxEmoji: 2 })).toEqual([]);
  });
  it("puts the banned list into the content rules, and every market has customer and owner rules", () => {
    expect(contentRules(he)).toContain("\"לא סוד ש\"");
    for (const l of ["he", "it"] as const) {
      expect(styleFor(l).customer.length).toBeGreaterThan(50);
      expect(styleFor(l).owner.length).toBeGreaterThan(30);
    }
  });
});
