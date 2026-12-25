/** Letters as shapes: a name in one of our typefaces, every letter an outline in a place of its own. */
import * as fontkit from "fontkit";
import { FONTS, fontFile, nearestWeight, type FontId } from "../../../shared/brandkit";
import { brandFontFile } from "../brandkit";

type Cmd = { command: "moveTo" | "lineTo" | "quadraticCurveTo" | "bezierCurveTo" | "closePath"; args: number[] };
type Font = {
  unitsPerEm: number;
  hasGlyphForCodePoint: (c: number) => boolean;
  layout: (s: string) => { glyphs: { bbox: { minX: number; minY: number; maxX: number; maxY: number }; path: { commands: Cmd[] } }[]; positions: { xAdvance: number; xOffset: number; yOffset: number }[] };
};
const open = new Map<string, Font | null>();
function face(id: FontId, subset: "hebrew" | "latin", w: number) {
  const file = fontFile(id, subset, w), key = `${id}/${file}`;
  if (!open.has(key)) {
    const b = brandFontFile(id, file);
    open.set(key, b ? (fontkit.create(b) as unknown as Font) : null);
  }
  return open.get(key)!;
}
/** `at`: which letter of the text it is, counted from 0 as it is read. Places are in the drawing's units, y downwards, the baseline at 0. */
export type Glyph = { at: number; ch: string; d: string; x: number; box: [number, number, number, number] };
const HE = /[\u0590-\u05FF]/, V = { moveTo: "M", lineTo: "L", quadraticCurveTo: "Q", bezierCurveTo: "C", closePath: "Z" } as const;

export function outline(o: { text: string; face: FontId; weight: number; size: number; gap?: number }): { glyphs: Glyph[]; width: number } {
  const chars = [...o.text], he = HE.test(o.text), f = FONTS[o.face], weight = nearestWeight(o.face, o.weight);
  if (he && /[A-Za-z0-9]/.test(o.text)) throw new Error(`"${o.text}": Hebrew and Latin letters or digits stand in <letters> of their own`);
  const subs = (he ? ["hebrew", "latin"] : ["latin", "hebrew"]) as ("hebrew" | "latin")[], need = chars.filter((c) => c !== " ");
  const font = subs.filter((s) => (f.subsets as readonly string[]).includes(s)).map((s) => face(o.face, s, weight)).find((x) => x && need.every((c) => x.hasGlyphForCodePoint(c.codePointAt(0)!)));
  if (!font) throw new Error(`${f.name} has no letters for "${o.text}"`);
  // Each letter by itself: what is read from the right is laid from the right, and no two letters melt into one sign.
  const k = o.size / font.unitsPerEm, gap = o.gap ?? 0, glyphs: Glyph[] = [], order = chars.map((_, i) => i);
  let x = 0;
  for (const i of he ? order.reverse() : order) {
    const run = font.layout(chars[i]), g = run.glyphs[0], p = run.positions[0], b = g.bbox, X = x + p.xOffset * k;
    if (Number.isFinite(b.minX) && g.path.commands.length)
      glyphs.push({
        at: i, ch: chars[i], x: X, box: [X + b.minX * k, -b.maxY * k, X + b.maxX * k, -b.minY * k],
        d: g.path.commands.map((c) => V[c.command] + c.args.map((v, j) => +((j % 2 ? -v : v) * k).toFixed(3)).join(" ")).join(""),
      });
    x += p.xAdvance * k + gap;
  }
  // The type designer's own distances between pairs, for what is read from the left (Hebrew faces hardly have any).
  if (!he) {
    const run = font.layout(o.text);
    if (run.glyphs.length === chars.length) {
      let at = 0;
      const place = run.positions.map((p) => { const here = at; at += p.xAdvance * k + gap; return here; });
      for (const g of glyphs) { const to = place[g.at] + run.positions[g.at].xOffset * k, dx = to - g.x; g.x = to; g.box = [g.box[0] + dx, g.box[1], g.box[2] + dx, g.box[3]]; }
      x = at;
    }
  }
  return { glyphs: glyphs.sort((a, b) => a.at - b.at), width: x - gap };
}
