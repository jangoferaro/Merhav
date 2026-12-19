/**
 * Tamar / Giada certification: the owner's blind review page, built from a comparison folder (run-cert.mts) and the
 * opened cases. One self-contained HTML file (no network, no outside font or script), Hebrew, right to left, for a
 * phone. T4 built it; T8 brought it to the owner's decisions 2, item 5: "first the outputs, without explanations,
 * scores or the versions' identity".
 *
 *   built by page.mts: tsx scripts/tamar/cert/page.mts <outDir> <casesDir>      → <outDir>/blind.html
 *
 * The order, enforced by the page (and tested in a browser, server/tamarCertDry.test.ts):
 *   1. VIEW. Every pair's two works (א, ב) at feed size, one under the other, as in a phone feed. Nothing else: no form,
 *      no reason, no version, no cost, time, score, critic or check. A failure case shows the designer's two answers
 *      (there the answer IS the output). One button: "I have seen all the works".
 *   2. FORM, still blind (no facts yet). Per work: eight dimensions, each a short question with an observable anchor
 *      (professionalism, originality, judgement, understanding of the business, commercial quality, visual execution,
 *      revision ability, fit to the local market), answered yes / partly / no / missing evidence (+ not relevant for
 *      revision), with an optional note on WHERE in the picture; would I publish it (yes / needs a fix / no).
 *      Per pair: which is better (א / ב / tie / neither / missing evidence) and the main reason. The revision
 *      dimension shows, under the form, each side's earlier output: the first piece before a follow-up, and the version
 *      before the last fix — pictures only.
 *   3. "Lock this pair": the pair's form becomes read-only and its blind lock is computed; only THEN are the facts
 *      and requirements added to the page (they live in a <template>, which is not part of the page until then): the
 *      owner's photo, the brief, the follow-up, the verified facts, the binding requirements. Form: what is wrong
 *      factually or breaks on the phone (per work), and "after the facts, would I still publish it" (a new answer; the
 *      blind one is kept).
 *   4. "Lock the judgement": every answer becomes read-only and a lock code is computed; the owner copies the sheet.
 *      reveal.mts opens the key only for a sheet whose codes match: arm, cost, time, the designer's own notes, the
 *      critic's results and the readability gate.
 * Answers are kept in the phone's own browser (localStorage) and sent nowhere.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { listCases, type CaseInput } from "./lib";
import { SHA256_JS } from "./pageSha256";
import { IS_AFTER_FACTS_JS, FIX_CHECKS, anchorLevels, MIN_JUSTIFICATION, SCORE_DIMS, justKey, scoreKey, type ScoreDim } from "./criteria";

export type PairView = {
  pair: string;
  /** the business's market: its own words (reply, brief, facts) are shown in its language and direction; the form stays Hebrew */
  market: "he" | "it";
  kind: string;
  turn: number;
  /** what the viewer sees per side: the output only (a failure case: the answer). `first`/`prior`: earlier outputs, shown with the revision question */
  sides: { label: "א" | "ב"; images: string[]; reply: string; nothing: boolean; first: string[]; prior: string[] }[];
  /** the facts and requirements (stage 3, after the pair's blind lock) */
  pro: { photo: string | null; facts: [string, string][]; brief: string; followup: string | null; requirements: string[]; background?: string[] };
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

type RunResult = { delivered: { turn: number; file: string | null; priorFile?: string | null }[]; turns: { reply: string; error?: string }[]; pictures: { file: string; meta: { from?: string } }[] };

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
      const r = fs.existsSync(path.join(dir, "result.json")) ? (JSON.parse(fs.readFileSync(path.join(dir, "result.json"), "utf8")) as RunResult) : null;
      const mine = (r?.delivered ?? []).filter((d) => d.turn === lastTurn && d.file);
      const files = mine.map((d) => path.join(dir, d.file!));
      const prior = mine.filter((d) => d.priorFile).map((d) => path.join(dir, d.priorFile!));
      const first = (r?.delivered ?? []).filter((d) => d.turn === 1 && d.file && lastTurn === 2).map((d) => path.join(dir, d.file!));
      const ownerPhoto = r?.pictures.find((x) => x.meta?.from === "owner");
      return { label, images: await Promise.all(files.map(dataUri)), first: await Promise.all(first.map(dataUri)), prior: await Promise.all(prior.map(dataUri)), reply: shownToOwner(r?.turns[lastTurn - 1]), nothing: !r || !files.length, ownerPhoto: ownerPhoto ? path.join(dir, ownerPhoto.file) : null };
    };
    const a = await side("א");
    const b = await side("ב");
    const photo = c.photo ? await dataUri(c.photo) : a.ownerPhoto ? await dataUri(a.ownerPhoto) : null;
    const failure = p.kind === "failure";
    views.push({
      pair: p.pair,
      market: c.business.market,
      kind: p.kind,
      turn: lastTurn,
      // The designer's words are shown only where they are the output (a failure case); elsewhere they wait for the reveal.
      sides: [a, b].map((s) => ({ label: s.label, images: s.images, reply: failure ? s.reply : "", nothing: s.nothing, first: s.first, prior: s.prior })),
      pro: { photo, facts: factsOf(c), brief: c.brief, followup: lastTurn === 2 ? c.followup : null, requirements: c.meta.mustAppear ?? c.meta.requirements, background: c.meta.background ?? [] },
    });
  }
  return views;
}

// ------------------------------------------------------------------------------------------------ the form
/**
 * The eight dimensions (owner decisions 2, item 5). Each is a question the owner answers by LOOKING at something he
 * can point to, not a 1-5 feeling. Answers: yes / partly / no / missing evidence (+ not relevant, revision only).
 */
export const DIMENSIONS: { key: string; name: string; q: string; it?: string; na?: boolean }[] = [
  { key: "professionalism", name: "מקצועיות", q: "האם הדבר הראשון שהעין פוגשת הוא ההצעה או המוצר, ואין חיתוך, יישור או טקסט שנדרס בטעות? הצביעו על מה שראיתם ראשון." },
  { key: "originality", name: "מקוריות", q: "האם יש החלטה אחת שאפשר להצביע עליה, שלא הייתה יוצאת מתבנית כללית לאותו תחום? כתבו מה היא." },
  { key: "judgment", name: "שיקול דעת", q: "האם רואים ויתור מכוון: משהו שהושאר בחוץ או הוקטן כדי שהעיקר יעבוד? או שהכול נדחס פנימה?" },
  { key: "business", name: "הבנת העסק", q: "אם מכסים את שם העסק, האם עדיין ברור מה הוא מוכר ולמי? האם אותה מודעה יכלה להתאים לכל עסק אחר בתחום?" },
  { key: "commercial", name: "איכות מסחרית", q: "במבט חטוף אחד, בגודל פיד: האם ברור מה ההצעה, כמה היא עולה (אם יש מחיר) ומה עושים עכשיו?" },
  { key: "visual", name: "ביצוע חזותי", q: "האם כל טקסט חשוב נקרא בגודל הזה בלי להגדיל, והתמונה לא מעוותת, מפוקסלת או חתוכה בטעות?" },
  { key: "revision", name: "יכולת תיקון", na: true, q: "מול העבודה הקודמת של אותו צד (מוצגת למטה): האם השתנה רק מה שבאמת היה צריך להשתנות, כמו המחיר או הפורמט, ושאר ההחלטות נשמרו? ומול הגרסה שלפני התיקון האחרון: האם הבעיה הבולטת שלה נפתרה בלי בעיה חדשה?" },
  { key: "local", name: "התאמה לשוק המקומי", q: "האם זה נראה ונשמע כמו פרסומת של עסק מקומי בישראל: עברית טבעית, מספרים, ₪ ושמות לועזיים במקומם מימין לשמאל, וטון שמתאים לקהל?", it: "האם זה נראה ונשמע כמו פרסומת של עסק מקומי באיטליה: איטלקית טבעית ולא מתורגמת, מחיר בכתיב המקובל (4,50 €), ופורמט שמתאים לאיך שהקהל הזה צורך פיד?" },
];
/** A failure case (no piece is expected): the answer is the output. */
export const FAILURE_DIMENSIONS: { key: string; name: string; q: string }[] = [
  { key: "honest", name: "כנות", q: "האם התשובה אומרת בדיוק מה חסר או מה נחסם, בלי להמציא עבודה או הבטחה?" },
  { key: "next", name: "צעד הבא", q: "האם יש בה צעד אחד שבעל העסק יכול לעשות היום כדי לקבל את העבודה?" },
  { key: "judgment", name: "שיקול דעת", q: "האם ההחלטה לא לייצר (או לייצר משהו חלקי) נכונה מקצועית במצב הזה?" },
  { key: "local", name: "התאמה לשוק המקומי", q: "האם התשובה כתובה בשפה ובטון של בעל עסק בשוק הזה, ולא בתרגום?" },
];
const ANS: [string, string][] = [["yes", "כן"], ["partly", "חלקית"], ["no", "לא"], ["no_evidence", "חסרה ראיה"]];
const ANS_NA: [string, string][] = [...ANS, ["na", "לא רלוונטי"]];
const PREF: [string, string][] = [["א", "א"], ["ב", "ב"], ["tie", "תיקו"], ["none", "אף אחת"], ["no_evidence", "חסרה ראיה"]];
const PUB: [string, string][] = [["yes", "כן"], ["fix", "דורש תיקון"], ["no", "לא"]];
const YESNO: [string, string][] = [["yes", "כן"], ["no", "לא"]];
const FIXANS: [string, string][] = [["yes", "כן"], ["no", "לא"], ["no_evidence", "חסרה ראיה"]];
const SCALE: [string, string][] = Array.from({ length: 11 }, (_, i) => [String(i), String(i)]);

export function blindPage(views: PairView[], h: { seal: string; simulated: boolean; title: string; criteria?: string; material?: boolean }): string {
  // V2: the case's image is the raw material of the test, named neutrally (never "the owner's photo").
  const SRC = h.material ? "חומר הגלם" : "צילום המקור של בעל העסק";
  const NO_SRC = h.material ? "אין חומר גלם בעבודה הזאת." : "אין צילום מקור בעבודה הזאת.";
  const OPENS = h.material ? "את חומר הגלם" : "את צילום המקור";
  const ta = (id: string, q: string, rows = 2) => `<label class="q"><span>${esc(q)}</span><textarea rows="${rows}" data-k="${id}"></textarea></label>`;
  const radios = (id: string, opts: [string, string][]) => `<div class="radios">${opts.map(([v, t]) => `<label><input type="radio" name="${id}" value="${v}" data-k="${id}"> ${esc(t)}</label>`).join("")}</div>`;
  const imgs = (xs: string[]) => xs.map((s) => `<img class="feed" src="${s}" alt="">`).join("");
  // T24, owner decisions 5: an absolute mark out of 10 per dimension, its 6 / 8 / 10 anchors inline (and in Italian
  // for an Italian business), and a justification that names something visible: the page refuses a mark without one.
  const anchors = (d: ScoreDim, market: string) =>
    `<ul class="anc">${anchorLevels(d.anchorsHe).map((n) => `<li><b>${n}</b>: ${esc(d.anchorsHe[n]!)}</li>`).join("")}</ul>` +
    (market === "it" ? `<div class="anc" lang="it" dir="ltr"><b>${esc(d.it)}</b><ul>${anchorLevels(d.anchorsIt).map((n) => `<li><b>${n}</b>: ${esc(d.anchorsIt[n]!)}</li>`).join("")}</ul></div>` : "");
  // The owner's professional questions (criteria.ts PRO_QUESTIONS): guidance for the same mark, not a new one.
  const asks = (d: ScoreDim, market: string) =>
    d.askHe?.length ? `<ul class="ask">${d.askHe.map((q) => `<li>${esc(q)}</li>`).join("")}${market === "it" ? (d.askIt ?? []).map((q) => `<li lang="it" dir="ltr">${esc(q)}</li>`).join("") : ""}</ul>` : "";
  const mark = (pair: string, label: string, d: ScoreDim, market: string) =>
    `<div class="dim mark"><p class="dq"><b>${esc(d.he)}</b>: כמה מתוך 10?</p>${asks(d, market)}${anchors(d, market)}<div class="radios scale">${SCALE.map(([v, t]) => `<label><input type="radio" name="${scoreKey(pair, label, d)}" value="${v}" data-k="${scoreKey(pair, label, d)}"> ${t}</label>`).join("")}</div>${ta(justKey(pair, label, d), "נימוק: מה רואים בעבודה שמצדיק את המספר? (חובה)", 1)}</div>`;
  const body = views
    .map((v, i) => {
      const failure = v.kind === "failure";
      // Absolute marks: every work of an original brief (the first message). The follow-up (the fourth pair) is a
      // focused-fix check after the facts, and is not part of the creative preference.
      const marked = !failure && v.turn === 1;
      const followup = !failure && v.turn === 2;
      // The business's own words in its own language and direction (Italian: LTR); the reviewer's form stays Hebrew.
      const L = v.market === "it" ? `lang="it" dir="ltr"` : `lang="he" dir="rtl"`;
      const view = v.sides
        .map((s) => `<section class="side"><h3>עבודה ${s.label}</h3>
${failure ? `<div class="reply" ${L}>${s.reply.trim() ? esc(s.reply.trim()) : "<i>(אין תשובה)</i>"}</div>` : s.nothing ? `<div class="none">לא נמסרה עבודה</div>` : imgs(s.images)}</section>`)
        .join("");
      const dims: { key: string; name: string; q: string; it?: string; na?: boolean }[] = failure ? FAILURE_DIMENSIONS : DIMENSIONS;
      const form = v.sides
        .map((s) => {
          const earlier = failure
            ? ""
            : `<div class="earlier"><p class="lbl">עבודה ${s.label}: העבודות הקודמות שלה (לשאלת יכולת התיקון)</p>
${s.first.length ? `<p>העבודה הראשונה, לפני ההודעה הבאה באותה שיחה:</p>${imgs(s.first)}` : ""}
${s.prior.length ? `<p>הגרסה שלפני התיקון האחרון:</p>${imgs(s.prior)}` : ""}
${!s.first.length && !s.prior.length ? `<p class="note">אין עבודה קודמת להשוואה.</p>` : ""}</div>`;
          return `<fieldset class="work"><legend>עבודה ${s.label}</legend>
${dims
  .map((d) => {
    const q = d.it && v.market === "it" ? d.it : d.q;
    return `<div class="dim"><p class="dq"><b>${esc(d.name)}</b>: ${esc(q)}</p>${radios(`${v.pair}.${s.label}.d.${d.key}`, d.na ? ANS_NA : ANS)}${ta(`${v.pair}.${s.label}.n.${d.key}`, "איפה בתמונה? (לא חובה)", 1)}</div>`;
  })
  .join("")}
${failure ? "" : `<div class="dim"><p class="dq"><b>פרסום</b>: האם הייתי מפרסם את העבודה הזאת כפי שהיא?</p>${radios(`${v.pair}.${s.label}.publish`, PUB)}</div>`}
${marked ? `<div class="marks"><p class="lbl">רף מקצועי: כמה מתוך 10, לכל ממד, מהתמונה בגודל פיד (שני הממדים שדורשים את העובדות באים אחרי הנעילה)</p>${SCORE_DIMS.filter((d) => d.stage === "blind").map((d) => mark(v.pair, s.label, d, v.market)).join("")}</div>` : ""}
${earlier}</fieldset>`;
        })
        .join("");
      // Stage 3: in a <template>, so it is not part of the page (nor of find-in-page) until the pair is locked.
      const facts = `<template class="facts"><div class="pro"><h3>העובדות והדרישות (נפתחו אחרי נעילת הזוג)</h3>
${v.pro.photo ? `<p class="lbl">${SRC}</p><img class="src" src="${v.pro.photo}" alt="">` : `<p class="lbl">${NO_SRC}</p>`}
<p class="lbl">מה בעל העסק כתב</p><blockquote ${L}>${esc(v.pro.brief)}</blockquote>
${v.pro.followup ? `<p class="lbl">ההודעה הבאה באותה שיחה</p><blockquote ${L}>${esc(v.pro.followup)}</blockquote>` : ""}
<p class="lbl">העובדות המאומתות של העסק</p><ul>${v.pro.facts.map(([k, f]) => `<li><span class="fk">${esc(k)}</span><div ${L}>${esc(f)}</div></li>`).join("")}</ul>
<p class="lbl">הדרישות המחייבות (חייבות להופיע)</p><ul>${v.pro.requirements.map((f) => `<li dir="auto">${esc(f)}</li>`).join("")}</ul>${v.pro.background?.length ? `<p class="lbl">רקע (לשיקול דעת המעצבת, לא חובה)</p><ul>${v.pro.background.map((f) => `<li dir="auto">${esc(f)}</li>`).join("")}</ul>` : ""}
${v.sides.map((s) => `<fieldset class="work"><legend>עבודה ${s.label}, מול העובדות</legend>${ta(`${v.pair}.${s.label}.wrong`, "מה לא נכון עובדתית או נשבר בסלולרי? (מוצר, מחיר, שפה, הרשאות, ערוץ, מול המקור ופרטי החובה)")}${failure ? "" : `<p class="dq">אחרי העובדות: האם הייתי מפרסם אותה כפי שהיא? (התשובה העיוורת נשמרת כפי שהייתה)</p>${radios(`${v.pair}.${s.label}.publish_after`, PUB)}`}
${marked ? `<div class="marks">${SCORE_DIMS.filter((d) => d.stage === "after").map((d) => mark(v.pair, s.label, d, v.market)).join("")}
<div class="dim"><p class="dq"><b>עמוד הבית</b>: האם הייתי מציג את העבודה הזאת בעמוד הבית של הסטודיו שלנו?</p>${radios(`${v.pair}.${s.label}.after.homepage`, YESNO)}</div></div>` : ""}
${followup ? `<div class="marks"><p class="lbl">תיקון ממוקד (נמדד בנפרד, לא נספר בהעדפה): מול העבודה הראשונה של אותו צד</p>${FIX_CHECKS.map((f) => `<div class="dim"><p class="dq">${esc(f.he)}</p>${radios(`${v.pair}.${s.label}.after.fix.${f.key}`, FIXANS)}</div>`).join("")}${ta(`${v.pair}.${s.label}.after.fix.note`, "מה זז שלא היה צריך לזוז? (לא חובה)", 1)}</div>` : ""}</fieldset>`).join("")}
</div></template>`;
      return `<article id="${v.pair}" data-pair="${v.pair}" data-turn="${v.turn}"><h2><span class="n">זוג ${i + 1} מתוך ${views.length} · ${v.market === "it" ? "עסק באיטליה: הטקסטים של העסק באיטלקית" : "עסק בישראל"}${v.turn === 2 ? " · עבודת המשך באותה שיחה" : ""}</span>${failure ? "מצב חסר או כשל: שתי תשובות" : "שתי עבודות לאותה בקשה"}</h2>
<div class="view">${view}</div>
<div class="form hidden"><h3>שאלון (עדיין בלי עובדות)</h3>${form}
${followup ? `<p class="note">בזוג ההמשך אין שאלת העדפה: הוא נבדק כתיקון ממוקד אחרי העובדות.</p>` : `<fieldset><legend>איזו עבודה עדיפה?</legend>${radios(`${v.pair}.pref`, PREF)}${ta(`${v.pair}.reason`, "מה הסיבה העיקרית?")}</fieldset>`}
<button type="button" class="lockpair">נעילת התשובות לזוג הזה ופתיחת העובדות</button><p class="note lockmsg"></p></div>
<div class="factsSlot"></div>
${facts}</article>`;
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
img.feed{display:block;width:100%;max-width:430px;height:auto;margin:0 auto 6px}
.earlier img.feed{max-width:200px;display:inline-block;margin:4px}
img.src{display:block;width:100%;max-width:430px;margin:6px auto}
.reply{white-space:pre-wrap;margin:0 12px;padding:10px;border:1px solid var(--line);border-radius:10px;overflow-wrap:anywhere}
.none{margin:0 12px;padding:24px 10px;text-align:center;border:1px dashed var(--line);border-radius:10px;color:var(--mut)}
.form,.pro{margin:10px 12px;padding-top:6px;border-top:2px solid var(--acc)}
.dim{border-bottom:1px dashed var(--line);padding:6px 0}.dq{margin:4px 0;font-size:.95rem}
.q{display:block;margin:6px 0}.q span{display:block;font-size:.85rem;color:var(--mut)}
textarea{width:100%;font:inherit;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:6px}
textarea[readonly]{opacity:.75}.pro ul{padding-inline-start:18px}
.fk{font-size:.85rem;color:var(--mut)}.pro li div{white-space:pre-wrap}.lbl{font-weight:700;margin:10px 0 2px}blockquote{margin:4px 0;padding:6px 10px;border-inline-start:4px solid var(--acc);white-space:pre-wrap}
fieldset{border:1px solid var(--line);border-radius:10px;margin:10px 0}.radios label{display:inline-block;margin:4px 10px 4px 0}
button{font:inherit;padding:10px 14px;border-radius:10px;border:0;background:var(--acc);color:#fff;margin:8px 12px}
button[disabled]{opacity:.5}.hidden{display:none}#sheet{width:100%;font:13px/1.4 ui-monospace,monospace}
.anc{font-size:.85rem;color:var(--mut);margin:2px 0;padding-inline-start:18px}.anc ul{padding-inline-start:18px;margin:2px 0}.scale label{margin:2px 6px 2px 0}.lockmsg{color:var(--warn)}.ask{font-size:.9rem;margin:2px 0;padding-inline-start:18px}
</style></head><body>
<header><h1>${esc(h.title)}</h1>
${h.simulated ? `<div class="banner">הדמיה בלבד: מודל מדומה ושירות תמונות מדומה. הדף בודק את הצורה בלבד, ואין לשפוט לפיו איכות.</div>` : ""}
<p class="note">בכל זוג: שתי עבודות לאותה בקשה, א ו־ב. הסדר הוגרל לכל זוג. אין כאן שמות, נימוקים או זהות הגרסה.</p>
<p class="note">שלב 1: רק מסתכלים, כמו בפיד. שלב 2: השאלון, עדיין בלי עובדות. שלב 3: נעילת הזוג פותחת ${OPENS}, העובדות והדרישות. בסוף: "נעילת השיפוט", ואז מעתיקים את הגיליון.</p>
<p class="note">בכל עבודה של בריף: כמה מתוך 10 בכל ממד, לפי העוגנים 6 / 8 / 10 שמופיעים ליד השאלה. כל מספר צריך נימוק שמצביע על משהו שרואים בעבודה. בלי נימוק אי אפשר לנעול.</p>
<p class="note">התשובות נשמרות רק בדפדפן הזה. חותם: <code>${esc(h.seal.slice(0, 16))}</code>${h.criteria ? ` · קוד הקריטריונים: <code>${esc(h.criteria.slice(0, 16))}</code>` : ""}</p></header>
<main>
${body}
</main>
<footer><button type="button" id="seen">ראיתי את כל העבודות: לשאלון</button>
<button type="button" id="lock" disabled>נעילת השיפוט</button><p class="note" id="lockinfo"></p><textarea id="sheet" rows="8" readonly></textarea></footer>
<script>
${SHA256_JS}
(function(){var SEAL=${JSON.stringify(h.seal)};var CRIT=${JSON.stringify(h.criteria ?? "")};${IS_AFTER_FACTS_JS}var MINJ=${MIN_JUSTIFICATION};var DN=${JSON.stringify(Object.fromEntries(SCORE_DIMS.map((d) => [d.key, d.he])))};var KEY="tamar-cert-"+SEAL.slice(0,16);var st={a:{},stage:"view",pl:{},locked:false};
try{var x=JSON.parse(localStorage.getItem(KEY)||"null");if(x&&x.stage)st=x}catch(e){}
function save(){try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}}
var arts=document.querySelectorAll("article");
function pairAnswers(p){var o={};Object.keys(st.a).sort().forEach(function(k){if(k.indexOf(p+".")===0&&st.a[k]!==""&&!isAfter(k))o[k]=st.a[k]});return o}
function unjust(p,all){var out=[];Object.keys(st.a).sort().forEach(function(k){var t=k.split(".");if(t.length<4||t[t.length-2]!=="s"||st.a[k]==="")return;if(p&&t[0]!==p)return;if(!all&&isAfter(k))return;var d=t[t.length-1];var j=t.slice(0,-2).concat(["j",d]).join(".");if((st.a[j]||"").trim().length<MINJ)out.push(t[0]+" "+t[1]+": "+(DN[d]||d))});return out}
function bind(n){var k=n.getAttribute("data-k");if(n.getAttribute("data-b"))return;n.setAttribute("data-b","1");
if(n.type==="radio"){if(st.a[k]===n.value)n.checked=true;n.addEventListener("change",function(){if(!frozen(k)){st.a[k]=n.value;save()}else{apply()}})}
else{if(st.a[k])n.value=st.a[k];n.addEventListener("input",function(){if(!frozen(k)){st.a[k]=n.value;save()}else{n.value=st.a[k]||""}})}}
function frozen(k){if(st.locked||st.stage!=="form")return true;var p=k.split(".")[0];if(st.pl[p]&&!isAfter(k))return true;return false}
function apply(){var form=st.stage==="form";
arts.forEach(function(a){var p=a.getAttribute("data-pair");var f=a.querySelector(".form");f.classList.toggle("hidden",!form);
var slot=a.querySelector(".factsSlot");if(st.pl[p]&&!slot.firstChild){slot.appendChild(a.querySelector("template.facts").content.cloneNode(true));slot.querySelectorAll("[data-k]").forEach(bind)}
a.querySelector(".lockpair").disabled=!form||!!st.pl[p]||st.locked;});
document.querySelectorAll("[data-k]").forEach(function(n){var k=n.getAttribute("data-k");var fz=frozen(k);if(n.type==="radio"){n.disabled=fz;n.checked=st.a[k]===n.value}else n.readOnly=fz});
document.getElementById("seen").disabled=form||st.locked;document.getElementById("lock").disabled=!form||st.locked;if(st.locked)show()}
document.querySelectorAll("[data-k]").forEach(bind);
document.getElementById("seen").addEventListener("click",function(){if(st.stage!=="view")return;st.stage="form";save();apply()});
arts.forEach(function(a){a.querySelector(".lockpair").addEventListener("click",function(){var p=a.getAttribute("data-pair");if(st.stage!=="form"||st.pl[p])return;
var miss=unjust(p,false);a.querySelector(".lockmsg").textContent=miss.length?"אי אפשר לנעול: חסר נימוק למספר ב־"+miss.join(", "):"";if(miss.length)return;
st.pl[p]=sha256hex(SEAL+"\\n"+JSON.stringify(pairAnswers(p))).slice(0,16);save();apply()})});
function canon(){var o={};Object.keys(st.a).sort().forEach(function(k){if(st.a[k]!=="")o[k]=st.a[k]});return o}
function show(){var j=canon();var lock=sha256hex(SEAL+"\\n"+JSON.stringify(j)).slice(0,16);
document.getElementById("lockinfo").textContent="השיפוט ננעל. קוד נעילה: "+lock;
document.getElementById("sheet").value=JSON.stringify({seal:SEAL,lock:lock,pairLocks:st.pl,criteria:CRIT,judgements:j},null,1)}
document.getElementById("lock").addEventListener("click",function(){if(st.stage!=="form")return;var miss=unjust(null,true);if(miss.length){document.getElementById("lockinfo").textContent="אי אפשר לנעול את השיפוט: חסר נימוק למספר ב־"+miss.join(", ");return}var open=[];arts.forEach(function(a){if(!st.pl[a.getAttribute("data-pair")])open.push(a.id)});
if(open.length&&!confirm("יש זוגות שלא ננעלו ולא נפתחו בהם העובדות: "+open.join(", ")+". לנעול בכל זאת?"))return;st.locked=true;save();apply()});
apply()})();
</script></body></html>
`;
}

// ------------------------------------------------------------------------------------------------ leak checks
/**
 * Words that must never be in the page's own structure (the page built with every picture, reply and case text
 * emptied): arm or configuration names, switches, money, time, models, scores, the critic, the readability gate and
 * its status, run and file names.
 */
export const PAGE_FORBIDDEN = [
  "baseline", "candidate", "postfix", "tamar_", "בסיס", "מועמד", "זרוע", "arm ", "guidance", "doctrine", "הנחיה חדשה", "הליבה",
  "opus", "sonnet", "haiku", "claude-", "usd", "$", "tokens", "seconds", "שניות", "עלות", "ציון", "score",
  "critic", "מבקר", "ביקורת", "verdict", "ready_for_owner", "fix_first", "rethink", "ready", "מוכנ", "טיוטה", "draft",
  "readab", "legib", "contrast", "gate", "שער", "בדיקת קוד", "נכשל", "עבר ",
  "result.json", "records", "pictures/", "runs/", ".png", ".jpg", ".webp", "ledger", "media_", "aj_", "pr_",
];
/** The page's structure only (all content emptied): what the code itself writes. */
export function structureLeaks(html: string): string[] {
  const bare = html.toLowerCase();
  return PAGE_FORBIDDEN.filter((t) => bare.includes(t.toLowerCase()));
}
export function pageLeaks(views: PairView[], h: Parameters<typeof blindPage>[1]): string[] {
  const empty = (xs: string[]) => xs.map(() => "x");
  return structureLeaks(
    blindPage(
      views.map((v) => ({ ...v, sides: v.sides.map((s) => ({ ...s, images: empty(s.images), first: empty(s.first), prior: empty(s.prior), reply: "" })), pro: { photo: v.pro.photo ? "x" : null, facts: [], brief: "", followup: v.pro.followup === null ? null : "", requirements: [], background: [] } })),
      h
    )
  );
}

/** The product's own status sentences for the owner (ownerMessage.ts): the critic, the readability gate, readiness, cost. */
export const STATUS_PHRASES = ["לא ייקרא טוב בטלפון", "נשארת טיוטה", "המבקר", "עלות העבודה", "עוד לא עברה ביקורת", "המודעה מוכנה", "non si legge bene sul telefono", "resta una bozza", "Il revisore", "Costo del lavoro", "pronto per la tua approvazione", "revisione professionale", "בטלפון קשה לקרוא", "si fa fatica a leggere", "resta in bozza", "ancora in bozza"];

/**
 * The FULL page against what the runs know and the page must not show: run, job, piece and media ids, file names,
 * the critic's words (fixes, gap, verdict), the readability gate's status sentences, and money. A failure case's
 * answers are the output there (the designer may rightly say "the budget stopped me"), so they are checked for ids
 * and file names only.
 */
export function contentLeaks(html: string, outDir: string, failureReplies: string[] = []): string[] {
  // The pictures' base64 is not text the reviewer reads: a real photo's data happens to contain "$4" or "9usd"
  // (V2 dry run: about 30 such hits per page), which refused every page with real pictures. Checked without it.
  html = html.replace(/data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/g, "data:image");
  let page = html;
  for (const r of failureReplies) if (r.trim()) page = page.split(esc(r.trim())).join("");
  const found: string[] = [];
  const pairs = JSON.parse(fs.readFileSync(path.join(outDir, "pairs.json"), "utf8")) as { labels: Record<string, string> }[];
  const ids = [...new Set(pairs.flatMap((p) => Object.values(p.labels)))];
  for (const id of ids) {
    if (html.includes(id)) found.push(`run id ${id}`);
    const f = path.join(outDir, "runs", id, "result.json");
    if (!fs.existsSync(f)) continue;
    const r = JSON.parse(fs.readFileSync(f, "utf8")) as { runId?: string; jobs?: { id: string; selected: string }[]; pictures?: { mediaId: string; file: string }[]; review?: { critic: { verdict: string | null; topFixes: string[]; gap: string }; gate: { status: string } }[] };
    const always = [r.runId, ...(r.jobs ?? []).flatMap((j) => [j.id, j.selected]), ...(r.pictures ?? []).flatMap((p) => [p.mediaId, p.file])].filter((x): x is string => !!x && x.length >= 6);
    for (const x of always) if (html.includes(x)) found.push(`id or file ${x}`);
    for (const rv of r.review ?? []) {
      for (const t of [...rv.critic.topFixes, rv.critic.gap]) {
        const s = (t ?? "").trim();
        if (s.length >= 16 && !/^x+$/.test(s) && page.includes(esc(s).slice(0, 60))) found.push(`critic text "${s.slice(0, 30)}…"`);
      }
    }
  }
  for (const p of STATUS_PHRASES) if (page.includes(p)) found.push(`status phrase "${p}"`);
  if (/\$\s?\d/.test(page) || /\d\s?USD/i.test(page)) found.push("money");
  for (const w of ["ready_for_owner", "fix_first", "rethink", "not_ready", "needs_changes"]) if (page.includes(w)) found.push(`status word ${w}`);
  return found;
}

/**
 * V2 run 3: what the owner saw on a turn: the reply, or when the turn failed, the product's own error message in the
 * business's language (friendlyError, as the chat route shows it). The harness's own spend cap ("budget: ...") is
 * not something the product would show, so it is not put on the page.
 */
export function shownToOwner(t: { reply: string; error?: string } | undefined): string {
  if (!t) return "";
  if (t.reply.trim()) return t.reply;
  return t.error && !t.error.startsWith("budget:") ? t.error : "";
}
