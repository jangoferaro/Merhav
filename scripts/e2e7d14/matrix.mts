// 7D.14-T5: the flow x language x device table from the rows the browser runs wrote.
// usage: npx tsx scripts/e2e7d14/matrix.mts SHOTS_DIR
import fs from "node:fs";

const dir = process.argv[2];
const cols = ["he-desktop", "he-iphone13", "he-android-small", "it-desktop", "it-iphone13", "it-android-small"];
type Row = { flow: string; check: string; pass: boolean; detail?: string };
const data: Record<string, Row[]> = {};
for (const c of cols) {
  const f = `${dir}/rows-${c}.json`;
  if (fs.existsSync(f)) data[c] = (JSON.parse(fs.readFileSync(f, "utf8")) as { rows: Row[] }).rows;
}
const flows = [...new Set(Object.values(data).flat().map((r) => r.flow))];
const cell = (rows: Row[] | undefined) => {
  if (!rows?.length) return "–";
  const ok = rows.filter((r) => r.pass).length;
  return ok === rows.length ? `pass ${ok}/${rows.length}` : `**FAIL** ${ok}/${rows.length}`;
};
console.log(`| flow | ${cols.join(" | ")} |`);
console.log(`|---|${cols.map(() => "---").join("|")}|`);
for (const f of flows) console.log(`| ${f} | ${cols.map((c) => cell(data[c]?.filter((r) => r.flow === f))).join(" | ")} |`);
const all = Object.values(data).flat();
console.log(`\nTotal: ${all.filter((r) => r.pass).length} pass, ${all.filter((r) => !r.pass).length} fail, ${all.length} checks.`);
const checks = [...new Set(all.filter((r) => r.flow !== "screens").map((r) => `${r.flow} · ${r.check}`))];
console.log(`\nChecks per run (${checks.length}, plus one "screens" check per page visited):\n`);
for (const c of checks) console.log(`- ${c}`);
for (const r of all.filter((x) => !x.pass)) console.log(`\nFAIL ${r.flow} · ${r.check} · ${r.detail ?? ""}`);
