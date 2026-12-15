/**
 * 7D.10: the 7D.9 חרסית run replayed by code, with no model call: the same photo, Tamar's recorded process_image
 * recipes, her recorded compose document and her recorded fix (revise_layers changes), through the same steps the
 * tools run (repair → autofix → compose; applyChanges on the kept document → repair → autofix → compose).
 * Every stage is written out as evidence. Nothing in her documents is changed here.
 *   npx tsx scripts/studio-lab/phase7d10/replay.mts <photo.jpg> <result.json of the run> <out dir> [label]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [photoArg, resultArg, outArg, label = "replay"] = process.argv.slice(2);
const OUT = path.resolve(outArg);
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "replay7d10-"));
process.env.DATA_DIR = tmp;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.OPENAI_API_KEY;
const { ENV } = await import("../../../server/env");
ENV.dataDir = tmp;
const A = await import("../../../server/modules/visual/assets");
const O = await import("../../../server/modules/visual/ops");
const L = await import("../../../server/modules/visual/layers");
const R = await import("../../../server/modules/visual/docRepair");
const { fixDoc } = await import("../../../server/modules/design/autofix");
const sharp = (await import("sharp")).default;

const ws = "x7d10";
const run = JSON.parse(fs.readFileSync(resultArg, "utf8")) as { steps: { step: string; input?: Record<string, unknown>; out: string }[] };
const step = (n: string) => run.steps.find((s) => s.step === n)!;
const photo = await A.putAsset(ws, fs.readFileSync(photoArg), { origin: "upload", parents: [] });
const ids: Record<string, string> = {};
for (const s of run.steps.filter((s) => s.step === "process_image")) {
  const recipe = s.input!.steps as { op: string; params: Record<string, unknown> }[];
  const made = await O.runRecipe(ws, photo.id, recipe as never);
  const recorded = /Final asset ([0-9a-f]+)/.exec(s.out)?.[1] ?? "";
  ids[recorded] = made.at(-1)!.id;
}
const swap = (o: unknown): unknown => (Array.isArray(o) ? o.map(swap) : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "string" && ids[v] ? ids[v] : swap(v)])) : o);
const write = (n: string, v: unknown) => fs.writeFileSync(path.join(OUT, n), typeof v === "string" ? v : JSON.stringify(v, null, 2));

/** What renderDoc in visualTools.ts does, minus the critic and the database rows. */
async function render(doc: Record<string, unknown>, tag: string) {
  const rep = R.repairAndParse({ ...doc, width: 1080, height: 1350 }, L.LayerDoc);
  if (!rep.ok) throw new Error(`${tag}: not valid: ${JSON.stringify(rep.issues).slice(0, 400)}`);
  write(`${tag}-1-parsed.json`, rep.data);
  const fx = await fixDoc(ws, rep.data, "portrait");
  write(`${tag}-2-autofixed.json`, { applied: fx.applied, doc: fx.doc });
  const c = await L.compose(ws, fx.doc, tag);
  fs.writeFileSync(path.join(OUT, `${tag}.png`), A.getAsset(ws, c.asset.id)!.data);
  write(`${tag}-3-drawn.json`, c.probe.layers.map((l) => ({ id: l.id, drawn: { x0: Math.round(l.box.x0), y0: Math.round(l.box.y0), x1: Math.round(l.box.x1), y1: Math.round(l.box.y1) }, ink: l.text?.ink ? { y0: Math.round(l.text.ink.y0), y1: Math.round(l.text.ink.y1) } : undefined })));
  return { kept: fx.doc as unknown as Record<string, unknown>, probe: c.probe, notes: (c as { notes?: string[] }).notes ?? [] };
}

const compose = step("compose_layers").input!;
const before = await render(swap(compose.doc) as Record<string, unknown>, `${label}-original`);
const changes = (step("revise_layers").input!.changes as unknown[]).map(swap);
write(`${label}-fix-0-changes-as-sent.json`, changes);
const rc = R.repairChanges(changes);
const parsed = (rc.changes as unknown[]).map((c) => L.LayerChange.parse(c));
const { doc: patched, problems } = L.applyChanges(before.kept, parsed);
write(`${label}-fix-0-patched.json`, { problems, doc: patched });
const after = await render(patched, `${label}-fixed`);
// The measured outcome of every requested geometry change (requested box vs drawn box).
const req = (parsed.filter((c) => "set" in c) as { set: Record<string, unknown> }[]).map((c) => c.set).filter((s) => Array.isArray(s.box));
const drawn = new Map(after.probe.layers.map((l) => [l.id, l.box]));
const outcome = req.map((s) => {
  const [x, y, w, h] = s.box as number[];
  const d = drawn.get(s.id as string);
  return { id: s.id, requested: { x, y, w, h }, drawnTop: d ? Math.round(d.y0) : null, applied: d ? Math.abs(d.y0 - y) < 2 || !!s.rotate : null };
});
write(`${label}-fix-4-requested-vs-drawn.json`, outcome);
// 7D.11: the full measured check on the render (type sizes and the room between text blocks included).
const V = await import("../../../server/modules/visual/verifyFix");
const { textSpacing } = await import("../../../server/modules/visual/textSpacing");
const brandName = process.env.BRAND_NAME || undefined;
const measured = V.verifyChanges({ before: L.LayerDoc.parse(before.kept), beforeProbe: before.probe, changes: parsed, after: L.LayerDoc.parse(after.kept), afterProbe: after.probe, notes: after.notes, brandName });
write(`${label}-fix-5-measured.json`, { applied: measured.applied, notApplied: measured.notApplied, checks: measured.checks });
const flat = (ls: Record<string, unknown>[], m = new Map<string, Record<string, unknown> & { id: string }>()) => { for (const l of ls) { m.set(l.id as string, l as never); if (Array.isArray(l.children)) flat(l.children as never, m); } return m; };
const spacing = (d: { kept: Record<string, unknown>; probe: typeof after.probe }) => textSpacing(V.probeBlocks(d.probe, flat(d.kept.layers as never) as never), { canvasW: d.probe.width, brandName });
write(`${label}-fix-6-spacing.json`, { original: spacing(before), fixed: spacing(after) });
console.log(measured.text);
console.log(JSON.stringify({ label, problems, outcome: outcome.map((o) => `${o.id}: asked y=${o.requested.y}, drawn ${o.drawnTop}`) }, null, 1));
void sharp;
process.exit(0);
