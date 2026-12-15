/**
 * 7D.5 regression: replay the layer documents Tamar sent in the 7D.4 acceptance run (01 פריים חוזר,
 * 02 חרסית, 03 Scorza), locally and free, through the current engine: schema repair and explanation,
 * the bidi isolation, the technical check, and the code autofix (fixDoc). Before/after pictures and
 * findings go to docs/agents-audit/7d5/regress/out. No model call; nothing is edited by hand.
 *
 *   npx tsx scripts/studio-lab/phase7d5/replay.mts [photos dir]
 *
 * The run's cut-outs and processed pictures stayed on the lab server: every picture id is mapped to the
 * business's own photo (said in the result), which is enough for the type, layout and contrast checks.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const IN = path.join(ROOT, "docs/agents-audit/7d5/regress/inputs");
const OUT = path.join(ROOT, "docs/agents-audit/7d5/regress/out");
const PHOTOS = process.argv[2] ?? "/home/user/Merhav-staging/scripts/studio-lab/phase7d4ad/input";
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "replay-7d5-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../../server/env");
ENV.dataDir = tmp;
const A = await import("../../../server/modules/visual/assets");
const L = await import("../../../server/modules/visual/layers");
const { repairDoc, repairChanges, explainIssues } = await import("../../../server/modules/visual/docRepair");
const { inspectPage } = await import("../../../server/modules/studio/render");
const { techCheck } = await import("../../../server/modules/design/techCheck");
const { fixDoc } = await import("../../../server/modules/design/autofix");
const sharp = (await import("sharp")).default;

const FORMATS = { post: { w: 1080, h: 1080 }, portrait: { w: 1080, h: 1350 } } as const;
type Call = { file: string; tool: string; input: Record<string, any> };
const report: Record<string, unknown>[] = [];

function remap(o: unknown, to: string): unknown {
  if (Array.isArray(o)) return o.map((x) => remap(x, to));
  if (o && typeof o === "object") return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, k === "assetId" ? to : remap(v, to)]));
  return o;
}

for (const biz of ["01", "02", "03"]) {
  const ws = `replay_${biz}`;
  const photo = await A.putAsset(ws, await sharp(path.join(PHOTOS, biz, "photo.jpg")).rotate().resize(1600, 1600, { fit: "inside" }).jpeg().toBuffer(), { origin: "upload", parents: [] });
  const calls: Call[] = fs.readdirSync(IN).filter((f) => f.startsWith(biz + "-")).sort((a, b) => Number(a.split("-")[1]) - Number(b.split("-")[1])).map((f) => ({ file: f, tool: f.replace(/^\d+-\d+-|\.json$/g, ""), input: JSON.parse(fs.readFileSync(path.join(IN, f), "utf8")) }));
  let last: { format: keyof typeof FORMATS; doc: Record<string, unknown> } | null = null;
  let n = 0;
  for (const c of calls) {
    n++;
    let raw: Record<string, unknown>;
    let format: keyof typeof FORMATS;
    const notes: string[] = [];
    if (c.tool === "compose_layers") {
      format = c.input.format;
      raw = remap(c.input.doc, photo.id) as Record<string, unknown>;
    } else {
      if (!last) { report.push({ biz, call: c.file, result: "revise before any compose: skipped" }); continue; }
      format = last.format;
      const rc = repairChanges(c.input.changes);
      notes.push(...rc.notes);
      const ch = (rc.changes as unknown[]).map((x) => L.LayerChange.safeParse(x));
      const bad = ch.map((x, i) => (x.success ? null : `change ${i}: ${explainIssues(x.error.issues, (rc.changes as unknown[])[i])}`)).filter(Boolean);
      if (bad.length) { report.push({ biz, call: c.file, result: "changes not valid", explain: bad }); continue; }
      const applied = L.applyChanges(last.doc, ch.map((x) => x.data!));
      raw = remap(applied.doc, photo.id) as Record<string, unknown>;
      if (applied.problems.length) notes.push(...applied.problems);
    }
    const size = FORMATS[format];
    const asSent = L.LayerDoc.safeParse({ ...raw, width: size.w, height: size.h });
    const rep = repairDoc({ ...raw, width: size.w, height: size.h });
    notes.push(...rep.notes);
    const parsed = L.LayerDoc.safeParse(rep.doc);
    const entry: Record<string, unknown> = { biz, call: c.file, format, sentValid: asSent.success, schemaBefore: asSent.success ? null : explainIssues(asSent.error.issues, { ...raw, width: size.w, height: size.h }), repairs: notes };
    if (!parsed.success) { entry.result = "still not valid after repair"; entry.explain = explainIssues(parsed.error.issues, rep.doc); report.push(entry); continue; }
    last = { format, doc: rep.doc as Record<string, unknown> };
    const before = await inspectPage(L.compile(ws, parsed.data).html, size.w, size.h);
    const techBefore = techCheck(before, size, format, { intent: parsed.data.intent });
    const fx = await fixDoc(ws, parsed.data, format);
    const tag = `${biz}-${String(n).padStart(2, "0")}`;
    fs.writeFileSync(path.join(OUT, `${tag}-before.png`), before.image);
    fs.writeFileSync(path.join(OUT, `${tag}-after.png`), fx.ins.image);
    entry.before = techBefore.map((f) => `[${f.severity}] ${f.check}: ${f.detail}`);
    entry.autofix = { applied: fx.applied, rounds: fx.rounds, stopped: fx.stopped };
    entry.after = fx.tech.map((f) => `[${f.severity}] ${f.check}: ${f.detail}`);
    report.push(entry);
    console.log(`${tag} ${c.tool}: before ${techBefore.filter((f) => f.severity === "block").length}B/${techBefore.filter((f) => f.severity === "warn").length}W → after ${fx.tech.filter((f) => f.severity === "block").length}B/${fx.tech.filter((f) => f.severity === "warn").length}W (${fx.stopped})`);
  }
}
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ note: "every picture id mapped to the business's own photo (the run's cut-outs stayed on the lab server)", report }, null, 1));
process.exit(0);
