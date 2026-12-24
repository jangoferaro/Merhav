import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ asked: [] as { system: string; prompt: string }[], answer: {} as object }));
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: { system: string; prompt: string }) => {
    s.asked.push(o);
    return s.answer;
  }),
}));

const { openDb, setDb, db } = await import("./db");
const { COLOUR_SETS, FACES, SINCE, TEXT_FACES, offerFor, paletteOfSet } = await import("./modules/brandStart");
const { getBrandKit, hasBrandKit, saveBrandKit, suggestBrand, brandFontFile } = await import("./modules/brandkit");
const { FONTS, contrast, fontCat, kitSet, luminance, marketFonts, parseBrandKit, setFiles } = await import("../shared/brandkit");
const { LATIN_FACES } = await import("../shared/extraFonts");
const { SITE_BANDS } = await import("../shared/site");
const { Band } = await import("../client/src/site/Band");

const add = (id: string, o: { locale?: "he" | "it"; at?: number; about?: string; name?: string } = {}) =>
  db().prepare("INSERT INTO workspaces (id, name, locale, business_description, created_at) VALUES (?,?,?,?,?)").run(id, o.name ?? "סטודיו גב", o.locale ?? "he", o.about ?? "פילאטיס בשכונה", o.at ?? SINCE);
const design = (colours: string, face: string, x: object = {}) => ({ title: "כיוון", why: "כי כן.", colours, face, text: "assistant", layout: "wordmark", tagline: "שורה", ...x });

beforeEach(() => {
  setDb(openDb(":memory:"));
  s.asked.length = 0;
});

describe("the colour sets", () => {
  it("every one of them can be read, and its two colours stand apart", () => {
    for (const id of COLOUR_SETS) {
      const p = paletteOfSet(id);
      expect(contrast(p.primary, "#FFFFFF"), `${id}: white on primary`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.ink, p.paper), `${id}: ink on paper`).toBeGreaterThanOrEqual(10);
      expect(contrast(p.ink, p.accent), `${id}: ink on accent`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.accent, p.primary), `${id}: accent beside primary`).toBeGreaterThanOrEqual(1.8);
      expect(luminance(p.paper), `${id}: paper`).toBeGreaterThanOrEqual(0.8);
      expect(contrast(p.primary, p.paper), `${id}: primary on paper`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("no two lead with the same colour, and none of them is on cream", () => {
    expect(new Set(COLOUR_SETS.map((id) => paletteOfSet(id).primary)).size).toBe(COLOUR_SETS.length);
    const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    for (const id of COLOUR_SETS) {
      const [r, g, b] = rgb(paletteOfSet(id).paper);
      // Cream is a weak yellow; a paper in the full yellow of butter or lemon is a colour.
      expect(r >= g && r > b + 5 && g > b + 3 && (g - b) / (r - b) > 0.35 && r - b < 50, `${id}: ${paletteOfSet(id).paper} is cream`).toBe(false);
    }
  });
  it("each is a world and not a pair: the paper is a colour, and the spark is not the main one again in another shade", () => {
    const of = (h: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), hi = Math.max(r, g, b), d = hi - Math.min(r, g, b);
      return { spread: d, hue: d === 0 ? 0 : 60 * (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) };
    };
    for (const id of COLOUR_SETS) {
      const p = paletteOfSet(id), main = of(p.primary), spark = of(p.secondary), turn = Math.abs(main.hue - spark.hue);
      expect(of(p.paper).spread, `${id}: ${p.paper} is a shade of white`).toBeGreaterThanOrEqual(25);
      if (main.spread > 20) expect(Math.min(turn, 360 - turn), `${id}: ${p.secondary} beside ${p.primary}`).toBeGreaterThanOrEqual(25);
      expect(spark.spread, `${id}: ${p.secondary} is dull`).toBeGreaterThanOrEqual(60);
    }
  });
  it("none is near-black with one glaring colour, vermilion or acid green", () => {
    const hsl = (h: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
      const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2;
      const hue = d === 0 ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return { hue: hue * 60, sat: d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)), l };
    };
    for (const id of COLOUR_SETS) {
      const { primary, accent } = paletteOfSet(id), a = hsl(accent);
      const glaring = a.sat > 0.8 && a.l < 0.72 && (a.hue < 25 || a.hue > 345 || (a.hue > 62 && a.hue < 160));
      const p = [1, 3, 5].map((i) => parseInt(primary.slice(i, i + 2), 16));
      const nearBlack = luminance(primary) < 0.045 && Math.max(...p) - Math.min(...p) < 48; // a night blue is a blue
      expect(nearBlack && glaring, `${id}: ${primary} with ${accent}`).toBe(false);
    }
  });
});

describe("the faces", () => {
  it("each is a font we have, in the market it is offered in, at a weight whose file is there", () => {
    for (const m of ["he", "it"] as const) {
      for (const [id, [weight]] of Object.entries(FACES[m])) {
        const f = FONTS[id as keyof typeof FONTS];
        expect(marketFonts(m), `${m}: ${id}`).toContain(id);
        expect(f.weights, `${id} ${weight}`).toContain(weight);
      }
      for (const id of TEXT_FACES[m]) {
        expect(marketFonts(m)).toContain(id);
        expect(["sans", "serif"]).toContain(fontCat(id));
      }
    }
    for (const [id, f] of Object.entries(LATIN_FACES)) for (const w of f.weights) expect(fs.existsSync(path.join("server/fonts/extra", id, `${id}-${w}.woff2`)), `${id}-${w}`).toBe(true);
    // As a page asks for them: the name's face in its weight with each of the faces for text.
    for (const m of ["he", "it"] as const)
      for (const [i, [id, [weight]]] of Object.entries(FACES[m]).entries()) {
        const set = kitSet({ voice: "classic", font: id as never, weight, bodyFont: TEXT_FACES[m][i % TEXT_FACES[m].length] }, m);
        expect(set, id).toMatchObject({ display: id, weight });
        for (const f of setFiles(set)) expect(brandFontFile(f.pkg.replace("@fontsource/", ""), f.file)?.subarray(0, 4).toString(), f.file).toBe("wOF2");
      }
  });
});

describe("a business's own short list", () => {
  it("is the same every time it is asked for, and another business gets another one", () => {
    add("a");
    add("b");
    expect(offerFor("a", "he")).toEqual(offerFor("a", "he"));
    expect(offerFor("a", "he").sets).toHaveLength(9);
    expect(offerFor("a", "he").faces).toHaveLength(13);
    expect(offerFor("a", "he")).not.toEqual(offerFor("b", "he"));
  });
  it("leaves out what the newest businesses wear, and does not mind what the older ones do", () => {
    add("a");
    const first = offerFor("a", "it");
    add("n", { at: SINCE + 1 });
    saveBrandKit("n", { palette: paletteOfSet(first.sets[0]), font: first.faces[0] });
    add("old", { at: SINCE - 1 });
    saveBrandKit("old", { palette: paletteOfSet(first.sets[1]), font: first.faces[1] });
    const then = offerFor("a", "it");
    expect(then.sets).not.toContain(first.sets[0]);
    expect(then.faces).not.toContain(first.faces[0]);
    expect(then.sets).toContain(first.sets[1]);
    expect(then.faces).toContain(first.faces[1]);
  });
  it("a colour the owner calls theirs is on it, whoever else wears it", () => {
    for (const [about, id] of [["הצבעים שלנו כחול ולבן", "royal-lemon"], ["il nostro colore è il verde", "forest-apricot"], ["סגולה, כמו הלוגו", "plum-apricot"]] as const)
      for (const ws of ["a", "b", "c", "d"]) expect(offerFor(ws, "he", { about }).sets).toContain(id);
    expect(offerFor("a", "he", { about: "ירקות טריים" }).sets).toHaveLength(9); // vegetables are not a colour
  });
});

describe("a new business's designs", () => {
  it("come from its own list, each in its own colours and letters, and the first is put on", async () => {
    add("a");
    const o = offerFor("a", "he");
    s.answer = { names: ["סטודיו גב"], taglines: ["א"], concepts: [design(o.sets[3], o.faces[2]), design(o.sets[3], o.faces[2], { text: "karantina" }), design("beige-brown", "comic-sans")] };
    const k = await suggestBrand("a", { apply: true });
    const cs = k.ideas.concepts;
    expect(cs).toHaveLength(3);
    expect(cs[0]).toMatchObject({ font: o.faces[2], palette: paletteOfSet(o.sets[3]), weight: FACES.he[o.faces[2]]![0] });
    expect(new Set(cs.map((c) => c.palette.primary)).size).toBe(3);
    expect(new Set(cs.map((c) => c.font)).size).toBe(3);
    expect(cs[1].bodyFont).toBe("assistant"); // a poster face is not for text
    const saved = getBrandKit("a");
    expect(saved).toMatchObject({ font: o.faces[2], weight: FACES.he[o.faces[2]]![0], palette: paletteOfSet(o.sets[3]) });
    expect(kitSet(saved, "he")).toMatchObject({ display: o.faces[2], weight: saved.weight });
    // What it was offered, and nothing else.
    for (const id of COLOUR_SETS) expect(s.asked[0].system.includes(`- ${id}:`), id).toBe(o.sets.includes(id));
  });
  it("asked for more: what it was already shown is not on the list again", async () => {
    add("a");
    const o = offerFor("a", "he");
    s.answer = { names: [], taglines: [], concepts: [0, 1, 2].map((i) => design(o.sets[i], o.faces[i])) };
    const k = await suggestBrand("a", { apply: true });
    await suggestBrand("a");
    for (const i of [0, 1, 2]) {
      expect(s.asked[1].system).not.toContain(`- ${o.sets[i]}:`);
      expect(s.asked[1].system).not.toContain(`- ${o.faces[i]} (`);
    }
    expect(getBrandKit("a").font).toBe(k.font); // only the ideas are new
  });
});

describe("a business from before", () => {
  it("is asked about as it always was: free colours, the fonts it knew, no weight in its kit", async () => {
    add("o", { locale: "it", at: SINCE - 1, name: "Bar Sport", about: "bar" });
    s.answer = { names: ["Bar Sport"], taglines: ["bar"], concepts: [{ title: "Uno", why: "Perché sì.", font: "fraunces", bodyFont: "dm-sans", layout: "wordmark", palette: { primary: "#2F4A3A", secondary: "#7A9A7E", accent: "#D9A441", ink: "#1D201C", paper: "#F7F3EC" }, tagline: "" }] };
    await suggestBrand("o", { apply: true });
    expect(s.asked[0].system).toContain("Font catalog");
    for (const [id, f] of Object.entries(LATIN_FACES)) expect(s.asked[0].system).not.toContain(`${id} (${f.name}`);
    expect(hasBrandKit("o")).toBe(true);
    expect((db().prepare("SELECT brand_kit FROM workspaces WHERE id = 'o'").get() as { brand_kit: string }).brand_kit).not.toContain("weight");
  });
  it("a kit without a weight is set exactly as before; with one, in that weight", () => {
    const k = parseBrandKit(JSON.stringify({ voice: "classic", font: "rubik", palette: paletteOfSet("tomato") }));
    expect(k).not.toHaveProperty("weight");
    expect(kitSet(k, "he").weight).toBe(500);
    expect(kitSet({ ...k, weight: 800 }, "he").weight).toBe(800);
  });
});

describe("the drawn bands", () => {
  const p = paletteOfSet("black-lemon");
  it("each one is drawn, in the business's colours alone, under a name of its own on the page", () => {
    const own = (above: string, field: string, spot: string) => {
      for (const kind of SITE_BANDS) {
        const html = renderToStaticMarkup(createElement("div", null, createElement(Band, { kind, above, colours: { field, spot, ink: p.ink, paper: p.paper, below: p.paper } }), createElement(Band, { kind, above, colours: { field, spot, ink: p.ink, paper: p.paper, below: p.paper } })));
        if (kind === "none") expect(html).toBe("<div></div>");
        else {
          expect(html, kind).not.toMatch(/NaN|undefined|null/);
          const ids = [...html.matchAll(/<pattern id="([^"]+)"/g)].map((x) => x[1]);
          expect(new Set(ids).size, kind).toBe(2);
          for (const id of ids) expect(html, kind).toContain(`url(#${id})`);
          expect(html, kind).toContain('aria-hidden="true"');
        }
      }
    };
    own(p.primary, p.primary, p.accent);
    own(p.accent, p.accent, p.primary);
    own(p.paper, p.ink, p.accent);
  });
  it("what is drawn on the darkest colour is seen there, whichever colour leads the page", () => {
    // The bright field with the near-black as its second colour: the road's lines take the bright one.
    const html = renderToStaticMarkup(createElement(Band, { kind: "road", above: p.accent, colours: { field: p.accent, spot: p.primary, ink: p.ink, paper: p.paper, below: p.paper } }));
    expect(html).toContain(`height="14" fill="${p.accent}"`);
  });
});
