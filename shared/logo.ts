/**
 * A logo our designer drew (server/modules/logo): shapes and nothing else, so it is the same on a screen, on a sign and
 * in print. Flat by the owner of the product's decision (24 Dec 2026): solid shapes on solid grounds, no relief, no
 * ripple, no gradient; the form cannot hold any.
 */
import { z } from "zod";

const HEX = z.string().regex(/^#[0-9a-fA-F]{6}$/);
/** Only what an outline is written with: it is put into pages as it is. */
const D = z.string().max(60_000).regex(/^[MLQCZ0-9 .,\-]*$/);
export const ShapeSchema = z.object({
  /** Where the drawing begins and ends, to the hair: x, y, width, height. */
  box: z.tuple([z.number(), z.number(), z.number().positive(), z.number().positive()]),
  /** From the back to the front. */
  parts: z.array(z.tuple([z.enum(["main", "accent", "both"]), D])).max(12),
  /** The same in one colour: what lies on the mark is a hole in it. */
  one: D,
  /** It is a disc, with whatever is cut out of it. */
  disc: z.boolean().optional(),
});
export type Shape = z.infer<typeof ShapeSchema>;
export const LogoColoursSchema = z.object({
  /** The brand's own colour, that fills the room, and what stands on it. */
  ground: HEX, main: HEX, accent: HEX,
  /** The same logo on a light page. */
  paper: HEX, onPaper: HEX, accentOnPaper: HEX,
  /** One dark colour, for print and for text. */
  ink: HEX,
});
export type LogoColours = z.infer<typeof LogoColoursSchema>;
export const DrawnSchema = z.object({ id: z.string().max(80), mark: ShapeSchema, small: ShapeSchema.optional(), name: ShapeSchema, colours: LogoColoursSchema });
export type Drawn = z.infer<typeof DrawnSchema>;

/** Where two inks lie over each other, as in print: deeper than both on a light ground, lighter than both on a dark one. */
export function printed(a: string, b: string, on: string) {
  const v = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), light = lum(on) > 0.3, [x, y] = [v(a), v(b)];
  return `#${x.map((p, i) => Math.round(255 * (light ? p * y[i] : 1 - (1 - p) * (1 - y[i]))).toString(16).padStart(2, "0")).join("")}`;
}
export const LOGO_TONES = ["room", "paper", "light", "dark"] as const;
/** On its own ground, on a light page, and in one colour: light on something dark, dark on something light. */
export type LogoLook = (typeof LOGO_TONES)[number];
export const lookInks = (c: LogoColours, look: LogoLook): { main: string; accent: string; both: string } | string =>
  look === "room" ? { main: c.main, accent: c.accent, both: printed(c.main, c.accent, c.ground) } : look === "paper" ? { main: c.onPaper, accent: c.accentOnPaper, both: printed(c.onPaper, c.accentOnPaper, c.paper) } : look === "light" ? c.paper : c.ink;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** The shapes alone, in their own places. */
export const inkOf = (s: Shape, inks: ReturnType<typeof lookInks>) => (typeof inks === "string" ? `<path fill="${inks}" fill-rule="evenodd" d="${s.one}"/>` : s.parts.map(([k, d]) => `<path fill="${inks[k]}" fill-rule="evenodd" d="${d}"/>`).join(""));
/** The shapes laid into a frame: whole, in its middle. */
export function inFrame(s: Shape, inks: ReturnType<typeof lookInks>, f: { x: number; y: number; w: number; h: number }) {
  const [x, y, w, h] = s.box, k = Math.min(f.w / w, f.h / h);
  return `<g transform="translate(${r(f.x + (f.w - w * k) / 2)} ${r(f.y + (f.h - h * k) / 2)}) scale(${r(k, 5)}) translate(${r(-x)} ${r(-y)})">${inkOf(s, inks)}</g>`;
}
const r = (n: number, d = 2) => +n.toFixed(d);
/** A picture file's own text, cut to the drawing. */
export function shapeSvg(s: Shape, inks: ReturnType<typeof lookInks>, o: { width?: number; height?: number; label?: string } = {}) {
  const [x, y, w, h] = s.box, size = o.width ? [o.width, (o.width * h) / w] : o.height ? [(o.height * w) / h, o.height] : null;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[x, y, w, h].map((n) => r(n)).join(" ")}"${size ? ` width="${r(size[0], 1)}" height="${r(size[1], 1)}"` : ""}${o.label ? ` role="img" aria-label="${esc(o.label)}"` : ""}>${inkOf(s, inks)}</svg>`;
}
/** The mark in a round frame of `z` around (x, y), its ground behind it. One that is a disc itself is the frame: a disc in a disc is a target. */
export const inCircle = (s: Shape, c: LogoColours, x: number, y: number, z: number) => `<circle cx="${r(x)}" cy="${r(y)}" r="${r(z / 2)}" fill="${c.ground}"/>${s.disc ? inFrame(s, lookInks(c, "room"), { x: x - z / 2, y: y - z / 2, w: z, h: z }) : inFrame(s, lookInks(c, "room"), { x: x - z * 0.31, y: y - z * 0.31, w: z * 0.62, h: z * 0.62 })}`;
/** The mark on its ground, square: a profile picture, an app's icon. Round crops take the corners, so it keeps clear of them. */
export const tileSvg = (d: Drawn, size = 1080, round = 0, small = false) => {
  const s = small && d.small ? d.small : d.mark, [, , w, h] = s.box, k = (size * 0.66) / Math.max(Math.hypot(w, h) * 0.78, Math.max(w, h));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${round}" fill="${s.disc ? d.colours.main : d.colours.ground}"/>${s.disc ? inCircle(s, d.colours, size / 2, size / 2, size) : inFrame(s, lookInks(d.colours, "room"), { x: (size - w * k) / 2, y: (size - h * k) / 2, w: w * k, h: h * k })}</svg>`;
};

const lum = (h: string) => { const [a, b, c] = [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * a + 0.7152 * b + 0.0722 * c; };
const far = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** Which of its own colours stands out best on this one. */
const best = (on: string, ...of: string[]) => of.sort((a, b) => far(on, b) - far(on, a))[0];

/**
 * The logo out in the world, one picture of 1600 by 1200: large on its ground, on a card, as a sign over a door, and as
 * small as it is met most (the round picture in a chat). Everything in it is flat, and nothing in it is a photograph:
 * nobody is shown a shop that does not exist. The designer judges by it and the owner chooses by it.
 */
export function logoBoard(d: Drawn): string {
  const c = d.colours, room = lookInks(c, "room"), page = lookInks(c, "paper"), tint = c.paper, line = "#00000014";
  const cell = (x: number, w: number, bg: string, inner: string) => `<svg x="${x}" y="744" width="${w}" height="456" viewBox="0 0 ${w} 456"><rect width="${w}" height="456" fill="${bg}"/>${inner}</svg>`;
  const small = d.small ?? d.mark, [, , mw, mh] = d.mark.box;
  const face = (x: number, y: number, R: number, s: Shape) => inCircle(s, c, x, y, R * 2);
  const card = `<g transform="rotate(-6 266 228)"><rect x="70" y="86" width="330" height="194" rx="8" fill="${c.ground}"/>${inFrame(d.mark, room, { x: 175, y: 123, w: 120, h: 120 })}</g><g transform="rotate(3 266 228)"><rect x="150" y="196" width="330" height="194" rx="8" fill="#ffffff" stroke="${line}"/>${inFrame(d.name, page, { x: 195, y: 236, w: 240, h: 114 })}</g>`;
  // Turned round: what was the mark's colour is the ground now.
  const over = far(c.ground, c.main) >= 1.8 ? c.main : best(c.ground, c.accent, c.paper, c.ink), huge = inFrame(d.mark, c.ground, { x: 107, y: 68, w: 320, h: 320 });
  const row = (y: number, on: boolean) => (on ? face(96, y, 46, small) : `<circle cx="96" cy="${y}" r="46" fill="#e4e4e4"/>`) + `<rect x="168" y="${y - 24}" width="${on ? 190 : 150}" height="16" rx="8" fill="${on ? "#3a3a3a" : "#c4c4c4"}"/><rect x="168" y="${y + 8}" width="${on ? 250 : 210}" height="12" rx="6" fill="#d8d8d8"/>`;
  const chat = `<rect x="26" y="40" width="482" height="376" rx="22" fill="#ffffff"/>${row(116, false)}${row(228, true)}${row(340, false)}${inCircle(small, c, 458, 222, 30)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1200"><rect width="1600" height="744" fill="${c.ground}"/>${inFrame(d.name, room, { x: 330, y: 172, w: 940, h: 400 })}${cell(0, 533, tint, card)}${cell(533, 534, over, huge)}${cell(1067, 533, "#ececec", chat)}</svg>`;
}

/** What the brand screen knows of a logo our designer made or is making. */
export type LogoWork = {
  id: string; status: "making" | "ready" | "failed"; ask: string;
  /** What there is to choose from: the newest first, and after a change also what it was made from. `of`, `n`: which work it belongs to. */
  made: { of: string; n: number; title: string; why: string; best: boolean; drawn: Drawn }[];
};
/** Whether our designer draws this business's logo, how many new ones and changes are left this month, the last work, whether the try after it came to nothing, and the work whose choice can be taken back. */
/** `stands`: what a name of first letters stands for, as far as the owner has said it anywhere. */
export type LogoRoom = { stands?: string; on: boolean; left: number; changes: number; work: LogoWork | null; fell: boolean; back: string };

/**
 * The colours of a drawn logo as the palette of everything else that is made: primary carries white letters, accent is
 * bright and carries dark ones. So the fuller of the pair leads, and the other one lives beside it.
 */
export function paletteOfLogo(c: LogoColours) {
  const pair = [c.ground, c.main, c.onPaper], white = "#FFFFFF", carries = pair.filter((x) => far(x, white) >= 4.5).sort((a, b) => far(a, white) - far(b, white));
  const primary = carries[0] ?? darker(pair.sort((a, b) => far(b, white) - far(a, white))[0]), other = [c.main, c.ground, c.accent].find((x) => x !== primary && far(x, primary) >= 1.8 && far(x, c.ink) >= 4.5) ?? c.paper;
  const second = [c.accentOnPaper, c.accent, c.main, c.ground].find((x) => x !== primary && x !== other) ?? c.ink;
  return { primary, secondary: second, accent: other, ink: c.ink, paper: far(c.paper, white) > 1.3 ? white : c.paper };
}
/** The same colour, deep enough for white letters. */
function darker(h: string) {
  let v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const hex = () => `#${v.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("")}`;
  for (let i = 0; i < 40 && far(hex(), "#FFFFFF") < 4.5; i++) v = v.map((x) => x * 0.96);
  return hex();
}
