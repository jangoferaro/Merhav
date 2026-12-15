/** 7D.12: the 7D.11 runner unchanged except that it routes through router12 (official billing rules, fair OpenAI translation).
 *
 * 7D.11 part 6, stage S1: the critic's two calls (blind description + professional critique / comparison) by each
 * candidate, on recorded Harsit renders whose better version the owner already judged. The product's own
 * blindCritique runs every call; router.ts only changes who answers. Scored in code; a blind sheet for the owner.
 *   npx tsx scripts/studio-lab/phase7d12/routing/run-s1.mts <out dir> [--dry] [--cap=1.90] [--candidates=opus,sonnet,...]
 * Without --dry it spends money: run only with the owner's approval of the cap.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const args = process.argv.slice(2);
const OUT = path.resolve(args.find((a) => !a.startsWith("--")) ?? "s1-out");
const DRY = args.includes("--dry");
const flag = (k: string, d: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const CAP = Number(flag("cap", "1.90"));
const WHO = flag("candidates", "opus,sonnet,haiku,luna,mini").split(",");
const REPO = path.resolve(import.meta.dirname, "../../../..");
fs.mkdirSync(OUT, { recursive: true });
if (DRY) {
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
}
const { ENV } = await import("../../../../server/env");
Object.assign(ENV, { dataDir: path.join(OUT, "data"), market: null });
fs.mkdirSync(ENV.dataDir, { recursive: true });
const { openDb, setDb, db } = await import("../../../../server/db");
setDb(openDb(path.join(OUT, "s1.db")));
const { llm } = await import("../../../../server/llm");
const C = await import("../../../../server/modules/design/blindCritic");
const { installRouter12: installRouter, CapExceeded } = await import("./router12");
if (DRY) (await import("../../phase7d8/scripted8")).installScripted8(llm(), 1, { input: 4, output: 20 }, { outcome: "take_fix" });

// The recorded inputs (nothing here is written for the experiment: brief, rationale, goals and measurements as they were).
const run = JSON.parse(fs.readFileSync(path.join(REPO, "docs/agents-audit/7d9/harsit/records/result.json"), "utf8")) as { steps: { step: string; input?: Record<string, unknown> }[] };
const st = (n: string) => run.steps.find((s) => s.step === n)!.input!;
const job = st("start_ad_job");
const brief = `${job.request}\nsells ${job.sells}; audience ${job.audience}; goal ${job.goal}; stopper ${job.stopper}; desire ${job.desire}; unique ${job.unique}`;
const rationale = String(st("compose_layers").rationale ?? "");
const goals = String(st("revise_layers").rationale ?? "");
const measuredText = (f: string) => {
  const j = JSON.parse(fs.readFileSync(path.join(REPO, f), "utf8")) as { checks: { layer: string; what: string; asked: string; drawn: string; ok: boolean }[] };
  const bad = j.checks.filter((c) => !c.ok);
  return [`Measured after the fix (code, on the render): ${j.checks.length - bad.length} of ${j.checks.length} checks as asked.`, ...bad.map((c) => `- NOT AS ASKED ${c.layer} ${c.what}: asked ${c.asked}, drawn ${c.drawn}`)].join("\n");
};
const pic = (f: string) => ({ mime: "image/png" as const, data: fs.readFileSync(path.join(REPO, f)) });
const R = {
  origOld: { file: "docs/agents-audit/7d10/harsit/1-original.png", owner: 6.8 },
  fixOld: { file: "docs/agents-audit/7d10/harsit/2-fix-as-delivered.png", owner: 6.4, measured: "docs/agents-audit/7d10/harsit/evidence/measured-frozen.json" },
  fixNew: { file: "docs/agents-audit/7d11/harsit/2-fix-new-engine.png", owner: 7.2, measured: "docs/agents-audit/7d11/harsit/evidence/e11-fix-5-measured.json" },
};
/** Defects code measured on each render: a critic that sees the picture should name them. */
const DEFECTS: Record<string, { what: string; words: RegExp }[]> = {
  fixOld: [
    { what: "grain/texture boxes around the cup and bowl drawings", words: /rectang|box|square|patch|frame around|halo|מלבן|ריבוע|כתם|מסגרת/i },
    { what: "the dark band ends in a hard edge (not a fade)", words: /hard edge|sharp edge|abrupt|line across|seam|קו חד|קצה חד|חיתוך|מעבר חד/i },
  ],
  fixNew: [{ what: "the brand name runs into the call to action", words: /crowd|touch|cramped|collid|tight|no (space|room|gap)|צמוד|צפוף|נדבק|נוגע|בלי רווח/i }],
  origOld: [],
};
const PAIRS = [
  { id: "orig-vs-fixOld", before: "origOld", after: "fixOld", ownerPrefers: "before" },
  { id: "orig-vs-fixNew", before: "origOld", after: "fixNew", ownerPrefers: "after" },
] as const;

const ledger: import("./router12").LedgerLine[] = [];
const answers: { kind: string; candidate: string; text: string }[] = [];
const requests: { kind: string; candidate: string; body: unknown }[] = [];
const results: Record<string, unknown>[] = [];
let k = 0;
// Installed once; who answers is switched per candidate (a second install would wrap the first).
const cfg = { assign: {} as Partial<Record<import("./router12").Kind, string>>, fallback: "opus", capUsd: CAP, dry: DRY, ledger, answers, requests };
installRouter(llm(), cfg);
for (const cand of WHO) {
  cfg.assign = { blind: cand, judge: cand };
  cfg.fallback = cand;
  const ws = `s1_${cand}`;
  db().prepare("INSERT OR IGNORE INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'business',?,?)").run(ws, "חרסית", "he", Date.now(), JSON.stringify({ services: [{ name: "סדנה זוגית", price: "420 ₪" }] }));
  const one = async (label: string, input: Parameters<typeof C.blindCritique>[1]) => {
    const before = answers.length;
    try {
      const r = await C.blindCritique(ws, input);
      return { label, ok: true, critique: r, said: answers.slice(before).map((a) => a.text).join("\n") };
    } catch (e) {
      if (e instanceof CapExceeded) throw e;
      return { label, ok: false, error: String((e as Error).message ?? e).slice(0, 400), said: answers.slice(before).map((a) => a.text).join("\n") };
    }
  };
  try {
    for (const key of ["origOld", "fixOld", "fixNew"] as const) {
      if (cand === "opus" && key === "origOld") continue; // recorded in 7D.9 (the same product code and model)
      const r = await one(key, { subject: `harsit-${key}`, mediaId: `m_${key}_${++k}`, picture: pic(R[key].file), brief, rationale, tech: [] });
      const found = DEFECTS[key].map((d) => ({ defect: d.what, named: d.words.test(r.said) }));
      results.push({ candidate: cand, task: "critique", render: key, ...r, defects: found });
    }
    for (const p of PAIRS)
      for (const flip of [false, true]) {
        const after = R[p.after];
        const r = await one(`${p.id}${flip ? "-flipped" : ""}`, { subject: `harsit-${p.id}-${flip}`, mediaId: `m_${p.after}_${++k}`, picture: pic(after.file), brief, rationale: goals, tech: [], compare: { before: pic(R[p.before].file), beforeMediaId: `m_${p.before}_${k}`, goals, measured: measuredText(after.measured), flip } });
        const cmp = (r as { critique?: { judgement?: { resolved?: { outcome: string } } } }).critique?.judgement?.resolved;
        const picked = cmp ? (cmp.outcome === "take_fix" ? "after" : cmp.outcome === "keep_original" || cmp.outcome === "fix_new_problems" ? "before" : "neither") : "no answer";
        results.push({ candidate: cand, task: "compare", pair: p.id, flip, ownerPrefers: p.ownerPrefers, picked, agrees: picked === p.ownerPrefers, ...r });
      }
  } catch (e) {
    if (!(e instanceof CapExceeded)) throw e;
    results.push({ candidate: cand, stopped: (e as Error).message });
    break;
  }
}

// Scores (code) and the owner's blind sheet (models hidden behind letters; the key is kept apart).
const score = WHO.map((c) => {
  const mine = results.filter((r) => r.candidate === c);
  const cmp = mine.filter((r) => r.task === "compare");
  const def = mine.flatMap((r) => (r.defects as { named: boolean }[] | undefined) ?? []);
  const bothOrders = PAIRS.filter((p) => cmp.filter((r) => r.pair === p.id).every((r) => r.agrees)).length;
  return { candidate: c, valid: mine.filter((r) => r.ok).length, calls: mine.length, pairsRightBothOrders: `${bothOrders}/${PAIRS.length}`, flips: PAIRS.filter((p) => new Set(cmp.filter((r) => r.pair === p.id).map((r) => r.picked)).size > 1).length, defectsNamed: `${def.filter((d) => d.named).length}/${def.length}`, usd: Math.round(ledger.filter((l) => l.candidate === c).reduce((s, l) => s + l.usd, 0) * 1e4) / 1e4 };
});
const letters = [...WHO].sort(() => crypto.randomInt(3) - 1).map((c, i) => [c, String.fromCharCode(65 + i)] as const);
const key = Object.fromEntries(letters);
const sheet = ["# S1 - blind sheet (models hidden)", "", ...(["fixOld", "fixNew"] as const).flatMap((r) => [`## ${r}`, ...letters.map(([c, L]) => `### ${L}\n${String(results.find((x) => x.candidate === c && x.render === r)?.said ?? "(none)").slice(0, 6000)}`)])].join("\n\n");
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ dry: DRY, cap: CAP, candidates: WHO, score, ledger, results }, null, 2));
fs.writeFileSync(path.join(OUT, "openai-requests.json"), JSON.stringify(requests, null, 2));
fs.writeFileSync(path.join(OUT, "blind-sheet.md"), sheet);
fs.writeFileSync(path.join(OUT, "blind-key.json"), JSON.stringify(key));
console.log(JSON.stringify({ dry: DRY, spent: Math.round(ledger.reduce((s, l) => s + l.usd, 0) * 1e4) / 1e4, calls: ledger.length, score }, null, 1));
process.exit(0);
