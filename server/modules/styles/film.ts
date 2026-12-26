/**
 * A film in one of the studio's styles (shared/styles.ts), drawn frame by frame by our own code in the browser of the
 * render queue (stage/): no model draws anything, so it costs nothing and is the same every time. Everything it is made
 * of is inside its page.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { HEBREW_RANGE } from "../../../shared/brandkit";
import type { StyleKey, StyleWords } from "../../../shared/styles";
import { renderStage, stageStills } from "../studio/render";

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), "stage"), require = createRequire(import.meta.url), read = (f: string) => fs.readFileSync(path.join(HERE, f), "utf8");
/** The letters of each style; none of them more than it uses. */
const FACES: Record<StyleKey, [pkg: string, name: string, ...weights: number[]][]> = {
  circle: [["rubik", "Rubik", 300, 500, 800]], behind: [["karantina", "Karantina", 700], ["heebo", "Heebo", 500, 800]], collage: [["suez-one", "Suez One", 400]], crayon: [["gveret-levin", "Gveret Levin", 400]],
  cinema: [["frank-ruhl-libre", "Frank Ruhl Libre", 300, 500]], type: [["noto-sans-hebrew", "Noto Sans Hebrew", 500, 900]], magazine: [["frank-ruhl-libre", "Frank Ruhl Libre", 500, 900]], orbit: [["frank-ruhl-libre", "Frank Ruhl Libre", 500, 900]],
  wash: [["rubik", "Rubik", 500, 700, 900]], chat: [["fredoka", "Fredoka", 500, 600, 700]], list: [["rubik", "Rubik", 500, 700, 800, 900]], riso: [["noto-sans-hebrew", "Noto Sans Hebrew", 500, 900]], fold: [["frank-ruhl-libre", "Frank Ruhl Libre", 300, 400]],
};
const face = (pkg: string, name: string, w: number, subset: "hebrew" | "latin") =>
  `@font-face{font-family:"${name}";font-weight:${w};${subset === "hebrew" ? `unicode-range:${HEBREW_RANGE};` : ""}src:url(data:font/woff2;base64,${fs.readFileSync(path.join(path.dirname(require.resolve(`@fontsource/${pkg}/package.json`)), "files", `${pkg}-${subset}-${w}-normal.woff2`)).toString("base64")}) format("woff2")}`;

/** A picture as the stage takes it: a data: address, how large it is, and whether its background is gone. */
export type Pic = { src: string; w: number; h: number; cut?: boolean; person?: boolean };
export type StyleFilm = { style: StyleKey; locale: "he" | "it"; words: StyleWords; pics: Pic[]; colours: string[]; name: string; contact: string; logo: (Pic & { dark: boolean }) | null };

export function stagePage(f: StyleFilm): string {
  const he = f.locale === "he", fonts = FACES[f.style].flatMap(([pkg, name, ...ws]) => ws.flatMap((w) => (he ? (["latin", "hebrew"] as const) : (["latin"] as const)).map((s) => face(pkg, name, w, s)))).join("");
  const P = JSON.stringify({ style: f.style, rtl: he, words: f.words, pics: f.pics, c: f.colours, name: f.name, contact: f.contact, logo: f.logo, icons: JSON.parse(read("signs.json")) }).replace(/</g, "\\u003c");
  // The frame is one page for either language: what stands in it says its own direction.
  return `<!doctype html><html lang="${f.locale}"><meta charset="utf-8"><style>${fonts}*{box-sizing:border-box;margin:0;padding:0}html,body{width:1080px;height:1920px;overflow:clip;background:#000}body{contain:paint}#r{position:absolute;inset:0;overflow:clip}.a{position:absolute}svg{display:block}</style><body><div id="r"></div><script>window.onerror=(m)=>{window.broke=String(m)};window.onunhandledrejection=(e)=>{window.broke=String(e.reason)}</script><script>const P=${P};\n${read("base.js")}\n${read("styles1.js")}\n${read("styles2.js")}\nboot();</script>`;
}
/** Into a file; how long it became, and the words that do not stand whole in their place (none, as a rule). */
export const shootStyle = (f: StyleFilm, file: string) => renderStage(stagePage(f), file);
/** Moments of it (0 its beginning, 1 its end), without filming it. */
export const styleStills = (f: StyleFilm, at: number[], scale = 0.5) => stageStills(stagePage(f), at, scale);
