/** What code finds in a drawing before anybody judges it: what is measured is not a matter of taste. */
import { contrast } from "../../../shared/brandkit";
import { inFrame, printed, type Drawn, type LogoColours, type Shape } from "../../../shared/logo";
import type { Fault } from "../atelier/browser";
import { PAIR_APART, PAIR_LIGHT } from "../taste";

/** The shape in black on white, n by n. */
async function bits(s: Shape, n = 256) {
  const sharp = (await import("sharp")).default, svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}"><rect width="${n}" height="${n}" fill="#fff"/>${inFrame(s, "#000000", { x: 8, y: 8, w: n - 16, h: n - 16 })}</svg>`;
  const raw = await sharp(Buffer.from(svg)).greyscale().raw().toBuffer();
  return Uint8Array.from(raw, (v) => (v < 128 ? 1 : 0));
}
/** Everything within `R` of what is there. */
function grown(a: Uint8Array, n: number, R: number) {
  const out = new Uint8Array(n * n), span: number[] = [];
  for (let dy = -R; dy <= R; dy++) span.push(Math.floor(Math.sqrt(R * R - dy * dy)));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (a[y * n + x]) for (let dy = -R; dy <= R; dy++) {
    const Y = y + dy, w = span[dy + R];
    if (Y >= 0 && Y < n) out.fill(1, Y * n + Math.max(0, x - w), Y * n + Math.min(n - 1, x + w) + 1);
  }
  return out;
}
const not = (a: Uint8Array) => Uint8Array.from(a, (v) => 1 - v), sum = (a: Uint8Array) => a.reduce((x, v) => x + v, 0);
/** How much of it is thinner than 2R, and how much of the white inside it is narrower than that. A corner's tip and a pointed end do not count. */
function thin(a: Uint8Array, n: number, R: number) {
  const ink = sum(a) || 1, open = grown(not(grown(not(a), n, R)), n, R + 1), shut = not(grown(not(grown(a, n, R)), n, R + 1));
  const L = new Array<number>(64).fill(0), F = new Array<number>(64).fill(0), cell = (i: number) => (Math.floor((Math.floor(i / n) * 8) / n) * 8) + Math.floor(((i % n) * 8) / n);
  for (let i = 0; i < a.length; i++) { if (a[i] && !open[i]) L[cell(i)]++; if (!a[i] && shut[i]) F[cell(i)]++; }
  return { lost: L.reduce((x, y) => x + y) / ink, filled: F.reduce((x, y) => x + y) / ink, lostAt: L.indexOf(Math.max(...L)), filledAt: F.indexOf(Math.max(...F)) };
}
/** The middle of one of those 64 squares, as a place in the drawing. */
function place(s: Shape, at: number, n: number) {
  const [x, y, w, h] = s.box, k = (n - 16) / Math.max(w, h), to = (c: number, from: number, size: number) => Math.round(from + ((c + 0.5) * (n / 8) - (n - size * k) / 2) / k);
  return `${to(at % 8, x, w)},${to(Math.floor(at / 8), y, h)}`;
}
/** Whether it is a disc with something cut out of it: full along its rim, nothing beyond. */
export async function isDisc(s: Shape) {
  const [, , w, h] = s.box;
  if (Math.max(w, h) / Math.min(w, h) > 1.02) return false;
  const n = 128, a = await bits(s, n), R = (n - 16) / 2;
  let rim = 0, all = 0, out = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const q = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / R; if (q > 0.93 && q < 0.98) { all++; rim += a[y * n + x]; } else if (q > 1.03) out += a[y * n + x]; }
  return rim / all > 0.97 && !out;
}
/** How alike two marks are as blots, 0 to 1. */
export async function alike(x: Shape, y: Shape) {
  const [a, b] = await Promise.all([bits(x, 96), bits(y, 96)]);
  let both = 0, any = 0;
  for (let i = 0; i < a.length; i++) { both += a[i] & b[i]; any += a[i] | b[i]; }
  return any ? both / any : 1;
}
/** Colours as the eye sees them. */
export function ok(h: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export const apartBy = (a: string, b: string) => Math.hypot(...ok(a).map((v, i) => v - ok(b)[i]));

/** Never rounded up: "2.0, it needs 2" helps nobody. */
const f1 = (n: number) => (Math.floor(n * 100) / 100).toFixed(2);
export function coloursOf(c: LogoColours, o: { accent: boolean; spark: boolean; both?: boolean }): Fault[] {
  const out: Fault[] = [], pair = (a: string, b: string, need: number, what: string) => { const x = contrast(a, b); if (x < need) out.push({ level: "fix", what: `${what}: ${a} on ${b} is ${f1(x)}, it needs ${need}` }); };
  // A pair may be told apart by its hues; whoever does not see them (one man in twelve sees some of them badly) still has to see the shape.
  pair(c.main, c.ground, PAIR_LIGHT, "main on ground");
  if (apartBy(c.main, c.ground) < PAIR_APART) out.push({ level: "fix", what: `main and ground are too near each other: ${c.main} on ${c.ground}. A pair is warm against cool, or full against very pale or very dark` });
  pair(c.onPaper, c.paper, 3.5, "onPaper on paper");
  pair(c.ink, c.paper, 9, "ink on paper");
  if (contrast(c.paper, "#FFFFFF") > 1.35) out.push({ level: "fix", what: `paper is a light page: ${c.paper} is too dark for one` });
  if (o.accent) { pair(c.accent, c.ground, 2, "accent on ground"); pair(c.accentOnPaper, c.paper, 2, "accentOnPaper on paper"); }
  // Yellow does not get darker, it gets brown.
  const [L, A, B] = ok(c.accentOnPaper), hue = (Math.atan2(B, A) * 180) / Math.PI, [l0] = ok(c.accent);
  if ((o.accent || o.spark) && l0 - L > 0.1 && L < 0.72 && hue > 62 && hue < 112 && Math.hypot(A, B) > 0.06) out.push({ level: "note", what: `accentOnPaper ${c.accentOnPaper} is the yellow made dark: on white it looks brown. Another full colour of this world there, or the colour of onPaper` });
  if (o.both) for (const [a, b, on, where] of [[c.main, c.accent, c.ground, "on ground"], [c.onPaper, c.accentOnPaper, c.paper, "on paper"]] as const) {
    const x = printed(a, b, on);
    if (Math.min(apartBy(x, a), apartBy(x, b), apartBy(x, on)) < 0.1) out.push({ level: "fix", what: `where main and accent lie over each other ${where} it becomes ${x}, too near one of its neighbours: choose two inks that make a clear third one` });
  }
  if (o.spark) { pair(c.accent, c.main, 1.6, "accent lying on main"); pair(c.accentOnPaper, c.onPaper, 1.6, "accentOnPaper lying on onPaper"); }
  if (Math.hypot(ok(c.ground)[1], ok(c.ground)[2]) < 0.045 && Math.hypot(ok(c.main)[1], ok(c.main)[2]) < 0.06 && (!o.accent && !o.spark || Math.hypot(ok(c.accent)[1], ok(c.accent)[2]) < 0.09)) out.push({ level: "fix", what: "no colour of its own: ground and main are both grey or nearly so. One real colour owns this brand" });
  return out;
}

/** One direction, whole. `letters`: what the drawing of the name is set in, letters that a shape stands in for among them. */
export async function checkDrawn(d: Drawn, o: { name: string; letters: { text: string; skip: number[] }[] | null; inks: Set<string>; small: boolean; coloured?: boolean }): Promise<Fault[]> {
  const out: Fault[] = [], add = (level: Fault["level"], what: string) => void out.push({ level, what }), [, , w, h] = d.mark.box;
  if (Math.max(w, h) / Math.min(w, h) > 1.7) add("fix", `the mark is ${Math.round(w)} by ${Math.round(h)}: in a round picture and on a tab it becomes tiny. It should be near square`);
  const big = thin(await bits(d.mark), 256, 4);
  if (big.lost > 0.05) add("fix", `the mark: ${Math.round(big.lost * 100)}% of it is thinner than a thirtieth of its width. These parts break up when it is small, most of them around ${place(d.mark, big.lostAt, 256)}. Make them heavier or leave them out`);
  if (big.filled > 0.05) add("fix", `the white inside the mark is in places narrower than a thirtieth of its width, most of all around ${place(d.mark, big.filledAt, 256)}: it closes when it is small. Open the gaps`);
  const tab = thin(await bits(d.small ?? d.mark), 256, 7);
  if (tab.lost > 0.14 || tab.filled > 0.14) add(o.small ? "fix" : "note", `at 16 pixels ${tab.lost > 0.14 ? `${Math.round(tab.lost * 100)}% of its strokes are thinner` : "openings are narrower"} than one pixel. ${o.small ? "Your small one has to be simpler still" : "Draw a simpler one for that size (small), or make them heavier"}`);
  const moves = (d.mark.one.match(/M/g) ?? []).length, points = (d.mark.one.match(/[LQC]/g) ?? []).length;
  if (moves > 14 || points > 160) add("fix", `the mark has ${moves} outlines and ${points} points: it is an illustration. A mark is two to six shapes`);
  const colours = o.coloured === false ? [] : coloursOf(d.colours, { accent: o.inks.has("accent"), spark: o.inks.has("spark"), both: o.inks.has("both") });
  if (!o.letters) return [...out, ...colours];
  const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""), said = flat(o.letters.map((l) => l.text).join("")), words = o.name.split(/\s+/).map(flat).filter(Boolean);
  const gone = words.filter((x) => !said.includes(x));
  if (gone.length === words.length) add("stop", `the name is not there: "${o.name}". Every letter of it stands in <letters>, also those a shape stands in for (skip leaves them undrawn)`);
  else if (gone.length) add("note", `of the name "${o.name}" this is not there: ${gone.join(", ")}. Fine if nobody calls the business that way`);
  const drawn = o.letters.filter((l) => l.skip.length >= [...l.text].filter((c) => c !== " ").length).map((l) => l.text);
  if (drawn.length) add("note", `the name: every letter of "${drawn.join(" ")}" is drawn by hand. Read the picture letter by letter as someone who has never heard it, also at the smallest size`);
  if (d.name.box[2] / d.name.box[3] > 6.5) add("fix", "the name is a strip more than six times as wide as high: on a phone it becomes a line nobody reads. Put it on two lines, or the mark over it");
  return [...out, ...colours];
}
/** The three beside each other, and beside what others have. */
export async function checkTogether(all: Drawn[], others: string[]): Promise<Fault[]> {
  const out: Fault[] = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = 0; j < i; j++) {
      if ((await alike(all[i].mark, all[j].mark)) > 0.72) out.push({ level: "fix", what: `marks ${j + 1} and ${i + 1} are nearly the same blot: the owner has no choice between them` });
      if (apartBy(all[i].colours.ground, all[j].colours.ground) < 0.09) out.push({ level: "fix", what: `directions ${j + 1} and ${i + 1} have nearly the same ground: three directions are three worlds` });
    }
    const like = others.find((o) => apartBy(o, all[i].colours.ground) < 0.045);
    if (like) out.push({ level: "note", what: `the ground of direction ${i + 1} (${all[i].colours.ground}) is nearly that of another business here (${like})` });
  }
  return out;
}
