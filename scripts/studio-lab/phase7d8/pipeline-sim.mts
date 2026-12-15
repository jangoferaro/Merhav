/**
 * 7D.8 part 5: the reduced production path (server/modules/design/pipeline.ts) on business 02's real input, with a
 * scripted model: no key, no network, no money. Each model call answers a valid placeholder (no design judgement)
 * and reports a usage sized from what was measured (run 02 and the 7D.4 critic), times HEAVY, so the product's own
 * budget (reservations, allowances, refusals) acts as it would. The render, the measured check, the autofix, the
 * job records and the closing message are the real code.
 *
 *   tsx scripts/studio-lab/phase7d8/pipeline-sim.mts <inDir>/02 <outDir> [heavy=1] [capUsd=1.00]
 */
import fs from "node:fs";
import path from "node:path";

const [inArg, outArg, heavyArg, capArg] = process.argv.slice(2);
const inDir = path.resolve(inArg);
const out = path.resolve(outArg);
const HEAVY = Number(heavyArg ?? 1);
const CAP = Number(capArg ?? 1);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
delete process.env.ANTHROPIC_API_KEY;
delete process.env.OPENAI_API_KEY;

const { ENV } = await import("../../../server/env");
Object.assign(ENV, { dataDir: path.join(out, "data"), market: null });
fs.mkdirSync(ENV.dataDir, { recursive: true });
const { openDb, setDb, db } = await import("../../../server/db");
setDb(openDb(path.join(out, "sim.db")));
const { installTeam } = await import("../../../server/modules/team");
const { listAgents } = await import("../../../server/modules/agents");
const { llm, PRICE } = await import("../../../server/llm");
const B = await import("../../../server/modules/economy/budget");
const { presetDelivery } = await import("../../../server/modules/design/adJob");
const { runPipeline } = await import("../../../server/modules/design/pipeline");

const { installScripted8, SIZE } = await import("./scripted8");
const calls = installScripted8(llm(), HEAVY, PRICE);

const b = JSON.parse(fs.readFileSync(path.join(inDir, "business.json"), "utf8")) as { market: string; name: string; about?: string; delivery?: { platform?: string; format?: string } } & Record<string, unknown>;
const { market, name, about, delivery, ...profile } = b;
const ws = "x7d8-pipe";
db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, name, about ?? "", market, Date.now(), JSON.stringify(profile));
if (!listAgents(ws).length) installTeam(ws);
presetDelivery(ws, { platform: (delivery?.platform ?? "instagram_feed") as never, format: (delivery?.format ?? "portrait") as never });
B.setCap("business_month", ws, CAP, "simulation");
const { saveUpload } = await import("../../../server/modules/studio");
const media = saveUpload(ws, "owner photo", fs.readFileSync(path.join(inDir, "photo.jpg")).toString("base64"));
const request = fs.readFileSync(path.join(inDir, "brief.txt"), "utf8").trim();

const t0 = Date.now();
let res: Awaited<ReturnType<typeof runPipeline>> | null = null;
let error = "";
try {
  res = await runPipeline(ws, { request, mediaId: (media as { id: string }).id, log: (s) => console.log(`${s.step}: ${s.out.slice(0, 160).replace(/\n/g, " ")}`) });
} catch (e) {
  error = (e as Error).stack ?? String(e);
}
const summary = {
  heavy: HEAVY,
  capUsd: CAP,
  ms: Date.now() - t0,
  error,
  status: res?.status,
  stoppedBy: res?.stoppedBy,
  pieceId: res?.pieceId,
  costUsd: res?.costUsd,
  modelCalls: calls.length,
  calls: calls.map((c) => ({ kind: c.kind, in: c.usage.input_tokens, out: c.usage.output_tokens, usd: Math.round(c.usd * 1e4) / 1e4, basis: SIZE[c.kind]?.basis })),
  ledger: res?.calls,
  message: res?.message,
  steps: res?.steps.map((s) => ({ step: s.step, out: s.out.slice(0, 400) })),
};
fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 2));
if (res?.mediaId) {
  const { getMedia, mediaPath } = await import("../../../server/modules/studio");
  const m = getMedia(ws, res.mediaId);
  if (m) fs.copyFileSync(mediaPath(m), path.join(out, "piece.png"));
}
console.log(JSON.stringify({ heavy: HEAVY, cap: CAP, status: summary.status, stoppedBy: summary.stoppedBy, cost: summary.costUsd, calls: summary.calls.map((c) => `${c.kind}:${c.usd}`), error: error.slice(0, 300) }));
console.log(summary.message);
process.exit(0);
