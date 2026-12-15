/**
 * 7D.5 part 5: a real local SAM 2.1 tiny cut-out of the חרסית pot photo (the owner's photo of the 7D.4 run), with
 * time and memory measured. Local only: no network, no money. The model files are read from SAM_MODEL_DIR.
 *
 *   SAM_MODEL_DIR=/path/to/sam2.1-tiny-int8/onnx npx tsx scripts/studio-lab/phase7d5/sam-pot.mts <photo.jpg>
 *
 * Writes docs/agents-audit/7d5/sam/: the cut-out on a checkerboard, the mask, and result.json.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

const photo = process.argv[2];
if (!photo || !fs.existsSync(photo)) throw new Error("usage: sam-pot.mts <photo.jpg>");
const out = path.resolve("docs/agents-audit/7d5/sam");
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sam-pot-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../../server/env");
ENV.dataDir = tmp;
const { openDb, setDb, db } = await import("../../../server/db");
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('pot','חרסית','he','pro',0)").run();
const A = await import("../../../server/modules/visual/assets");
const { samCutout, samFilesProblem, SAM_MODEL } = await import("../../../server/modules/visual/sam");

const filesProblem = await samFilesProblem(); // full check: sizes and sha256 of the pinned files
if (filesProblem) throw new Error(`SAM files: ${filesProblem}`);
const src = await A.putAsset("pot", fs.readFileSync(photo), { origin: "upload", parents: [] });
const rssBefore = process.memoryUsage().rss / 1e6;

// Box and points in % of the picture, read off the photo: the pot from lip to foot; keep its body and neck,
// remove the potter's hand at the right and the wheel under the foot.
const prompt = {
  box: { x: 18, y: 6, w: 66, h: 84 },
  points: [
    { x: 51, y: 65, keep: true },
    { x: 44, y: 30, keep: true },
    { x: 91, y: 50, keep: false },
    { x: 50, y: 95, keep: false },
  ],
};
const runs = [];
for (const label of ["cold (model loaded)", "warm (embedding reused)"]) {
  const r = await samCutout("pot", src.id, prompt);
  if (r.status !== "ok" && r.status !== "rough") throw new Error(`${label}: ${JSON.stringify(r)}`);
  runs.push({ label, status: r.status, ms: r.ms, edges: r.edges, quality: r.quality, cutout: r.asset.id, mask: r.mask.id });
}
const last = runs.at(-1)!;
const cut = A.getAsset("pot", last.cutout)!;
const mask = A.getAsset("pot", last.mask)!;
const W = 900;
const meta = await sharp(cut.data).metadata();
const H = Math.round((W * meta.height!) / meta.width!);
const tile = 24;
const board = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><pattern id="c" width="${tile * 2}" height="${tile * 2}" patternUnits="userSpaceOnUse"><rect width="${tile * 2}" height="${tile * 2}" fill="#fff"/><rect width="${tile}" height="${tile}" fill="#ddd"/><rect x="${tile}" y="${tile}" width="${tile}" height="${tile}" fill="#ddd"/></pattern></defs><rect width="100%" height="100%" fill="url(#c)"/></svg>`
);
const fg = await sharp(cut.data).resize(W, H).png().toBuffer();
await sharp(board).composite([{ input: fg }]).png().toFile(path.join(out, "pot-cutout.png"));
await sharp(mask.data).resize(W, H).png().toFile(path.join(out, "pot-mask.png"));
await sharp(photo).resize(W).jpeg({ quality: 82 }).toFile(path.join(out, "pot-photo.jpg"));
const result = {
  model: SAM_MODEL.name,
  revision: SAM_MODEL.revision,
  photo: { width: src.width, height: src.height, bytes: src.bytes, source: "the חרסית owner's photo of the 7D.4 run (input/02/photo.jpg)" },
  prompt,
  machine: { cpus: os.cpus().length, cpu: os.cpus()[0]?.model, totalMemMb: Math.round(os.totalmem() / 1e6), node: process.version },
  rssBeforeMb: Math.round(rssBefore),
  runs,
  at: new Date().toISOString(),
};
fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify(runs.map((r) => ({ label: r.label, status: r.status, ms: r.ms, edges: r.edges.grade, coverage: r.edges.coverage, score: r.quality?.score, perf: r.quality?.perf })), null, 2));
fs.rmSync(tmp, { recursive: true, force: true });
