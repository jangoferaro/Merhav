import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";

// Rendered into a placeholder file; the objects come from a stubbed image model.
vi.mock("./modules/studio/render", () => ({
  renderPng: vi.fn(),
  renderAnimation: vi.fn(async (_html: string, _w: number, _h: number, _s: number, out: string) => fs.writeFileSync(out, "mp4")),
  renderFrames: vi.fn(async (_h: string, _w: number, _hh: number, times: number[]) => times.map(() => Buffer.from("jpg"))),
}));
// The director: a weak first cut (one scene changed, a new ending), then a pass.
const review = vi.fn();
vi.mock("./llm", async (orig) => ({ ...(await orig<object>()), generateStructured: (...a: unknown[]) => review(...a) }));
vi.mock("./modules/studio/music", () => ({ trackFor: vi.fn(async () => null), addMusic: vi.fn() }));
vi.mock("./modules/studio/imagegen", () => ({ imageGenReady: () => true, generateImage: vi.fn(async () => Buffer.from("png")) }));
const brief = {
  customer: "בעלת מספרה", moment: "ערב", tension: "אין זמן", truth: "פתחת עסק בשביל המקצוע", promise: "את כל השאר עושים בשבילך",
  concepts: [{ idea: "מוחקים את המטלות", how: "קווים", onlyUs: "צוות" }, { idea: "b", how: "b", onlyUs: "b" }, { idea: "c", how: "c", onlyUs: "c" }],
  chosen: 0, why: "פשוט", avoid: ["דבש"],
};
vi.mock("./modules/studio/brief", () => ({ crackBrief: vi.fn(async () => brief), briefText: vi.fn(() => "THE IDEA: מוחקים את המטלות") }));
vi.mock("./writing", () => ({
  writeContent: vi.fn(async () => ({
    idea: "what hair feels like after",
    scenes: [
      { word: "לענות", move: "strike", object: "", material: "" },
      { word: "רך", move: "over", object: "a lock of hair", material: "silky hair strands" },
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
    // Hard cuts on the downbeat of each bar (120 BPM: 2 s), no whoosh on them; the end card holds 5 s.
    expect(html).toMatch(/#s1\{[^}]*on \.01s linear 2\.00s/);
    expect(html).toMatch(/#s2\{[^}]*on \.01s linear 4\.00s/);
    expect(html).not.toMatch(/#s1\{[^}]*(iris|wipe|rise)/);
    expect(events.filter((e) => e.kind === "cut")).toHaveLength(0);
    expect(events.slice(-2).map((e) => e.kind)).toEqual(["hit", "sig"]);
    expect(seconds).toBe(12); // three bars, then a bar for the line and the mark held
  });

  it("one movement through every cut: a word leaves the way the brand goes, and the next comes from behind it", async () => {
    const { motionOf } = await import("./modules/studio/wordFilm");
    const { html } = wordFilmHtml("w", [{ word: "א" }, { word: "ב", mode: "through" }, { word: "ג" }], { line: "ד", cta: "ה" });
    // It is gone exactly when the cut comes; a dive needs no leaving, and what it comes out at grows too.
    expect(html).toMatch(/#s0 \.wo,#s0 \.oo\{animation:creep [^}]*, leave 0\.3s [^}]* 1\.70s forwards\}/);
    expect(html).not.toMatch(/#s1 \.wo,/);
    expect(html).toMatch(/#s2 \.wi\{opacity:0;animation:push /);
    // The first frame is not an empty ground.
    expect(html).toMatch(/#s0\{[^}]*opacity:1;/);
    expect(html).toMatch(/#s0 \.wi\{opacity:0;animation:wIn [^}]* -0\.30s forwards\}/);
    // Sideways follows the reading: Hebrew passes to the right, Italian to the left.
    expect([motionOf("clean", "he").leave, motionOf("clean", "it").leave]).toEqual(["translateX(260px)", "translateX(-260px)"]);
    // Nothing floats or breathes to fill the time.
    expect(html).not.toMatch(/animation:(float|breathe|drift)/);
  });

  it("takes turns: letters made of the material, the object over the word, the word over the material", () => {
    const img = "data:image/png;base64,AA";
    const { html } = wordFilmHtml("w", [{ word: "א", img, mode: "made" }, { word: "ב", img, cutOut: true, mode: "over" }, { word: "ג", img, mode: "on" }], { line: "ד", cta: "ה" });
    expect(html).toMatch(/#s0 \.wi\{background:url\(data:image\/png;base64,AA\)[^}]*background-clip:text/);
    expect(html).toContain('<section class="sc" id="s1"><div class="wo wlo" style="z-index:1">');
    expect(html).toMatch(/id="s2"><div class="bgi"/);
  });

  it("strikes a word out with a bar in the accent, timed with a sound", () => {
    const { html, events } = wordFilmHtml("w", [{ word: "לענות", mode: "strike" }, { word: "לגבות", mode: "plain" }], { line: "x", cta: "y" });
    expect(html.match(/class="bar"/g)).toHaveLength(1);
    expect(html).toMatch(/#s0 \.bar\{transform:scaleX\(0\);animation:strike/);
    expect(events.some((e) => e.kind === "sent")).toBe(true);
  });

  it("type-only moves: a stack of outlined rows around one solid, and letters closing in", () => {
    const { html, events } = wordFilmHtml("w", [{ word: "עוד", mode: "stack" }, { word: "שקט", mode: "spaced" }], { line: "x", cta: "y" });
    expect(html.match(/class="row r\d ws"/g)).toHaveLength(5);
    expect(html.match(/filter:url\(#outline\)/g)).toHaveLength(4);
    expect(html).toMatch(/#s1 \.sp\{opacity:0;animation:spIn/);
    expect(events.some((e) => e.kind === "pop")).toBe(true);
  });

  it("through: the word is set in the next ground's colour and the next scene opens without a wipe", () => {
    const { html } = wordFilmHtml("w", [{ word: "הודעה", mode: "through" }, { word: "לענות", mode: "plain" }], { line: "x", cta: "y" });
    expect(html).toMatch(/#s0 \.wi\{[^}]*dive/);
    expect(html).toMatch(/class="fill"/);
    expect(html).not.toMatch(/#s1\{[^}]*(iris|wipe|rise)/);
  });

  it("stretch plays the beat; every brand arrives in its own way", async () => {
    const { motionOf } = await import("./modules/studio/wordFilm");
    const { html } = wordFilmHtml("w", [{ word: "בוקר", mode: "stretch" }], { line: "x", cta: "y" });
    expect(html).toMatch(/#s0 \.sb\{animation:beat 0\.50s [^}]* 0\.50s 3\}/);
    expect(new Set(["elegant", "clean", "strong", "playful"].map((v) => motionOf(v).name)).size).toBe(4);
  });

  it("stamp: the word hops, prints itself where it stood, and lands on the beat with a sound", () => {
    const { html, events } = wordFilmHtml("w", [{ word: "אור" }, { word: "שוב", mode: "stamp" }], { line: "x", cta: "y" });
    expect(html.match(/class="pn p\d w"/g)).toHaveLength(4);
    expect(html).toMatch(/#s1 \.hp\{animation:hop1 0\.5s linear 2\.000s both\}/);
    expect(events).toContainEqual({ t: 2.5, kind: "land" });
  });

  it("pattern: a grid of brand shapes turning in a wave, the word on a band", () => {
    const { html } = wordFilmHtml("w", [{ word: "סדר", mode: "pattern" }], { line: "x", cta: "y" });
    expect(html.match(/animation:cell /g)).toHaveLength(8 * 14); // square cells over a 9:16 frame
    expect(html).toMatch(/class="band"/);
  });

  it("orbit: fine circles drawn around a glowing point, marks travelling on them", () => {
    const { html, events } = wordFilmHtml("w", [{ word: "פוקוס", mode: "orbit" }], { line: "x", cta: "y" });
    expect(html.match(/<circle pathLength="1" style="animation:draw /g)).toHaveLength(9);
    expect(html.match(/class="run"/g)).toHaveLength(3);
    expect(events).toContainEqual({ t: 0.9, kind: "pop" });
  });

  it("converge: lines meet at a point and the word grows out of it; the mark then does too", () => {
    const { html, events } = wordFilmHtml("w", [{ word: "הודעות", mode: "converge" }, { word: "שקט" }], { line: "x", cta: "y" });
    // 13 lines in the scene and 13 more meeting at the mark.
    expect(html.match(/<path d="M/g)).toHaveLength(26);
    expect(html).toMatch(/#s0 \.wg\{opacity:0;animation:grow /);
    expect(html).toMatch(/<section id="end" class="lined">/);
    expect(html).toMatch(/#end \.mk\{opacity:0;animation:grow /);
    expect(events).toContainEqual({ t: 1, kind: "pop" });
    // Hebrew reads from the right: the lines come in from there.
    expect(html).toMatch(/<path d="M1100 /);
  });

  it("a film without lines keeps the plain close", () => {
    const { html } = wordFilmHtml("w", [{ word: "שקט" }], { line: "x", cta: "y" });
    expect(html).not.toMatch(/class="lined"/);
    expect(html).not.toMatch(/<path d="M/);
  });

  it("marquee: rows of the word run both ways under a passing brand shape", () => {
    const { html } = wordFilmHtml("w", [{ word: "חגיגה", mode: "marquee" }], { line: "x", cta: "y" });
    expect(html.match(/class="qr q\d"/g)).toHaveLength(9);
    expect(html).toMatch(/animation:runL /);
    expect(html).toMatch(/animation:runR /);
    expect(html).toMatch(/class="blob" style="background:[^;]+;mix-blend-mode:(multiply|screen)"/);
  });

  it("every word reads on its ground", () => {
    for (const g of grounds(DEFAULT_PALETTE)) expect(contrast(wordColor(g, DEFAULT_PALETTE), g)).toBeGreaterThanOrEqual(3);
  });

  it("is reviewed on its frames and reworked until it passes", async () => {
    review
      .mockResolvedValueOnce({ score: 5, verdict: "weak middle", scenes: [{ index: 1, keep: false, word: "מבריק", move: "plain", object: "", material: "", why: "x" }], close: { line: "חדש.", cta: "קובעים" } })
      .mockResolvedValueOnce({ score: 9, verdict: "good", scenes: [], close: { line: "חדש.", cta: "קובעים" } });
    const r = await makeWordFilm("w", "אחרי פן");
    expect(review).toHaveBeenCalledTimes(2);
    const call = review.mock.calls[0][0] as { images: unknown[]; feature: string; prompt: string };
    expect(call.feature).toBe("film-review");
    expect(call.prompt).toMatch(/meaning of every visual element/); // does it show the exact service; could it mislead
    expect(call.images).toHaveLength(8); // four scenes, the closing line and the mark, then two thumbnails in grey
    const m = db().prepare("SELECT title, meta FROM media WHERE id = ?").get(r.id) as { title: string; meta: string };
    expect(m.title).toContain("מבריק");
    expect(JSON.parse(m.meta).reviews.map((x: { score: number }) => x.score)).toEqual([5, 9]);
    expect(r.score).toBe(9);
  });

  it("is kept in the content studio as a video with its caption and idea", async () => {
    review.mockResolvedValue({ score: 9, verdict: "ok", scenes: [], close: { line: "ככה.", cta: "קובעים" } });
    const r = await makeWordFilm("w", "אחרי פן");
    const m = db().prepare("SELECT kind, caption, title, meta FROM media WHERE id = ?").get(r.id) as { kind: string; caption: string; title: string; meta: string };
    expect(m.kind).toBe("video");
    expect(m.title).toContain("רך");
    expect(JSON.parse(m.meta)).toMatchObject({ format: "word-film", idea: "what hair feels like after", brief: { promise: "את כל השאר עושים בשבילך" } });
    expect(r.idea).toBe("מוחקים את המטלות");
  });
});
