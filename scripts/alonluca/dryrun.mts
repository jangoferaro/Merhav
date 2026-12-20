/**
 * Alon/Luca acceptance: the full DRY RUN of the frozen plan (16 runs), $0. No key, no network, no model: every run is
 * run-one.mts --dry with a scripted model (creativeDry.ts on route A, designerDry.ts on route D), CREATIVE_FREEDOM=on,
 * CREATIVE_CARDS unset (off). Then the provenance extractor (provenance.py) on every run. It proves the path and the
 * extractor, never an idea.
 *
 *   npx tsx scripts/alonluca/dryrun.mts --repo=<code root to run> --private=<private dir> --plan=<PLAN.json>
 *        --placeholders=<dir> --out=<private run dir> --summary=<summary.json> [--only=R01,R02]
 *
 * The cases are written from <private>/briefs.{he,it}.json into <out>/cases (never outside the private folder); each
 * photo slot gets the labelled placeholder image (no real photo, no camera data). The two adaptation controls are
 * restored at $0 through the product's own tools: a seed run (the approved post made by the same scripted tools from
 * the case's `seed`), then run-one --restore of that record (spot/replay.ts, pinned by sha256), then the follow-up.
 * The summary holds ids, statuses, counts and hashes only: no brief, idea or copy text.
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const repo = path.resolve(arg("repo") ?? ".");
const priv = path.resolve(arg("private")!);
const plan = JSON.parse(fs.readFileSync(arg("plan")!, "utf8")) as { runs: Run[] };
const ph = path.resolve(arg("placeholders")!);
const out = path.resolve(arg("out")!);
const summaryFile = path.resolve(arg("summary")!);
const only = arg("only")?.split(",");
type Run = { run: string; market: "he" | "it"; case: string; category: string; route: "A" | "D"; kind: "new" | "control"; agent: string; capUsd: number; photoSlot: string | null; restoreTurns: number };
type Case = { id: string; files: Record<string, unknown>; photo?: { exists: boolean; slot: string | null }; seed?: { existing_idea: Record<string, string>; turn1_request: string } };
const sha = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex");
const runOne = path.join(repo, "scripts/tamar/cert/run-one.mts");
const scripts = { A: path.join(repo, "scripts/alonluca/creativeDry.ts"), D: path.join(repo, "scripts/alonluca/designerDry.ts") };
const tsx = path.join(repo, "node_modules/.bin/tsx");
// --real (the paid acceptance run, ONLY after the owner approved the spend; never run by the prep team): no --dry and
// no script, the model keys of this machine's environment are passed through untouched (never read or printed here),
// CERT_REAL=yes must already be set (run-one refuses otherwise), and every photo slot must have a real, metadata-free
// photo in --photos=<dir>/<slot>.jpg. The control seeds are still restored at $0 (scripted seed run + replay).
const REAL = process.argv.includes("--real");
const photos = arg("photos");
if (REAL && (process.env.CERT_REAL !== "yes" || !photos)) {
  console.error("--real needs CERT_REAL=yes (after the owner's approval) and --photos=<dir>");
  process.exit(2);
}
const STRIP = REAL ? /^(CREATIVE_CARDS|CREATIVE_FREEDOM)$/ : /^(ANTHROPIC_API_KEY|OPENAI_API_KEY|CREATIVE_CARDS|CREATIVE_FREEDOM|CERT_REAL)$/;
const BASE_ENV: Record<string, string> = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== undefined && !STRIP.test(k))) as Record<string, string>;
Object.assign(BASE_ENV, { CREATIVE_FREEDOM: "on", CERT_CALL_LOG: "1" });

fs.mkdirSync(out, { recursive: true, mode: 0o700 });
// ------------------------------------------------------------------ the cases (private), with placeholder photos
const cases = new Map<string, { dir: string; c: Case }>();
for (const m of ["he", "it"]) {
  const data = JSON.parse(fs.readFileSync(path.join(priv, `briefs.${m}.json`), "utf8")) as { cases: Case[] };
  for (const c of data.cases) {
    const dir = path.join(out, "cases", m, c.id);
    fs.mkdirSync(dir, { recursive: true });
    for (const [f, v] of Object.entries(c.files)) if (v != null) fs.writeFileSync(path.join(dir, f), typeof v === "string" ? v : JSON.stringify(v, null, 1) + "\n");
    if (c.photo?.exists && c.photo.slot) {
      const src = REAL ? path.join(path.resolve(photos!), `${c.photo.slot}.jpg`) : path.join(ph, `${c.photo.slot}.placeholder.jpg`);
      if (!fs.existsSync(src)) {
        console.error(`missing photo for slot ${c.photo.slot}: ${src}`);
        process.exit(2);
      }
      fs.copyFileSync(src, path.join(dir, "photo.jpg"));
    }
    cases.set(c.id, { dir, c });
  }
}

function spawn(args: string[], env: Record<string, string>, label: string) {
  const t0 = Date.now();
  const r = spawnSync(args[0], args.slice(1), { cwd: repo, env: { ...BASE_ENV, ...env }, encoding: "utf8", maxBuffer: 64 << 20, timeout: 15 * 60e3 });
  const log = `${label}\n$ ${args.join(" ")}\n${r.stdout}\n${r.stderr}`;
  return { code: r.status ?? -1, ms: Date.now() - t0, stdout: r.stdout, log };
}

// ------------------------------------------------------------------ seeds of the controls (restored at $0)
function headlineOf(seen: string) {
  return /:\s*'(.+)'\s*$/s.exec(seen)?.[1] ?? seen;
}
function buildSeed(id: string, route: "A" | "D") {
  const { dir, c } = cases.get(id)!;
  const s = c.seed!;
  const lang = (c.files["business.json"] as { market: string }).market;
  const root = path.join(out, "seeds", id, route);
  fs.rmSync(root, { recursive: true, force: true });
  const sc = path.join(root, "case");
  fs.mkdirSync(sc, { recursive: true });
  const meta = { ...(c.files["case.json"] as Record<string, unknown>), kind: "brief", expect: {} };
  fs.writeFileSync(path.join(sc, "case.json"), JSON.stringify(meta, null, 1));
  fs.copyFileSync(path.join(dir, "business.json"), path.join(sc, "business.json"));
  fs.writeFileSync(path.join(sc, "brief.txt"), s.turn1_request + "\n");
  if (fs.existsSync(path.join(dir, "photo.jpg"))) fs.copyFileSync(path.join(dir, "photo.jpg"), path.join(sc, "photo.jpg"));
  const e = s.existing_idea;
  const headline = headlineOf(e.seen);
  const seedFile = path.join(root, "seed.json");
  fs.writeFileSync(seedFile, JSON.stringify({ idea_text: e.idea, headline, name: e.name, a_fields: { concept: e.idea, insight: e.insight, promise: "" } }, null, 1));
  const env: Record<string, string> = {};
  if (route === "D") {
    const f = path.join(root, "seed-concept.json");
    const kept = "(seed: the approved post, as approved)";
    fs.writeFileSync(f, JSON.stringify({ lang, headline, infoLine: e.info_line, concept: { name: e.name, idea: e.idea, composition: kept, typography: kept, color: kept, materiality: kept, imagery: "the owner's photo", emotion: kept, pros: kept, cons: kept, cost: "free", concept: { insight: e.insight, need: kept, promise: kept, seen: e.seen, copyRole: kept, execution: kept, costEstimate: "free" }, reference: null } }, null, 1));
    env.ALONLUCA_SEED_CONCEPT = f;
  } else {
    const f = path.join(root, "seed-idea.json");
    // Round 3: the approved post's own headline and info line (with its price), as route D's seed already has them.
    fs.writeFileSync(f, JSON.stringify({ concept: e.idea, insight: e.insight, message: headline, headline, infoLine: e.info_line }, null, 1));
    env.ALONLUCA_SEED_IDEA = f;
  }
  const rec = path.join(root, "record");
  // The seed run is always scripted and dry ($0), in both modes: it only rebuilds the approved post.
  const r = spawn([tsx, runOne, sc, rec, "--dry", `--script=${scripts[route]}`, ...(route === "A" ? ["--agent=creative"] : [])], env, `seed ${id} ${route}`);
  fs.writeFileSync(path.join(root, "seed-run.log"), r.log);
  const records = path.join(rec, "records.json");
  if (r.code !== 0 || !fs.existsSync(records)) return { ok: false as const, why: `seed run exit ${r.code}`, seedFile };
  const conv = (JSON.parse(fs.readFileSync(records, "utf8")) as { conversation: { role: string; content: unknown }[] }).conversation;
  const steps = conv.map((m, i) => (m.role === "assistant" && Array.isArray(m.content) && (m.content as { type: string }[]).some((b) => b.type === "tool_use") ? { msg: i } : null)).filter(Boolean);
  const last = [...conv].reverse().find((m) => m.role === "assistant" && Array.isArray(m.content) && !(m.content as { type: string }[]).some((b) => b.type === "tool_use"));
  const final = ((last?.content as { type: string; text?: string }[] | undefined) ?? []).find((b) => b.type === "text")?.text?.split("\n\n")[0] ?? "(restored)";
  const planFile = path.join(root, `${id}-${route}.restore.plan.json`);
  fs.writeFileSync(planFile, JSON.stringify({ note: `Restore of the approved post (turn 1) of control ${id}, route ${route}: the seed's tool calls through the real product, zero usage, no model call.`, records, zeroUsage: true, turns: { "1": { steps, final } } }, null, 1));
  return { ok: true as const, planFile, recordsSha: sha(fs.readFileSync(records)), seedFile, steps: steps.length };
}

// ------------------------------------------------------------------ the runs
const head = arg("head") ?? spawnSync("git", ["-C", "/home/user/Merhav-al", "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();
const rows: Record<string, unknown>[] = [];
const salt = crypto.randomBytes(8).toString("hex");
fs.writeFileSync(path.join(out, "card-salt.txt"), salt + "\n", { mode: 0o600 });
// --selftest: two harness self-tests outside the 16 runs (route D with a rejection and a second concept round), so the
// extractor's round-2 trace is exercised. They are reported apart and never counted as plan runs.
const selftests: (Run & { env: Record<string, string> })[] = process.argv.includes("--selftest")
  ? REAL ? [] : (["XH2", "XI2"] as const).map((c, i) => ({ run: `S${i + 1}`, market: i ? "it" : "he", case: c, category: "b", route: "D", kind: "new", agent: "designer", capUsd: 1.8, photoSlot: c, restoreTurns: 0, env: { ALONLUCA_DRY_REJECT: "1" } }))
  : [];
for (const r of [...plan.runs.map((x) => ({ ...x, env: {} as Record<string, string> })), ...selftests]) {
  if (only && !only.includes(r.run)) continue;
  const { dir } = cases.get(r.case)!;
  const runDir = path.join(out, "runs", `${r.run}-${r.case}-${r.route}`);
  const env: Record<string, string> = { ...r.env };
  // Harness coverage only (the dry script, not a model, decides): category a walks the video engine, category c
  // consults before the idea, so the extractor's engine and consultation steps are exercised.
  if (!REAL && r.route === "A" && r.category === "a") env.ALONLUCA_DRY_FORMAT = "ad";
  if (!REAL && r.route === "A" && r.category === "c") env.ALONLUCA_DRY_CONSULT = "1";
  const args = [tsx, runOne, dir, runDir, ...(REAL ? [] : ["--dry", `--script=${scripts[r.route]}`]), `--cap-usd=${r.capUsd}`, ...(r.route === "A" ? ["--agent=creative"] : [])];
  let seed: ReturnType<typeof buildSeed> | null = null;
  if (r.kind === "control") {
    seed = buildSeed(r.case, r.route);
    if (seed.ok) args.push(`--restore=${seed.planFile}`, `--restore-sha256=${seed.recordsSha}`, `--restore-turns=${r.restoreTurns}`);
  }
  const t = seed && !seed.ok ? { code: -2, ms: 0, stdout: "", log: `seed failed: ${seed.why}` } : spawn(args, env, `${r.run} ${r.case} ${r.route}`);
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, "run.log"), t.log);
  const p = spawnSync("python3", ["-I", path.join(repo, "scripts/alonluca/provenance.py"), runDir, `--route=${r.route}`, `--case=${r.case}`, `--market=${r.market}`, `--kind=${r.kind}`, `--salt=${salt}`, ...(seed ? [`--seed=${seed.seedFile}`] : [])], { cwd: repo, encoding: "utf8" });
  const pv = (() => {
    try {
      return JSON.parse(p.stdout.trim().split("\n").at(-1) ?? "{}") as Record<string, unknown>;
    } catch {
      return { outcome: "EXTRACTOR_ERROR", why: (p.stderr || "").slice(-300) };
    }
  })();
  const res = fs.existsSync(path.join(runDir, "result.json")) ? (JSON.parse(fs.readFileSync(path.join(runDir, "result.json"), "utf8")) as { turns?: { n: number; error: string; restored?: boolean; tools: string[] }[]; cost?: { guardUsd: number }; restored?: { check?: { ok: boolean } } }) : null;
  const refused = fs.existsSync(path.join(runDir, "REFUSED.json")) ? (JSON.parse(fs.readFileSync(path.join(runDir, "REFUSED.json"), "utf8")) as { reason: string }).reason : null;
  const file = (f: string) => (fs.existsSync(path.join(runDir, "provenance", f)) ? sha(fs.readFileSync(path.join(runDir, "provenance", f))).slice(0, 16) : null);
  const prov = fs.existsSync(path.join(runDir, "provenance", "provenance.json")) ? (JSON.parse(fs.readFileSync(path.join(runDir, "provenance", "provenance.json"), "utf8")) as { final?: { status?: string; ready?: boolean } | null; productions?: unknown[]; jobs?: unknown[]; control?: { checks: { check: string; ok: boolean }[] } }) : null;
  rows.push({
    run: r.run, selftest: r.run.startsWith("S") || undefined, market: r.market, case: r.case, route: r.route, kind: r.kind, exit: t.code, seconds: Math.round(t.ms / 100) / 10,
    refused: refused ? refused.slice(0, 200) : null,
    seed: seed ? (seed.ok ? { restoredSteps: seed.steps, recordsSha256: seed.recordsSha.slice(0, 16), restoreCheck: res?.restored?.check?.ok ?? null } : { failed: seed.why }) : null,
    turns: (res?.turns ?? []).map((x) => ({ n: x.n, restored: !!x.restored, error: x.error ? x.error.slice(0, 160) : "", tools: x.tools })),
    simulatedUsd: res?.cost?.guardUsd ?? null,
    outcome: pv.outcome, why: pv.why ?? null, attribution: pv.attribution ?? null, steps: pv.steps ?? 0, cards: pv.cards ?? 0, control: pv.control ?? null,
    controlChecks: prov?.control?.checks.map((c) => `${c.ok ? "ok" : "NO"}: ${c.check}`) ?? null,
    conceptRounds: (prov as { concept_rounds?: { round: number; count: number; designer_choice: number | null; round1_concepts_in_prompt: boolean | null }[] } | null)?.concept_rounds?.map((x) => ({ round: x.round, count: x.count, chosen: x.designer_choice, round1InPrompt: x.round1_concepts_in_prompt })) ?? null,
    consulted: (prov as { consulted_before_idea?: { tool: string }[] } | null)?.consulted_before_idea?.map((c) => c.tool) ?? null,
    cardsAfterIdea: (prov as { cards_in_plan_result?: boolean } | null)?.cards_in_plan_result ?? null,
    engineOwnIdeas: (prov as { productions?: { engine_wrote_own_ideas: boolean }[] } | null)?.productions?.some((x) => x.engine_wrote_own_ideas) ?? null,
    delivered: (prov as { jobs?: { selected?: string }[]; productions?: { status: string }[] } | null)?.jobs?.filter((j) => j.selected).length ?? (prov as { productions?: { status: string }[] } | null)?.productions?.filter((x) => x.status !== "failed").length ?? 0,
    finalStatus: prov?.final ? (prov.final.status ?? null) : null,
    notes: pv.notes ?? [],
    files: { provenance: file("provenance.json"), card: file("card.json"), key: file("key.json") },
  });
  console.log(`${r.run} ${r.case} ${r.route} ${r.kind}: exit ${t.code}, ${pv.outcome}${pv.control ? `, control ${pv.control}` : ""}`);
}
// The blind packets (one per creative case, both routes' cards shuffled together), in the private run folder.
const pk = spawnSync("python3", ["-I", path.join(repo, "scripts/alonluca/packet.py"), path.join(out, "runs"), arg("plan")!, path.join(out, "packets")], { cwd: repo, encoding: "utf8" });
const packets = (() => {
  try {
    return JSON.parse(pk.stdout.trim().split("\n").at(-1) ?? "{}") as unknown;
  } catch {
    return { error: (pk.stderr || "").slice(-300) };
  }
})();
fs.mkdirSync(path.dirname(summaryFile), { recursive: true });
fs.writeFileSync(summaryFile, JSON.stringify({ at: new Date().toISOString(), head, repo, switches: { CREATIVE_FREEDOM: "on", CREATIVE_CARDS: "unset (off)" }, dry: !REAL, runs: rows, packets }, null, 1));
console.log(`summary: ${summaryFile}`);
