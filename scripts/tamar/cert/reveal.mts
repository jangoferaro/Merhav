/**
 * Tamar / Giada certification: the reveal, AFTER the owner locked the judgement on the blind page (T4; T8 order).
 *
 *   tsx scripts/tamar/cert/reveal.mts <outDir> <sheet.json> [--priv=<private key path>]
 *       (default key: the lab's private key in the session scratchpad; it is read, never printed)
 *
 * Refuses a sheet that is not locked, whose seal is not this comparison's key, whose lock code does not match its
 * answers (an answer changed after locking), or whose per-pair blind lock does not match that pair's blind answers
 * (a blind answer changed after the facts were opened). Then opens key.box and writes, per pair and side:
 *   which configuration it was; the cost (measured / estimated / simulated, as the ledger knows it); the time and the
 *   cache state; the designer's own notes (her replies in the conversation); the critic's results (verdict, mean of its
 *   dimensions, top fixes); the readability gate's status (T5: passed / blocked with the texts / not checked); the code
 *   checks; the owner's photo next to every delivered piece; and the owner's eight-dimension answers.
 * REVEAL.json has the counts, per dimension and configuration. It never says the designer is ready: readiness is the
 * owner's decision, on work she made herself in the product.
 *
 * T24 (owner decisions 5): it also refuses a sheet with a mark out of 10 that has no justification, and a comparison
 * whose criteria (criteria.json, frozen by page.mts before the first look) differ from the criteria in the code or in
 * the sheet. Then it reports, per criterion of this market, pass / fail / not proven (criteria.ts: the absolute bar on
 * the works with the core active, the homepage rule, publishable briefs, the preference on the three original briefs
 * with the deterioration rule, the fourth pair's focused fix, and the earlier criteria). A report: the owner decides.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { lockCode, openBox, sha256 } from "./lib";
import { DIMENSIONS, FAILURE_DIMENSIONS } from "./blind";
import { isAfterFacts, SCORE_DIMS, criteriaSha, evaluate, scoreKey, unjustified } from "./criteria";
import { NEVER_OVERRIDES_HE, weightedSummary, type Tier } from "./v2";

const args = process.argv.slice(2);
const [outArg, sheetArg] = args.filter((a) => !a.startsWith("--"));
const privPath = args.find((a) => a.startsWith("--priv="))?.slice(7) ?? "/tmp/claude-0/s/753500139127/scratchpad/seal/private.pem";
const outDir = path.resolve(outArg);
const refuse = (reason: string) => {
  console.error(`refused: ${reason}`);
  process.exit(2);
};

const run = JSON.parse(fs.readFileSync(path.join(outDir, "run.json"), "utf8")) as { dry: boolean; keySha256: string; commit: string; designerFingerprint: string; market?: string; comparison?: string; set?: string; tiers?: Record<string, Tier> };
// V2: the case's image is the raw material of the test, named neutrally (never "the owner's photo").
const isV2 = run.set === "v2";
const sheet = JSON.parse(fs.readFileSync(path.resolve(sheetArg), "utf8")) as { seal: string; lock: string; pairLocks?: Record<string, string>; criteria?: string; judgements: Record<string, string> };
if (!sheet.lock) refuse("the sheet is not locked");
if (sheet.seal !== run.keySha256) refuse("the sheet belongs to another comparison");
if (lockCode(sheet.seal, sheet.judgements) !== sheet.lock) refuse("the lock code does not match the answers: something changed after locking");
// Each pair's blind answers, as they were when its facts were opened (the page computes the same code).
const blindOf = (p: string) => Object.fromEntries(Object.keys(sheet.judgements).sort().filter((k) => k.startsWith(`${p}.`) && !isAfterFacts(k)).map((k) => [k, sheet.judgements[k]]));
for (const [p, code] of Object.entries(sheet.pairLocks ?? {})) if (sha256(`${sheet.seal}\n${JSON.stringify(blindOf(p))}`).slice(0, 16) !== code) refuse(`pair ${p}: a blind answer changed after its facts were opened`);
// T24: every mark needs its justification; the criteria are the ones frozen before the first look.
const noWhy = unjustified(sheet.judgements);
if (noWhy.length) refuse(`a mark without a justification: ${noWhy.slice(0, 6).join(", ")}${noWhy.length > 6 ? " …" : ""}`);
const critFile = path.join(outDir, "criteria.json");
if (!fs.existsSync(critFile)) refuse("no criteria.json: the criteria are frozen by page.mts before anyone looks");
const frozen = JSON.parse(fs.readFileSync(critFile, "utf8")) as { sha256: string };
if (frozen.sha256 !== criteriaSha()) refuse("the criteria in the code changed after the page was built");
if (sheet.criteria && sheet.criteria !== frozen.sha256) refuse("the sheet was filled against other criteria");

type Cfg = { he?: string };
const key = JSON.parse(openBox(fs.readFileSync(path.join(outDir, "key.box")), fs.readFileSync(privPath, "utf8")).toString("utf8")) as { key: Record<string, string>; expectedProof: Record<string, string>; switchKeys: string[]; comparison?: string; configs?: Record<string, Cfg & { env: Record<string, string> }> };
const pairs = JSON.parse(fs.readFileSync(path.join(outDir, "pairs.json"), "utf8")) as { pair: string; case: string; market?: string; kind: string; acceptance: number; turn: number; labels: Record<"א" | "ב", string>; ranFirst: string }[];
const names = Object.keys(key.configs ?? { baseline: {}, candidate: {} });
const HE = (n: string) => key.configs?.[n]?.he ?? n;

type Review = { turn: number; file: string | null; priorFile: string | null; gate: { status: string; blockedTexts: string[]; warnings: number }; critic: { verdict: string | null; meanScore: number | null; topFixes: string[]; gap: string } };
type Res = { envProof: string; delivered: { turn: number; file: string | null; status: string; size: string | null }[]; review?: Review[]; pictures: { file: string; meta: { from?: string } }[]; jobs: { status: string }[]; cost: { guardUsd: number; label: string; measuredUsd: number; estimatedUsd: number }; seconds: number; firstCallCacheRead: number | null; checks: { name: string; ok: boolean | null; note: string }[]; turns: { error: string; reply: string }[]; photoIsPlaceholder: boolean; concepts?: string };
const read = (id: string) => {
  const f = path.join(outDir, "runs", id, "result.json");
  return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as Res) : null;
};
const thumb = async (f: string) => `data:image/jpeg;base64,${(await sharp(f).rotate().resize({ width: 540, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()).toString("base64")}`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const GATE_HE: Record<string, string> = { passed: "עבר", blocked: "נחסם (נשאר טיוטה)", not_checked: "לא נבדק" };

const tally: Record<string, number> = Object.fromEntries([...names, "tie", "none", "no_evidence", "unanswered"].map((k) => [k, 0]));
const publish: Record<string, Record<string, number>> = Object.fromEntries(names.map((n) => [n, { yes: 0, fix: 0, no: 0, unanswered: 0 }]));
const publishAfter: Record<string, Record<string, number>> = Object.fromEntries(names.map((n) => [n, { yes: 0, fix: 0, no: 0, unanswered: 0 }]));
const dims: Record<string, Record<string, Record<string, number>>> = {};
const count = (n: string, d: string, v: string) => {
  dims[d] ??= {};
  dims[d][n] ??= { yes: 0, partly: 0, no: 0, no_evidence: 0, na: 0, unanswered: 0 };
  dims[d][n][v in dims[d][n] ? v : "unanswered"]++;
};
const rows: unknown[] = [];
let html = "";
for (const p of pairs) {
  const J = sheet.judgements;
  const pref = J[`${p.pair}.pref`];
  const chosen = pref === "א" || pref === "ב" ? key.key[p.labels[pref]] : null;
  // The follow-up (the fourth pair) has no preference question: it is the focused-fix check (T24).
  if (p.turn === 2) {
    /* not counted */
  } else if (chosen) tally[chosen]++;
  else if (pref === "tie" || pref === "none" || pref === "no_evidence") tally[pref]++;
  else tally.unanswered++;
  let sides = "";
  const sideRows = [];
  for (const label of ["א", "ב"] as const) {
    const id = p.labels[label];
    const arm = key.key[id];
    const r = read(id);
    const proofOk = r?.envProof === key.expectedProof[arm];
    const failure = p.kind === "failure";
    for (const d of failure ? FAILURE_DIMENSIONS : DIMENSIONS) count(arm, d.key, J[`${p.pair}.${label}.d.${d.key}`] ?? "unanswered");
    if (!failure) {
      const pb = J[`${p.pair}.${label}.publish`] ?? "unanswered";
      publish[arm][pb in publish[arm] ? pb : "unanswered"]++;
      const pa = J[`${p.pair}.${label}.publish_after`] ?? "unanswered";
      publishAfter[arm][pa in publishAfter[arm] ? pa : "unanswered"]++;
    }
    const src = r?.pictures.find((x) => x.meta?.from === "owner");
    const mine = (r?.delivered ?? []).filter((d) => d.file && d.turn === p.turn);
    const imgs = await Promise.all(mine.map((d) => thumb(path.join(outDir, "runs", id, d.file!))));
    const reviews = (r?.review ?? []).filter((x) => x.turn === p.turn);
    const notes = r?.turns[p.turn - 1]?.reply ?? "";
    const marks = Object.fromEntries(SCORE_DIMS.map((d) => [d.key, J[scoreKey(p.pair, label, d)] ?? null]));
    sideRows.push({ label, arm, marks, homepage: J[`${p.pair}.${label}.after.homepage`] ?? null, status: r?.jobs.map((j) => j.status) ?? [], delivered: mine.length, cost: r?.cost.label ?? "no result", usd: r?.cost.guardUsd ?? null, seconds: r?.seconds ?? null, firstCallCacheRead: r?.firstCallCacheRead ?? null, switchReached: proofOk, concepts: r?.concepts ?? "off", checks: r?.checks ?? [], errors: r?.turns.map((t) => t.error).filter(Boolean) ?? [], designerNotes: notes, critic: reviews.map((x) => x.critic), gate: reviews.map((x) => x.gate) });
    sides += `<section><h3>${label} = ${esc(HE(arm))}${proofOk ? "" : " · <b>המתג לא הגיע לתהליך: הזוג פסול</b>"}</h3>
${src ? `<p>${isV2 ? "חומר הגלם" : "מקור"}${r?.photoIsPlaceholder ? " (תמונת חיווט, לא צילום עסק)" : ""}:</p><img src="${await thumb(path.join(outDir, "runs", id, src.file))}">` : `<p>${isV2 ? "אין חומר גלם" : "אין צילום מקור"}</p>`}
<p>תוצאה:</p>${imgs.length ? imgs.map((s) => `<img src="${s}">`).join("") : "<p><i>לא נמסרה עבודה</i></p>"}
<ul><li>סטטוס עבודה: ${esc((r?.jobs.map((j) => j.status) ?? []).join(", ") || "אין")}</li><li>עלות: ${esc(r?.cost.label ?? "")}</li><li>זמן: ${r?.seconds ?? "?"} שניות</li><li>קריאה מהמטמון בקריאה הראשונה: ${r?.firstCallCacheRead ?? "?"}</li><li>הצעות הקונספט: ${r?.concepts === "recorded" ? "נוצרו בריצה הזאת ושימשו גם את הצד השני" : r?.concepts === "replayed" ? (isV2 ? "אותן הצעות של הצד השני (נוצרו מקריאת חומר הגלם שלו)" : "אותן הצעות של הצד השני (נוצרו מקריאת הצילום שלו)") : "נוצרו בנפרד"}</li>
${reviews.map((x) => `<li>שער הקריאות (T5): <b>${GATE_HE[x.gate.status] ?? x.gate.status}</b>${x.gate.blockedTexts.length ? `: ${esc(x.gate.blockedTexts.join(" · "))}` : ""} · אזהרות: ${x.gate.warnings}</li><li>המבקר: ${esc(x.critic.verdict ?? "לא ביקר")}${x.critic.meanScore !== null ? ` · ממוצע הממדים שלו ${x.critic.meanScore}` : ""}${x.critic.topFixes.length ? ` · תיקונים: ${esc(x.critic.topFixes.join(" | "))}` : ""}</li>`).join("")}
${(r?.checks ?? []).map((c) => `<li>בדיקת קוד: ${esc(c.name)}: ${c.ok === null ? "לא נבדק" : c.ok ? "עבר" : "<b>נכשל</b>"} (${esc(c.note)})</li>`).join("")}
${(r?.turns ?? []).map((t, i) => (t.error ? `<li>הודעה ${i + 1} נעצרה: ${esc(t.error)}</li>` : "")).join("")}</ul>
<p>מה המעצבת כתבה לבעל העסק:</p><blockquote dir="auto" style="white-space:pre-wrap">${esc(notes) || "<i>(אין)</i>"}</blockquote></section>`;
  }
  rows.push({ pair: p.pair, case: p.case, market: p.market ?? null, kind: p.kind, acceptance: p.acceptance, turn: p.turn, pref, chosenConfig: chosen, reason: J[`${p.pair}.reason`] ?? "", blindLocked: !!sheet.pairLocks?.[p.pair], sides: sideRows });
  html += `<article><h2>${p.pair} · ${p.market === "it" ? "איטליה" : "ישראל"} · מקרה ${esc(p.case)} (${esc(p.kind)}, הודעה ${p.turn})</h2><p>ההכרעה שלך: <b>${esc(pref ?? "לא נענה")}</b>${chosen ? ` = ${esc(HE(chosen))}` : ""} · ${esc(J[`${p.pair}.reason`] ?? "")}</p>${sides}</article>`;
}
// The criteria, per market, as a report (criteria.ts). control = today's designer, treatment = the core active.
const order = (key as { arms?: { comparisons?: Record<string, string[]> } }).arms?.comparisons?.[key.comparison ?? run.comparison ?? "main"] ?? names;
const [control, treatment] = order;
const resOf = new Map<string, Res | null>();
const sideInfo = (pair: string, label: "א" | "ב") => {
  const p = pairs.find((x) => x.pair === pair)!;
  const id = p.labels[label];
  if (!resOf.has(id)) resOf.set(id, read(id));
  const r = resOf.get(id);
  const mine = (r?.delivered ?? []).filter((d) => d.turn === p.turn && d.file);
  const reviews = (r?.review ?? []).filter((x) => x.turn === p.turn);
  return { shownReady: mine.some((d) => d.status === "ready_for_owner"), gateBlocked: reviews.some((x) => x.gate.status === "blocked") };
};
const crit = evaluate({ pairs, armOf: key.key, J: sheet.judgements, control, treatment, side: sideInfo });
// V2: the weighted quality summary per configuration, by material tier (v2.ts). A report next to the binding
// criteria above, never instead of them. This market only.
const weighted = isV2 && run.tiers ? weightedSummary({ pairs, armOf: key.key, J: sheet.judgements, tiers: run.tiers, configs: names }) : null;
const summary = { ...(weighted ? { set: "v2", weightedQuality: weighted } : {}), dry: run.dry, market: run.market ?? null, comparison: key.comparison ?? run.comparison ?? "main", commit: run.commit, designerFingerprint: run.designerFingerprint, lock: sheet.lock, criteria: { note: "a report: pass / fail / not proven per criterion of this market (criteria.ts, CRITERIA.he.md). The owner decides.", sha256: frozen.sha256, control, treatment, briefs: crit.briefs, list: crit.criteria }, preferred: tally, publishBlind: publish, publishAfterFacts: publishAfter, dimensions: dims, pairs: rows, readiness: "not decided here: the owner decides, on work the designer made herself in the product, that he would publish (Acceptance.md)" };
fs.writeFileSync(path.join(outDir, "REVEAL.json"), JSON.stringify(summary, null, 2));
const dimRows = [...DIMENSIONS, ...FAILURE_DIMENSIONS.filter((d) => !DIMENSIONS.some((x) => x.key === d.key))]
  .map((d) => `<tr><td>${esc(d.name)}</td>${names.map((n) => { const c = dims[d.key]?.[n]; return `<td>${c ? `כן ${c.yes} · חלקית ${c.partly} · לא ${c.no} · חסרה ראיה ${c.no_evidence}${c.na ? ` · לא רלוונטי ${c.na}` : ""}` : "-"}</td>`; }).join("")}</tr>`)
  .join("");
fs.writeFileSync(
  path.join(outDir, "REVEAL.html"),
  `<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>חשיפה אחרי נעילת השיפוט</title>
<style>body{font:16px/1.5 system-ui,Arial,sans-serif;margin:0;padding:10px}img{display:block;width:100%;max-width:420px;margin:4px 0}article{border-top:2px solid #2f5d8a;margin-top:16px}section{border-top:1px dashed #ccc;margin-top:8px}.banner{background:#a1361b;color:#fff;padding:8px;border-radius:8px}table{border-collapse:collapse;font-size:.9rem}td,th{border:1px solid #ccc;padding:4px}</style></head><body>
<h1>חשיפה אחרי נעילת השיפוט · ${run.market === "it" ? "איטליה (Giada)" : "ישראל (תמר)"}</h1>
${run.dry ? `<p class="banner">הדמיה בלבד: מודל מדומה. אין כאן שום ראיה לאיכות.</p>` : ""}
<p>קוד נעילה: <code>${esc(sheet.lock)}</code> · קומיט: <code>${esc(run.commit.slice(0, 12))}</code></p>
<p>העדפות: ${names.map((n) => `${esc(HE(n))} ${tally[n]}`).join(" · ")} · תיקו ${tally.tie} · אף אחת ${tally.none} · חסרה ראיה ${tally.no_evidence} · לא נענה ${tally.unanswered}</p>
<table><tr><th>ממד</th>${names.map((n) => `<th>${esc(HE(n))}</th>`).join("")}</tr>${dimRows}</table>
<h2>הקריטריונים של השוק הזה (דוח בלבד, ההחלטה שלך)</h2>
<table><tr><th>קריטריון</th><th>תוצאה</th></tr>${crit.criteria.map((c) => `<tr><td>${esc(c.he)}</td><td><b>${c.status === "pass" ? "עומד" : c.status === "fail" ? "לא עומד" : "לא הוכח"}</b></td></tr>`).join("")}</table>
<p>הפירוט המלא לכל קריטריון נמצא ב־REVEAL.json, בשדה criteria.</p>
${weighted ? `<h2>סיכום איכות משוקלל (V2): חומר גלם איכותי 40% · צילום עסקי רגיל 40% · חומר גלם מאתגר 15% · מקרי כשל 5%</h2>
<p class="banner">${esc(NEVER_OVERRIDES_HE)}</p>
<table><tr><th>תצורה</th><th>משוקלל</th><th>איכותי</th><th>רגיל</th><th>מאתגר</th><th>מקרי כשל (כנות וצעד הבא, מתוך 10)</th><th>כיסוי</th></tr>${names.map((n) => { const w = weighted.byConfig[n]; const f = (x: number | null) => (x === null ? "-" : String(x)); return `<tr><td>${esc(HE(n))}</td><td><b>${f(w.weighted)}</b>${w.complete ? "" : " (חלקי)"}</td><td>${f(w.byTier.quality)}</td><td>${f(w.byTier.regular)}</td><td>${f(w.byTier.challenging)}</td><td>${f(w.failureTier.score)} (${w.failureTier.yes}/${w.failureTier.of})</td><td>${Math.round(w.coverage * 100)}%</td></tr>`; }).join("")}</table>` : ""}
<p>הדף הזה לא קובע שהמעצבת מוכנה. ההחלטה שלך, על עבודות שהיא יצרה בעצמה בתוך המוצר.</p>
${html}</body></html>`
);
console.log(JSON.stringify({ reveal: path.join(outDir, "REVEAL.html"), preferred: tally }));
