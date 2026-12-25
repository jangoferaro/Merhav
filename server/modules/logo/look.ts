/** How the designer, and whoever judges, gets to see a logo: as a photograph of its shapes, at the sizes at which it is met. */
import { inFrame, inkOf, logoBoard, lookInks, tileSvg, type Drawn, type Shape } from "../../../shared/logo";

const sharp = async () => (await import("sharp")).default;
const jpg = async (svg: string, quality = 90) => (await sharp())(Buffer.from(svg)).flatten({ background: "#ffffff" }).jpeg({ quality }).toBuffer();
export const png = async (svg: string, w: number, h?: number) => (await sharp())(Buffer.from(svg)).resize(w, h ?? null).png().toBuffer();
const sheet = (w: number, h: number, inner: string, bg = "#ffffff") => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${bg}"/>${inner}</svg>`;

/** The mark in the frame it was drawn in, with a grid, so a place on it can be named. */
export function drawing(s: Shape, view: [number, number, number, number]) {
  const [x, y, w, h] = view, k = 1000 / Math.max(w, h), step = Math.max(w, h) / 8, lines: string[] = [];
  for (let i = 0; i <= 8; i++) {
    const X = x + step * i, Y = y + step * i;
    if (X <= x + w) lines.push(`<path d="M${X} ${y}V${y + h}" stroke="#00a3ff" stroke-opacity=".35" stroke-width="${1 / k}"/>`);
    if (Y <= y + h) lines.push(`<path d="M${x} ${Y}H${x + w}" stroke="#00a3ff" stroke-opacity=".35" stroke-width="${1 / k}"/>`);
  }
  return jpg(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * k}" height="${h * k}" viewBox="${view.join(" ")}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/>${inkOf(s, "#111111")}${lines.join("")}</svg>`);
}
/** Black, reversed, in its colours, and from large to the sixteen pixels of a browser's tab; those are shown four times as large beside it, as the pixels fall. */
export async function sizes(d: Drawn) {
  const S = await sharp(), c = d.colours, small = d.small ?? d.mark, at = (s: Shape, inks: ReturnType<typeof lookInks>, x: number, y: number, z: number) => inFrame(s, inks, { x, y, w: z, h: z });
  const base = sheet(1400, 900,
    at(d.mark, "#111111", 60, 60, 420) + `<rect x="540" width="430" height="540" fill="#111111"/>${at(d.mark, "#ffffff", 600, 115, 310)}<rect x="970" width="430" height="540" fill="${c.ground}"/>${at(d.mark, lookInks(c, "room"), 1030, 115, 310)}<rect y="540" width="1400" height="360" fill="${c.paper}"/>` +
    inFrame(d.name, lookInks(c, "paper"), { x: 40, y: 580, w: 330, h: 130 }) + inFrame(d.name, c.ink, { x: 40, y: 740, w: 200, h: 100 }));
  const tabs = await Promise.all([96, 64, 40, 24, 16].map(async (z) => ({ z, px: await S(Buffer.from(tileSvg({ ...d, mark: z > 40 ? d.mark : small }, 512, 96))).resize(z, z).png().toBuffer() })));
  let x = 430;
  const over = [];
  for (const t of tabs) { over.push({ input: t.px, left: x, top: 600 }); x += t.z + 26; }
  x = 430;
  for (const t of tabs.slice(3)) { over.push({ input: await S(t.px).resize(t.z * 6, t.z * 6, { kernel: "nearest" }).png().toBuffer(), left: x, top: 730 }); x += t.z * 6 + 30; }
  // The mark alone without its tile, as small as beside a line of text.
  x = 900;
  for (const z of [64, 40, 24, 16]) { over.push({ input: await S(Buffer.from(sheet(512, 512, at(z > 40 ? d.mark : small, "#111111", 8, 8, 496), c.paper))).resize(z, z).png().toBuffer(), left: x, top: 600 }); x += z + 40; }
  return S(Buffer.from(base)).composite(over).jpeg({ quality: 92 }).toBuffer();
}
/** A drawing from near, in black: its left half over its right one, so that every joint, gap and corner is seen. What is about square stays whole. */
export function close(s: Shape) {
  const [x, y, w, h] = s.box, two = w / h > 1.5, pw = two ? w * 0.54 : w, k = Math.min(1300 / pw, 760 / h), W = Math.round(pw * k), H = Math.round(h * k), m = 30;
  const part = (from: number, top: number) => `<svg x="${m}" y="${top}" width="${W}" height="${H}" viewBox="${from} ${y} ${pw} ${h}">${inkOf(s, "#111111")}</svg>`;
  return jpg(sheet(W + 2 * m, (two ? 2 : 1) * (H + m) + m, part(x, m) + (two ? part(x + w - pw, H + 2 * m) : "")));
}
export const board = (d: Drawn) => jpg(logoBoard(d));
/** Several side by side: do they differ, does each hold its own? */
export async function together(all: Drawn[]) {
  const w = 520, one = (d: Drawn, i: number) => `<rect x="${i * w}" width="${w}" height="420" fill="${d.colours.ground}"/>${inFrame(d.mark, lookInks(d.colours, "room"), { x: i * w + 110, y: 60, w: 300, h: 300 })}${inFrame(d.mark, "#111111", { x: i * w + 60, y: 470, w: 130, h: 130 })}${inFrame(d.name, lookInks(d.colours, "paper"), { x: i * w + 230, y: 470, w: 240, h: 130 })}`;
  return jpg(sheet(w * all.length, 660, all.map(one).join("")));
}
/** For someone who is told nothing: the bare shape, as large as a thumbnail and larger, in black. */
export const bare = (d: Drawn, of: "mark" | "name" = "mark") => of === "name" ? jpg(sheet(900, 460, inFrame(d.name, "#111111", { x: 60, y: 40, w: 780, h: 270 }) + inFrame(d.name, "#111111", { x: 380, y: 360, w: 140, h: 60 }))) : jpg(sheet(900, 460, inFrame(d.mark, "#111111", { x: 60, y: 60, w: 340, h: 340 }) + inFrame(d.mark, "#111111", { x: 520, y: 190, w: 72, h: 72 }) + inFrame(d.small ?? d.mark, "#111111", { x: 680, y: 212, w: 28, h: 28 })));
