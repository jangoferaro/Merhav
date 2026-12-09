import { describe, expect, it, vi } from "vitest";

const pal = (primary: string, ink = "#1D201C", paper = "#F7F3EC") => ({ primary, secondary: "#7A9A7E", accent: "#D9A441", ink, paper });

vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async () => ({
    names: ["סטודיו גב"],
    taglines: ["פילאטיס בשכונה"],
    concepts: [
      { title: "קלאסי וחם", why: "אות קלאסית משדרת ותק ואמון.", font: "frank-ruhl-libre", bodyFont: "assistant", layout: "line", palette: pal("#2F4A3A"), tagline: "פילאטיס בשכונה" },
      { title: "לא קיים", why: "x", font: "no-such-font", bodyFont: "assistant", layout: "dot", palette: pal("#2F4A3A"), tagline: "" },
      { title: "נקי ומודרני", why: "קווים נקיים, רגוע.", font: "heebo", bodyFont: "amatic-sc", layout: "dot", palette: pal("#FFE066", "#EEEEEE", "#222222"), tagline: "" },
      { title: "כפול", why: "אותו פונט שוב.", font: "heebo", bodyFont: "assistant", layout: "badge", palette: pal("#2F4A3A"), tagline: "" },
    ],
  })),
}));

const { openDb, setDb, db } = await import("./db");
const { getBrandKit, suggestBrand } = await import("./modules/brandkit");
const { contrast, luminance } = await import("../shared/brandkit");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('d','סטודיו גב','he',0)").run();

describe("the system designs, the owner picks", () => {
  it("returns distinct, readable concepts and applies the best one", async () => {
    const k = await suggestBrand("d", { apply: true });
    const cs = k.ideas.concepts;
    expect(cs.map((c) => c.font)).toEqual(["frank-ruhl-libre", "heebo"]);
    const modern = cs[1];
    expect(modern.bodyFont).toBe("assistant"); // a display font is not for text
    expect(contrast(modern.palette.primary, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(modern.palette.ink, modern.palette.paper)).toBeGreaterThanOrEqual(10);
    expect(luminance(modern.palette.paper)).toBeGreaterThanOrEqual(0.8);
    const saved = getBrandKit("d");
    expect(saved.font).toBe("frank-ruhl-libre");
    expect(saved.layout).toBe("line");
    expect(saved.palette?.primary).toBe("#2F4A3A");
    expect(saved.tagline).toBe("פילאטיס בשכונה");
  });

  it("only refreshes the suggestions once the owner has a design", async () => {
    db().prepare("UPDATE workspaces SET brand_kit = json_set(brand_kit, '$.font', 'heebo') WHERE id = 'd'").run();
    const k = await suggestBrand("d");
    expect(k.font).toBe("heebo");
    expect(k.ideas.concepts.length).toBe(2);
  });
});
