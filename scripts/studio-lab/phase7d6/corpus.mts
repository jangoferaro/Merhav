/**
 * 7D.6: every layer document Tamar wrote in the paid runs (7D.4 acceptance, 7D.5 run 01, 7D.5-D run 02), read by the
 * 7D.5 repair (repairDoc, what those runs had) and by the 7D.6 repair (repairAndParse). No model call, no render.
 *   npx tsx scripts/studio-lab/phase7d6/corpus.mts
 */
import fs from "node:fs";
import path from "node:path";
const ROOT = path.resolve(import.meta.dirname, "../../..");
const L = await import("../../../server/modules/visual/layers");
const R = await import("../../../server/modules/visual/docRepair");
const SIZE: Record<string, [number, number]> = { post: [1080, 1080], portrait: [1080, 1350], story: [1080, 1920], reel_frame: [1080, 1920] };
type Doc = { source: string; tool: string; format: string; doc: Record<string, unknown> };
const docs: Doc[] = [];
const regress = path.join(ROOT, "docs/agents-audit/7d5/regress/inputs");
for (const f of fs.readdirSync(regress).filter((f) => f.includes("compose_layers"))) {
  const c = JSON.parse(fs.readFileSync(path.join(regress, f), "utf8"));
  const input = c.input ?? c;
  if (input.doc) docs.push({ source: `7D.4 ${f}`, tool: "compose_layers", format: input.format ?? "post", doc: input.doc });
}
for (const [label, file] of [["7D.5 run 01", "docs/agents-audit/7d5/accept/run/01/turn.json"], ["7D.5-D run 02", "docs/agents-audit/7d5/D/run02/turn.json"]]) {
  const t = JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
  for (const e of t.events ?? []) if (e.type === "tool" && e.name === "compose_layers" && e.input?.doc?.layers) docs.push({ source: `${label} t=${e.t}`, tool: e.name, format: e.input.format, doc: e.input.doc });
}
const rows = docs.map((d) => {
  const [w, h] = SIZE[d.format] ?? SIZE.post;
  const raw = { ...d.doc, width: w, height: h };
  const old = L.LayerDoc.safeParse(R.repairDoc(raw).doc);
  const now = R.repairAndParse(raw, L.LayerDoc);
  return { source: d.source, layers: (d.doc.layers as unknown[]).length, old: old.success ? "valid" : `refused (${old.error.issues.length} issue groups)`, new: now.ok ? `valid${now.notes.length ? ` after ${now.notes.length} code repair(s)` : ""}` : `refused: ${R.explainIssues(now.issues, now.doc).split("\n")[0]}`, repairs: now.notes };
});
const out = { note: "Every compose_layers document from the paid runs, as sent. old = the 7D.5 repair the runs had; new = the 7D.6 repair.", total: rows.length, validOld: rows.filter((r) => r.old === "valid").length, validNew: rows.filter((r) => r.new.startsWith("valid")).length, rows };
fs.mkdirSync(path.join(ROOT, "docs/agents-audit/7d6"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "docs/agents-audit/7d6/corpus.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ total: out.total, validOld: out.validOld, validNew: out.validNew }));
for (const r of rows) console.log(`${r.source} | ${r.layers} layers | old: ${r.old} | new: ${r.new}`);
