/**
 * 7D.9 readiness, step 1 (free, no key): the designer, the pipeline's fix step, the owner message, the Harsit
 * runner and its trimmed inputs must be exactly what was frozen (phase7d4ad/freeze.json). Exit 0 only if they are.
 *   npx tsx scripts/studio-lab/phase7d9/check-freeze.mts <out.json>
 */
import fs from "node:fs";
import path from "node:path";

const here = path.resolve(import.meta.dirname, "../phase7d4ad");
const frozen = JSON.parse(fs.readFileSync(path.join(here, "freeze.json"), "utf8")) as { sha256: string; files: Record<string, string> };
const { fingerprint } = await import("../phase7d4ad/fingerprint");
const now = await fingerprint();
const changed = Object.keys({ ...frozen.files, ...now.files }).filter((f) => frozen.files[f] !== now.files[f]);
const ok = now.sha256 === frozen.sha256 && changed.length === 0;
fs.writeFileSync(process.argv[2] ?? "freeze-check.json", JSON.stringify({ ok, frozen: frozen.sha256, now: now.sha256, changed, model: now.model, checkedAt: new Date().toISOString() }, null, 2));
console.log(`freeze ${ok ? "matches" : "DOES NOT match"} (${now.sha256.slice(0, 12)})${changed.length ? ` changed: ${changed.join(", ")}` : ""}`);
process.exit(ok ? 0 : 1);
