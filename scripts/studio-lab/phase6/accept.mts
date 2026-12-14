/**
 * Phase 6 acceptance: a brief through the general directed-film engine (feasibility, frames, the
 * gate with its authority to stop, fixes, the film or a draft). No paid calls:
 *
 * - The director is a STAND-IN: its scripts are files (scripts/<id>.json, revisions
 *   scripts/<id>.r<N>.json), written in this session in place of the model. Marked simulated.
 * - The model reviewers (blind viewer, judge, Hebrew editor) are STAND-INS: their answers are files
 *   (scripts/<id>.review.v<N>.json), written after looking at that version's frames. Marked
 *   simulated. The measured checks (frames, margins, sizes, Hebrew rules) are real.
 *
 *   npx tsx scripts/studio-lab/phase6/accept.mts <id> [--look]   (--look: frames and measured faults only)
 */
import fs from "node:fs";
import path from "node:path";
import { DirectorScript } from "../../../server/modules/studio/director/script";
import { directFilm, type Director } from "../../../server/modules/studio/director/director";
import { check } from "../../../server/modules/studio/director/feasibility";
import { hebrewLint, measuredFaults, samples, type Reviewers } from "../../../server/modules/studio/director/gate";
import { frameAt, keyFrames, W, H, FPS } from "../../../server/modules/studio/director/compile";
import { renderFrameStills, fontCss } from "../../../server/modules/studio/render";

const here = path.dirname(new URL(import.meta.url).pathname);
const id = process.argv[2];
const briefs = JSON.parse(fs.readFileSync(path.join(here, "briefs.json"), "utf8")).briefs;
if (!briefs[id]) throw new Error(`no brief ${id}`);
const brief = `${briefs[id].name}\n${briefs[id].brief}`;
const scripts = path.join(here, "scripts");
const out = path.join(process.env.OUT_DIR || path.join(here, "out"), id);
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(scripts, f), "utf8"));
const log = (s: string) => {
  console.log(s);
  fs.appendFileSync(path.join(out, "run.log"), `${new Date().toISOString()} ${s}\n`);
};

if (process.argv.includes("--look")) {
  // The frames and what can be measured, for the stand-in reviewer to look at.
  const arg = process.argv[process.argv.indexOf("--look") + 1] ?? "";
  const n = /^\d+$/.test(arg) ? `r${arg}` : /^[ar]\d+$/.test(arg) ? arg : "";
  const s = DirectorScript.parse(read(n ? `${id}.${n}.json` : `${id}.json`));
  const dir = path.join(out, `look-${n || "v1"}`);
  fs.mkdirSync(dir, { recursive: true });
  console.log("feasibility:", JSON.stringify(check(s)));
  const per = samples(s);
  const m = await renderFrameStills({ frame: (f) => frameAt(s, f), width: W, height: H, frames: per.flat(), head: fontCss("he"), scale: 0.25 });
  let k = 0;
  const marks = per.map((x) => m.marks.slice(k, (k += x.length)));
  console.log("measured:", JSON.stringify(measuredFaults(s, marks), null, 1));
  console.log("hebrew rules:", JSON.stringify(s.shots.flatMap((x) => x.type.flatMap((t) => hebrewLint(t.text, t.role).map((e) => `${t.text}: ${e}`)))));
  const keys = keyFrames(s);
  const shown = await renderFrameStills({ frame: (f) => frameAt(s, f), width: W, height: H, frames: keys, head: fontCss("he"), scale: 0.4, png: true });
  shown.images.forEach((b, i) => fs.writeFileSync(path.join(dir, `frame-${i + 1}-${(keys[i] / FPS).toFixed(1)}s.png`), b));
  console.log("frames:", dir);
  process.exit(0);
}

fs.mkdirSync(out, { recursive: true });
let revisions = 0;
let adaptations = 0;
const director: Director = {
  name: "stand-in (scripts written in the session, not by the model)",
  simulated: true,
  write: async () => read(`${id}.json`),
  adapt: async (s, issues) => {
    adaptations++;
    const f = `${id}.a${adaptations}.json`;
    log(`director: asked to adapt (${issues.map((i) => i.detail).join("; ")})`);
    if (!fs.existsSync(path.join(scripts, f))) return s;
    log(`director: adaptation ${f}`);
    return read(f);
  },
  revise: async (s) => {
    revisions++;
    const f = `${id}.r${revisions}.json`;
    if (!fs.existsSync(path.join(scripts, f))) {
      log(`director: no revision ${f}; the same script goes back to the gate`);
      return s;
    }
    log(`director: revision ${f}`);
    return read(f);
  },
};
let looked = 0;
const reviewers: Reviewers = {
  name: "stand-in (answers written after looking at the frames, not by a model)",
  simulated: true,
  blindViewer: async () => {
    looked++;
    const f = path.join(scripts, `${id}.review.v${looked}.json`);
    if (!fs.existsSync(f)) return { business: "", problem: "", promise: "", action: "", confusing: [`no review for version ${looked} yet`] };
    return JSON.parse(fs.readFileSync(f, "utf8")).retelling;
  },
  judge: async () => {
    const f = path.join(scripts, `${id}.review.v${looked}.json`);
    if (!fs.existsSync(f)) return { understood: false, misleading: false, reasons: [`no review for version ${looked} yet`] };
    return JSON.parse(fs.readFileSync(f, "utf8")).judgement;
  },
  hebrew: async () => {
    const f = path.join(scripts, `${id}.review.v${looked}.json`);
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")).hebrew : { faults: [] };
  },
};
const t0 = Date.now();
const r = await directFilm({ brief, director, reviewers, outDir: out, log });
const summary = {
  id,
  status: r.status,
  file: r.file && path.relative(out, r.file),
  best: r.best?.n,
  explanation: r.explanation,
  versions: r.versions.map((v) => ({ n: v.n, pass: v.verdict?.pass ?? null, score: v.verdict?.score ?? null, faults: v.verdict?.faults ?? v.issues, removed: v.removed })),
  sounds: r.sounds,
  director: r.director,
  reviewers: r.reviewers,
  seconds: Math.round((Date.now() - t0) / 1000),
  paidCalls: 0,
};
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(summary, null, 1));
log(`done: ${r.status}${r.file ? ` → ${r.file}` : ""}`);
process.exit(0);
