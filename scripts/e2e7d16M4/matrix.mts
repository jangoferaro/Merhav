// 7D.16-M4: flow × market × device table from the rows the browser runs wrote.
// usage: npx tsx scripts/e2e7d16M4/matrix.mts DIR_WITH_ROWS
import fs from "node:fs";
const dir = process.argv[2];
const rows = fs.readdirSync(dir).filter((f) => /^rows-m4-.*\.json$/.test(f)).flatMap((f) => JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8")).rows as { flow: string; market: string; device: string; pass: boolean }[]);
const cols = ["he/desktop", "he/iphone13", "he/android-small", "it/desktop", "it/iphone13", "it/android-small"];
const flows = [...new Set(rows.map((r) => r.flow))];
console.log(`| flow | ${cols.join(" | ")} |\n|---|${cols.map(() => "---").join("|")}|`);
for (const f of flows) {
  const cells = cols.map((c) => {
    const rs = rows.filter((r) => r.flow === f && `${r.market}/${r.device}` === c);
    if (!rs.length) return "–";
    const ok = rs.filter((r) => r.pass).length;
    return `${ok === rs.length ? "pass" : "FAIL"} ${ok}/${rs.length}`;
  });
  console.log(`| ${f} | ${cells.join(" | ")} |`);
}
const pass = rows.filter((r) => r.pass).length;
console.log(`\n${pass} pass, ${rows.length - pass} fail`);
