/**
 * 7D.10 part 7: no lab is shut down before every piece of evidence is downloaded and checked.
 *
 *   in the lab, when a run ends:   npx tsx scripts/studio-lab/phase7d10/evidence.mts manifest <results dir>
 *     writes <results dir>/manifest.json: every file with its size and sha256 (the manifest is sealed with the rest).
 *   here, after the sealed download: npx tsx scripts/studio-lab/phase7d10/evidence.mts check <downloaded dir>
 *     every file of the manifest must be there with the same size and sha256, and the run's record must be whole:
 *     result.json with full step outputs (none cut at a fixed length), every critique with its blind answer and
 *     judgement, the ledger. Exit 0 only then; the lab may be restored and put to sleep only after exit 0.
 *
 * 7D.9: the step log cut every output at 4,000 characters (the critique stopped mid-word) and the database was in
 * a temporary folder lost on the redeploy. Both are now refused here.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const [mode, dirArg] = process.argv.slice(2);
const dir = path.resolve(dirArg ?? ".");
const walk = (d: string, base = d): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name), base) : [path.relative(base, path.join(d, e.name))]));
const sha = (f: string) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

if (mode === "manifest") {
  const files = walk(dir).filter((f) => f !== "manifest.json").sort();
  const manifest = { at: new Date().toISOString(), files: files.map((f) => ({ path: f, bytes: fs.statSync(path.join(dir, f)).size, sha256: sha(path.join(dir, f)) })) };
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`manifest: ${files.length} files`);
  process.exit(0);
}
if (mode !== "check") {
  console.error("usage: evidence.mts manifest|check <dir>");
  process.exit(2);
}
const problems: string[] = [];
const mf = path.join(dir, "manifest.json");
if (!fs.existsSync(mf)) problems.push("no manifest.json: the lab did not list its files, so nothing proves the download is whole");
const manifest = fs.existsSync(mf) ? (JSON.parse(fs.readFileSync(mf, "utf8")) as { files: { path: string; bytes: number; sha256: string }[] }) : { files: [] };
for (const f of manifest.files) {
  const p = path.join(dir, f.path);
  if (!fs.existsSync(p)) problems.push(`missing: ${f.path}`);
  else if (fs.statSync(p).size !== f.bytes || sha(p) !== f.sha256) problems.push(`different from the lab's copy: ${f.path}`);
}
const results = manifest.files.filter((f) => path.basename(f.path) === "result.json").map((f) => path.join(dir, f.path));
for (const r of results) {
  if (!fs.existsSync(r)) continue;
  const j = JSON.parse(fs.readFileSync(r, "utf8")) as { dry?: boolean; steps?: { step: string; out: string }[]; critiques?: { round: number }[]; critiquesFull?: { round: number; blind: unknown; judgement: unknown }[]; ledger?: unknown[] };
  const name = path.relative(dir, r);
  const lens = (j.steps ?? []).map((s) => s.out.length);
  if (lens.some((n) => n === 4000)) problems.push(`${name}: a step output is exactly 4,000 characters (cut, as in 7D.9)`);
  if (!j.critiquesFull || (j.critiques ?? []).length !== j.critiquesFull.length) problems.push(`${name}: the critiques are not all kept whole`);
  for (const c of j.critiquesFull ?? []) if (!c.blind || !c.judgement) problems.push(`${name}: critique round ${c.round} is missing its blind answer or its judgement`);
  if (!j.dry && !(j.ledger ?? []).length) problems.push(`${name}: no ledger of the paid calls`);
}
if (!results.length) problems.push("no result.json in the manifest");
const out = { ok: problems.length === 0, files: manifest.files.length, problems };
console.log(JSON.stringify(out, null, 2));
process.exit(out.ok ? 0 : 1);
