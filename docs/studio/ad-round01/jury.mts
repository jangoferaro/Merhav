import fs from "node:fs";
import { randomBytes, randomInt, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
const S = process.env.AD_DIR ?? ".";
const out = `${S}/test-${process.argv[2] ?? "01"}`;
if (fs.existsSync(out)) throw new Error("choose a fresh folder");
fs.mkdirSync(out);
const PAIRS = [
  { id: "stamp", title: "חנות חותמות אישיות", levels: ["0.60", "0.78"], question: "איפה הבנת מהר יותר מה החנות מכינה?" },
  { id: "mugs", title: "שיעור זוגי בקדרות", levels: ["#193557", "#562839"], question: "באיזו גרסה הרגשת יותר שזה ערב של שני אנשים?" },
  { id: "wheel", title: "חנות לתיקון אופניים", levels: ["pump", "none"], question: "איפה היה ברור יותר איזה שירות מוצע?" },
];
const key = { test: randomBytes(6).toString("hex"), pairs: [] as unknown[] };
const parts: string[] = [];
for (const p of PAIRS) {
  const flip = randomInt(2) === 1; // which film is א (right)
  const right = flip ? 1 : 0, left = 1 - right;
  const clip = `${out}/.${p.id}.webp`;
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", `${S}/films/${p.id}-${left}.mp4`, "-i", `${S}/films/${p.id}-${right}.mp4`,
    "-filter_complex", "[0]fps=15,scale=360:640,pad=370:640:0:0:#888888[l];[1]fps=15,scale=360:640[r];[l][r]hstack=2[v]", "-map", "[v]", "-c:v", "libwebp_anim", "-lossless", "0", "-q:v", "80", "-loop", "0", clip]);
  const sha = (f: string) => createHash("sha256").update(fs.readFileSync(f)).digest("hex");
  key.pairs.push({ id: p.id, א: { level: p.levels[right], sha256: sha(`${S}/films/${p.id}-${right}.mp4`) }, ב: { level: p.levels[left], sha256: sha(`${S}/films/${p.id}-${left}.mp4`) } });
  const data = fs.readFileSync(clip).toString("base64");
  fs.rmSync(clip);
  parts.push(`<section data-id="${p.id}"><h2>${p.title}</h2>
<div class="v"><img alt="" src="data:image/webp;base64,${data}"><div class="lab"><b>ב</b><b>א</b></div></div>
<div class="ask" hidden><p class="q">${p.question}</p>
<div class="btns"><button data-v="א">א (מימין)</button><button data-v="ב">ב (משמאל)</button><button data-v="tie">תיקו</button><button data-v="none">אף אחת</button></div>
<textarea rows="2" maxlength="500" placeholder="איזה פרט הכריע? אפשר לדלג"></textarea></div>
<p class="hint">הסרטון מתנגן בלולאה. השאלה תופיע אחרי צפייה אחת מלאה.</p></section>`);
}
fs.writeFileSync(`${out}/key.private.json`, JSON.stringify(key, null, 2));
const html = `<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>מבחן ארט דיירקשן</title><style>
body{font-family:system-ui,-apple-system,"Segoe UI",Arial,sans-serif;background:#f4f1ec;color:#1d1b18;margin:0;padding:24px;max-width:980px;margin-inline:auto;line-height:1.5}
h1{font-size:26px;margin:0 0 6px}.intro{margin:0 0 24px;color:#4a463f}
section{background:#fff;border-radius:14px;padding:18px;margin:0 0 22px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
h2{font-size:20px;margin:0 0 10px}.v img{width:100%;height:auto;display:block;border-radius:8px;background:#000}
.lab{display:flex;justify-content:space-around;direction:ltr;font-size:22px;margin-top:6px}
.q{font-weight:700;font-size:19px;margin:14px 0 8px}.btns{display:flex;gap:8px;flex-wrap:wrap}
button{font:inherit;font-size:17px;padding:10px 18px;border-radius:999px;border:2px solid #1d1b18;background:#fff;cursor:pointer}
button[aria-pressed=true]{background:#1d1b18;color:#fff}textarea{width:100%;margin-top:10px;font:inherit;padding:8px;border-radius:8px;border:1px solid #bbb;box-sizing:border-box}
.hint{color:#6b665d;font-size:14px;margin:8px 0 0}#out{white-space:pre-wrap;background:#fff;border-radius:10px;padding:14px;font-family:ui-monospace,monospace;font-size:14px;direction:rtl}
.go{background:#1d1b18;color:#fff}
</style></head><body>
<h1>מבחן ארט דיירקשן עיוור</h1>
<p class="intro">שלושה בריפים. בכל אחד שתי גרסאות שנבדלות בפרט חזותי אחד בלבד: א מימין, ב משמאל. הסיפור, הקופי והתנועה זהים. בחרו לפי מה שרואים. אפשר לבחור גם תיקו או אף אחת. מבחן ${key.test}</p>
${parts.join("\n")}
<section><button class="go" id="rep">הפקת דוח</button> <button id="dl">שמירת JSON</button><p class="hint">העתיקו את הדוח ושלחו אותו בצ׳אט, או שמרו את קובץ ה־JSON.</p><div id="out"></div></section>
<script>
const votes={};
for(const s of document.querySelectorAll("section[data-id]")){
  const v=s.querySelector("img"),ask=s.querySelector(".ask"),hint=s.querySelector(".hint");
  const show=()=>setTimeout(()=>{ask.hidden=false;hint.hidden=true;},6500);if(v.complete)show();else v.addEventListener("load",show);
  for(const b of s.querySelectorAll("button[data-v]"))b.addEventListener("click",()=>{
    for(const x of s.querySelectorAll("button[data-v]"))x.setAttribute("aria-pressed",x===b?"true":"false");
    votes[s.dataset.id]=b.dataset.v;});
}
function report(){
  const results=[...document.querySelectorAll("section[data-id]")].map(s=>({id:s.dataset.id,vote:votes[s.dataset.id]||null,why:s.querySelector("textarea").value.trim()}));
  return {test:"${key.test}",results};
}
document.getElementById("rep").onclick=()=>{const r=report();document.getElementById("out").textContent="מבחן "+r.test+"\\n"+r.results.map(x=>x.id+": "+(x.vote||"לא נבחר")+(x.why?" — "+x.why:"")).join("\\n");};
document.getElementById("dl").onclick=()=>{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(report(),null,2)],{type:"application/json"}));a.download="votes-${key.test}.json";a.click();};
</script></body></html>`;
fs.writeFileSync(`${out}/Art-Direction-Test.html`, html);
console.log(out, key.test, (fs.statSync(`${out}/Art-Direction-Test.html`).size / 1e6).toFixed(1) + "MB");
