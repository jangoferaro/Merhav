/**
 * T5: readability fixtures, before/after on the same engine (one Chromium render per fixture; the old rule is the
 * pre-T5 techCheck legibility/contrast logic, re-run on the same inspection). No model, no network, no money.
 * Usage: npx tsx scripts/tamar/t5-readability-fixtures.mts <outDir>
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const out = process.argv[2] ?? "docs/agents-audit/tamar/T5/fixtures";
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t5fx-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../server/env");
ENV.dataDir = tmp;
const L = await import("../../server/modules/visual/layers");
const { inspectPage, closeBrowser } = (await import("../../server/modules/studio/render")) as typeof import("../../server/modules/studio/render") & { closeBrowser?: () => Promise<void> };
const { techCheck } = await import("../../server/modules/design/techCheck");
const { fixDoc, closeFixer } = await import("../../server/modules/design/autofix");

type Run = Awaited<ReturnType<typeof inspectPage>>["runs"][number];
/** The pre-T5 rule (techCheck at c48a7cc): 22px warn for post/portrait, contrast block under 0.7 × need. */
function oldRule(runs: Run[], k: number, lowContrast: string[]) {
  const f: string[] = [];
  for (const t of runs) {
    if (!t.inArt && t.size < 22 * k) f.push(`warn legibility "${t.text.slice(0, 24)}" ${Math.round(t.size / k)}px`);
    const by = !!t.layer && lowContrast.includes(t.layer) && !/\d|₪|€|\$|%/.test(t.text);
    if (t.contrast != null && !t.inArt && !by) {
      const large = t.size / k >= 48 || (t.size / k >= 36 && t.weight >= 700);
      const need = large ? 3 : 4.5;
      if (t.contrast < need) f.push(`${t.contrast < need * 0.7 ? "block" : "warn"} contrast "${t.text.slice(0, 24)}" ${t.contrast}:1`);
    }
  }
  return f;
}

const he = (id: string, box: number[], text: string, size: number, x: Record<string, unknown> = {}) => ({ id, kind: "text", box, text, size, lang: "he", family: "Heebo", fill: "#141414", weight: 500, ...x });
const it = (id: string, box: number[], text: string, size: number, x: Record<string, unknown> = {}) => ({ ...he(id, box, text, size, x), lang: "it", family: "Inter Var" });
const fixtures: { name: string; w: number; h: number; layers: unknown[]; intent?: Record<string, unknown>; brand?: string }[] = [
  { name: "he-1080-sizes", w: 1080, h: 1350, layers: [he("h", [80, 120, 920, 160], "כותרת ראשית", 110, { weight: 800 }), he("s24", [80, 420, 920, 50], "שורת מידע בגודל 24", 24), he("s30", [80, 560, 920, 50], "שורת מידע בגודל 30", 30), he("s34", [80, 700, 920, 60], "שורת מידע בגודל 34", 34), he("terms", [80, 1200, 920, 40], "בכפוף לתקנון האתר", 20, { role: "terms" })] },
  { name: "it-1080-scaled-group", w: 1080, h: 1350, layers: [it("h", [80, 120, 920, 160], "Pane caldo", 110, { weight: 800 }), { id: "g", kind: "group", box: [80, 500, 920, 300], scale: 0.55, anchor: { x: 0, y: 0 }, children: [it("p", [0, 0, 920, 70], "Solo il sabato, fino alle 13", 44), it("cta", [0, 120, 920, 70], "Prenota al banco", 44, { role: "cta" })] }] },
  { name: "he-fit-box", w: 1080, h: 1350, layers: [he("h", [80, 120, 920, 160], "סדנת קיץ", 110, { weight: 800 }), he("fit", [80, 600, 360, 40], "כל הפרטים והתנאים המלאים בקישור שבביו", 100, { fit: "box", wrap: "manual" })] },
  { name: "it-thin-and-pale", w: 1080, h: 1350, layers: [it("h", [80, 120, 920, 160], "Cena per due", 110, { weight: 800 }), it("thin", [80, 500, 920, 60], "menù degustazione a 45 €", 36, { weight: 100, axes: { wght: 100 } }), it("pale", [80, 700, 920, 60], "aperto tutti i giorni", 40, { fill: "#D9D2C6" })] },
  { name: "he-decorative-price", w: 1080, h: 1350, layers: [he("h", [80, 120, 920, 160], "ארוחת בוקר", 110, { weight: 800 }), he("orn", [80, 400, 300, 40], "· · ·", 18, { role: "decorative" }), he("price", [80, 600, 400, 40], "89 ₪", 18), he("brand", [80, 800, 400, 40], "קפה דוגמה", 18)], intent: { lowContrast: ["price", "brand"] }, brand: "קפה דוגמה" },
  { name: "he-540-export", w: 540, h: 675, layers: [he("h", [40, 60, 460, 80], "כותרת", 55, { weight: 800 }), he("a", [40, 300, 460, 30], "שורה בגודל 13 על 540", 13), he("b", [40, 400, 460, 30], "שורה בגודל 16 על 540", 16)] },
  { name: "it-2160-hires", w: 2160, h: 2700, layers: [it("h", [160, 240, 1840, 320], "Gelato", 220, { weight: 800 }), it("a", [160, 900, 1840, 80], "Testo a 48 px su 2160", 48), it("b", [160, 1200, 1840, 90], "Testo a 64 px su 2160", 64)] },
];

const rows: string[] = [];
for (const f of fixtures) {
  const doc = L.LayerDoc.parse({ width: f.w, height: f.h, background: "#F4EFE6", layers: f.layers, intent: f.intent ?? {} });
  const ins = await inspectPage(L.compile("ws_t5fx", doc).html, f.w, f.h, { prepare: L.FIT_AND_PROBE });
  fs.writeFileSync(path.join(out, `${f.name}.png`), ins.image);
  const k = f.w / 1080;
  const before = oldRule(ins.runs, k, (f.intent?.lowContrast as string[]) ?? []);
  const after = techCheck(ins, { w: f.w, h: f.h }, "portrait", { intent: L.checkIntent(doc), brandName: f.brand })
    .filter((x) => x.check === "legibility" || x.check === "contrast" || x.check === "format")
    .filter((x) => x.check !== "format")
    .map((x) => `${x.severity} ${x.check} ${x.detail}`);
  const effs = ins.runs.map((r) => `"${r.text.slice(0, 18)}" font ${Math.round(r.size)} → eff ${r.eff} (xh ${r.xh}, wght ${r.wght})`);
  // The local autofix (no model) on the same document, then the same gate on its result.
  let fixed = "";
  if (f.w === 1080) {
    const fx = await fixDoc("ws_t5fx", doc, "portrait", { brandName: f.brand });
    fs.writeFileSync(path.join(out, `${f.name}.autofixed.png`), fx.ins.image);
    const left = fx.tech.filter((x) => (x.check === "legibility" || x.check === "contrast") && x.severity === "block");
    fixed = `AUTOFIX (code, no model): ${fx.applied.length ? fx.applied.join("; ") : "nothing"} [${fx.stopped}] → ${left.length ? `still blocked: ${left.map((x) => x.detail.slice(0, 70)).join(" | ")}` : "readability clean"}\n`;
  }
  rows.push(`## ${f.name} (${f.w}x${f.h})\nmeasured: ${effs.join("; ")}\nBEFORE (pre-T5 rule): ${before.length ? before.join(" | ") : "clean"} → ${before.some((x) => x.startsWith("block")) ? "draft" : "ready-eligible"}\nAFTER (T5 gate):\n${after.length ? after.map((x) => `  - ${x}`).join("\n") : "  clean"}\n→ ${after.some((x) => x.startsWith("block")) ? "DRAFT (ready blocked)" : "ready-eligible"}\n${fixed}`);
}
fs.writeFileSync(path.join(out, "before-after.txt"), rows.join("\n"));
console.log(rows.join("\n"));
await closeBrowser?.();
await closeFixer();
process.exit(0);
