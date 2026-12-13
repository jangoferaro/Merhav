import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";

// Rendered into a placeholder file; the objects come from a stubbed image model.
vi.mock("./modules/studio/render", () => ({
  renderPng: vi.fn(),
  renderAnimation: vi.fn(async (_html: string, _w: number, _h: number, _s: number, out: string) => fs.writeFileSync(out, "mp4")),
}));
vi.mock("./modules/studio/music", () => ({ trackFor: vi.fn(async () => null), addMusic: vi.fn() }));
vi.mock("./modules/studio/imagegen", () => ({ imageGenReady: () => true, generateImage: vi.fn(async () => Buffer.from("png")) }));
vi.mock("./writing", () => ({
  writeContent: vi.fn(async () => ({
    idea: "what hair feels like after",
    scenes: [
      { word: "רך", object: "a lock of hair", material: "silky hair strands" },
      { word: "<מבריק>", object: "a glass comb", material: "glossy shine" },
      { word: "קליל", object: "a feather", material: "white feathers" },
    ],
    close: { line: "ככה יוצאים מאצלנו.", cta: "קובעים תור" },
    caption: "שלוש מילים.\n#שיער",
    music: "punchy funk, 110 bpm",
  })),
}));

const { openDb, setDb, db } = await import("./db");
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו נועה','he','business',0)").run();
const { wordFilmHtml, makeWordFilm, wordColor, grounds } = await import("./modules/studio/wordFilm");
const { DEFAULT_PALETTE, contrast } = await import("../shared/brandkit");

describe("Word film", () => {
  it("one scene per word, cut on time, escaped, then the brand", () => {
    const { html, seconds, events } = wordFilmHtml("w", [{ word: "רך", img: "data:image/png;base64,AA", cutOut: true }, { word: "<x>" }, { word: "קליל" }], { line: "ככה.", cta: "קובעים" });
    expect(html.match(/<section class="sc"/g)).toHaveLength(3);
    expect(html).toContain("&lt;x&gt;");
    expect(events.filter((e) => e.kind === "cut")).toHaveLength(2);
    expect(events.at(-1)?.kind).toBe("hit");
    expect(seconds).toBeGreaterThan(6);
    expect(seconds).toBeLessThan(12);
  });

  it("takes turns: letters made of the material, the object over the word, the word over the material", () => {
    const img = "data:image/png;base64,AA";
    const { html } = wordFilmHtml("w", [{ word: "א", img, mode: "made" }, { word: "ב", img, cutOut: true, mode: "over" }, { word: "ג", img, mode: "on" }], { line: "ד", cta: "ה" });
    expect(html).toMatch(/#s0 \.wi\{background:url\(data:image\/png;base64,AA\)[^}]*background-clip:text/);
    expect(html).toContain('<section class="sc" id="s1"><div class="wo wlo" style="z-index:1">');
    expect(html).toMatch(/id="s2"><div class="bgi"/);
  });

  it("every word reads on its ground", () => {
    for (const g of grounds(DEFAULT_PALETTE)) expect(contrast(wordColor(g, DEFAULT_PALETTE), g)).toBeGreaterThanOrEqual(3);
  });

  it("is kept in the content studio as a video with its caption and idea", async () => {
    const r = await makeWordFilm("w", "אחרי פן");
    const m = db().prepare("SELECT kind, caption, title, meta FROM media WHERE id = ?").get(r.id) as { kind: string; caption: string; title: string; meta: string };
    expect(m.kind).toBe("video");
    expect(m.title).toContain("רך");
    expect(JSON.parse(m.meta)).toMatchObject({ format: "word-film", idea: "what hair feels like after" });
  });
});
