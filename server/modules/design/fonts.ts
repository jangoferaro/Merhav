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
/**
 * T9: `latin` describes a family for a Latin-script market: its use group, whether it was drawn Latin-first (else
 * Latin is the companion of a Hebrew design), and a note without Hebrew references where `note` has them. `note` is
 * the Hebrew market's description and stays as it was.
 */
export type LatinUse = "sans" | "serif" | "display" | "rounded";
export const FAMILIES: Record<string, { pkg: string; hebrew: boolean; note: string; latin: { group: LatinUse; first: boolean; note?: string } }> = {
  Heebo: { pkg: "heebo", hebrew: true, note: "neutral Hebrew/Latin sans, 100-900", latin: { group: "sans", first: false, note: "neutral sans, Latin from Roboto, 100-900" } },
  Rubik: { pkg: "rubik", hebrew: true, note: "rounded-corner sans, friendly", latin: { group: "sans", first: true } },
  Assistant: { pkg: "assistant", hebrew: true, note: "light humanist Hebrew sans", latin: { group: "sans", first: false, note: "light humanist sans, Latin from Source Sans" } },
  "IBM Plex Sans Hebrew": { pkg: "ibm-plex-sans-hebrew", hebrew: true, note: "technical, precise", latin: { group: "sans", first: false, note: "technical, precise, Latin from IBM Plex" } },
  "Noto Sans Hebrew": { pkg: "noto-sans-hebrew", hebrew: true, note: "workhorse sans", latin: { group: "sans", first: false } },
  "Noto Serif Hebrew": { pkg: "noto-serif-hebrew", hebrew: true, note: "book serif", latin: { group: "serif", first: false } },
  "Frank Ruhl Libre": { pkg: "frank-ruhl-libre", hebrew: true, note: "classic Hebrew serif (after Frank-Rühl)", latin: { group: "serif", first: false, note: "classic book serif after Frank-Rühl" } },
  "David Libre": { pkg: "david-libre", hebrew: true, note: "classic Hebrew serif", latin: { group: "serif", first: false, note: "classic book serif" } },
  "Suez One": { pkg: "suez-one", hebrew: true, note: "heavy slab display", latin: { group: "display", first: false } },
  "Secular One": { pkg: "secular-one", hebrew: true, note: "bold display sans", latin: { group: "display", first: false } },
  Karantina: { pkg: "karantina", hebrew: true, note: "condensed poster display", latin: { group: "display", first: false } },
  "Miriam Libre": { pkg: "miriam-libre", hebrew: true, note: "geometric sans", latin: { group: "sans", first: false } },
  Alef: { pkg: "alef", hebrew: true, note: "plain sans", latin: { group: "sans", first: false } },
  "Varela Round": { pkg: "varela-round", hebrew: true, note: "round, soft", latin: { group: "rounded", first: true } },
  "Playpen Sans Hebrew": { pkg: "playpen-sans-hebrew", hebrew: true, note: "handwritten, warm, for children", latin: { group: "rounded", first: false } },
  "Gveret Levin": { pkg: "gveret-levin", hebrew: true, note: "handwritten marker", latin: { group: "rounded", first: false } },
  Bellefair: { pkg: "bellefair", hebrew: true, note: "refined serif display", latin: { group: "serif", first: false } },
  Tinos: { pkg: "tinos", hebrew: true, note: "Times-metric serif", latin: { group: "serif", first: true } },
  Arimo: { pkg: "arimo", hebrew: true, note: "Arial-metric sans", latin: { group: "sans", first: true } },
  "Cormorant Garamond": { pkg: "cormorant-garamond", hebrew: false, note: "high-contrast Garamond display", latin: { group: "serif", first: true } },
  Fraunces: { pkg: "fraunces", hebrew: false, note: "soft old-style display, italics", latin: { group: "serif", first: true } },
  "Playfair Display": { pkg: "playfair-display", hebrew: false, note: "high-contrast serif", latin: { group: "serif", first: true } },
  "Bona Nova": { pkg: "bona-nova", hebrew: true, note: "Polish-tradition serif with Hebrew", latin: { group: "serif", first: true, note: "Polish-tradition serif" } },
  "DM Serif Display": { pkg: "dm-serif-display", hebrew: false, note: "display serif", latin: { group: "serif", first: true } },
  "DM Sans": { pkg: "dm-sans", hebrew: false, note: "geometric grotesk", latin: { group: "sans", first: true } },
  Manrope: { pkg: "manrope", hebrew: false, note: "modern grotesk", latin: { group: "sans", first: true } },
  Inter: { pkg: "inter", hebrew: false, note: "UI grotesk", latin: { group: "sans", first: true } },
  Anton: { pkg: "anton", hebrew: false, note: "condensed impact", latin: { group: "display", first: true } },
  "Bebas Neue": { pkg: "bebas-neue", hebrew: false, note: "condensed caps", latin: { group: "display", first: true } },
  Fredoka: { pkg: "fredoka", hebrew: true, note: "rounded, playful", latin: { group: "rounded", first: true } },
  "Libertinus Serif": { pkg: "libertinus-serif", hebrew: false, note: "book serif", latin: { group: "serif", first: true } },
  Cardo: { pkg: "cardo", hebrew: true, note: "scholarly serif", latin: { group: "serif", first: true } },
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

/**
 * The families as one market reads them. Hebrew (the default, unchanged): every family, Hebrew-capable marked.
 * A Latin-script market (T9, Italian): Latin-first families grouped by use, then the Hebrew-first families whose
 * Latin is a companion, each with its Latin note; no family is marked "(Hebrew)".
 */
export function familiesText(locale = "he"): string {
  if (locale === "he") return Object.entries(FAMILIES).map(([k, v]) => `${k}${v.hebrew ? " (Hebrew)" : ""}: ${v.note}`).join("; ");
  return latinFamilyGroups()
    .map((g) => `${g.label}: ${g.families.map(([k, n]) => `${k} (${n})`).join(", ")}`)
    .join("; ");
}
const LATIN_LABEL: Record<LatinUse, string> = { sans: "sans for text and information", serif: "serif", display: "display and condensed", rounded: "rounded and handwritten" };
/** Latin-first families by use group, then the Hebrew-first ones (Latin companion), with their Latin notes. */
export function latinFamilyGroups(): { label: string; families: [string, string][] }[] {
  const all = Object.entries(FAMILIES);
  const note = (v: (typeof FAMILIES)[string]) => v.latin.note ?? v.note;
  const groups = (Object.keys(LATIN_LABEL) as LatinUse[]).map((g) => ({ label: LATIN_LABEL[g], families: all.filter(([, v]) => v.latin.first && v.latin.group === g).map(([k, v]) => [k, note(v)] as [string, string]) }));
  const companion = all.filter(([, v]) => !v.latin.first).map(([k, v]) => [k, note(v)] as [string, string]);
  return [...groups.filter((g) => g.families.length), { label: "drawn first for Hebrew, with a Latin companion (rarely the first choice for a Latin-only piece)", families: companion }];
}
