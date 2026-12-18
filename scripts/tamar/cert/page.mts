/**
 * The owner's blind review page (CLI). The page, its order and its leak checks are in blind.ts.
 *
 *   tsx scripts/tamar/cert/page.mts <outDir> <casesDir>      → <outDir>/blind.html
 *
 * Refuses to write the page when its structure names an arm, a switch, money, time, a model, a score, the critic, the
 * readability gate or a file (pageLeaks), or when the full page carries a run, job, piece or media id, a file name,
 * the critic's words, the product's status sentences or money (contentLeaks).
 */
import fs from "node:fs";
import path from "node:path";
import { blindPage, collectPairs, contentLeaks, pageLeaks } from "./blind";

{
  const [outArg, casesArg] = process.argv.slice(2);
  const outDir = path.resolve(outArg);
  const run = JSON.parse(fs.readFileSync(path.join(outDir, "run.json"), "utf8")) as { dry: boolean; keySha256: string; market?: string };
  const views = await collectPairs(outDir, path.resolve(casesArg));
  const title = run.market === "it" ? "Giada · השוואה עיוורת של עבודות (איטליה)" : "תמר · השוואה עיוורת של עבודות (ישראל)";
  const h = { seal: run.keySha256, simulated: run.dry, title };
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
  fs.writeFileSync(path.join(outDir, "blind.html"), html);
  console.log(JSON.stringify({ page: path.join(outDir, "blind.html"), pairs: views.length }));
}
