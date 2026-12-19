/**
 * The owner's blind review page (CLI). The page, its order and its leak checks are in blind.ts.
 *
 *   tsx scripts/tamar/cert/page.mts <outDir> <casesDir>      → <outDir>/blind.html
 *
 * Refuses to write the page when its structure names an arm, a switch, money, time, a model, a score, the critic, the
 * readability gate or a file (pageLeaks), or when the full page carries a run, job, piece or media id, a file name,
 * the critic's words, the product's status sentences or money (contentLeaks).
 *
 * T24: before anyone looks, it freezes the pass criteria (criteria.ts: the eight absolute minimums, the 6 / 8 / 10
 * anchors, the deterioration rule, the homepage rule, the focused-fix check) in <outDir>/criteria.json, and prints the
 * criteria's code on the page. reveal.mts computes pass / fail per criterion against THAT file and refuses when the
 * criteria in the code changed after the page was built. A report only: the owner decides.
 */
import fs from "node:fs";
import path from "node:path";
import { blindPage, collectPairs, contentLeaks, pageLeaks } from "./blind";
import { criteriaDoc, criteriaSha } from "./criteria";

{
  const [outArg, casesArg] = process.argv.slice(2);
  const outDir = path.resolve(outArg);
  const run = JSON.parse(fs.readFileSync(path.join(outDir, "run.json"), "utf8")) as { dry: boolean; keySha256: string; market?: string; set?: string };
  const views = await collectPairs(outDir, path.resolve(casesArg));
  const title = run.market === "it" ? "Giada · השוואה עיוורת של עבודות (איטליה)" : "תמר · השוואה עיוורת של עבודות (ישראל)";
  const crit = criteriaSha();
  // V2: the case's image is named neutrally on the page ("חומר הגלם").
  const h = { seal: run.keySha256, simulated: run.dry, title, criteria: crit, ...(run.set === "v2" ? { material: true } : {}) };
  const leaks = pageLeaks(views, h);
  if (leaks.length) {
    console.error(`refused: the page structure names ${leaks.join(", ")}`);
    process.exit(2);
  }
  const html = blindPage(views, h);
  const content = contentLeaks(html, outDir, views.filter((v) => v.kind === "failure").flatMap((v) => v.sides.map((s) => s.reply)));
  if (content.length) {
    console.error(`refused: the page would show ${content.join(", ")}`);
    process.exit(2);
  }
  // Pre-registration: the criteria are fixed in the comparison's folder before the first look (never overwritten).
  const critFile = path.join(outDir, "criteria.json");
  const doc = JSON.stringify({ market: run.market ?? null, sha256: crit, criteria: criteriaDoc() }, null, 2);
  if (fs.existsSync(critFile) && (JSON.parse(fs.readFileSync(critFile, "utf8")) as { sha256: string }).sha256 !== crit) {
    console.error("refused: this comparison's criteria were frozen with other values; the criteria cannot change once a page was built");
    process.exit(2);
  }
  fs.writeFileSync(critFile, doc);
  fs.writeFileSync(path.join(outDir, "blind.html"), html);
  console.log(JSON.stringify({ page: path.join(outDir, "blind.html"), pairs: views.length, criteria: crit.slice(0, 16), market: run.market ?? null }));
}
