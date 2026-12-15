/**
 * 7D.5 repeat run: readiness check INSIDE the lab, before the first paid call. Free: no model call, no key used.
 * If a central capability is not available, it exits non-zero and the run is not started (no money spent).
 *
 *   tsx scripts/studio-lab/phase7d5/preflight.mts <inDir> <outFile.json>
 *
 * Checks: the freeze; SAM installed and a real cut-out of the pot; memory; render + technical autofix; Alon and
 * Adi in the designer's tools; reference retrieval; the split critic; the 4:5 order; the budget and the reserve.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [inArg, outArg] = process.argv.slice(2);
const inDir = path.resolve(inArg ?? "scripts/studio-lab/phase7d4ad/input");
const outFile = path.resolve(outArg ?? "preflight.json");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "preflight-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../../server/env");
Object.assign(ENV, { dataDir: tmp, market: null });
const { openDb, setDb, db } = await import("../../../server/db");

type Check = { check: string; ok: boolean; central: boolean; detail: string; ms: number };
const checks: Check[] = [];
const run = async (check: string, central: boolean, f: () => Promise<string>) => {
  const t0 = Date.now();
  try {
    checks.push({ check, ok: true, central, detail: await f(), ms: Date.now() - t0 });
  } catch (e) {
    checks.push({ check, ok: false, central, detail: String((e as Error)?.message ?? e).slice(0, 400), ms: Date.now() - t0 });
  }
};
const must = (c: unknown, why: string) => {
  if (!c) throw new Error(why);
};
const memLimit = () => {
  for (const f of ["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"]) {
    try {
      const v = fs.readFileSync(f, "utf8").trim();
      if (v && v !== "max") return Number(v);
    } catch {}
  }
  return os.totalmem();
};

await run("freeze", true, async () => {
  const { fingerprint } = await import("../phase7d4ad/fingerprint");
  const frozen = JSON.parse(fs.readFileSync(path.resolve("scripts/studio-lab/phase7d4ad/freeze.json"), "utf8")) as { sha256: string };
  const now = await fingerprint();
  must(now.sha256 === frozen.sha256, `fingerprint ${now.sha256} differs from the freeze ${frozen.sha256}`);
  return `sha256 ${now.sha256} = freeze`;
});
// The checks below use their own empty database (the fingerprint opened one of its own).
setDb(openDb(":memory:"));
Object.assign(ENV, { dataDir: tmp, market: null });
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES ('pf','חרסית','he','business',0,'{}')").run();

await run("sam_installed", true, async () => {
  const { samRuntimeReady, samFilesProblem } = await import("../../../server/modules/visual/sam");
  must(await samRuntimeReady(), "onnxruntime-node is not loadable");
  const p = await samFilesProblem();
  must(!p, `model files: ${p}`);
  const { toolStates } = await import("../../../server/modules/design/studioStatus");
  const cut = (await toolStates("pf")).find((t) => t.tool === "cut_out")!;
  must(cut.installed === true, `studio status says cut_out is ${cut.installed}: ${cut.note}`);
  return `runtime loads, pinned files verified (sha256), studio status: ${cut.note}`;
});

let peakMb = 0;
await run("sam_pot_cutout", true, async () => {
  const A = await import("../../../server/modules/visual/assets");
  const { samCutout, releaseSam } = await import("../../../server/modules/visual/sam");
  const photo = path.join(inDir, "02", "photo.jpg");
  const src = await A.putAsset("pf", fs.readFileSync(photo), { origin: "upload", parents: [] });
  const t = setInterval(() => (peakMb = Math.max(peakMb, process.memoryUsage().rss / 1e6)), 50);
  const r = await samCutout("pf", src.id, { box: { x: 18, y: 6, w: 66, h: 84 }, points: [{ x: 51, y: 65, keep: true }, { x: 44, y: 30, keep: true }, { x: 91, y: 50, keep: false }, { x: 50, y: 95, keep: false }] });
  clearInterval(t);
  peakMb = Math.max(peakMb, process.memoryUsage().rss / 1e6);
  releaseSam();
  must(r.status === "ok" || r.status === "rough", `cut-out ${r.status}: ${JSON.stringify(r).slice(0, 200)}`);
  if (r.status !== "ok" && r.status !== "rough") return "";
  return `${r.status}, edges ${r.edges.grade}, coverage ${r.edges.coverage}, ${r.ms} ms, peak ${Math.round(peakMb)} MB`;
});

await run("memory", true, async () => {
  const lim = memLimit() / 1e6;
  must(lim >= 1900, `memory limit ${Math.round(lim)} MB is under 2 GB`);
  must(peakMb < lim * 0.75, `the pot cut-out peaked at ${Math.round(peakMb)} MB of ${Math.round(lim)} MB`);
  return `limit ${Math.round(lim)} MB, SAM peak ${Math.round(peakMb)} MB (${Math.round((peakMb / lim) * 100)}%)`;
});

await run("render_autofix", true, async () => {
  const L = await import("../../../server/modules/visual/layers");
  const { fixDoc } = await import("../../../server/modules/design/autofix");
  const doc = L.LayerDoc.parse({ width: 1080, height: 1350, layers: [{ id: "h", kind: "text", lang: "he", text: "סדנה זוגית 420 ₪", family: "Heebo", weight: 800, size: 72, x: 640, y: 200, w: 430, h: 120, fill: "#111111" }, { id: "s", kind: "text", lang: "he", text: "שעתיים", family: "Heebo", weight: 400, size: 16, x: 100, y: 400, w: 600, h: 60, fill: "#111111" }] });
  const f = await fixDoc("pf", doc, "portrait");
  must(f.applied.length > 0, `no fix applied (stopped: ${f.stopped})`);
  const blocks = f.tech.filter((t) => t.severity === "block").length;
  return `rendered 1080x1350; fixed in code: ${f.applied.join("; ")}; blocks left ${blocks}; ${f.stopped}`;
});

await run("alon_adi_wired", true, async () => {
  const { installTeam } = await import("../../../server/modules/team");
  const { listAgents } = await import("../../../server/modules/agents");
  const { buildTools } = await import("../../../server/modules/tools");
  installTeam("pf");
  const des = listAgents("pf").find((a) => a.catalog_key === "designer");
  must(des, "no designer");
  const names = buildTools("pf", des!.tools, des!.id, undefined, true).map((t) => t.name);
  for (const n of ["start_ad_job", "assess_photo", "ask_concept_team", "propose_directions", "choose_method", "cut_out", "compose_layers", "critique_design", "finish_ad_job"]) must(names.includes(n), `${n} is not offered to the designer`);
  const { conceptTeam } = await import("../../../server/modules/design/concepts");
  must(typeof conceptTeam === "function", "conceptTeam missing");
  return `${des!.name}: ask_concept_team and the ad-job tools are offered (${names.length} tools)`;
});

await run("references", true, async () => {
  const { retrieveRefs } = await import("../../../server/modules/design/concepts");
  const hits = retrieveRefs({ brief: "ceramics workshop for couples", emotion: "intimacy, making something for each other", composition: "hands and one object" }, 4);
  must(hits.length > 0, "no reference retrieved");
  return `${hits.length} retrieved: ${hits.map((h) => `${h.hit.id} (${h.hit.facet})`).join(", ")}`;
});

await run("critic_split", true, async () => {
  const src = fs.readFileSync("server/modules/design/blindCritic.ts", "utf8");
  const tools = fs.readFileSync("server/modules/design/tools.ts", "utf8");
  must(src.includes("Picture 2 is the owner's original photo"), "the judge does not get the raw photo");
  must(src.includes("Real contact channels:"), "the judge does not get the contact channels");
  must(tools.includes("rawForCritic(") && tools.includes("preservationFor("), "critique_design does not pass the raw photo / the product check");
  const { contactGuard } = await import("../../../server/modules/design/blindCritic");
  const j = { dimensions: [], intentGap: "none", topFixes: ["Add a phone number at the bottom", "Warm the light on the pot"], verdict: "fix_first" } as never;
  const g = contactGuard(j, ["Instagram DM"]);
  must(g.removed.length === 1, `contact guard removed ${g.removed.length}`);
  return "blind viewer: final only; judge: final + raw photo + verified facts + contact channels + measured product check; contact guard on";
});

await run("order_4x5", true, async () => {
  const { presetDelivery } = await import("../../../server/modules/design/adJob");
  const { buildDelivery } = await import("../../../server/modules/design/delivery");
  presetDelivery("pf", { platform: "instagram_feed", format: "portrait" });
  const d = buildDelivery("pf", { request: "פוסט לאינסטגרם", platform: "instagram_feed", orderFormat: "portrait" });
  must(d.width === 1080 && d.height === 1350 && d.aspect === "4:5" && d.lockedBy === "order", `delivery is ${d.width}x${d.height} ${d.aspect} by ${d.lockedBy}`);
  const preset = db().prepare("SELECT spec FROM ad_delivery_presets WHERE workspace_id = 'pf'").get() as { spec: string };
  return `order preset ${preset.spec} → ${d.width}x${d.height} (${d.aspect}), locked by ${d.lockedBy}`;
});

await run("budget_reserve", true, async () => {
  const B = await import("../../../server/modules/economy/budget");
  const { fitOutput } = await import("../../../server/modules/economy/outputBudget");
  const { PRICE } = await import("../../../server/llm");
  B.setCap("business_month", "pf", 1.1, "preflight");
  const h = B.headroom("pf");
  must(h && Math.abs(h.usd - 1.1) < 1e-6, `headroom ${JSON.stringify(h)}`);
  const per = PRICE.output / 1e6;
  const ok = fitOutput({ task: "creative", askedTokens: 32000, remainingUsd: 1.1, inputUsd: 0.02, outUsdPerToken: per, reserveAheadUsd: 0.2 });
  const low = fitOutput({ task: "creative", askedTokens: 32000, remainingUsd: 0.05, inputUsd: 0.02, outUsdPerToken: per, reserveAheadUsd: 0.2 });
  must(ok.ok && ok.maxTokens <= 12000, `creative allowance ${JSON.stringify(ok)}`);
  must(!low.ok, "a step that would eat the reserve was not refused");
  await import("../../../server/evals/spendGuard");
  return `cap $1.10 seen as headroom; creative step allowed ${ok.ok ? ok.maxTokens : 0} tokens; with $0.05 left: refused (${low.ok ? "" : low.why})`;
});

// 7D.5 fix: the check above uses small synthetic numbers (it is why the stop of 15.12 passed it). This one replays
// the stopped turn of business 01 with its real billed usage, through the real agent loop, with a scripted model
// (this process has no key; nothing leaves it): the turn must end with an answer, under the cap, nothing held open,
// and every reservation at least the call's real worst case.
await run("budget_replay", true, async () => {
  process.env.ANTHROPIC_API_KEY ||= "preflight-not-a-key";
  const B = await import("../../../server/modules/economy/budget");
  const OB = await import("../../../server/modules/economy/outputBudget");
  const L = await import("../../../server/llm");
  const { z } = await import("zod");
  const ws = "pf-replay";
  db().prepare("INSERT OR IGNORE INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(ws, "replay", "he", "pro");
  B.setCap("business_month", ws, 1.1, "preflight");
  const REAL: [number, number, number][] = [[942, 0, 19952], [1127, 19952, 2850], [1827, 22802, 2205], [1905, 25007, 7800], [577, 32807, 8106], [288, 40913, 711], [2371, 41624, 1149], [3554, 42773, 4523], [804, 47296, 5208]];
  let n = 0;
  OB.setStepResolver(() => (n === 0 ? null : { task: n < 5 ? "planning" : "creative", reserveAhead: ["critique", "final"] }));
  (L.llm().beta.messages as unknown as { stream: unknown }).stream = () => {
    const r = REAL[n++];
    const content = r ? [{ type: "tool_use", id: `t${n}`, name: "step", input: {} }] : [{ type: "text", text: "closing" }];
    const usage = r ? { input_tokens: 2, output_tokens: r[0], cache_read_input_tokens: r[1], cache_creation_input_tokens: r[2] } : { input_tokens: 2, output_tokens: 700, cache_read_input_tokens: 52506, cache_creation_input_tokens: 900 };
    return { on: () => undefined, finalMessage: async () => ({ id: `m${n}`, type: "message", role: "assistant", model: "claude-opus-5-5", content, stop_reason: r ? "tool_use" : "end_turn", usage }) };
  };
  const tools = [{ name: "step", description: "d", schema: z.object({}), inputSchema: { type: "object" as const, properties: {} }, run: async () => "done" }];
  const r = await L.runToolLoop({ workspaceId: ws, feature: "agent", system: "s".repeat(47000), history: [{ role: "user", content: "brief" }], tools, maxIterations: 20 });
  OB.setStepResolver(() => null);
  const rows = db().prepare("SELECT est_usd, cost_usd, state FROM budget_ledger WHERE workspace_id = ? ORDER BY at, rowid").all(ws) as { est_usd: number; cost_usd: number; state: string }[];
  const spent = rows.filter((x) => x.state === "settled").reduce((s, x) => s + x.cost_usd, 0);
  must(r.text.includes("closing"), `the turn did not end with an answer: ${r.text.slice(0, 120)}`);
  must(spent <= 1.1, `spent $${spent} over the cap`);
  must(!rows.some((x) => x.state === "reserved"), "a reservation was left open");
  REAL.forEach(([, read, write], k) => must(rows[k].est_usd >= ((read + write) * 5) / 1e6, `call ${k + 1} reserved $${rows[k].est_usd}, below its input's worst case`));
  return `replayed 9 real calls ($${spent.toFixed(4)}); the turn closed with an answer; no reservation open; every reservation ≥ its real worst case`;
});

// 7D.5-D: the professional track is wired in this lab run only (STUDIO_TRACK in the run's environment), and it
// changes nothing else: the model of every route is the same with and without it, and without it a piece keeps two
// critiques (the customer path). Run only when the order asks for the track.
if (process.env.PREFLIGHT_TRACK) {
  await run("track_professional", true, async () => {
    const OB = await import("../../../server/modules/economy/outputBudget");
    const { ROUTES, route } = await import("../../../server/modules/economy/routing");
    const was = process.env.STUDIO_TRACK;
    delete process.env.STUDIO_TRACK;
    const customer = { critiques: OB.critiquesPerPiece(), routes: Object.keys(ROUTES).map((f) => `${f}:${route(f).model}:${route(f).effort}`) };
    process.env.STUDIO_TRACK = process.env.PREFLIGHT_TRACK;
    const lab = { critiques: OB.critiquesPerPiece(), routes: Object.keys(ROUTES).map((f) => `${f}:${route(f).model}:${route(f).effort}`) };
    if (was === undefined) delete process.env.STUDIO_TRACK;
    else process.env.STUDIO_TRACK = was;
    must(customer.critiques === 2, `the customer path has ${customer.critiques} critiques a piece, not 2`);
    must(lab.critiques === 1, `the professional track has ${lab.critiques} critiques a piece, not 1`);
    must(JSON.stringify(customer.routes) === JSON.stringify(lab.routes), "the track changed a model route");
    const { productionRefusal } = await import("../../../server/modules/design/adJob");
    must(typeof productionRefusal === "function", "the concept gate before rendering is missing");
    return `customer path: 2 critiques a piece; professional track: 1; ${lab.routes.length} model routes identical with and without the track; rendering waits for a chosen concept and a method`;
  });
}

const failed = checks.filter((c) => !c.ok && c.central);
const res = { ok: !failed.length, at: new Date().toISOString(), memLimitMb: Math.round(memLimit() / 1e6), checks };
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(res, null, 2));
for (const c of checks) console.log(`PREFLIGHT|${c.ok ? "ok" : "FAIL"}|${c.check}|${c.detail}`);
console.log(`PREFLIGHT|${res.ok ? "READY" : "NOT READY: " + failed.map((c) => c.check).join(", ")}`);
process.exit(res.ok ? 0 : 3);
