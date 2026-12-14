/**
 * Phase 6C, swim direction 3 (conceptual motion design), rendered by the cinema engine. Free: no
 * outside service. Sounds are the studio's synthesized stand-ins, and are labelled as such.
 *   npx tsx scripts/studio-lab/phase6c/swim-letgo.mts <outDir> [--stills t1,t2,...]
 */
import fs from "node:fs";
import path from "node:path";
import { film, font, page, stills } from "../../../server/modules/studio/cinema/film";

const out = path.resolve(process.argv[2] ?? "phase6c-out");
fs.mkdirSync(out, { recursive: true });
// Hebrew letters and Latin digits (the Hebrew subset has no digits).
const css = [500, 600, 700].flatMap((w) => ["hebrew", "latin"].map((sub) => font("Fredoka", "@fontsource/fredoka", `fredoka-${sub}-${w}-normal.woff2`, w, sub === "hebrew" ? "U+0590-05FF,U+FB1D-FB4F" : "U+0000-00FF,U+2000-206F"))).join("");
const scene = fs.readFileSync(new URL("../../../server/modules/studio/cinema/scenes/swim-letgo.js", import.meta.url), "utf8");
const html = page({ css, scene, fonts: ['700 100px "Fredoka"', '600 100px "Fredoka"', '500 100px "Fredoka"'] });

const i = process.argv.indexOf("--stills");
if (i > 0) {
  const times = process.argv[i + 1].split(",").map(Number);
  const imgs = await stills(html, times, 0.5);
  imgs.forEach((b, k) => fs.writeFileSync(path.join(out, `still-${times[k].toFixed(2)}.png`), b));
  console.log("stills:", out);
  process.exit(0);
}
const silent = path.join(out, "swim-letgo.silent.mp4");
const t0 = Date.now();
const seconds = await film(html, silent, { onFrame: (f, n) => f % 60 === 0 && console.log(`frame ${f}/${n}`) });
const { mixStory } = await import("../../../server/modules/studio/director/sound");
const events = [
  { t: 0, sound: "water", describe: "pool water lapping (synth stand-in)", volume: 0.5 },
  { t: 2.2, sound: "water", describe: "pool water lapping (synth stand-in)", volume: 0.5 },
  { t: 4.6, sound: "heartbeat", describe: "a held breath, heartbeat (synth stand-in)", volume: 0.5 },
  ...[5.35, 5.72, 6.05, 6.35, 6.65].map((t) => ({ t, sound: "bubbles", describe: "a finger lets go, bubbles (synth stand-in)", volume: 0.35 })),
  { t: 7.1, sound: "bubbles", describe: "the word breaks into bubbles (synth stand-in)", volume: 0.55 },
  { t: 7.95, sound: "splash", describe: "the last letting go, a splash (synth stand-in)", volume: 0.6 },
  { t: 10.5, sound: "chime", describe: "a warm chime for the name (synth stand-in)", volume: 0.5 },
];
await mixStory(silent, events, path.join(out, "swim-letgo.mp4"), seconds);
fs.rmSync(silent, { force: true });
console.log(`film: ${path.join(out, "swim-letgo.mp4")} (${seconds}s, ${((Date.now() - t0) / 1000).toFixed(0)}s to render)`);
