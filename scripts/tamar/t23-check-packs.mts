/** Tamar track T23: opens both review packs in headless Chromium (390x844, deviceScaleFactor 1), answers a few items, reloads (kept in localStorage), exports and parses the JSON.
 *   npx tsx scripts/tamar/t23-check-packs.mts <T23 dir> <out dir> */
import fs from "node:fs";
import path from "node:path";
const { chromium } = await import("playwright-core");
const T23 = process.argv[2], OUT = process.argv[3];
fs.mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, acceptDownloads: true });
const log: string[] = [];
async function dl(page: any, sel: string, name: string) {
  const [d] = await Promise.all([page.waitForEvent("download"), page.click(sel)]);
  const f = path.join(OUT, name); await d.saveAs(f);
  if (d.suggestedFilename() !== name.replace(/^\d-/, "")) throw new Error(`download name ${d.suggestedFilename()}`);
  return JSON.parse(fs.readFileSync(f, "utf8"));
}
// 1. workbook pack
{
  const page = await ctx.newPage(); const errs: string[] = [];
  page.on("pageerror", (e: Error) => errs.push(e.message)); page.on("console", (m: any) => m.type() === "error" && errs.push(m.text()));
  await page.goto("file://" + path.join(T23, "workbook-review/review.html"));
  const n = await page.locator("details.item").count();
  const ids = await page.$$eval("details.item", (ds: any[]) => ds.map((d) => d.dataset.id));
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  await page.screenshot({ path: path.join(OUT, "workbook-top.png") });
  // answer two items: M001 small fix with a proposal on «question»; D049 remove
  const m = page.locator('details[data-id="M001"]'); await m.locator(":scope > summary").click();
  await m.locator('input[value="da correggere"]').check(); await m.locator("textarea[data-c]").fill("Più diretto.");
  await m.locator("select[data-f]").selectOption("question"); await m.locator("textarea[data-p]").fill("Quale azione deve avvenire oggi stesso?");
  await m.screenshot({ path: path.join(OUT, "workbook-item-M001.png") });
  const d = page.locator('details[data-id="D049"]'); await d.locator(":scope > summary").click({ force: true });
  await d.locator('input[value="da eliminare"]').check(); await d.locator("textarea[data-c]").fill("Esempio poco utile.");
  // persistence across reload
  await page.reload();
  const kept = await page.locator('details[data-id="M001"] input[value="da correggere"]').isChecked();
  const c = await dl(page, "#x", "1-giada-review-comments.json");
  const r = await dl(page, "#y", "2-giada-revisions.json");
  await page.selectOption("#f", "used");
  const used = await page.locator("details.item:visible").count();
  log.push(`workbook: ${n} items, unique ids ${new Set(ids).size}, scrollWidth ${sw} (viewport 390), errors ${errs.length} ${errs.join("|")}, kept after reload ${kept}, filter 'used' shows ${used}`);
  log.push(`  comments: pack ${c.pack}, items ${JSON.stringify(c.items)}`);
  log.push(`  revisions: keys ${Object.keys(r)}, proposte ${JSON.stringify(r.proposte)}`);
}
// 2. native pack
{
  const page = await ctx.newPage(); const errs: string[] = [];
  page.on("pageerror", (e: Error) => errs.push(e.message)); page.on("console", (m: any) => m.type() === "error" && errs.push(m.text()));
  await page.goto("file://" + path.join(T23, "native-review/revisione.html"));
  const n = await page.locator(".card").count();
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  const visible = await page.evaluate(() => document.body.innerText);
  const idLike = visible.match(/\b(G\d{3}|[MDC]\d{3}|Q\d{2}|design\.[a-z_.]+|TAMAR_GUIDANCE|\.ts:\d+)\b/g) ?? [];
  await page.screenshot({ path: path.join(OUT, "native-top.png") });
  const first = page.locator(".card").first();
  await first.locator('input[value="da correggere"]').check(); await first.locator('input[value="troppo formale"]').check();
  await first.locator("textarea[data-c]").fill("Un po’ lungo."); await first.locator("textarea[data-p]").fill("Non c’è ancora nessun annuncio.");
  await first.screenshot({ path: path.join(OUT, "native-card.png") });
  await page.locator(".card").nth(1).locator('input[value="ok"]').check();
  await page.reload();
  const out = await dl(page, "#x", "3-giada-native-review.json");
  log.push(`native: ${n} cards, scrollWidth ${sw}, errors ${errs.length} ${errs.join("|")}, ids or code names in visible text: ${idLike.length ? idLike.join(",") : "none"}`);
  log.push(`  export: pack ${out.pack}, items ${JSON.stringify(out.items)}, proposte ${JSON.stringify(out.revisions.proposte)}`);
}
await b.close();
fs.writeFileSync(path.join(OUT, "check.txt"), log.join("\n") + "\n");
console.log(log.join("\n"));
