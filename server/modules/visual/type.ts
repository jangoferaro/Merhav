/**
 * 7D.4 typography: variable fonts (all SIL OFL, installed as @fontsource-variable packages and embedded
 * as data, never fetched). A variable family exposes its real axes: weight, width, optical size, and for
 * Fraunces softness and "wonk". The designer sets them on a text layer (axes / opticalSizing).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

export const VARIABLE: Record<string, { pkg: string; hebrew: boolean; axes: Record<string, [number, number]>; note: string }> = {
  "Fraunces Var": { pkg: "fraunces", hebrew: false, axes: { wght: [100, 900], opsz: [9, 144], SOFT: [0, 100], WONK: [0, 1] }, note: "variable old-style display: optical size 9-144, softness, wonky letters" },
  "Inter Var": { pkg: "inter", hebrew: false, axes: { wght: [100, 900], opsz: [14, 32] }, note: "variable grotesk with optical size" },
  "Heebo Var": { pkg: "heebo", hebrew: true, axes: { wght: [100, 900] }, note: "variable Hebrew sans, any weight 100-900" },
  "Rubik Var": { pkg: "rubik", hebrew: true, axes: { wght: [300, 900] }, note: "variable rounded Hebrew sans, italics" },
  "Noto Serif Hebrew Var": { pkg: "noto-serif-hebrew", hebrew: true, axes: { wght: [100, 900], wdth: [62.5, 100] }, note: "variable Hebrew serif: weight and width (condensed)" },
};

const RANGES: Record<string, string> = {
  hebrew: "U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F",
  latin: "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "latin-ext": "U+0100-024F,U+0259,U+1E00-1EFF,U+2020,U+20A0-20AB,U+20AD-20CF,U+2113,U+2C60-2C7F,U+A720-A7FF",
};
// The file with the most axes for each subset and style.
const PREFER = ["full", "wdth", "opsz", "wght", "standard"];
const cache = new Map<string, string>();

function facesFor(family: string) {
  if (cache.has(family)) return cache.get(family)!;
  const v = VARIABLE[family];
  let dir: string;
  try {
    dir = path.join(path.dirname(require.resolve(`@fontsource-variable/${v.pkg}/package.json`)), "files");
  } catch {
    cache.set(family, "");
    return "";
  }
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".woff2"));
  const css: string[] = [];
  for (const subset of Object.keys(RANGES)) {
    for (const style of ["normal", "italic"]) {
      const file = PREFER.map((a) => `${v.pkg}-${subset}-${a}-${style}.woff2`).find((f) => files.includes(f));
      if (!file) continue;
      const w = v.axes.wght ?? [400, 400];
      const st = v.axes.wdth ? `font-stretch:${v.axes.wdth[0]}% ${v.axes.wdth[1]}%;` : "";
      css.push(`@font-face{font-family:"${family}";font-style:${style};font-weight:${w[0]} ${w[1]};${st}font-display:block;src:url(data:font/woff2;base64,${fs.readFileSync(path.join(dir, file)).toString("base64")}) format("woff2-variations");unicode-range:${RANGES[subset]}}`);
    }
  }
  const out = css.join("");
  cache.set(family, out);
  return out;
}

export function variableFaces(families: string[]) {
  return families.filter((f) => VARIABLE[f]).map(facesFor).join("");
}

export const variableText = () => Object.entries(VARIABLE).map(([k, v]) => `${k}${v.hebrew ? " (Hebrew)" : ""} [${Object.entries(v.axes).map(([a, r]) => `${a} ${r[0]}-${r[1]}`).join(", ")}]: ${v.note}`).join("; ");
