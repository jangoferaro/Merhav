/**
 * 7D.2: the typefaces the designer may set, all open-licence (SIL OFL / Apache) packages installed in the
 * project and embedded into the page (the renderer has no network). A family is embedded only when the
 * page names it in CSS, with every weight and style the package has for Hebrew, Latin and Latin-ext.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/** CSS family name -> @fontsource package. Hebrew-capable families first. */
export const FAMILIES: Record<string, { pkg: string; hebrew: boolean; note: string }> = {
  Heebo: { pkg: "heebo", hebrew: true, note: "neutral Hebrew/Latin sans, 100-900" },
  Rubik: { pkg: "rubik", hebrew: true, note: "rounded-corner sans, friendly" },
  Assistant: { pkg: "assistant", hebrew: true, note: "light humanist Hebrew sans" },
  "IBM Plex Sans Hebrew": { pkg: "ibm-plex-sans-hebrew", hebrew: true, note: "technical, precise" },
  "Noto Sans Hebrew": { pkg: "noto-sans-hebrew", hebrew: true, note: "workhorse sans" },
  "Noto Serif Hebrew": { pkg: "noto-serif-hebrew", hebrew: true, note: "book serif" },
  "Frank Ruhl Libre": { pkg: "frank-ruhl-libre", hebrew: true, note: "classic Hebrew serif (after Frank-Rühl)" },
  "David Libre": { pkg: "david-libre", hebrew: true, note: "classic Hebrew serif" },
  "Suez One": { pkg: "suez-one", hebrew: true, note: "heavy slab display" },
  "Secular One": { pkg: "secular-one", hebrew: true, note: "bold display sans" },
  Karantina: { pkg: "karantina", hebrew: true, note: "condensed poster display" },
  "Miriam Libre": { pkg: "miriam-libre", hebrew: true, note: "geometric sans" },
  Alef: { pkg: "alef", hebrew: true, note: "plain sans" },
  "Varela Round": { pkg: "varela-round", hebrew: true, note: "round, soft" },
  "Playpen Sans Hebrew": { pkg: "playpen-sans-hebrew", hebrew: true, note: "handwritten, warm, for children" },
  "Gveret Levin": { pkg: "gveret-levin", hebrew: true, note: "handwritten marker" },
  Bellefair: { pkg: "bellefair", hebrew: true, note: "refined serif display" },
  Tinos: { pkg: "tinos", hebrew: true, note: "Times-metric serif" },
  Arimo: { pkg: "arimo", hebrew: true, note: "Arial-metric sans" },
  "Cormorant Garamond": { pkg: "cormorant-garamond", hebrew: false, note: "high-contrast Garamond display" },
  Fraunces: { pkg: "fraunces", hebrew: false, note: "soft old-style display, italics" },
  "Playfair Display": { pkg: "playfair-display", hebrew: false, note: "high-contrast serif" },
  "Bona Nova": { pkg: "bona-nova", hebrew: true, note: "Polish-tradition serif with Hebrew" },
  "DM Serif Display": { pkg: "dm-serif-display", hebrew: false, note: "display serif" },
  "DM Sans": { pkg: "dm-sans", hebrew: false, note: "geometric grotesk" },
  Manrope: { pkg: "manrope", hebrew: false, note: "modern grotesk" },
  Inter: { pkg: "inter", hebrew: false, note: "UI grotesk" },
  Anton: { pkg: "anton", hebrew: false, note: "condensed impact" },
  "Bebas Neue": { pkg: "bebas-neue", hebrew: false, note: "condensed caps" },
  Fredoka: { pkg: "fredoka", hebrew: true, note: "rounded, playful" },
  "Libertinus Serif": { pkg: "libertinus-serif", hebrew: false, note: "book serif" },
  Cardo: { pkg: "cardo", hebrew: true, note: "scholarly serif" },
};

const cache = new Map<string, string>();
function faces(family: string) {
  const f = FAMILIES[family];
  if (!f) return "";
  if (cache.has(family)) return cache.get(family)!;
  let dir: string;
  try {
    dir = path.join(path.dirname(require.resolve(`@fontsource/${f.pkg}/package.json`)), "files");
  } catch {
    return "";
  }
  const css: string[] = [];
  for (const file of fs.readdirSync(dir)) {
    const m = file.match(/-(hebrew|latin|latin-ext)-(\d{3})-(normal|italic)\.woff2$/);
    if (!m) continue;
    const range = m[1] === "hebrew" ? "U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F" : m[1] === "latin" ? "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD" : "U+0100-024F,U+0259,U+1E00-1EFF,U+2020,U+20A0-20AB,U+20AD-20CF,U+2113,U+2C60-2C7F,U+A720-A7FF";
    css.push(`@font-face{font-family:"${family}";font-style:${m[3]};font-weight:${m[2]};font-display:block;src:url(data:font/woff2;base64,${fs.readFileSync(path.join(dir, file)).toString("base64")}) format("woff2");unicode-range:${range}}`);
  }
  const out = css.join("");
  cache.set(family, out);
  return out;
}

/** @font-face rules for every known family the page names. */
export function fontsFor(html: string) {
  return Object.keys(FAMILIES)
    .filter((f) => new RegExp(`["']?${f.replace(/ /g, "\\s")}["']?\\s*[,;}"']`, "i").test(html) || html.includes(`"${f}"`) || html.includes(`'${f}'`))
    .map(faces)
    .join("");
}

export const familiesText = () => Object.entries(FAMILIES).map(([k, v]) => `${k}${v.hebrew ? " (Hebrew)" : ""}: ${v.note}`).join("; ");
