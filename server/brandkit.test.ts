import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { contrast, initialsOf, kitSet, logoHtml, marketFonts, paletteFromColors, parseBrandKit, voiceFiles, voiceSet, VOICE_IDS } from "../shared/brandkit";
import { brandFontCss, brandFontFile, getBrandKit, hasBrandKit, publicBrand, saveBrandKit } from "./modules/brandkit";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('b','העסק של טל','he',0)").run();

describe("brand kit", () => {
  it("builds a usable palette from a logo's colours", () => {
    const p = paletteFromColors(["#FFFFFF", "#1E5A8C", "#F2B705", "#111111"]);
    expect(p.primary).toBe("#1E5A8C");
    expect(p.secondary).toBe("#F2B705");
    expect(contrast(p.ink, p.paper)).toBeGreaterThan(10);
    // A black-and-white logo still gets a palette.
    expect(paletteFromColors(["#000000"]).primary).toMatch(/^#[0-9A-F]{6}$/);
  });

  it("makes monograms: one Hebrew letter, two Latin", () => {
    expect(initialsOf("סטודיו גב")).toBe("ס");
    expect(initialsOf("Studio Luce")).toBe("SL");
  });

  it("sets the name in every layout and escapes it", () => {
    const k = parseBrandKit(JSON.stringify({ name: "<b>גב</b>", palette: { primary: "#2F4A3A", secondary: "#7A9A7E", accent: "#D9A441", ink: "#1D201C", paper: "#F7F3EC" } }));
    for (const layout of ["wordmark", "dot", "monogram", "stacked", "line", "badge"] as const) {
      const html = logoHtml(k, "he", { layout });
      expect(html).toContain("&lt;b&gt;גב&lt;/b&gt;");
      expect(html).not.toContain("<b>");
    }
  });

  it("the dot ends the name, also a name in Latin letters on a Hebrew page", () => {
    const k = (name: string) => logoHtml(parseBrandKit(JSON.stringify({ name })), "he", { layout: "dot" });
    expect(k("Studio Luce")).toMatch(/<bdi><span[^>]*>Studio Luce<\/span><span[^>]*>\.<\/span><\/bdi>/);
    expect(k("סטודיו גב")).not.toContain("<bdi>");
  });

  it("starts from the business name, and is saved per workspace", () => {
    expect(getBrandKit("b").name).toBe("טל");
    expect(hasBrandKit("b")).toBe(false);
    saveBrandKit("b", { name: "סטודיו גב", palette: { primary: "#2F4A3A", secondary: "#7A9A7E", accent: "#D9A441", ink: "#1D201C", paper: "#F7F3EC" } });
    expect(hasBrandKit("b")).toBe(true);
    expect(publicBrand("b", "x")?.logoHtml).toContain("סטודיו גב");
  });

  it("serves only the font files of its voices", () => {
    for (const v of VOICE_IDS) for (const m of ["he", "it"] as const) for (const f of voiceFiles(v, m)) expect(brandFontFile(f.pkg.replace("@fontsource/", ""), f.file)).not.toBeNull();
    expect(brandFontFile("heebo", "../../package.json")).toBeNull();
    expect(brandFontFile("express", "index.js")).toBeNull();
    expect(brandFontCss(voiceSet("classic", "he"))).toContain("Frank Ruhl Libre");
  });

  it("offers every Hebrew Google font, and serves only real files of them", () => {
    const he = marketFonts("he");
    expect(he.length).toBeGreaterThanOrEqual(55);
    for (const id of ["heebo", "rubik-maps", "gveret-levin", "noto-rashi-hebrew", "playpen-sans-hebrew", "karantina"] as const) expect(he).toContain(id);
    expect(he).not.toContain("fraunces");
    expect(brandFontFile("rubik-maps", "rubik-maps-hebrew-400-normal.woff2")).not.toBeNull();
    expect(brandFontFile("rubik-maps", "rubik-maps-hebrew-900-normal.woff2")).toBeNull();
    expect(brandFontFile("heebo", "rubik-hebrew-400-normal.woff2")).toBeNull();
    // Our own open-licence fonts (Open Siddur pack): Hebrew only, one whole file per weight.
    expect(he).toContain("carmelit");
    expect(marketFonts("it")).not.toContain("carmelit");
    expect(brandFontFile("carmelit", "carmelit-700.woff2")).not.toBeNull();
    expect(brandFontFile("carmelit", "carmelit-900.woff2")).toBeNull();
    expect(brandFontFile("carmelit", "heebo-400.woff2")).toBeNull();
    const css = brandFontCss({ display: "carmelit", weight: 700, body: "heebo" });
    expect(css).toContain("/brand-fonts/carmelit/carmelit-700.woff2");
    expect(css.split("\n").find((l) => l.includes("carmelit"))).not.toContain("unicode-range");
    expect(he.length).toBeGreaterThanOrEqual(95);
  });

  it("puts the owner's own font on the name, over the voice", () => {
    saveBrandKit("b", { voice: "classic", font: "gveret-levin", bodyFont: "heebo" });
    const k = getBrandKit("b");
    const set = kitSet(k, "he");
    expect(set).toMatchObject({ display: "gveret-levin", weight: 400, body: "heebo" });
    expect(logoHtml(k, "he")).toContain("Gveret Levin");
    // A voice preview shows the voice itself.
    expect(logoHtml(k, "he", { voice: "modern" })).toContain("'Rubik'");
    expect(publicBrand("b", "x")?.fontCss).toBe("/brand-fonts/set/gveret-levin/400/heebo.css");
    // A font that does not write the market's language is ignored.
    expect(kitSet({ voice: "classic", font: "fraunces" }, "he").display).toBe("frank-ruhl-libre");
    // Junk is dropped, not saved.
    expect(saveBrandKit("b", { font: "comic-sans" as never }).font).toBe("");
  });
});
