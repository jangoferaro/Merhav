/**
 * 7D.8 part 3: the חרסית (02) fix experiment, prepared. NOT RUN WITH A MODEL: it needs the owner's approval.
 *
 * What it does, in the product's own code (designTools, the same tools the agent loop runs):
 *   1. rebuilds the 02 piece exactly as the 7D.6 replay did: Tamar's recorded tool inputs, the concepts Alon and Adi
 *      returned in the run (stored as they were), the owner's photo. Nothing is decided here;
 *   2. the render goes to the critic by code (autoCritique: the blind viewer, then the judge), a real critique;
 *   3. Tamar's independent, focused fix (pipeline.fixOnce): one structured call with her render, what the check
 *      and the critic said, and the layer list; she sends only the changes, code applies them (revise_layers),
 *      renders and checks again;
 *   4. the critic looks again, by code, only if the job's money allows it (otherwise the render is kept as an
 *      uncritiqued draft, and says so);
 *   5. the job is closed by code on the best piece by evidence, with the owner's message written from the records;
 *      before and after are saved, and a side-by-side picture is made by code (two renders next to each other,
 *      nothing in them changed).
 * Nothing of ours reaches the critic or Tamar: not the human critique, not a score, not our headline ideas. The
 * critic reads the job's own brief and chosen concept; Tamar reads what the tools returned.
 *
 * The cap is the product's own budget (every call reserves before it runs) and, in a real run, a hard spend guard
 * at the same number. --dry: a scripted model (no key, no money) with usage sized from measurements.
 *
 *   npx tsx scripts/studio-lab/phase7d8/harsit-fix.mts <input 02 dir> <out dir> --dry [--cap=0.25] [--heavy=1]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../../..");
// 7D.9: only Tamar's recorded tool inputs and the team's concepts of run 02 (trimmed copy; docs/ is not in the lab image).
const RUNDIR = path.join(ROOT, "scripts/studio-lab/phase7d9/run02");
const args = process.argv.slice(2);
const flag = (k: string, d: string) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const [inArg, outArg] = args.filter((a) => !a.startsWith("--"));
const INPUT = path.resolve(inArg ?? path.join(ROOT, "scripts/studio-lab/phase7d4ad/input/02"));
const OUT = path.resolve(outArg ?? path.join(ROOT, "docs/agents-audit/7d8/harsit-dry"));
const DRY = args.includes("--dry");
const CAP = Number(flag("cap", "0.25"));
const HEAVY = Number(flag("heavy", "1"));
if (!DRY && process.env.HARSIT_APPROVED !== "yes") {
  console.error("Not run: a real run needs the owner's approval (HARSIT_APPROVED=yes, set only after it is given).");
  process.exit(2);
}
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "harsit-fix-"));
process.env.DATA_DIR = tmp;
if (DRY) {
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
}
delete process.env.OPENAI_API_KEY; // no picture is generated in this experiment
const { ENV } = await import("../../../server/env");
ENV.dataDir = tmp;
const { db } = await import("../../../server/db");
const { saveUpload, getMedia, mediaPath } = await import("../../../server/modules/studio");
const { presetDelivery, openJob, linkDirections, logConcept, getJob } = await import("../../../server/modules/design/adJob");
const { recordRetrieved } = await import("../../../server/modules/design/concepts");
const { designTools } = await import("../../../server/modules/design/tools");
const { designerSystem, fixOnce, verdictOf } = await import("../../../server/modules/design/pipeline");
const { jobStatusMessage } = await import("../../../server/modules/design/ownerMessage");
const { llm, PRICE } = await import("../../../server/llm");
const B = await import("../../../server/modules/economy/budget");

let scripted: { kind: string; usage: Record<string, number>; usd: number; images: number }[] = [];
if (DRY) scripted = (await import("./scripted8")).installScripted8(llm(), HEAVY, PRICE, { outcome: flag("outcome", "keep_original") });
else {
  const { installSpendGuard } = await import("../../../server/evals/spendGuard");
  installSpendGuard(llm(), { capUsd: CAP, ledgerFile: path.join(OUT, "ledger.jsonl"), price: { input: PRICE.input, output: PRICE.output, cacheRead: PRICE.cacheRead, cacheWrite: PRICE.cacheWrite }, maxOutputTokens: 16000, label: "harsit-fix", charsPerToken: 2, inputAtCacheWrite: true });
}

const turn = JSON.parse(fs.readFileSync(path.join(RUNDIR, "turn.json"), "utf8")) as { events: { type: string; name?: string; input?: Record<string, unknown> }[] };
const records = JSON.parse(fs.readFileSync(path.join(RUNDIR, "records.json"), "utf8")) as { jobs: Record<string, string>[]; directions: Record<string, unknown>[] };
const biz = JSON.parse(fs.readFileSync(path.join(INPUT, "business.json"), "utf8")) as { market: string; name: string; about: string } & Record<string, unknown>;
const { market, name, about, ...profile } = biz;
const ws = "x7d8-harsit";
db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, name, about, market, Date.now(), JSON.stringify(profile));
presetDelivery(ws, { platform: "instagram_feed", format: "portrait" });
B.setCap("business_month", ws, CAP, "harsit fix experiment (cap)");
const media = saveUpload(ws, "owner photo", fs.readFileSync(path.join(INPUT, "photo.jpg")).toString("base64"), { from: "owner" });
const RUN_MEDIA = "4298f9a4-0e00-4365-8873-f6df1aefd745";
const mapIds = (o: unknown): unknown => (Array.isArray(o) ? o.map(mapIds) : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === RUN_MEDIA ? media.id : mapIds(v)])) : o);

const tools = designTools(ws, "designer") as unknown as { name: string; run: (i: unknown) => Promise<string>; schema: { safeParse(v: unknown): { success: boolean; data?: unknown; error?: { message: string } } } }[];
const log: { step: string; input?: unknown; out: string; at: string }[] = [];
const call = async (n: string, input: unknown) => {
  const t = tools.find((x) => x.name === n)!;
  const p = t.schema.safeParse(input);
  const out = p.success ? await t.run(p.data) : `Not run: ${p.error?.message.slice(0, 300)}`;
  // 7D.10: the record keeps the whole output (7D.9 cut it at 4,000 characters, mid-critique); only the console line is short.
  log.push({ step: n, input, out: out.replace(/⟦see:[^⟧]*⟧/g, ""), at: new Date().toISOString() });
  console.log(`${n}: ${out.split("\n")[0].slice(0, 150)}`);
  return out;
};
const spentNow = () => (db().prepare("SELECT coalesce(sum(coalesce(cost_usd, est_usd)),0) AS s FROM budget_ledger WHERE workspace_id = ? AND state != 'released'").get(ws) as { s: number }).s;

// 1-2. The 02 piece, rebuilt from the run's own inputs; its render is critiqued by code.
let made = "";
let subject = "";
let stopped: string | null = null;
try {
  for (const c of turn.events.filter((e) => e.type === "tool")) {
    if (c.name === "ask_concept_team") {
      const d = records.directions[0];
      db().prepare("INSERT INTO design_directions (id, workspace_id, brief, directions, written, source, created_at) VALUES (?,?,?,?,?,?,?)").run(d.id, ws, d.brief, d.directions, d.written, d.source ?? "", Date.now());
      const j = openJob(ws)!;
      recordRetrieved(ws, j.id, JSON.parse(records.jobs[0].refs));
      linkDirections(ws, j.id, d.id as string);
      logConcept(ws, j.id, { source: "team", outcome: "offered", directionsId: d.id as string });
      log.push({ step: "ask_concept_team", out: `(the run's concepts, stored as they were: ${d.id})`, at: new Date().toISOString() });
      continue;
    }
    if (c.name === "compose_layers" && made) break; // her second compose fixed a refusal the first no longer has
    const out = await call(c.name!, mapIds(c.input));
    if (c.name === "compose_layers") {
      made = out;
      subject = String((c.input as { subject: string }).subject);
      break;
    }
  }
  const before = { verdict: verdictOf(made), spent: spentNow() };
  log.push({ step: "after critique", out: JSON.stringify(before), at: new Date().toISOString() });

  // 3-4. Tamar's independent fix, then the critic again if the money allows.
  if (before.verdict !== "ready_for_owner" && before.verdict !== "not_critiqued_budget" && before.verdict !== "not_rendered") {
    const j = openJob(ws)!;
    made = await fixOnce(ws, { call, note: (s, o) => log.push({ step: s, out: o, at: new Date().toISOString() }), system: designerSystem(ws), subject, made, format: j.delivery?.format ?? "portrait", request: j.request, directionsId: j.directionsId });
  }
} catch (e) {
  const { isBudgetStop } = await import("../../../server/llm");
  stopped = isBudgetStop(e) ? "budget" : "error";
  log.push({ step: "stopped", out: stopped === "budget" ? "the cap cannot pay the next model call" : `a step failed: ${(e as Error)?.message ?? e}`, at: new Date().toISOString() });
}

// 5. Close by code; save before / after and the side-by-side.
const j = openJob(ws) ?? getJob(ws, (db().prepare("SELECT id FROM ad_jobs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 1").get(ws) as { id: string }).id)!;
const st = await jobStatusMessage(ws, { jobId: j.id, stopped: stopped as "budget" | "error" | null, close: true });
const prods = db().prepare("SELECT id, media FROM productions WHERE workspace_id = ? ORDER BY created_at").all(ws) as { id: string; media: string }[];
const files: string[] = [];
for (const [i, p] of prods.entries()) {
  const m = getMedia(ws, (JSON.parse(p.media) as string[])[0]);
  if (!m) continue;
  const f = path.join(OUT, `${i === 0 ? "before" : `after-${i}`}-${p.id}.png`);
  fs.copyFileSync(mediaPath(m), f);
  files.push(f);
}
if (files.length >= 2) {
  const sharp = (await import("sharp")).default;
  const h = 1350;
  const tiles = await Promise.all([files[0], files.at(-1)!].map((f) => sharp(f).resize({ height: h }).png().toBuffer()));
  const label = (t: string) => Buffer.from(`<svg width="1080" height="70"><rect width="1080" height="70" fill="#ffffff"/><text x="540" y="48" font-size="36" font-family="Heebo, Arial" text-anchor="middle" fill="#222">${t}</text></svg>`);
  await sharp({ create: { width: 1080 * 2 + 40, height: h + 70, channels: 3, background: "#ffffff" } })
    .composite([
      { input: label("לפני (המודעה המשוחזרת)"), left: 0, top: 0 },
      { input: label("אחרי (תיקון של תמר)"), left: 1120, top: 0 },
      { input: tiles[0], left: 0, top: 70 },
      { input: tiles[1], left: 1120, top: 70 },
    ])
    .png()
    .toFile(path.join(OUT, "side-by-side.png"));
}
const critiques = db().prepare("SELECT round, media_id, blind, judgement FROM design_critiques WHERE workspace_id = ? ORDER BY round").all(ws) as { round: number; media_id: string; blind: string | null; judgement: string | null }[];
const { versionsOf, chooseVersion } = await import("../../../server/modules/design/delivery");
const { fixesOf } = await import("../../../server/modules/visual/verifyFix");
const finalJob = getJob(ws, j.id)!;
const choice = chooseVersion(await versionsOf(ws, finalJob.pieces));
const ledger = db().prepare("SELECT what, state, est_usd, cost_usd FROM budget_ledger WHERE workspace_id = ? ORDER BY at").all(ws);
fs.writeFileSync(
  path.join(OUT, "result.json"),
  JSON.stringify(
    {
      dry: DRY,
      capUsd: CAP,
      heavy: HEAVY,
      stopped,
      spentUsd: Math.round(spentNow() * 1e4) / 1e4,
      message: st?.text,
      status: getJob(ws, j.id)?.status,
      critiques: critiques.map((c) => ({ round: c.round, media: c.media_id, blind: !!c.blind, verdict: c.judgement ? JSON.parse(c.judgement).verdict : null, compared: c.judgement ? !!JSON.parse(c.judgement).resolved : false })),
      // 7D.10: everything the critics wrote, whole (the evidence), and what code measured and chose.
      critiquesFull: critiques.map((c) => ({ round: c.round, media: c.media_id, blind: c.blind ? JSON.parse(c.blind) : null, judgement: c.judgement ? JSON.parse(c.judgement) : null })),
      fixes: subject ? fixesOf(ws, subject) : [],
      choice,
      delivered: { pieceId: finalJob.selected, status: finalJob.status, why: finalJob.selection?.why ?? null },
      env: { STUDIO_TRACK: process.env.STUDIO_TRACK ?? null, PIPELINE_FIXES: process.env.PIPELINE_FIXES ?? null, CRITIQUES_PER_PIECE: process.env.CRITIQUES_PER_PIECE ?? null },
      ledger,
      scripted,
      files: files.map((f) => path.basename(f)),
      steps: log,
    },
    null,
    2
  )
);
console.log(JSON.stringify({ cap: CAP, heavy: HEAVY, stopped, spent: spentNow(), critiques: critiques.map((c) => c.judgement ? JSON.parse(c.judgement).verdict : "none"), files: files.map((f) => path.basename(f)) }));
console.log(st?.text);
process.exit(0);
