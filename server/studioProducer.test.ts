import { describe, expect, it } from "vitest";
import { DEMO_KIT, JOBS, frame, type SceneId } from "./modules/studio/motionKit";
import { fitText, SLOTS } from "./modules/studio/typeset";
import { offerFromOwnText, SceneCopySchema } from "./modules/studio/producer";
import { CATALOG } from "./modules/studio/sceneChoice";

const SCENES = Object.keys(JOBS) as SceneId[];
const KIT = { ...DEMO_KIT, name: "נגר הגליל" };
const COPY = { title: "עץ שנשאר בבית", service: "רהיטי עץ בהזמנה", cta: "דברו איתנו" };
// Every fixed word of every scene's demo brand: none may appear in a business's film.
const DEMO_WORDS = [...new Set(SCENES.flatMap((id) => [JOBS[id].brand, JOBS[id].title, JOBS[id].service, JOBS[id].cta]).filter(Boolean)), "FOLIO", "MELT", "TUTTI"];

/** Widths at 100 px of a few made-up words, so fitting is tested without a browser. */
const W = new Map<string, number>([
  ["קצר", 150], ["מילה", 200], ["ארוכה", 260], ["מאוד", 210], ["של", 110], ["העסק", 230],
]);

describe("typesetting (pure fitting)", () => {
  const slot = SLOTS.box.headline;
  it("a short headline is one line at the largest size the slot allows", () => {
    const t = fitText("קצר", W, 30, slot)!;
    expect(t.lines).toEqual(["קצר"]);
    expect(t.size).toBe(slot.maxSize);
  });
  it("a longer headline breaks into lines and never leaves a line on a short joining word", () => {
    const t = fitText("מילה ארוכה מאוד של העסק", W, 30, slot)!;
    expect(t.lines.length).toBeGreaterThan(1);
    expect(t.lines.length).toBeLessThanOrEqual(slot.maxLines);
    for (const l of t.lines.slice(0, -1)) expect(l.split(" ").at(-1)).not.toBe("של");
    expect(t.size).toBeGreaterThanOrEqual(slot.minSize);
    expect(t.size).toBeLessThanOrEqual(slot.maxSize);
  });
  it("text that cannot fit is refused, not squeezed below the smallest size", () => {
    const words = Array.from({ length: 30 }, () => "ארוכה").join(" ");
    expect(fitText(words, W, 30, slot)).toBeNull();
  });
});

describe("a business's film holds only its own words", () => {
  for (const id of SCENES) {
    it(`${id}: no demo brand or demo copy in any frame`, () => {
      for (const f of [0, 60, 120, 179]) {
        const svg = frame(id, f, { ...COPY, kit: KIT, letter: "נ" });
        for (const w of DEMO_WORDS) expect(svg, `${id} frame ${f} holds "${w}"`).not.toContain(w);
      }
      const last = frame(id, 179, { ...COPY, kit: KIT, letter: "נ" });
      for (const w of Object.values(COPY).flatMap((x) => x.split(" "))) expect(last).toContain(w);
    });
    it(`${id}: missing copy is an error, never filled with sample words`, () => {
      expect(() => frame(id, 179, { kit: KIT, title: COPY.title })).toThrow(/its own headline/);
    });
  }
});

describe("the service check from the owner's own words", () => {
  it("names a scene's service only when exactly one scene matches", () => {
    expect(offerFromOwnText("מוכרים קופסאות קרטון מתקפלות במיתוג אישי עם הלוגו שלכם")).toBe(CATALOG.box.service);
    expect(offerFromOwnText("בית קפה שכונתי עם מאפים טריים ולאטה טוב")).toBeNull();
    expect(offerFromOwnText("מרפאה וטרינרית לחיות מחמד")).toBeNull();
    expect(offerFromOwnText("")).toBeNull();
  });
  it("the copywriter's answer has exactly the slots a scene sets", () => {
    expect(SceneCopySchema.safeParse({ headline: "א", service: "ב", cta: "ג", why: "ד" }).success).toBe(true);
    expect(SceneCopySchema.safeParse({ headline: "א", service: "ב" }).success).toBe(false);
  });
});
