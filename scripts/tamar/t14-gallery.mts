/**
 * T14 A: a self-contained, phone-friendly gallery of the readability fixtures (images embedded as data URIs).
 * Reads docs/agents-audit/tamar/T14/readability/fixtures.json and img/, writes gallery.html next to them.
 * Usage: npx tsx scripts/tamar/t14-gallery.mts [dir]
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const dir = path.resolve(process.argv[2] ?? "docs/agents-audit/tamar/T14/readability");
const data = JSON.parse(fs.readFileSync(path.join(dir, "fixtures.json"), "utf8")) as { fixtures: Record<string, any>[] };
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
async function uri(rel: string | null, phone: boolean) {
  if (!rel) return "";
  const buf = fs.readFileSync(path.join(dir, rel));
  // Full size as JPEG (smaller file); the phone-size picture as rendered (PNG, 390 px wide).
  return phone ? `data:image/png;base64,${buf.toString("base64")}` : `data:image/jpeg;base64,${(await sharp(buf).jpeg({ quality: 82 }).toBuffer()).toString("base64")}`;
}
const VERDICT: Record<string, string> = { draft: "טיוטה (חסום)", warning: "אזהרה", "ready-eligible": "עובר את השער" };
const cls = (v: string) => (v === "draft" ? "d" : v === "warning" ? "w" : "r");
const runs = (rs: any[] = []) => `<table><tr><th>טקסט</th><th>גופן</th><th>אפקטיבי</th><th>משקל</th><th>ניגודיות</th></tr>${rs.map((r) => `<tr><td dir="auto">${esc(r.text.slice(0, 40))}</td><td>${r.font}</td><td>${r.eff ?? ""}</td><td>${r.wght ?? ""}</td><td>${r.contrast ?? "-"}</td></tr>`).join("")}</table>`;

const cards: string[] = [];
for (const f of data.fixtures) {
  const im = f.images ?? {};
  const before = f.gateBefore ?? { verdict: "-", findings: [] };
  const after = f.gateAfter;
  cards.push(`<section id="${esc(f.name)}">
<h2>${esc(f.name)} <span class="m">${esc(f.market)} · ${esc(f.format)} · ${esc(f.path)}</span></h2>
<p class="c">${(f.covers ?? []).map(esc).join(" · ")}</p>
<div class="pics">
<figure><figcaption>לפני תיקון אוטומטי, גודל מלא</figcaption><img loading="lazy" src="${await uri(im.before, false)}"></figure>
<figure class="ph"><figcaption>לפני, בגודל פיד בטלפון (390px)</figcaption><img loading="lazy" src="${await uri(im.beforePhone, true)}"></figure>
${im.after ? `<figure><figcaption>אחרי התיקון האוטומטי (מה שנשמר כטיוטה)</figcaption><img loading="lazy" src="${await uri(im.after, false)}"></figure><figure class="ph"><figcaption>אחרי, בגודל פיד</figcaption><img loading="lazy" src="${await uri(im.afterPhone, true)}"></figure>` : ""}
</div>
<p><b>שער לפני:</b> <span class="v ${cls(before.verdict)}">${esc(VERDICT[before.verdict] ?? before.verdict)}</span></p>
<ul dir="ltr">${before.findings.map((x: string) => `<li>${esc(x)}</li>`).join("") || "<li>no finding</li>"}</ul>
<p><b>תיקון אוטומטי (קוד, בלי מודל):</b> <span dir="ltr">${esc(f.autofix)}</span></p>
${after ? `<p><b>שער אחרי:</b> <span class="v ${cls(after.verdict)}">${esc(VERDICT[after.verdict] ?? after.verdict)}</span></p><ul dir="ltr">${after.findings.map((x: string) => `<li>${esc(x)}</li>`).join("") || "<li>no finding</li>"}</ul>` : ""}
<p><b>מה בעל העסק קורא:</b></p><pre dir="auto">${esc(f.ownerMessage)}</pre>
<details><summary>ערכים שנמדדו (לפני)</summary>${runs(f.measuredBefore)}</details>
${f.measuredAfter ? `<details><summary>ערכים שנמדדו (אחרי)</summary>${runs(f.measuredAfter)}</details>` : ""}
${f.bidi ? `<details><summary>סדר התווים על המסך (bidi)</summary><pre dir="ltr">${esc(JSON.stringify(f.bidi, null, 1))}</pre></details>` : ""}
${f.designerSees ? `<details><summary>מה המעצבת קיבלה מהכלי</summary><pre dir="ltr">${esc(f.designerSees)}</pre></details>` : ""}
</section>`);
}
const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>T14 קריאות בפיד: גלריית הוכחות (עברית ואיטלקית)</title>
<style>body{font-family:system-ui,-apple-system,"Segoe UI",Arial,sans-serif;margin:0;padding:12px;background:#f6f4ef;color:#1c1a17;line-height:1.45}h1{font-size:1.3rem}h2{font-size:1.05rem;margin:0 0 4px}.m{font-weight:400;color:#666;font-size:.85rem}section{background:#fff;border-radius:10px;padding:12px;margin:0 0 16px;box-shadow:0 1px 3px #0001}.pics{display:flex;flex-wrap:wrap;gap:8px}figure{margin:0;flex:1 1 300px;max-width:540px}figure.ph{flex:0 0 auto;max-width:390px}figure img{width:100%;height:auto;border:1px solid #ddd}figure.ph img{width:195px}@media(min-width:800px){figure.ph img{width:390px}}figcaption{font-size:.8rem;color:#555}.v{padding:1px 8px;border-radius:9px;color:#fff}.d{background:#b03a2e}.w{background:#c98a14}.r{background:#2e7d4f}ul{font-size:.8rem}pre{white-space:pre-wrap;background:#f3efe6;padding:8px;border-radius:6px;font-size:.82rem}table{border-collapse:collapse;font-size:.78rem}td,th{border:1px solid #ddd;padding:2px 5px}.c{color:#444;font-size:.85rem}</style></head><body>
<h1>T14 · קריאות בפיד · ${data.fixtures.length} מקרים · מנוע הרינדור האמיתי (Chromium)</h1>
<p>כל תמונה נוצרה מקומית, בלי מודל ובלי עלות. "עובר את השער" אינו "מוכן": מוכן דורש גם ביקורת מקצועית. תמונות הטלפון מוקטנות לרוחב 390px כמו פיד אינסטגרם.</p>
<p>${data.fixtures.map((f) => `<a href="#${esc(f.name)}">${esc(f.name)}</a>`).join(" · ")}</p>
${cards.join("\n")}
</body></html>`;
fs.writeFileSync(path.join(dir, "gallery.html"), html);
console.log(`gallery.html ${(html.length / 1e6).toFixed(1)} MB`);
