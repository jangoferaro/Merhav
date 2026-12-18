/**
 * Tamar certification (T4): the owner's blind review page, built from a comparison folder (run-cert.mts) and the
 * opened cases. One self-contained HTML file (no network, no outside font or script), Hebrew, right to left, for a phone.
 *
 *   tsx scripts/tamar/cert/page.mts <outDir> <casesDir>      → <outDir>/blind.html
 *
 * The order of Acceptance.md ("השוואה"), per pair:
 *   1. Blind: the two works (א, ב) at feed size, one under the other, as in a phone feed; no reasons, no names, no
 *      version, cost or time. A failure case shows Tamar's two answers instead (no piece is expected).
 *      Form: what I understood, the original decision, what makes me want it / what is generic (per work).
 *   2. "Done looking": the blind answers of this pair become read-only, and the professional material opens: the
 *      owner's photo, the facts, the brief, the follow-up, the binding requirements (and in a follow-up, each side's
 *      first piece, to check that nothing changed silently). Form: what is wrong or breaks on the phone (per work),
 *      which is better (א / ב / תיקו / אף אחת / חסרה ראיה), would I publish the chosen one (כן / דורש תיקון / לא) and why.
 *   3. "Lock": every answer becomes read-only and a lock code is computed over them; the owner copies the sheet.
 *      reveal.mts opens the key only for a sheet whose lock code matches (source vs result, status, cost, time).
 * Answers are kept in the phone's own browser (localStorage) and sent nowhere.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { listCases, type CaseInput } from "./lib";
import { SHA256_JS } from "./pageSha256";

export type PairView = {
  pair: string;
  /** the business's market: its own words (reply, brief, facts) are shown in its language and direction; the form stays Hebrew */
  market: "he" | "it";
  kind: string;
  /** what the blind viewer sees per side */
  sides: { label: "א" | "ב"; images: string[]; reply: string; nothing: boolean }[];
  /** the professional material (stage 2) */
  pro: { photo: string | null; facts: [string, string][]; brief: string; followup: string | null; requirements: string[]; firstPieces: { label: "א" | "ב"; images: string[] }[] };
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Re-encoded without any metadata (no file name, title or run id travels inside a picture). */
async function dataUri(file: string): Promise<string> {
  const b = await sharp(file).rotate().resize({ width: 1080, withoutEnlargement: true }).jpeg({ quality: 86 }).toBuffer();
  return `data:image/jpeg;base64,${b.toString("base64")}`;
}

/** [Hebrew label for the reviewer, the business's own words in its language] */
export function factsOf(c: CaseInput): [string, string][] {
  const b = c.business as Record<string, unknown> & { services?: { name: string; price?: string; duration?: string; notes?: string }[] };
  const l: [string, string][] = [["שם העסק", String(b.name)]];
  if (b.about) l.push(["על העסק", String(b.about)]);
  for (const s of b.services ?? []) l.push(["שירות", `${s.name}${s.price ? ` · ${s.price}` : ""}${s.duration ? ` · ${s.duration}` : ""}${s.notes ? ` · ${s.notes}` : ""}`]);
  const lab: Record<string, string> = { hours: "שעות", address: "כתובת", serviceArea: "אזור שירות", phone: "טלפון", website: "אתר", bookingInfo: "הזמנה", paymentMethods: "תשלום", neverPromise: "אסור להבטיח", otherPolicies: "מדיניות" };
  for (const [k, t] of Object.entries(lab)) if (typeof b[k] === "string" && b[k]) l.push([t, String(b[k])]);
  if (b.delivery) l.push(["מסירה", `${(b.delivery as { platform?: string }).platform ?? ""} · ${(b.delivery as { format?: string }).format ?? ""}`]);
  return l;
}

export async function collectPairs(outDir: string, casesDir: string): Promise<PairView[]> {
  const pairs = JSON.parse(fs.readFileSync(path.join(outDir, "pairs.json"), "utf8")) as { pair: string; case: string; kind: string; turn: number; labels: Record<"א" | "ב", string> }[];
  const cases = new Map(listCases(casesDir).map((c) => [c.meta.id, c]));
  const views: PairView[] = [];
  for (const p of pairs) {
    const c = cases.get(p.case);
    if (!c) throw new Error(`case ${p.case} is not in ${casesDir}`);
    const lastTurn = p.turn;
    const side = async (label: "א" | "ב") => {
      const dir = path.join(outDir, "runs", p.labels[label]);
      const r = fs.existsSync(path.join(dir, "result.json")) ? (JSON.parse(fs.readFileSync(path.join(dir, "result.json"), "utf8")) as { delivered: { turn: number; file: string | null }[]; turns: { reply: string }[]; pictures: { file: string; meta: { from?: string } }[] }) : null;
      const files = (r?.delivered ?? []).filter((d) => d.turn === lastTurn && d.file).map((d) => path.join(dir, d.file!));
      const first = (r?.delivered ?? []).filter((d) => d.turn === 1 && d.file && lastTurn === 2).map((d) => path.join(dir, d.file!));
      const ownerPhoto = r?.pictures.find((x) => x.meta?.from === "owner");
      return { label, images: await Promise.all(files.map(dataUri)), first: await Promise.all(first.map(dataUri)), reply: r?.turns[lastTurn - 1]?.reply ?? "", nothing: !r || !files.length, ownerPhoto: ownerPhoto ? path.join(dir, ownerPhoto.file) : null };
    };
    const a = await side("א");
    const b = await side("ב");
    const photo = c.photo ? await dataUri(c.photo) : a.ownerPhoto ? await dataUri(a.ownerPhoto) : null;
    views.push({
      pair: p.pair,
      market: c.business.market,
      kind: p.kind,
      sides: [a, b].map((s) => ({ label: s.label, images: s.images, reply: s.reply, nothing: s.nothing })),
      pro: { photo, facts: factsOf(c), brief: c.brief, followup: lastTurn === 2 ? c.followup : null, requirements: c.meta.requirements, firstPieces: lastTurn === 2 ? [a, b].map((s) => ({ label: s.label, images: s.first })) : [] },
    });
  }
  return views;
}

const Q_BLIND: [string, string][] = [
  ["understood", "מה הבנתי בלי תדרוך? מה העסק מציע, למי, ואיך ממשיכים?"],
  ["decision", "מה הפרט שבו הייתה למעצבת החלטה מקורית ומשמעותית? האם אפשר להצביע עליו בתמונה?"],
  ["desire", "מה גורם לי לרצות את ההצעה? מה נראה גנרי או זר לעסק?"],
];
const Q_PRO: [string, string][] = [["wrong", "מה לא נכון עובדתית או נשבר בסלולרי? (מוצר, מחיר, שפה, הרשאות, ערוץ, מול המקור ופרטי החובה)"]];
const PREF: [string, string][] = [["א", "א"], ["ב", "ב"], ["tie", "תיקו"], ["none", "אף אחת"], ["no_evidence", "חסרה ראיה"]];
const PUB: [string, string][] = [["yes", "כן"], ["fix", "דורש תיקון"], ["no", "לא"]];

export function blindPage(views: PairView[], h: { seal: string; simulated: boolean; title: string }): string {
  const ta = (id: string, q: string) => `<label class="q"><span>${esc(q)}</span><textarea rows="2" data-k="${id}"></textarea></label>`;
  const radios = (id: string, opts: [string, string][]) => `<div class="radios">${opts.map(([v, t]) => `<label><input type="radio" name="${id}" value="${v}" data-k="${id}"> ${esc(t)}</label>`).join("")}</div>`;
  const imgs = (xs: string[]) => xs.map((s) => `<img class="feed" src="${s}" alt="">`).join("");
  const body = views
    .map((v, i) => {
      const failure = v.kind === "failure";
      // The business's own words in its own language and direction (Italian: LTR); the reviewer's form stays Hebrew.
      const L = v.market === "it" ? `lang="it" dir="ltr"` : `lang="he" dir="rtl"`;
      const sides = v.sides
        .map(
          (s) => `<section class="side"><h3>עבודה ${s.label}</h3>
${failure ? `<div class="reply" ${L}>${s.reply.trim() ? esc(s.reply.trim()) : "<i>(אין תשובה)</i>"}</div>` : s.nothing ? `<div class="none">לא נמסרה עבודה</div>` : imgs(s.images)}
<div class="stage1">${Q_BLIND.map(([k, q]) => ta(`${v.pair}.${s.label}.${k}`, q)).join("")}</div>
<div class="stage2 hidden">${Q_PRO.map(([k, q]) => ta(`${v.pair}.${s.label}.${k}`, q)).join("")}</div></section>`
        )
        .join("");
      const pro = `<div class="pro stage2 hidden"><h3>חומרי המקור (לבודק המקצועי)</h3>
${v.pro.photo ? `<p class="lbl">צילום המקור של בעל העסק</p><img class="src" src="${v.pro.photo}" alt="">` : `<p class="lbl">אין צילום מקור בעבודה הזאת.</p>`}
<p class="lbl">מה בעל העסק כתב</p><blockquote ${L}>${esc(v.pro.brief)}</blockquote>
${v.pro.followup ? `<p class="lbl">ההודעה הבאה באותה שיחה</p><blockquote ${L}>${esc(v.pro.followup)}</blockquote>` : ""}
<p class="lbl">העובדות המאומתות של העסק</p><ul>${v.pro.facts.map(([k, f]) => `<li><span class="fk">${esc(k)}</span><div ${L}>${esc(f)}</div></li>`).join("")}</ul>
<p class="lbl">הדרישות המחייבות</p><ul>${v.pro.requirements.map((f) => `<li dir="auto">${esc(f)}</li>`).join("")}</ul>
${v.pro.firstPieces.length ? `<p class="lbl">העבודה הראשונה של כל צד, לפני העדכון</p>${v.pro.firstPieces.map((s) => `<p>${s.label}:</p>${s.images.length ? imgs(s.images) : "<i>(אין)</i>"}`).join("")}` : ""}
<fieldset><legend>איזו גרסה עדיפה?</legend>${radios(`${v.pair}.pref`, PREF)}</fieldset>
<fieldset><legend>האם הייתי מפרסם את הגרסה שבחרתי כפי שהיא?</legend>${radios(`${v.pair}.publish`, PUB)}${ta(`${v.pair}.reason`, "מה הסיבה העיקרית?")}</fieldset></div>`;
      return `<article id="${v.pair}" data-pair="${v.pair}"><h2><span class="n">זוג ${i + 1} מתוך ${views.length} · ${v.market === "it" ? "עסק באיטליה: הטקסטים של העסק באיטלקית" : "עסק בישראל"}</span>${failure ? "מצב חסר או כשל: שתי תשובות" : "שתי עבודות לאותה בקשה"}</h2>
${sides}
<button type="button" class="done1">סיימתי את הצפייה העיוורת בזוג הזה</button>
${pro}</article>`;
    })
    .join("\n");
  return `<!DOCTYPE html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(h.title)}</title>
<style>
:root{color-scheme:light dark;--bg:#fbfaf7;--fg:#1d1d1f;--mut:#6b6b70;--card:#fff;--line:#e3e1dc;--acc:#2f5d8a;--warn:#a1361b}
@media (prefers-color-scheme:dark){:root{--bg:#121214;--fg:#ececef;--mut:#a0a0a8;--card:#1c1c20;--line:#2e2e34;--acc:#8fb7e0;--warn:#f08a6c}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.55 system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
header,footer{padding:14px}h1{font-size:1.2rem;margin:0 0 6px}.note{color:var(--mut);font-size:.92rem;margin:4px 0}
.banner{background:var(--warn);color:#fff;padding:10px 12px;border-radius:10px;font-weight:600;margin:8px 0}
article{margin:12px 0;padding:12px 0;background:var(--card);border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
h2{font-size:1.05rem;margin:0 12px 8px}.n{display:block;color:var(--mut);font-size:.85rem;font-weight:500}
h3{margin:12px 12px 6px;font-size:1rem;color:var(--acc)}
img.feed{display:block;width:100%;max-width:480px;height:auto;margin:0 auto 6px}
img.src{display:block;width:100%;max-width:480px;margin:6px auto}
.reply{white-space:pre-wrap;margin:0 12px;padding:10px;border:1px solid var(--line);border-radius:10px;overflow-wrap:anywhere}
.none{margin:0 12px;padding:24px 10px;text-align:center;border:1px dashed var(--line);border-radius:10px;color:var(--mut)}
.q{display:block;margin:8px 12px}.q span{display:block;font-size:.9rem;color:var(--mut)}
textarea{width:100%;font:inherit;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:6px}
textarea[readonly]{opacity:.75}
.pro{margin:10px 12px;padding-top:6px;border-top:2px solid var(--acc)}.pro ul{padding-inline-start:18px}
.fk{font-size:.85rem;color:var(--mut)}.pro li div{white-space:pre-wrap}.lbl{font-weight:700;margin:10px 0 2px}blockquote{margin:4px 0;padding:6px 10px;border-inline-start:4px solid var(--acc);white-space:pre-wrap}
fieldset{border:1px solid var(--line);border-radius:10px;margin:10px 0}.radios label{display:inline-block;margin:4px 10px 4px 0}
button{font:inherit;padding:10px 14px;border-radius:10px;border:0;background:var(--acc);color:#fff;margin:8px 12px}
button[disabled]{opacity:.5}.hidden{display:none}#sheet{width:100%;font:13px/1.4 ui-monospace,monospace}
</style></head><body>
<header><h1>${esc(h.title)}</h1>
${h.simulated ? `<div class="banner">הדמיה בלבד: מודל מדומה ושירות תמונות מדומה. הדף בודק את הצורה בלבד, ואין לשפוט לפיו איכות.</div>` : ""}
<p class="note">בכל זוג: שתי עבודות לאותה בקשה, א ו־ב. הסדר הוגרל לכל זוג. אין כאן שמות, נימוקים, עלויות או זהות הגרסה.</p>
<p class="note">שלב 1: מסתכלים כמו בפיד ועונים. שלב 2: "סיימתי את הצפייה העיוורת" פותח את צילום המקור, העובדות והדרישות, ותשובות שלב 1 נעולות לשינוי. בסוף: "נעילת השיפוט", ואז מעתיקים את הגיליון.</p>
<p class="note">התשובות נשמרות רק בדפדפן הזה. חותם: <code>${esc(h.seal.slice(0, 16))}</code></p></header>
<main>
${body}
</main>
<footer><button type="button" id="lock">נעילת השיפוט</button><p class="note" id="lockinfo"></p><textarea id="sheet" rows="8" readonly></textarea></footer>
<script>
${SHA256_JS}
(function(){var SEAL=${JSON.stringify(h.seal)};var KEY="tamar-cert-"+SEAL.slice(0,16);var st={a:{},done:{},locked:false};
try{var x=JSON.parse(localStorage.getItem(KEY)||"null");if(x)st=x}catch(e){}
function save(){try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}}
var arts=document.querySelectorAll("article");
function apply(){arts.forEach(function(a){var p=a.getAttribute("data-pair");var d=!!st.done[p];
a.querySelectorAll(".stage2").forEach(function(n){n.classList.toggle("hidden",!d)});
a.querySelectorAll(".stage1 textarea").forEach(function(t){t.readOnly=d||st.locked});
a.querySelector(".done1").disabled=d;});
document.querySelectorAll("[data-k]").forEach(function(n){if(st.locked){n.readOnly=true;n.disabled=n.type==="radio"?true:n.disabled}});
document.getElementById("lock").disabled=st.locked;if(st.locked)show()}
document.querySelectorAll("[data-k]").forEach(function(n){var k=n.getAttribute("data-k");
if(n.type==="radio"){if(st.a[k]===n.value)n.checked=true;n.addEventListener("change",function(){if(!st.locked){st.a[k]=n.value;save()}})}
else{if(st.a[k])n.value=st.a[k];n.addEventListener("input",function(){if(!st.locked){st.a[k]=n.value;save()}})}});
arts.forEach(function(a){a.querySelector(".done1").addEventListener("click",function(){st.done[a.getAttribute("data-pair")]=true;save();apply()})});
function canon(){var o={};Object.keys(st.a).sort().forEach(function(k){if(st.a[k]!=="")o[k]=st.a[k]});return o}
function show(){var j=canon();var lock=sha256hex(SEAL+"\\n"+JSON.stringify(j)).slice(0,16);
document.getElementById("lockinfo").textContent="השיפוט ננעל. קוד נעילה: "+lock;
document.getElementById("sheet").value=JSON.stringify({seal:SEAL,lock:lock,judgements:j},null,1)}
document.getElementById("lock").addEventListener("click",function(){var open=[];arts.forEach(function(a){if(!st.done[a.getAttribute("data-pair")])open.push(a.id)});
if(open.length&&!confirm("יש זוגות שלא עברו לשלב 2: "+open.join(", ")+". לנעול בכל זאת?"))return;st.locked=true;save();apply()});
apply()})();
</script></body></html>
`;
}

/** Words that must never be in the page's own structure: arm names, money, time, models, guidance. */
export const PAGE_FORBIDDEN = ["baseline", "candidate", "בסיס", "מועמד", "זרוע", "arm ", "guidance", "doctrine", "הנחיה חדשה", "opus", "sonnet", "haiku", "claude-", "usd", "$", "tokens", "seconds", "שניות", "עלות", "ציון"];
/** Leak check: the page built with every picture, reply and case text emptied must contain none of the words. */
export function pageLeaks(views: PairView[], h: Parameters<typeof blindPage>[1]): string[] {
  const bare = blindPage(
    views.map((v) => ({ ...v, sides: v.sides.map((s) => ({ ...s, images: s.images.map(() => "x"), reply: "" })), pro: { photo: v.pro.photo ? "x" : null, facts: [], brief: "", followup: v.pro.followup === null ? null : "", requirements: [], firstPieces: v.pro.firstPieces.map((s) => ({ ...s, images: s.images.map(() => "x") })) } })),
    h
  ).toLowerCase();
  return PAGE_FORBIDDEN.filter((t) => bare.includes(t.toLowerCase()));
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const [outArg, casesArg] = process.argv.slice(2);
  const outDir = path.resolve(outArg);
  const run = JSON.parse(fs.readFileSync(path.join(outDir, "run.json"), "utf8")) as { dry: boolean; keySha256: string };
  const views = await collectPairs(outDir, path.resolve(casesArg));
  const h = { seal: run.keySha256, simulated: run.dry, title: "תמר · השוואה עיוורת של עבודות" };
  const leaks = pageLeaks(views, h);
  if (leaks.length) {
    console.error(`refused: the page structure names ${leaks.join(", ")}`);
    process.exit(2);
  }
  const html = blindPage(views, h);
  // No run folder id may reach the page (they are what the sealed key maps to the arms).
  const ids = (JSON.parse(fs.readFileSync(path.join(outDir, "pairs.json"), "utf8")) as { labels: Record<string, string> }[]).flatMap((p) => Object.values(p.labels));
  const named = ids.filter((id) => html.includes(id));
  if (named.length) {
    console.error(`refused: the page names run ids ${named.join(", ")}`);
    process.exit(2);
  }
  fs.writeFileSync(path.join(outDir, "blind.html"), html);
  console.log(JSON.stringify({ page: path.join(outDir, "blind.html"), pairs: views.length }));
}
