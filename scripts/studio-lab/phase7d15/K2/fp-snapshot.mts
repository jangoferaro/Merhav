/**
 * 7D.15 K2: the studio fingerprint written to a scratch file only (never freeze.json), to compare before/after.
 *   npx tsx scripts/studio-lab/phase7d15/K2/fp-snapshot.mts <out.json> [<compare-with.json>]
 * With a second file: prints which files changed and whether the designer as the model sees it (system prompt and
 * tools, he and it) and the model settings are the same.
 */
import fs from "node:fs";
const [out, other] = process.argv.slice(2);
if (!out || /freeze\.json$/.test(out)) throw new Error("give a scratch output path (never freeze.json)");
const { fingerprint } = await import("../../phase7d4ad/fingerprint");
const fp = await fingerprint();
fs.writeFileSync(out, JSON.stringify(fp, null, 2));
if (other) {
  const b = JSON.parse(fs.readFileSync(other, "utf8")) as typeof fp;
  const changed = Object.keys({ ...b.files, ...fp.files }).filter((f) => b.files[f] !== fp.files[f]);
  const designerSame = JSON.stringify(b.designer) === JSON.stringify(fp.designer);
  const modelSame = JSON.stringify(b.model) === JSON.stringify(fp.model);
  console.log(JSON.stringify({ changedFiles: changed, designerPromptAndToolsSame: designerSame, modelSame }, null, 2));
} else console.log(fp.sha256);
process.exit(0);
