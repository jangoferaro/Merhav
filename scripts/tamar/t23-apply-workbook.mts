/**
 * Tamar track T23: apply the workbook reviewer's answers (exported by docs/agents-audit/tamar/T23/workbook-review/
 * review.html) to the Italian workbook, server/modules/studio/refs/lab-it. Dry by default: it checks every proposal
 * and prints what would change. --write changes the JSON files (only after the owner approves the review).
 *
 *   npx tsx scripts/tamar/t23-apply-workbook.mts --revisions=<giada-revisions.json> [--comments=<giada-review-comments.json>] [--write]
 *
 * Checks: the export was made against the current files (origine_sha256), each id exists, «prima» still equals the
 * current field (no silent overwrite), no Hebrew script, ₪ or Israeli place in «dopo». "da eliminare" verdicts are
 * listed, never applied: removing an item breaks the he/it id parity the drift test enforces (recall.test.ts), so a
 * removal is a decision for both workbooks.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const flag = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const WRITE = args.includes("--write");
const DIR = path.join(ROOT, "server/modules/studio/refs/lab-it");
const FILES = ["methods", "devices", "critique"] as const;
const rev = JSON.parse(fs.readFileSync(path.resolve(flag("revisions") ?? ""), "utf8")) as { origine_sha256: string; proposte: { id: string; area: string; prima: string; dopo: string; nota?: string }[] };
const comments = flag("comments") ? (JSON.parse(fs.readFileSync(path.resolve(flag("comments")!), "utf8")) as { items: { id: string; verdict: string | null; comment: string }[] }) : null;

const sha = crypto.createHash("sha256");
for (const f of FILES) sha.update(fs.readFileSync(path.join(DIR, `${f}.json`)));
const now = sha.digest("hex");
if (now !== rev.origine_sha256) console.warn(`warning: the export was made on ${rev.origine_sha256.slice(0, 12)}, the files are now ${now.slice(0, 12)}; «prima» is checked field by field`);

const data = Object.fromEntries(FILES.map((f) => [f, JSON.parse(fs.readFileSync(path.join(DIR, `${f}.json`), "utf8")) as Record<string, string>[]]));
const find = (id: string) => FILES.map((f) => ({ f, x: data[f].find((x) => x.id === id) })).find((r) => r.x);
const BAD = /[\u0590-\u05FF]|₪|Israele|Tel Aviv|Gerusalemme|Kinneret/;
let ok = 0, refused = 0;
for (const p of rev.proposte) {
  const r = find(p.id);
  const why = !r ? "unknown id" : BAD.test(p.dopo) ? "Hebrew script or Israeli context in the proposal" : p.area === "voce" ? "whole-item proposal: apply by hand, field by field" : !(p.area in r.x!) ? `no field ${p.area}` : r.x![p.area] !== p.prima ? "«prima» differs from the current text (changed since the export)" : "";
  if (why) {
    refused++;
    console.log(`REFUSED ${p.id}.${p.area}: ${why}`);
    continue;
  }
  ok++;
  console.log(`${WRITE ? "APPLY" : "would apply"} ${p.id}.${p.area}\n  - ${p.prima}\n  + ${p.dopo}`);
  if (WRITE) r!.x![p.area] = p.dopo.trim();
}
for (const c of comments?.items.filter((i) => i.verdict === "da eliminare") ?? []) console.log(`REMOVAL ASKED ${c.id} (not applied; decide for both workbooks): ${c.comment}`);
// The files' own layout: one item per line, ", " and ": " separators.
const line = (x: Record<string, string>) => `{${Object.entries(x).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(", ")}}`;
const serialize = (xs: Record<string, string>[]) => `[\n${xs.map((x) => `  ${line(x)}`).join(",\n")}\n]\n`;
for (const f of FILES) if (serialize(JSON.parse(fs.readFileSync(path.join(DIR, `${f}.json`), "utf8"))) !== fs.readFileSync(path.join(DIR, `${f}.json`), "utf8")) throw new Error(`${f}.json layout not reproduced; refusing to write`);
if (WRITE && ok) for (const f of FILES) fs.writeFileSync(path.join(DIR, `${f}.json`), serialize(data[f]));
console.log(`${ok} applicable, ${refused} refused${WRITE ? ", written" : " (dry run; --write to change the files)"}`);
