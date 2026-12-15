/** 7D.5 proof 2: the same Hebrew lines as old-bidi-mp4.txt, through the current layer engine (whole-unit bidi isolation). */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "newbidi-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../../server/env");
ENV.dataDir = tmp;
const L = await import("../../../server/modules/visual/layers");
const { inspectPage } = await import("../../../server/modules/studio/render");
const { techCheck } = await import("../../../server/modules/design/techCheck");
const { renderProbed } = await import("../../../server/modules/studio/render");
const OUT = path.resolve(import.meta.dirname, "../../../docs/agents-audit/7d5/regress");
const lines = ["מעבירים VHS ו-Hi8 לקובץ MP4, באיכות 4K", "סדנה זוגית 420 ₪ לשניכם"];
const doc = L.LayerDoc.parse({ width: 1080, height: 1080, layers: lines.map((t, i) => ({ id: `t${i}`, kind: "text", lang: "he", text: t, family: "Heebo", weight: 700, size: 44, x: 60, y: 60 + i * 100, w: 960, h: 80, fill: "#111111" })) });
const ins = await inspectPage(L.compile("ws", doc).html, 1080, 1080);
for (const b of ins.bidi!) console.log(b.layer, JSON.stringify(b.lines));
console.log("rtl findings:", JSON.stringify(techCheck(ins, { w: 1080, h: 1080 }, "post").filter((f) => f.check === "rtl")));
// The picture, beside the old way (numbers wrapped one by one) for comparison.
const old = (t: string) => t.replace(/([₪€$]\s?)?\d[\d.,:/]*(\s?[-–]\s?\d[\d.,:/]*)?(\s?[₪€$%])?/g, (m) => `<bdi dir="ltr">${m}</bdi>`);
const oldHtml = `<html><body style="margin:0;background:#fff;font:700 44px sans-serif">${lines.map((l, i) => `<div dir="rtl" lang="he" style="position:absolute;left:60px;top:${60 + i * 100}px;width:960px">${old(l)}</div>`).join("")}</body></html>`;
fs.writeFileSync(path.join(OUT, "old-bidi-mp4.png"), (await renderProbed<null>(oldHtml, 1080, 280, "null")).image);
fs.writeFileSync(path.join(OUT, "new-bidi-mp4.png"), (await renderProbed<null>(L.compile("ws", { ...doc, height: 280 }).html, 1080, 280, "null")).image);
process.exit(0);
