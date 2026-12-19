// T10: build CAPABILITIES.he.md, capabilities.json and CAPABILITIES.html from data.mjs.
import fs from "node:fs";
import path from "node:path";
import { ROWS, AREAS } from "./data.mjs";

const OUT = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });
const ST = { measured: "נמדד", code: "נקרא בקוד", unverified: "לא אומת" };
const FL = { fixed_on: "תוקן מאחורי המתג (T11)", unkept: "הבטחה שלא מתקיימת", unreached: "קיים ולא מגיע אליה", market_diff: "הבדל בין השווקים", gap: "פער מקצועי" };
const MK = { he: "תמר (he)", it: "Giada (it)" };
const PATHS = [["chat", "צ'אט בעלים"], ["reduced", "מצומצם"], ["economy", "חסכוני"]];

// ---------------------------------------------------------------- JSON
const json = {
  title: "Tamar (he) and Giada (it): capability table",
  base: "claude/stoic-babbage-5od09h @ 7fdeb1c + T11",
  columns: ["promise: what is promised to the business owner", "code: what is actually available", "stage: at which stage", "access: what the designer actually receives (per path, switch off/on)", "sim: what was proven in simulation", "real: what requires a real test", "blocked: what is still blocked"],
  switches: { off: "production default: TAMAR_GUIDANCE and TAMAR_POSTFIX_LOOK unset", on: "TAMAR_GUIDANCE=apply + TAMAR_POSTFIX_LOOK=apply" },
  paths: {
    chat: "owner-chat path (runAgentTurn): owner -> designer, and owner -> CEO -> CMO -> designer",
    reduced: "runPipeline (plan, concepts, produce, critic, one fix). Called only from scripts; no customer route calls it",
    economy: "runPipeline with STUDIO_TRACK=professional, ROUTES_PROVEN=design_critic_blind, CONCEPT_PHOTO=0, PIPELINE_FIXES=1",
  },
  status_legend: { measured: "captured or tested in this work (scripted model)", code: "read in code", unverified: "not verified" },
  evidence: {
    capture: "CAPTURE_SEED=7 CAPTURE_LOCALE=he|it [TAMAR_GUIDANCE=apply TAMAR_POSTFIX_LOOK=apply] npx tsx scripts/tamar/capture.mts <out> --only=chat-owner-direct,chat-ceo-delegated,pipeline-off,pipeline-economy,pipeline-cap-060",
    analysis: "evidence/analyse.mjs -> evidence/reach.json",
    tests: "npx vitest run server/profession server/tamarT5 server/tamarT1 server/modules/design/tests/{readability,visualTools,adJob}.test.ts server/preservation.test.ts server/visual.test.ts server/pipeline7d8.test.ts: 11 files, 162 tests pass",
    t11: "T11: capture re-run on the T11 tree (he, it; off, on; + chat-price-profile, chat-price-said); docs/agents-audit/tamar/T11/evidence/stages.json; server/profession/design/carry.test.ts",
  },
  areas: AREAS,
  capabilities: ROWS,
};
fs.writeFileSync(path.join(OUT, "capabilities.json"), JSON.stringify(json, null, 1));

// ---------------------------------------------------------------- Markdown (phone: short cells)
const esc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const tag = (s) => `[${ST[s]}]`;
const acc = (a) => PATHS.map(([k, n]) => `**${n}** כבוי: ${a[k + "_off"]} / דלוק: ${a[k + "_on"]}`).join("<br>") + (a.note ? `<br>הערה: ${a.note}` : "");
let md = `# תמר ו-Giada: טבלת יכולות

בסיס: \`7fdeb1c\` + תיקוני T11. עבודה מקומית, מודל מדומה בלבד, בלי הוצאה. **אין כאן טענה שמי מהן מוכנה.**

**איך לקרוא:** לכל יכולת שורה לתמר (he) ושורה ל-Giada (it). העמודות (החלטות הבעלים 3, סעיף 3): מה מובטח לבעל העסק, מה זמין בפועל, באיזה שלב, מה מקבלת המעצבת בפועל, מה הוכח בהדמיה, מה מחייב מבחן אמיתי, מה עדיין חסום.

**סימון:** [נמדד] = נלכד או נבדק כאן · [נקרא בקוד] · [לא אומת].

**מסלולים:**
- **צ'אט בעלים**: המסלול האמיתי. הבעלים מדבר איתה ישירות, או דרך המנכ"לית והשיווק.
- **מצומצם**: \`runPipeline\`. **נקרא רק מסקריפטים, ואף מסלול של לקוח לא מגיע אליו.**
- **חסכוני**: המצומצם בהגדרות החיסכון.

**מתגים:**
- "כבוי" = ברירת המחדל במוצר.
- "דלוק" = \`TAMAR_GUIDANCE=apply\` וגם \`TAMAR_POSTFIX_LOOK=apply\`.

**האימות:** \`scripts/tamar/capture.mts\` הורץ 4 פעמים: he ו-it, כבוי ודלוק, 5 תרחישים בכל ריצה. הסיכום ב-\`evidence/reach.json\`. בנוסף רצו 162 בדיקות.

**T11:** הלכידה הורצה שוב על העץ של T11 (he ו-it, כבוי ודלוק, ועוד שני תרחישי פנייה שנייה: \`chat-price-profile\`, \`chat-price-said\`). כבוי: 0 בקשות שונות. התוצאות לפי שלב ב-\`docs/agents-audit/tamar/T11/evidence/stages.json\`; הבדיקה \`server/profession/design/carry.test.ts\`.

**דגלים:** ${Object.values(FL).join(" · ")}.

`;
for (const [area, name] of Object.entries(AREAS)) {
  md += `## ${name}\n\n| יכולת | שוק | מובטח לבעל העסק | זמין בפועל | שלב | מה מקבלת המעצבת | הוכח בהדמיה | מחייב מבחן אמיתי | עדיין חסום |\n|---|---|---|---|---|---|---|---|---|\n`;
  for (const r of ROWS.filter((x) => x.area === area)) {
    const fl = r.flags.map((f) => FL[f]).join(", ");
    for (const m of ["he", "it"]) {
      const c = r.markets[m];
      md += `| ${m === "he" ? `**${r.id} ${esc(r.title)}**${fl ? `<br>דגל: ${fl}` : ""}` : "״"} | ${MK[m]} | "${esc(c.promise.quote)}"<br>${esc(c.promise.source)} ${tag(c.promise.status)} | ${esc(c.code.text)}<br>\`${c.code.files.join("`, `")}\` ${tag(c.code.status)} | ${esc(c.stage.text)} ${tag(c.stage.status)} | ${esc(acc(c.access))} ${tag(c.access.status)} | ${esc(c.sim.text)}${c.sim.tests.length ? `<br>\`${c.sim.tests.join("`, `")}\`` : ""} ${tag(c.sim.status)} | ${esc(c.real.text)} ${tag(c.real.status)} | ${esc(c.blocked.text)} ${tag(c.blocked.status)} |\n`;
    }
  }
  md += "\n";
}
const flagged = (f) => ROWS.filter((r) => r.flags.includes(f)).map((r) => `- **${r.id} ${r.title}**`).join("\n");
md += `## דגלים

### תוקן מאחורי המתג ב-T11
${flagged("fixed_on")}

### הבטחות שלא מתקיימות
${flagged("unkept")}

### קיים ולא מגיע אליה
${flagged("unreached")}

### פערים מקצועיים
${flagged("gap")}

### הבדלים בין השווקים
${flagged("market_diff")}

**עוד הבדלים שנמדדו:**
- ההנחיות של Giada בצ'אט ארוכות יותר: 6,866 תווים, לעומת 5,796 אצל תמר.
- בהנחיות של Giada יש משפט דקדוק עברי מכלל השפה המשותף (I-10).
- ל-Giada אין שליפה עם גזעים ואין ספר סטודיו. ספר הסטודיו עברי ושייך לשוק he בלבד.
- תמר מקבלת כרטיס מקומי (\`mixed_script\`). ל-Giada אין כרטיס מקומי.
- הניסוח האיטלקי עדיין מחכה לביקורת חיצונית (T7).
- \`productFacts\` קיים בעברית בלבד.

**מה נמדד זהה בשני השווקים:**
- אותם שלבים.
- אותו מספר תמונות בכל שלב.
- אותם סוגי ידע בכל שלב.
`;
fs.writeFileSync(path.join(OUT, "CAPABILITIES.he.md"), md);

// ---------------------------------------------------------------- HTML
const h = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const badge = (s) => `<span class="b ${s}">${ST[s]}</span>`;
let cards = "";
for (const [area, name] of Object.entries(AREAS)) {
  cards += `<h2 data-area="${area}">${h(name)}</h2>`;
  for (const r of ROWS.filter((x) => x.area === area)) {
    for (const m of ["he", "it"]) {
      const c = r.markets[m];
      const statuses = [c.promise.status, c.code.status, c.stage.status, c.access.status, c.sim.status, c.real.status, c.blocked.status];
      cards += `<article data-m="${m}" data-area="${area}" data-st="${[...new Set(statuses)].join(" ")}" data-fl="${r.flags.join(" ")}">
<header><b>${r.id}</b> ${h(r.title)} <span class="mk ${m}">${MK[m]}</span>${r.flags.map((f) => `<span class="fl">${FL[f]}</span>`).join("")}</header>
<dl>
<dt>1. מובטח לבעל העסק ${badge(c.promise.status)}</dt><dd><q>${h(c.promise.quote)}</q><small>${h(c.promise.source)}</small></dd>
<dt>2. זמין בפועל ${badge(c.code.status)}</dt><dd>${h(c.code.text)}<small>${c.code.files.map(h).join(" · ")}</small></dd>
<dt>3. שלב ${badge(c.stage.status)}</dt><dd>${h(c.stage.text)}</dd>
<dt>4. מה מקבלת המעצבת ${badge(c.access.status)}</dt><dd><table><tr><th></th><th>כבוי</th><th>דלוק</th></tr>${PATHS.map(([k, n]) => `<tr><th>${n}</th><td>${h(c.access[k + "_off"])}</td><td>${h(c.access[k + "_on"])}</td></tr>`).join("")}</table>${c.access.note ? `<small>${h(c.access.note)}</small>` : ""}</dd>
<dt>5. הוכח בהדמיה ${badge(c.sim.status)}</dt><dd>${h(c.sim.text)}<small>${c.sim.tests.map(h).join(" · ")}</small></dd>
<dt>6. מחייב מבחן אמיתי ${badge(c.real.status)}</dt><dd>${h(c.real.text)}</dd>
<dt>7. עדיין חסום ${badge(c.blocked.status)}</dt><dd>${h(c.blocked.text)}</dd>
</dl></article>`;
    }
  }
}
const html = `<!DOCTYPE html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>תמר ו-Giada: טבלת יכולות</title>
<style>
:root{--bg:#fafaf8;--fg:#1d1d1b;--mut:#666;--line:#ddd;--m:#1d6b3a;--c:#2a4f8f;--u:#9a3b10}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,-apple-system,"Segoe UI",Arial,sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:860px;margin:auto;padding:12px}h1{font-size:20px;margin:8px 0}h2{font-size:17px;margin:22px 0 8px;border-bottom:2px solid var(--fg)}
.intro{font-size:14px;color:var(--mut)}
.filters{position:sticky;top:0;background:var(--bg);padding:8px 0;border-bottom:1px solid var(--line);z-index:2;display:flex;flex-wrap:wrap;gap:6px}
.filters select{font:inherit;padding:6px;border:1px solid var(--line);border-radius:6px;background:#fff}
article{background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px;margin:10px 0}
header{font-weight:600;margin-bottom:6px}.mk{font-weight:400;font-size:12px;padding:1px 6px;border-radius:9px;margin-inline-start:6px;background:#eee}
.mk.it{direction:ltr}.fl{font-size:12px;font-weight:400;background:#fde6dc;color:var(--u);padding:1px 6px;border-radius:9px;margin-inline-start:4px}
dt{font-weight:600;margin-top:6px;font-size:13px}dd{margin:2px 0 0}q{display:block}small{display:block;color:var(--mut);font-size:12px;word-break:break-word;direction:ltr;text-align:right}
.b{font-size:11px;font-weight:400;padding:0 5px;border-radius:6px;color:#fff;margin-inline-start:4px}.b.measured{background:var(--m)}.b.code{background:var(--c)}.b.unverified{background:var(--u)}
table{border-collapse:collapse;width:100%;font-size:13px}td,th{border:1px solid var(--line);padding:4px;vertical-align:top;text-align:right}th{background:#f3f3f0;font-weight:600}
.hide{display:none}#n{font-size:13px;color:var(--mut);align-self:center}
</style></head><body><main>
<h1>תמר ו-Giada: טבלת יכולות</h1>
<p class="intro">בסיס 7fdeb1c + תיקוני T11. שבע עמודות לכל יכולת ולכל שוק. מודל מדומה בלבד; שום דבר כאן לא מראה שמי מהן מוכנה. "כבוי" = ברירת המחדל במוצר. "דלוק" = TAMAR_GUIDANCE=apply + TAMAR_POSTFIX_LOOK=apply. המסלול המצומצם והחסכוני נקראים רק מסקריפטים, לא מלקוחות.</p>
<div class="filters">
<select id="fm"><option value="">שני השווקים</option><option value="he">תמר (he)</option><option value="it">Giada (it)</option></select>
<select id="fs"><option value="">כל הסטטוסים</option><option value="measured">יש נמדד</option><option value="code">יש נקרא בקוד</option><option value="unverified">יש לא אומת</option></select>
<select id="ff"><option value="">כל הדגלים</option>${Object.entries(FL).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
<select id="fa"><option value="">כל התחומים</option>${Object.entries(AREAS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
<span id="n"></span>
</div>
${cards}
</main><script>
const q=(id)=>document.getElementById(id);
function run(){const m=q("fm").value,s=q("fs").value,f=q("ff").value,a=q("fa").value;let n=0;
document.querySelectorAll("article").forEach(e=>{const ok=(!m||e.dataset.m===m)&&(!s||e.dataset.st.split(" ").includes(s))&&(!f||e.dataset.fl.split(" ").includes(f))&&(!a||e.dataset.area===a);e.classList.toggle("hide",!ok);if(ok)n++});
document.querySelectorAll("h2").forEach(e=>e.classList.toggle("hide",!!a&&e.dataset.area!==a));q("n").textContent=n+" כרטיסים";}
["fm","fs","ff","fa"].forEach(id=>q(id).addEventListener("change",run));run();
</script></body></html>`;
fs.writeFileSync(path.join(OUT, "CAPABILITIES.html"), html);
console.log("rows", ROWS.length, "cards", ROWS.length * 2);
