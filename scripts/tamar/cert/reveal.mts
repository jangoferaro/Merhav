/**
 * Tamar certification (T4): the reveal, AFTER the owner locked the judgement on the blind page.
 *
 *   tsx scripts/tamar/cert/reveal.mts <outDir> <sheet.json> [--priv=<private key path>]
 *       (default key: the lab's private key in the session scratchpad; it is read, never printed)
 *
 * Refuses a sheet that is not locked, whose seal is not this comparison's key, or whose lock code does not match its
 * answers (an answer changed after locking). Then opens key.box and writes, per pair: which side was which version,
 * the owner's choice and publish answer, the owner's photo next to every delivered piece, the job status, the code
 * checks, the cost (measured / estimated / simulated, as the ledger knows it), the time, and the first call's cache
 * read (the cache state at the start). REVEAL.json has the counts.
 *
 * It never says Tamar is ready: readiness is the owner's decision, on work Tamar made herself in the product
 * (Acceptance.md "תנאי עצירה מוצעים").
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { lockCode, openBox } from "./lib";

const args = process.argv.slice(2);
const [outArg, sheetArg] = args.filter((a) => !a.startsWith("--"));
const privPath = args.find((a) => a.startsWith("--priv="))?.slice(7) ?? "/tmp/claude-0/s/753500139127/scratchpad/seal/private.pem";
const outDir = path.resolve(outArg);
const refuse = (reason: string) => {
  console.error(`refused: ${reason}`);
  process.exit(2);
};

const run = JSON.parse(fs.readFileSync(path.join(outDir, "run.json"), "utf8")) as { dry: boolean; keySha256: string; commit: string; designerFingerprint: string };
const sheet = JSON.parse(fs.readFileSync(path.resolve(sheetArg), "utf8")) as { seal: string; lock: string; judgements: Record<string, string> };
if (!sheet.lock) refuse("the sheet is not locked");
if (sheet.seal !== run.keySha256) refuse("the sheet belongs to another comparison");
if (lockCode(sheet.seal, sheet.judgements) !== sheet.lock) refuse("the lock code does not match the answers: something changed after locking");

const key = JSON.parse(openBox(fs.readFileSync(path.join(outDir, "key.box")), fs.readFileSync(privPath, "utf8")).toString("utf8")) as { key: Record<string, "baseline" | "candidate">; expectedProof: Record<string, string>; switchKeys: string[] };
const pairs = JSON.parse(fs.readFileSync(path.join(outDir, "pairs.json"), "utf8")) as { pair: string; case: string; market?: string; kind: string; acceptance: number; turn: number; labels: Record<"א" | "ב", string>; ranFirst: string }[];

type Res = { envProof: string; delivered: { turn: number; file: string | null; status: string; size: string | null }[]; pictures: { file: string; meta: { from?: string } }[]; jobs: { status: string }[]; cost: { guardUsd: number; label: string; measuredUsd: number; estimatedUsd: number }; seconds: number; firstCallCacheRead: number | null; checks: { name: string; ok: boolean | null; note: string }[]; turns: { error: string; reply: string }[]; photoIsPlaceholder: boolean; concepts?: string };
const read = (id: string) => {
  const f = path.join(outDir, "runs", id, "result.json");
  return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as Res) : null;
};
const thumb = async (f: string) => `data:image/jpeg;base64,${(await sharp(f).rotate().resize({ width: 540, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()).toString("base64")}`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const HE = { baseline: "תמר היום (בסיס)", candidate: "תמר עם ההנחיה החדשה" } as const;

const tally = { candidate: 0, baseline: 0, tie: 0, none: 0, no_evidence: 0, unanswered: 0 };
const publish = { candidate: { yes: 0, fix: 0, no: 0 }, baseline: { yes: 0, fix: 0, no: 0 } };
const rows: unknown[] = [];
let html = "";
for (const p of pairs) {
  const pref = sheet.judgements[`${p.pair}.pref`];
  const pub = sheet.judgements[`${p.pair}.publish`] as "yes" | "fix" | "no" | undefined;
  const chosenArm = pref === "א" || pref === "ב" ? key.key[p.labels[pref]] : null;
  if (chosenArm) tally[chosenArm]++;
  else if (pref === "tie" || pref === "none" || pref === "no_evidence") tally[pref]++;
  else tally.unanswered++;
  if (chosenArm && pub) publish[chosenArm][pub]++;
  let sides = "";
  const sideRows = [];
  for (const label of ["א", "ב"] as const) {
    const id = p.labels[label];
    const arm = key.key[id];
    const r = read(id);
    const proofOk = r?.envProof === key.expectedProof[arm];
    const src = r?.pictures.find((x) => x.meta?.from === "owner");
    const imgs = await Promise.all((r?.delivered ?? []).filter((d) => d.file).map((d) => thumb(path.join(outDir, "runs", id, d.file!))));
    sideRows.push({ label, arm, status: r?.jobs.map((j) => j.status) ?? [], delivered: r?.delivered.length ?? 0, cost: r?.cost.label ?? "no result", seconds: r?.seconds ?? null, firstCallCacheRead: r?.firstCallCacheRead ?? null, switchReached: proofOk, concepts: r?.concepts ?? "off", checks: r?.checks ?? [], errors: r?.turns.map((t) => t.error).filter(Boolean) ?? [] });
    sides += `<section><h3>${label} = ${HE[arm]}${proofOk ? "" : " · <b>המתג לא הגיע לתהליך: הזוג פסול</b>"}</h3>
${src ? `<p>מקור${r?.photoIsPlaceholder ? " (תמונת חיווט, לא צילום עסק)" : ""}:</p><img src="${await thumb(path.join(outDir, "runs", id, src.file))}">` : "<p>אין צילום מקור</p>"}
<p>תוצאה:</p>${imgs.length ? imgs.map((s) => `<img src="${s}">`).join("") : "<p><i>לא נמסרה עבודה</i></p>"}
<ul><li>סטטוס עבודה: ${esc((r?.jobs.map((j) => j.status) ?? []).join(", ") || "אין")}</li><li>עלות: ${esc(r?.cost.label ?? "")}</li><li>זמן: ${r?.seconds ?? "?"} שניות</li><li>קריאה מהמטמון בקריאה הראשונה: ${r?.firstCallCacheRead ?? "?"}</li><li>הצעות הקונספט: ${r?.concepts === "recorded" ? "נוצרו בריצה הזאת ושימשו גם את הצד השני" : r?.concepts === "replayed" ? "אותן הצעות של הצד השני (נוצרו מקריאת הצילום שלו)" : "נוצרו בנפרד"}</li>
${(r?.checks ?? []).map((c) => `<li>בדיקת קוד: ${esc(c.name)}: ${c.ok === null ? "לא נבדק" : c.ok ? "עבר" : "<b>נכשל</b>"} (${esc(c.note)})</li>`).join("")}
${(r?.turns ?? []).map((t, i) => (t.error ? `<li>הודעה ${i + 1} נעצרה: ${esc(t.error)}</li>` : "")).join("")}</ul></section>`;
  }
  rows.push({ pair: p.pair, case: p.case, market: p.market ?? null, kind: p.kind, acceptance: p.acceptance, turn: p.turn, pref, chosenArm, publish: pub ?? null, reason: sheet.judgements[`${p.pair}.reason`] ?? "", sides: sideRows });
  html += `<article><h2>${p.pair} · ${p.market === "it" ? "איטליה" : "ישראל"} · מקרה ${esc(p.case)} (${esc(p.kind)}, הודעה ${p.turn})</h2><p>ההכרעה שלך: <b>${esc(pref ?? "לא נענה")}</b>${chosenArm ? ` = ${HE[chosenArm]}` : ""} · לפרסום: <b>${esc(pub ?? "לא נענה")}</b> · ${esc(sheet.judgements[`${p.pair}.reason`] ?? "")}</p>${sides}</article>`;
}
const summary = { dry: run.dry, commit: run.commit, designerFingerprint: run.designerFingerprint, lock: sheet.lock, preferred: tally, publishChosen: publish, pairs: rows, readiness: "not decided here: the owner decides, on work Tamar made herself in the product, that he would publish (Acceptance.md)" };
fs.writeFileSync(path.join(outDir, "REVEAL.json"), JSON.stringify(summary, null, 2));
fs.writeFileSync(
  path.join(outDir, "REVEAL.html"),
  `<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>תמר · חשיפה אחרי נעילת השיפוט</title>
<style>body{font:16px/1.5 system-ui,Arial,sans-serif;margin:0;padding:10px}img{display:block;width:100%;max-width:420px;margin:4px 0}article{border-top:2px solid #2f5d8a;margin-top:16px}section{border-top:1px dashed #ccc;margin-top:8px}.banner{background:#a1361b;color:#fff;padding:8px;border-radius:8px}</style></head><body>
<h1>חשיפה אחרי נעילת השיפוט</h1>
${run.dry ? `<p class="banner">הדמיה בלבד: מודל מדומה. אין כאן שום ראיה לאיכות.</p>` : ""}
<p>קוד נעילה: <code>${esc(sheet.lock)}</code> · קומיט: <code>${esc(run.commit.slice(0, 12))}</code></p>
<p>העדפות: ההנחיה החדשה ${tally.candidate} · היום ${tally.baseline} · תיקו ${tally.tie} · אף אחת ${tally.none} · חסרה ראיה ${tally.no_evidence} · לא נענה ${tally.unanswered}</p>
<p>הדף הזה לא קובע שתמר מוכנה. ההחלטה שלך, על עבודות שהיא יצרה בעצמה בתוך המוצר.</p>
${html}</body></html>`
);
console.log(JSON.stringify({ reveal: path.join(outDir, "REVEAL.html"), preferred: tally }));
