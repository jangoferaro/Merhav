/**
 * 7D.3 the designer test (staging only, its own Railway project). Started once by staging.mts
 * (RUN_EXPERIMENT=designer-<n>); a restart never starts it again.
 *
 *   - Refuses to start unless the designer is exactly what was frozen (freeze.json, sha256).
 *   - Its own fresh database and media folder on the volume: dummy businesses from briefs.json only.
 *   - For each brief: a new business, the real team installed, the owner's words sent as they are to the real
 *     designer (Tamar / Giada) through the product's own agent turn. Nobody writes HTML, SVG, fonts, colours
 *     or copy for her. She may ask her colleagues (same guard, same budget).
 *   - Hard money cap: $1.00 a business in its own crash-safe ledger, so the three together can never pass $3.00.
 *     Only the Anthropic key reaches this process (the runner removes every other provider's key): no paid
 *     pictures, music or video can be made.
 *   - If she never had her own picture critiqued, the experiment runs the same blind critic once on her last
 *     picture (marked so), so every design has the stranger's first look.
 *   - Everything is kept: every round's picture, directions, critiques, the full turn, cost and time.
 *
 *   tsx scripts/studio-lab/phase7d3/designer.mts <outDir>
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(process.argv[2] ?? "/data/7d3");
const runDir = path.join(out, "designer");
fs.mkdirSync(runDir, { recursive: true });
const log = (m: string) => console.log(`${new Date().toISOString()} ${m}`);
const write = (f: string, v: unknown) => fs.writeFileSync(path.join(runDir, f), typeof v === "string" ? v : JSON.stringify(v, null, 2));

// 1. The freeze.
const { fingerprint } = await import("./fingerprint");
const frozen = JSON.parse(fs.readFileSync(path.join(here, "freeze.json"), "utf8")) as { sha256: string; files: Record<string, string> };
const now = await fingerprint();
if (now.sha256 !== frozen.sha256) {
  const changed = Object.keys({ ...frozen.files, ...now.files }).filter((f) => frozen.files[f] !== now.files[f]);
  write("REFUSED.json", { reason: "the designer is not what was frozen", frozen: frozen.sha256, now: now.sha256, changed });
  log(`refused: fingerprint ${now.sha256} != frozen ${frozen.sha256}`);
  process.exit(2);
}
write("freeze-check.json", { ok: true, sha256: now.sha256, model: now.model, checkedAt: new Date().toISOString() });

// 2. Its own database and media, on the volume.
const { ENV } = await import("../../../server/env");
Object.assign(ENV, { dataDir: path.join(runDir, "data"), market: null });
fs.mkdirSync(ENV.dataDir, { recursive: true });
const { openDb, setDb, db } = await import("../../../server/db");
setDb(openDb(path.join(runDir, "experiment.db")));
const { installTeam } = await import("../../../server/modules/team");
const { listAgents, getAgent, runAgentTurn } = await import("../../../server/modules/agents");
const { installSpendGuard, BudgetStop } = await import("../../../server/evals/spendGuard");
const { llm, PRICE } = await import("../../../server/llm");
const { getMedia, mediaPath } = await import("../../../server/modules/studio");
const { blindCritique } = await import("../../../server/modules/design/blindCritic");

type Brief = { id: string; market: "he" | "it"; business: { name: string } & Record<string, unknown>; request: string };
const briefs = JSON.parse(fs.readFileSync(path.join(here, "briefs.json"), "utf8")) as Brief[];
if (briefs.length !== 3) throw new Error("briefs.json must hold the three briefs");
const PER_BUSINESS_USD = 1.0; // 3 x $1.00 = the approved $3.00, never more
const price = { input: PRICE.input, output: PRICE.output, cacheRead: PRICE.cacheRead, cacheWrite: PRICE.cacheWrite };

const summary: Record<string, unknown>[] = [];
for (const b of briefs) {
  const dir = path.join(runDir, b.id);
  if (fs.existsSync(path.join(dir, "result.json"))) {
    summary.push(JSON.parse(fs.readFileSync(path.join(dir, "result.json"), "utf8")));
    continue; // done in an earlier run: never again
  }
  fs.mkdirSync(dir, { recursive: true });
  const ws = `x7d3-${b.id}`;
  const { name, ...profile } = b.business;
  db().prepare("INSERT OR IGNORE INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'business',?,?)").run(ws, name, b.market, Date.now(), JSON.stringify(profile));
  if (!listAgents(ws).length) installTeam(ws);
  const des = listAgents(ws).find((a) => a.catalog_key === "designer");
  if (!des) throw new Error(`no designer in ${ws}`);
  const g = installSpendGuard(llm(), { capUsd: PER_BUSINESS_USD, ledgerFile: path.join(dir, "ledger.jsonl"), price, maxOutputTokens: 12000, label: b.id });
  const events: unknown[] = [];
  const t0 = Date.now();
  let reply = "";
  let appended: unknown[] = [];
  let error = "";
  log(`${b.id}: owner request to ${des.name}`);
  try {
    const res = (await runAgentTurn({
      agent: getAgent(ws, des.id)!,
      channel: "web",
      history: [],
      userText: b.request,
      byOwner: true,
      onEvent: (e: { type: string; name?: string; preview?: string }) => {
        if (e.type !== "text") events.push({ t: Date.now() - t0, ...e });
      },
    } as never)) as { text: string; appended: unknown[] };
    reply = res.text;
    appended = res.appended;
  } catch (e) {
    error = (e instanceof BudgetStop ? "budget: " : "") + String((e as Error)?.message ?? e).slice(0, 500);
    log(`${b.id}: turn stopped: ${error}`);
  }
  const turnMs = Date.now() - t0;

  // The stranger's first look on her last picture, if she never asked for one herself.
  const critRows = () => db().prepare("SELECT * FROM design_critiques WHERE workspace_id = ? ORDER BY created_at").all(ws) as { media_id: string; blind: string | null; judgement: string | null; subject: string }[];
  const pics = db().prepare("SELECT * FROM media WHERE workspace_id = ? ORDER BY created_at").all(ws) as { id: string; title: string; mime: string; file: string; workspace_id: string }[];
  let harnessCritique: unknown = null;
  const last = pics.at(-1);
  if (last && !critRows().some((r) => r.blind)) {
    try {
      const subject = critRows().at(-1)?.subject ?? "design";
      const m = getMedia(ws, last.id)!;
      const c = await blindCritique(ws, { subject, mediaId: last.id, picture: { mime: m.mime as "image/png", data: fs.readFileSync(mediaPath(m)) }, brief: b.request, rationale: "(not given: the designer did not ask for a critique; run by the experiment)", tech: [] });
      harnessCritique = { by: "experiment (the designer did not call critique_design)", ...c };
    } catch (e) {
      harnessCritique = { by: "experiment", error: String((e as Error)?.message ?? e).slice(0, 300) };
    }
  }

  // Keep everything.
  const pictures = pics.map((p, i) => {
    const m = getMedia(ws, p.id);
    const file = `${String(i + 1).padStart(2, "0")}-${p.id}.png`;
    if (m && fs.existsSync(mediaPath(m))) fs.copyFileSync(mediaPath(m), path.join(dir, file));
    return { order: i + 1, mediaId: p.id, title: p.title, file };
  });
  const rows = (t: string) => db().prepare(`SELECT * FROM ${t} WHERE workspace_id = ? ORDER BY created_at`).all(ws);
  fs.writeFileSync(path.join(dir, "turn.json"), JSON.stringify({ request: b.request, reply, error, events, appended }, null, 2));
  fs.writeFileSync(
    path.join(dir, "records.json"),
    JSON.stringify({ directions: rows("design_directions"), critiques: critRows(), productions: rows("productions"), learnings: rows("design_learnings"), visualLanguage: rows("brand_visual_language"), harnessCritique }, null, 2)
  );
  const result = {
    id: b.id,
    market: b.market,
    business: name,
    designer: des.name,
    costUsd: Math.round(g.spent() * 10000) / 10000,
    capUsd: PER_BUSINESS_USD,
    turnSeconds: Math.round(turnMs / 1000),
    totalSeconds: Math.round((Date.now() - t0) / 1000),
    pictures,
    toolsCalled: events.filter((e) => (e as { type: string }).type === "tool").map((e) => (e as { name: string }).name),
    error,
  };
  fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify(result, null, 2));
  summary.push(result);
  log(`${b.id}: ${pictures.length} pictures, $${result.costUsd}, ${result.totalSeconds}s${error ? `, ${error}` : ""}`);
}
write("summary.json", { totalUsd: Math.round(summary.reduce((s, r) => s + ((r.costUsd as number) ?? 0), 0) * 10000) / 10000, results: summary });
log("done");
