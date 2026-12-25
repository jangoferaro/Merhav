/**
 * The stage itself, in a real browser: a small film with everything a director may use is drawn, measured, shot and
 * mixed. What two directors stumbled on in their first films is kept here: a cut that turned to mush, words that waited
 * outside the frame, writing nobody measured, a sound nobody hears.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { judge } from "./modules/reel/check";
import { onStage, shoot, watch, type Reel, type Shot } from "./modules/reel/screen";
import { against, effects, lay, loudness, mix } from "./modules/reel/sound";
import { hasBrowser } from "./tests/atelierPage";
import { tune } from "./tests/fixtures/tune";

const flat = (w: number, h: number, background: string) => sharp({ create: { width: w, height: h, channels: 3, background } });
const SPOT = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="360" height="640"><circle cx="180" cy="400" r="110" fill="#fff"/></svg>');
const pictures = async (): Promise<Shot[]> => {
  const red = await flat(360, 640, "#c01818").composite([{ input: Buffer.from(SPOT.toString().replace("#fff", "#f4d9a0")) }]).png().toBuffer(), grey = await flat(360, 640, "#202020").composite([{ input: SPOT }]).png().toBuffer(), blue = await flat(360, 640, "#1030c0").png().toBuffer();
  const shot = (name: string, d: Buffer): Shot => ({ name, mime: "image/png", cut: false, data: () => d }) as unknown as Shot;
  return [shot("one", red), shot(".depth one", grey), shot(".front one", await flat(360, 640, "#000").composite([{ input: SPOT }]).png().toBuffer()), shot("two", blue)];
};
const reelOf = async (film: string): Promise<Reel> => ({ film, locale: "he", faces: ["rubik"], beats: { first: 0, step: 0.5, drop: 2 }, pictures: await pictures() }) as Reel;
const FACTS = { name: "דפנה", locale: "he", phone: "052-555-0143", email: "", hours: "", address: "", area: "", services: [], faq: [], book: "", chat: "", links: [] } as never;

const FILM = `const INK = "#ffffff", near = 3;
reel({ seconds: 5, face: "Rubik", ink: INK, sounds: [],
  setup() { canvas2d("card", 400, 200, (c) => { c.fillStyle = "#fff"; c.font = "60px Rubik"; c.fillText("רק 99", 60, 120); }); },
  draw(t) {
    if (t < 2) {
      photo("one", { y: -.1, extend: true, dx: .03 * Math.sin(t), push: .1, behind: () => word("דפנה", { y: 560, w: 800 }) });
      const p = where("one", .5, .625); show("card", { x: p[0], y: p[1], w: 200, shadow: { a: .5, soft: 30 } });
      word("בחוץ", { x: 540, y: 2600, w: 500 });
    } else {
      photo("two"); arc("סביב הצלחת", { x: 540, y: 900, r: 380, size: 120 }); arc("Resta", { x: 540, y: 900, r: 380, size: 120, inside: true });
      letters("כחול", { y: 1300, w: 500, color: "#1838c8" }, () => ({}));
    }
    return { shutter: .9, grain: 0, vignette: 0, contrast: 0 };
  } });`;

describe.skipIf(!hasBrowser)("the stage in a browser", () => {
  it("draws all of it, and says what a viewer would stumble on", { timeout: 90_000 }, async () => {
    const seen = await watch(await reelOf(FILM), 0.25), said = judge(seen, { facts: FACTS, given: "", scored: true }).map((x) => `${x.level}: ${x.what}`).join("\n");
    expect(seen.told.byHand).toEqual(["רק 99"]);
    expect(said).toContain("nobody told us 99");
    expect(said).toMatch(/"כחול".*(hardly differs|cannot be told)/);
    expect(said).toContain('"בחוץ" never stands whole');
    expect(said).not.toMatch(/"(דפנה|סביב הצלחת|Resta)".*(covered|hardly|cut by|platform)/);
  });

  it("an open shutter does not mix the scene before a cut into the one after it", { timeout: 60_000 }, async () => {
    const at = (t: number) => `(() => { frameAt(${t}); const b = new Uint8Array(4); gl.readPixels(20, 20, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b); return [...b]; })()`;
    const [after, later] = await onStage(await reelOf(FILM), 0.25, async (page) => [(await page.evaluate(at(2))) as number[], (await page.evaluate(at(3))) as number[]]);
    for (let i = 0; i < 3; i++) expect(Math.abs(after[i] - later[i])).toBeLessThan(6);
  });

  it("is shot and mixed into a film of its length, at the loudness the platforms play at", { timeout: 90_000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reel-")), silent = path.join(dir, "a.mp4"), out = path.join(dir, "b.mp4"), music = PIECE(dir);
    try {
      const r = await shoot(await reelOf(FILM), silent, { scale: 0.25 }), laid = lay(music.track, 5, { lands: 2, hush: [[1.8, 2]], muffle: [[0.3, 1.8]] });
      expect(r.frames).toBe(150);
      if ("why" in laid) throw new Error(laid.why);
      const got = await mix(silent, out, 5, laid.score, [[2, effects().find((e) => e.kind === "impact")?.id ?? effects()[0].id, 0.8]], music);
      expect(got.lufs).toBeGreaterThan(-16);
      expect(got.lufs).toBeLessThan(-12.5);
      expect(got.peak).toBeLessThan(0);
      expect(await loudness(out)).toEqual(got);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

/** Eight seconds of almost nothing, then all of it. */
const PIECE = (dir: string) => {
  const file = path.join(dir, "m.wav");
  fs.writeFileSync(file, tune({ bpm: 120, bars: 10, opens: 4 }));
  return { file, track: { id: "m", says: "", bpm: 120, first: 0, drop: 8, end: 20, loud: -14, bars: [], grip: 3 } };
};
describe("a sound against the music", () => {
  it("one nobody hears is told apart from one that is heard", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reel-")), music = PIECE(dir), laid = lay(music.track, 12, { lands: 6 }), id = effects().find((e) => e.kind.includes("whoosh"))?.id ?? effects()[0].id;
    if ("why" in laid) throw new Error(laid.why);
    const [faint, clear] = await against(12, laid.score, [[8, id, 0.01], [8, id, 1.2]], music).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
    expect(faint.over).toBeLessThan(-14);
    expect(clear.over).toBeGreaterThan(-14);
    const say = (x: typeof faint) => judge({ told: { seconds: 12, sounds: [[8, id, 1]] }, moments: [], sounds: [x] }, { facts: FACTS, given: "", scored: true }).map((f) => f.what).join("\n");
    expect(say(faint)).toContain("nobody hears it");
    expect(say(clear)).not.toContain("nobody hears it");
  });
});
