/**
 * 7D.2: one visual-language sheet per demo business (the brand's system on one board): the brief, the mark,
 * colours with their jobs, type with its jobs, material, rules, the three directions with the chosen one,
 * and the three pieces made from it. Hebrew labels for the owner; brand samples in the brand's language.
 *   npx tsx scripts/design-demos/sheet.ts
 * Output: docs/agents-audit/7d2/demos/<key>/language-sheet.png. Made by code, not by an agent.
 */
import fs from "node:fs";
import path from "node:path";
import { renderPng, fontCss } from "../../server/modules/studio/render";
import { fontsFor } from "../../server/modules/design/fonts";
import * as cafe from "./cafe";
import * as perfume from "./perfume";
import * as swim from "./swim";

type Sheet = {
  key: string; title: string; idea: string; brief: string; mark: string; bg: string; ink: string; accent: string;
  colors: { hex: string; job: string }[];
  type: { family: string; weight: number; sample: string; job: string; size: number; italic?: boolean }[];
  material: string; rules: string[]; never: string[];
  directions: { name: string; idea: string; cost: string }[]; chosen: number; why: string;
};

const SHEETS: Sheet[] = [
  {
    key: "cafe", title: "רעש לבן · בית קפה, פלורנטין", idea: "שישי בבוקר כהופעה: התפריט מודפס כמו פוסטר הופעה בשני צבעי ריזו",
    brief: cafe.CAFE.brief, mark: cafe.mark(220), bg: "#f3efe6", ink: "#16130f", accent: "#2d4bff",
    colors: [{ hex: "#ff4f8b", job: "דיו ראשון: משטחים, הסימן, מדבקה" }, { hex: "#2d4bff", job: "דיו שני: כותרות, הדפסה מעל ורוד" }, { hex: "#f3efe6", job: "נייר: כל הרקע" }, { hex: "#16130f", job: "טקסט ומחירים בלבד" }],
    type: [{ family: "Karantina", weight: 700, sample: "בוקר תקליטים", job: "כותרת: צרה, ענקית, צפופה", size: 120 }, { family: "Heebo", weight: 800, sample: "אספרסו 12 ₪", job: "רשימות ומחירים", size: 44 }],
    material: "גרעין נייר, נקודות רסטר, הסטת רישום קלה בין שני הדיו",
    rules: ["שני דיו בלבד, הדפסה זה מעל זה", "כותרת אחת ענקית לכל פריט", "מחירים רק מהתפריט", "הסימן (כוס-תקליט) הוא התמונה"],
    never: ["צילומי מלאי", "גרדיאנטים דיגיטליים", "יותר משני צבעים"],
    directions: cafe.CAFE_DIRECTIONS.map((d) => ({ name: d.name, idea: d.idea, cost: d.cost })), chosen: cafe.CAFE_CHOICE.index, why: "מתאים למטרה (אירוע שישי) ולקהל הצעיר, וחינמי. ׳הקבועים׳ נשמר לאחר שיהיו צילומים והסכמות.",
  },
  {
    key: "perfume", title: "Ombra di Sale · בושם בוטיק, איטליה", idea: "Natura morta: בקבוק אחד, אבן, אור ושקט. היוקרה היא האיפוק",
    brief: perfume.PERFUME.brief, mark: `<div style="font-family:'Cormorant Garamond';font-weight:300;font-size:44px;letter-spacing:14px;color:#2a2420">OMBRA DI SALE</div>`, bg: "#ece4d7", ink: "#2a2420", accent: "#b4955a",
    colors: [{ hex: "#e6ddcf", job: "אבן: קיר ובסיס" }, { hex: "#c8b69b", job: "חול: צללים ומעברים" }, { hex: "#b4955a", job: "ענבר: הנוזל, נקודת חום אחת" }, { hex: "#2a2420", job: "דיו: טקסט בלבד" }],
    type: [{ family: "Cormorant Garamond", weight: 300, sample: "Sale, fico, pietra calda.", job: "שורה אחת, נטוי, דק", size: 72, italic: true }, { family: "Manrope", weight: 400, sample: "EAU DE PARFUM · 50 ML", job: "פרטים קטנים, ריווח רחב", size: 30 }],
    material: "טרוורטין (אבן עם נקבוביות), זכוכית עבה, אור יום רך",
    rules: ["אובייקט אחד בכל פריים", "הרבה אוויר מעל", "הצל הוא האלמנט השני", "בלי שחור ובלי לבן טהור"],
    never: ["בקבוק מרחף בלי צל", "אפקטים נוצצים", "יותר משורת טקסט אחת גדולה"],
    directions: perfume.PERFUME_DIRECTIONS.map((d) => ({ name: d.name, idea: d.idea, cost: d.cost })), chosen: perfume.PERFUME_CHOICE.index, why: "מדויק ליוקרה שקטה ולחומריות, וחינמי. הוא גם מדריך הצילום של המוצר האמיתי. ׳Pelle e polvere׳ דורש תמונה בתשלום.",
  },
  {
    key: "swim", title: "מים רכים · בית ספר לשחייה, חיפה", idea: "קו המים: מעל, האוויר הרגוע של ההורה. מתחת, הילד במים צלולים ובטוחים",
    brief: swim.SWIM.brief, mark: swim.mark(200), bg: "#fff4d8", ink: "#0f2a3d", accent: "#0e7c86",
    colors: [{ hex: "#0e7c86", job: "מים: חצי התחתון" }, { hex: "#fff4d8", job: "אוויר: חצי עליון, רקע" }, { hex: "#ffc94a", job: "שמש: מחיר, מספרים, הדגשה" }, { hex: "#ff7a59", job: "כובע, גלגל ים: חום אנושי" }, { hex: "#0f2a3d", job: "טקסט באוויר" }],
    type: [{ family: "Fredoka", weight: 600, sample: "המים הראשונים", job: "כותרת: עגולה, רכה, גדולה", size: 100 }, { family: "Rubik", weight: 500, sample: "קבוצות של עד 4 ילדים", job: "עובדות ומחיר", size: 40 }],
    material: "נייר חתוך בשכבות עם צל רך, רשת אור במים",
    rules: ["ילדים מצוירים כצורות, בלי פנים", "עובדות בטיחות ליד כל מחיר", "טקסט באוויר, עובדות במים", "קו המים חוצה את הפריים"],
    never: ["צילום ילדים אמיתיים", "מסר של תחרות או הישג", "פחד או סכנה"],
    directions: swim.SWIM_DIRECTIONS.map((d) => ({ name: d.name, idea: d.idea, cost: d.cost })), chosen: swim.SWIM_CHOICE.index, why: "עונה ישר לפחד של הורים בפעם הראשונה, בלי לצלם ילדים, וחינמי. הצילום התת-מימי דורש תקציב והסכמות.",
  },
];

const thumb = (key: string, file: string) => `data:image/png;base64,${fs.readFileSync(path.resolve("docs/agents-audit/7d2/demos", key, file)).toString("base64")}`;

function sheetHtml(s: Sheet) {
  const card = "background:rgba(255,255,255,.55);border-radius:18px;padding:28px 32px";
  const label = `font:700 22px Heebo;letter-spacing:1px;color:${s.accent};margin-bottom:14px`;
  return `<div dir="rtl" style="width:1600px;height:2200px;background:${s.bg};color:${s.ink};font-family:Heebo;padding:70px 80px;box-sizing:border-box;display:flex;flex-direction:column;gap:28px">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:40px">
    <div style="flex:1"><div style="font:800 56px Heebo;line-height:1.1">${s.title}</div>
      <div style="font:500 30px Heebo;margin-top:16px;line-height:1.35">${s.idea}</div>
      <div dir="auto" style="font:400 22px Heebo;margin-top:18px;line-height:1.45;opacity:.85">${s.brief}</div></div>
    <div style="flex:none;${card};display:flex;align-items:center;justify-content:center;min-width:300px;min-height:260px" dir="ltr">${s.mark}</div>
  </div>
  <div style="display:flex;gap:28px">
    <div style="flex:1;${card}"><div style="${label}">צבעים ותפקידם</div>
      ${s.colors.map((c) => `<div style="display:flex;align-items:center;gap:18px;margin:10px 0"><div style="width:84px;height:56px;border-radius:10px;background:${c.hex};border:2px solid rgba(0,0,0,.12)"></div><div style="font:700 22px Heebo" dir="ltr">${c.hex}</div><div style="font:400 24px Heebo">${c.job}</div></div>`).join("")}
    </div>
    <div style="flex:1.2;${card}"><div style="${label}">טיפוגרפיה</div>
      ${s.type.map((t) => `<div style="margin:6px 0 18px"><div style="font-family:'${t.family}';font-weight:${t.weight};font-size:${t.size}px;line-height:1.05;${t.italic ? "font-style:italic;" : ""}" dir="auto">${t.sample}</div><div style="font:400 22px Heebo;margin-top:6px;opacity:.8"><span dir="ltr">${t.family}</span> · ${t.job}</div></div>`).join("")}
    </div>
  </div>
  <div style="display:flex;gap:28px">
    <div style="flex:1;${card}"><div style="${label}">חומר</div><div style="font:400 26px Heebo;line-height:1.4">${s.material}</div>
      <div style="${label};margin-top:22px">כללים</div>${s.rules.map((r) => `<div style="font:400 25px Heebo;margin:6px 0">✓ ${r}</div>`).join("")}
      <div style="${label};margin-top:22px">אף פעם</div>${s.never.map((r) => `<div style="font:400 25px Heebo;margin:6px 0">✕ ${r}</div>`).join("")}
    </div>
    <div style="flex:1.2;${card}"><div style="${label}">שלושה כיוונים</div>
      ${s.directions.map((d, i) => `<div style="border-radius:12px;padding:14px 18px;margin:10px 0;${i === s.chosen ? `background:${s.accent};color:#fff` : "border:2px solid rgba(0,0,0,.15)"}"><div style="font:800 28px Heebo" dir="auto">${d.name}${i === s.chosen ? " · נבחר" : ""}${d.cost === "paid" ? " · בתשלום" : ""}</div><div style="font:400 20px Heebo;margin-top:4px;line-height:1.35" dir="ltr">${d.idea}</div></div>`).join("")}
      <div style="font:400 22px Heebo;margin-top:12px;line-height:1.4">למה: ${s.why}</div>
    </div>
  </div>
  <div style="${card};flex:1;display:flex;flex-direction:column"><div style="${label}">שלושה פריטים מהשפה (פוסט · סטורי · פריים לריל)</div>
    <div style="flex:1;display:flex;gap:30px;align-items:flex-start;justify-content:center" dir="ltr">
      <img src="${thumb(s.key, "post.png")}" style="height:520px;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.15)">
      <img src="${thumb(s.key, "story.png")}" style="height:520px;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.15)">
      <img src="${thumb(s.key, "reel-key-frame.png")}" style="height:520px;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.15)">
    </div>
  </div>
  <div style="font:400 20px Heebo;opacity:.7">נבנה בקוד על ידי Claude (מפתח) דרך מסלול הכלים של המעצבת. לא ריצה אוטונומית, בלי מודל ובלי תמונה בתשלום.</div>
</div>`;
}

for (const s of SHEETS) {
  const body = sheetHtml(s);
  const page = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><style>${fontCss("he")}${fontsFor(body)}html,body{margin:0}</style></head><body>${body}</body></html>`;
  const png = await renderPng(page, 1600, 2200);
  fs.writeFileSync(path.resolve("docs/agents-audit/7d2/demos", s.key, "language-sheet.png"), png);
  console.log(s.key, "sheet", png.length);
}
process.exit(0);
