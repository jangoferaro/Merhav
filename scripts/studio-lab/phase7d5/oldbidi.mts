import { inspectPage } from "../../../server/modules/studio/render";
import { techCheck } from "../../../server/modules/design/techCheck";
const old = (t: string) => t.replace(/([₪€$]\s?)?\d[\d.,:/]*(\s?[-–]\s?\d[\d.,:/]*)?(\s?[₪€$%])?/g, (m) => `<bdi dir="ltr">${m}</bdi>`);
const lines = ["מעבירים VHS ו-Hi8 לקובץ MP4, באיכות 4K", "סדנה זוגית 420 ₪ לשניכם"];
const html = `<html><body style="margin:0;font:44px sans-serif">${lines.map((l, i) => `<div data-layer="t${i}" dir="rtl" lang="he" style="position:absolute;left:60px;top:${60 + i * 100}px;width:960px">${old(l)}</div>`).join("")}</body></html>`;
const ins = await inspectPage(html, 1080, 1080);
for (const b of ins.bidi!) console.log(b.layer, JSON.stringify(b.lines));
console.log(techCheck(ins, { w: 1080, h: 1080 }, "post").filter((f) => f.check === "rtl"));
process.exit(0);
