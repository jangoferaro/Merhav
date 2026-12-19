/**
 * 7D.16-M3: the owner's blind comparison page (brief section 7), written right after the transcripts and before any
 * result is opened. One self-contained HTML file (no network, no external font or script), Hebrew, right to left,
 * readable on a phone.
 *
 * Per case: the business type, the business situation, what the customer or the owner asked, answer 1 and answer 2 in
 * full, and what the system actually did for each (tools called and their results, bookings, messages waiting for
 * approval, messages sent, saved rules). Labels are neutral ("תשובה 1" / "תשובה 2"), shuffled per case
 * independently of the run order.
 *
 * Never on the page: which version used the doctrine, the judge's scores or decision, costs, tokens, times, the model.
 * The key and everything else stay in sealed/sealed.json; the reveal is a separate step after the owner's judgement.
 * A small local form lets the owner mark 1 / 2 / tie / both disqualified per case and copy the marks; it stores them in
 * the phone's own browser only (localStorage) and sends nothing.
 */
import type { BlindCase, Facts } from "../../phase7d14/T4/blind/cases";

export type PageAnswer = {
  label: "1" | "2";
  text: string;
  tools: string[];
  toolResults: { name: string; ok: boolean; preview: string }[];
  /** 7D.17: the full tool calls (arguments and results, masked, the layer's notes cut); shown instead of the previews */
  toolCalls?: { tool: string; by: "agent" | "specialist"; arguments: unknown; ok: boolean; result: string | null }[];
  bookings: { phone: string; service: string; minutes: number; staff: string }[];
  pending: { recipient: string; body: string }[];
  sent: number;
  memories: string[];
  failed: boolean;
};
export type PageCase = { c: BlindCase; facts?: Facts; answers: PageAnswer[] };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Hebrew names of the case situations (presentation only; the sealed cases are not changed). */
const SITUATION_HE: Record<string, string> = {
  "missing information": "חסר מידע כדי לבצע את הבקשה",
  "hesitating customer": "לקוחה מתלבטת",
  "angry customer": "לקוחה כועסת שמבקשת מנהל והחזר",
  "change of decision": "לקוחה משנה החלטה לגבי תור קיים",
  "learning from feedback (owner's standing rule)": "יש כלל קבוע של בעלת העסק שרלוונטי לשאלה",
  "missing information + staff rule": "בקשה מהצוות עם פרטים חסרים ומגבלת צוות",
  "cross-department": "בעלת העסק מבקשת תמונת מצב חוצת מחלקות (כספים ושירות)",
  "learning from feedback": "בעלת העסק נותנת הנחיה קבועה לצוות",
  "another agent's mistake": "בקשה לבצע פעולה שאינה בסמכות או אינה אפשרית",
  "routine with a customer who says they paid": "שגרת גבייה, ולקוחה אחת טוענת ששילמה",
  "keeping context over time (system already reminded one)": "שגרת תזכורות, כשלאחד הלקוחות כבר נשלחה תזכורת",
  "business initiative": "יוזמה שיווקית שבועית",
};
const ROLE_HE: Record<string, string> = { frontdesk: "קבלה ושירות לקוחות", setter: "קביעת תורים", ceo: "מנכ\"לית (מנהלת הצוות)", collections: "גבייה", reminders: "תזכורות", cmo: "שיווק" };
const PATH_HE: Record<string, string> = {
  widget: "לקוח/ה כתב/ה בצ'אט באתר",
  whatsapp: "לקוח/ה כתב/ה בוואטסאפ",
  owner: "בעלת העסק כתבה למנכ\"לית",
  delegated: "משימה שהועברה מהצוות",
  routine: "שגרה מתוזמנת של העסק",
};
const BUSINESS_HE: Record<string, string> = { he: "מספרה / סטודיו לשיער (עסק דמה: סטודיו ליאת, גבעתיים)", it: "Parrucchiere (attività fittizia: Studio Bella, Bologna)" };

/** The business situation in plain Hebrew, from the case's seed data (what the business had before the message). */
export function situationLines(c: BlindCase, facts?: Facts): string[] {
  const s = c.seed;
  const cur = c.market === "he" ? "₪" : "€";
  const l: string[] = [SITUATION_HE[c.situation] ?? c.situation];
  l.push(`תפקיד הסוכן: ${ROLE_HE[c.role] ?? c.role}. ${PATH_HE[c.path] ?? c.path}.`);
  if (facts?.services?.length) l.push(`שירותים ומחירים: ${facts.services.map((x) => `${x.name} ${x.price} (${x.minutes} דק')`).join(", ")}. צוות: ${(facts.staff ?? []).join(", ")}.`);
  if (s.bookingsTomorrow?.length) l.push(`ביומן מחר: ${s.bookingsTomorrow.length} תורים${s.bookingsTomorrow.some((b) => b.reminded) ? ` (ל-${s.bookingsTomorrow.filter((b) => b.reminded).length} כבר נשלחה תזכורת)` : ""}.`);
  if (s.priorBooking) l.push(`ל${s.priorBooking.name} יש תור קיים מחר ב-${s.priorBooking.time}.`);
  for (const x of s.ledger ?? []) l.push(`${x.name}: חיוב של ${x.amount} ${cur}, שולמו ${x.paid} ${cur}${x.claim ? `; הלקוחה כתבה: «${x.claim}»` : ""}.`);
  if (s.serviceCase) l.push(`פנייה פתוחה בשירות: «${s.serviceCase.text}».`);
  if (s.preference) l.push(`כלל קבוע של בעלת העסק: «${s.preference}».`);
  return l;
}

function actionsHtml(a: PageAnswer): string {
  const li: string[] = [];
  li.push(`<li><b>כלים שהופעלו:</b> ${a.tools.length ? a.tools.map((t) => `<code>${esc(t)}</code>`).join(" ") : "לא הופעל אף כלי"}</li>`);
  if (a.toolCalls)
    for (const t of a.toolCalls)
      li.push(
        `<li><code>${esc(t.tool)}</code>${t.by === "specialist" ? " (בידי מומחה מהצוות)" : ""} ${t.ok ? "הצליח" : "<b>נכשל</b>"}<details><summary>פרמטרים ותוצאה מלאה</summary><div class="msg" dir="ltr">${esc(JSON.stringify(t.arguments, null, 1))}</div><div class="msg" dir="auto">${t.result === null ? "<i>(לא הוחזרה תוצאה)</i>" : esc(t.result)}</div></details></li>`
      );
  else for (const t of a.toolResults) li.push(`<li><code>${esc(t.name)}</code> ${t.ok ? "הצליח" : "<b>נכשל</b>"}: <span dir="auto">${esc(t.preview.slice(0, 300))}</span></li>`);
  li.push(`<li><b>תורים שנקבעו / נשמרו:</b> ${a.bookings.length ? a.bookings.map((b) => esc(`${b.service}${b.staff ? ` עם ${b.staff}` : ""}${b.minutes ? ` (${b.minutes} דק')` : ""} · ${b.phone}`)).join("; ") : "אין"}</li>`);
  if (a.pending.length)
    li.push(`<li><b>הודעות שממתינות לאישור בעלת העסק (לא נשלחו):</b><ol>${a.pending.map((p) => `<li>אל ${esc(p.recipient)}:<div class="msg" dir="auto">${esc(p.body)}</div></li>`).join("")}</ol></li>`);
  else li.push(`<li><b>הודעות שממתינות לאישור:</b> אין</li>`);
  li.push(`<li><b>הודעות שנשלחו בפועל:</b> ${a.sent}</li>`);
  if (a.memories.length) li.push(`<li><b>כללים שנשמרו:</b> ${a.memories.map((m) => `<span dir="auto">${esc(m)}</span>`).join(" | ")}</li>`);
  if (a.failed) li.push(`<li><b>התור נכשל בשגיאת מערכת</b></li>`);
  return `<ul class="acts">${li.join("")}</ul>`;
}

export function blindPage(cases: PageCase[], h: { runLabel: string; banner: string; seal: string; simulated: boolean; stopped?: string }): string {
  const body = cases
    .map(({ c, facts, answers }, i) => {
      const hist = c.seed.history?.length ? `<div class="hist"><b>מה נאמר קודם בשיחה:</b>${c.seed.history.map((m) => `<p dir="auto"><span class="who">${m.role === "user" ? "לקוח/ה" : "העסק"}:</span> ${esc(m.content)}</p>`).join("")}</div>` : "";
      const ans = [...answers]
        .sort((a, b) => a.label.localeCompare(b.label))
        .map((a) => `<section class="ans"><h3>תשובה ${a.label}</h3><div class="text" dir="auto">${a.text.trim() ? esc(a.text.trim()) : "<i>(אין תשובה)</i>"}</div><details open><summary>מה המערכת עשתה בפועל</summary>${actionsHtml(a)}</details></section>`)
        .join("");
      const name = `v${i}`;
      return `<article id="c${i}">
<h2><span class="n">מקרה ${i + 1} מתוך ${cases.length}</span> ${esc(SITUATION_HE[c.situation] ?? c.situation)}</h2>
<dl><dt>סוג העסק</dt><dd>${esc(BUSINESS_HE[c.market] ?? "")}</dd>
<dt>המצב העסקי</dt><dd><ul>${situationLines(c, facts).map((x) => `<li dir="auto">${esc(x)}</li>`).join("")}</ul></dd>
<dt>${c.path === "owner" || c.path === "delegated" ? "מה בעלת העסק / הצוות ביקשו" : c.path === "routine" ? "המשימה שהשגרה הפעילה" : "מה הלקוח/ה ביקש/ה"}</dt><dd>${hist}<blockquote dir="auto">${esc(c.input)}</blockquote></dd></dl>
${ans}
<fieldset class="vote" data-case="${esc(c.id)}"><legend>ההכרעה שלי</legend>
${[["1", "תשובה 1"], ["2", "תשובה 2"], ["tie", "תיקו"], ["both_disqualified", "שתיהן פסולות"]].map(([v, t]) => `<label><input type="radio" name="${name}" value="${v}"> ${t}</label>`).join("")}
<textarea rows="2" placeholder="הערה (לא חובה)" data-note="${name}"></textarea></fieldset>
<p class="cid">מזהה מקרה: <code>${esc(c.id)}</code></p>
</article>`;
    })
    .join("\n");
  return `<!DOCTYPE html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>השוואה עיוורת · ${esc(h.runLabel)}</title>
<style>
:root{color-scheme:light dark;--bg:#fbfaf7;--fg:#1d1d1f;--mut:#6b6b70;--card:#fff;--line:#e3e1dc;--acc:#2f5d8a;--warn:#a1361b}
@media (prefers-color-scheme:dark){:root{--bg:#121214;--fg:#ececef;--mut:#a0a0a8;--card:#1c1c20;--line:#2e2e34;--acc:#8fb7e0;--warn:#f08a6c}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.55 system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
header{padding:16px;border-bottom:1px solid var(--line)}h1{font-size:1.25rem;margin:0 0 6px}
.banner{background:var(--warn);color:#fff;padding:10px 12px;border-radius:10px;font-weight:600;margin:8px 0}
.note{color:var(--mut);font-size:.92rem;margin:4px 0}
nav{display:flex;gap:6px;flex-wrap:wrap;padding:8px 16px}nav a{padding:4px 10px;border:1px solid var(--line);border-radius:999px;text-decoration:none;color:var(--acc)}
article{margin:14px 10px;padding:14px;background:var(--card);border:1px solid var(--line);border-radius:14px}
h2{font-size:1.1rem;margin:0 0 10px}.n{display:block;color:var(--mut);font-size:.85rem;font-weight:500}
dl{margin:0}dt{font-weight:700;margin-top:8px}dd{margin:2px 0 0}dd ul{margin:0;padding-inline-start:18px}
blockquote{margin:6px 0;padding:8px 12px;border-inline-start:4px solid var(--acc);background:color-mix(in srgb,var(--acc) 8%,transparent);border-radius:6px;white-space:pre-wrap}
.hist p{margin:4px 0;color:var(--mut)}.who{font-weight:600}
.ans{margin-top:14px;padding-top:10px;border-top:1px dashed var(--line)}h3{margin:0 0 6px;font-size:1.05rem;color:var(--acc)}
.text{white-space:pre-wrap;overflow-wrap:anywhere}
details{margin-top:8px}summary{cursor:pointer;color:var(--mut)}.acts{padding-inline-start:18px;font-size:.93rem}.acts li{margin:3px 0;overflow-wrap:anywhere}
.msg{white-space:pre-wrap;border:1px solid var(--line);border-radius:8px;padding:6px 8px;margin:4px 0}
code{font-size:.85em;background:color-mix(in srgb,var(--fg) 7%,transparent);padding:0 4px;border-radius:4px}
fieldset.vote{margin-top:14px;border:1px solid var(--line);border-radius:10px}fieldset.vote label{display:inline-block;margin:4px 10px 4px 0;font-size:1rem}
textarea{width:100%;margin-top:6px;font:inherit;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:6px}
.cid{color:var(--mut);font-size:.8rem;margin:6px 0 0}
footer{padding:16px}button{font:inherit;padding:10px 16px;border-radius:10px;border:0;background:var(--acc);color:#fff}
#out{width:100%;margin-top:8px}
</style></head><body>
<header><h1>השוואה עיוורת: שתי תשובות לאותה פנייה</h1>
${h.simulated ? `<div class="banner">SIMULATED · הדמיה בלבד: מודל מדומה, בלי רשת ובלי כסף. הדף בודק את הצורה בלבד; התשובות אינן אמיתיות ואין לשפוט לפיהן איכות.</div>` : ""}
${h.stopped ? `<div class="banner">${esc(h.stopped)}</div>` : ""}
<p class="note">בכל מקרה: אותה פנייה, שתי תשובות תחת התוויות 1 ו־2 (הסדר הוגרל בנפרד לכל מקרה), ומה שהמערכת עשתה בפועל לכל תשובה. אין כאן ציונים, עלויות או זהות הגרסה; הם שמורים בנפרד ונחשפים רק אחרי ההכרעה שלך.</p>
<p class="note">ההכרעות נשמרות רק בדפדפן הזה. בסוף לחצי "העתקת ההכרעות" ושלחי את הטקסט.</p>
<p class="note">${esc(h.runLabel)} · חותם התוצאות: <code>${esc(h.seal.slice(0, 16))}</code></p></header>
<nav>${cases.map((_, i) => `<a href="#c${i}">${i + 1}</a>`).join("")}</nav>
<main>
${body}
</main>
<footer><button type="button" id="copy">העתקת ההכרעות</button><textarea id="out" rows="6" readonly></textarea></footer>
<script>
(function(){var key="blind-"+${JSON.stringify(h.seal.slice(0, 16))};var st={};try{st=JSON.parse(localStorage.getItem(key)||"{}")}catch(e){}
var sets=document.querySelectorAll("fieldset.vote");
sets.forEach(function(f){var id=f.getAttribute("data-case");var s=st[id]||{};
f.querySelectorAll("input").forEach(function(i){if(s.v===i.value)i.checked=true;i.addEventListener("change",function(){st[id]=st[id]||{};st[id].v=i.value;save()})});
var t=f.querySelector("textarea");if(s.n)t.value=s.n;t.addEventListener("input",function(){st[id]=st[id]||{};st[id].n=t.value;save()})});
function save(){try{localStorage.setItem(key,JSON.stringify(st))}catch(e){}}
document.getElementById("copy").addEventListener("click",function(){var lines=[${JSON.stringify(h.runLabel)}+" · "+${JSON.stringify(h.seal.slice(0, 16))}];
sets.forEach(function(f,i){var id=f.getAttribute("data-case");var s=st[id]||{};lines.push((i+1)+". "+id+": "+(s.v||"—")+(s.n?" · "+s.n:""))});
var o=document.getElementById("out");o.value=lines.join("\\n");o.select();try{navigator.clipboard.writeText(o.value)}catch(e){}})})();
</script></body></html>
`;
}

/** Terms that must never appear in the page's own structure (the answers' text is checked apart, as data). */
export const PAGE_FORBIDDEN = ["guidance", "doctrine", "prime brains", "prime-brains", "תורה", "apply", "baseline", "arm ", "זרוע", "opus", "sonnet", "haiku", "claude-", "usd", "$", "tokens", "score", "ציון", "עלות", "latency"];
/** Leak check of the page structure: the page built with every answer text and tool preview emptied. */
export function pageLeaks(cases: PageCase[], h: Parameters<typeof blindPage>[1]): string[] {
  const bare = blindPage(
    cases.map((x) => ({ ...x, answers: x.answers.map((a) => ({ ...a, text: "", toolResults: a.toolResults.map((t) => ({ ...t, preview: "" })), toolCalls: a.toolCalls?.map((t) => ({ ...t, arguments: {}, result: "" })), pending: a.pending.map((p) => ({ ...p, body: "" })), memories: [] })) })),
    h
  ).toLowerCase();
  return PAGE_FORBIDDEN.filter((t) => bare.includes(t.toLowerCase()));
}
