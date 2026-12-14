/**
 * Phase 5.5: five new businesses, brief only, through the real producer (server/modules/studio/producer.ts).
 * PAID: calls Claude (the product's agents) and the OpenAI critic. Run only after the budget is approved.
 *
 *   STUDIO_VECTOR=on STUDIO_SFX=synth STUDIO_VISION_CRITIC=on STUDIO_VISION_SYNTHETIC=approved \
 *   STUDIO_VISION_BUDGET=approved OPENAI_VISION_MODEL=<model> CAP_USD=10 \
 *   npx tsx docs/studio/phase5_5/scripts/run.mts <outDir>
 *
 * The gates are set for this one process only (never in env files or server defaults). Its own database
 * file under outDir; no asset passes between businesses (one workspace each). Stops before the next
 * business once the measured spend passes CAP_USD.
 */
import fs from "node:fs";
import path from "node:path";
import { db, openDb, setDb } from "../../../../server/db";
import { produce } from "../../../../server/modules/studio/producer";
import { openaiSender, type Sender } from "../../../../server/modules/studio/visionCritic";

const outDir = path.resolve(process.argv[2] ?? "phase55-out");
const CAP = Number(process.env.CAP_USD ?? 10);
// Prices per million tokens, Claude Opus 5.5: $4 in, $20 out, $0.20 cache read, $5 cache write (5-minute).
const ANTHROPIC = { in: 4, out: 20, cacheRead: 0.2, cacheWrite: 5 };
const OPENAI = { in: Number(process.env.OPENAI_IN_PER_M ?? NaN), out: Number(process.env.OPENAI_OUT_PER_M ?? NaN) };
if (!Number.isFinite(OPENAI.in) || !Number.isFinite(OPENAI.out)) throw new Error("set OPENAI_IN_PER_M and OPENAI_OUT_PER_M from OpenAI's pricing page");

fs.mkdirSync(outDir, { recursive: true });
setDb(openDb(path.join(outDir, "experiment.db")));
const { businesses } = JSON.parse(fs.readFileSync(new URL("../briefs.json", import.meta.url), "utf8")) as { businesses: { id: string; name: string; brief: string }[] };

// The critic's key is read only for the moment its request is built, so nothing else (image generation)
// sees an OpenAI key in this process.
const openai = openaiSender();
const critic: Sender = (body, opts) => {
  const k = process.env.STUDIO_OPENAI_KEY_FOR_CRITIC ?? "";
  process.env.OPENAI_API_KEY = k;
  try { return openai(body, opts); } finally { delete process.env.OPENAI_API_KEY; }
};
delete process.env.OPENAI_API_KEY;

const anthropicUsd = (ws?: string) => {
  const r = db().prepare(`SELECT SUM(input_tokens) i, SUM(output_tokens) o, SUM(cache_read_tokens) cr, SUM(cache_write_tokens) cw FROM usage ${ws ? "WHERE workspace_id = ?" : ""}`).get(...(ws ? [ws] : [])) as Record<string, number | null>;
  return ((r.i ?? 0) * ANTHROPIC.in + (r.o ?? 0) * ANTHROPIC.out + (r.cr ?? 0) * ANTHROPIC.cacheRead + (r.cw ?? 0) * ANTHROPIC.cacheWrite) / 1e6;
};
let openaiTotal = 0;
const results: unknown[] = [];
for (const b of businesses) {
  const spent = anthropicUsd() + openaiTotal;
  if (spent >= CAP) { results.push({ business: b.id, skipped: `cap reached ($${spent.toFixed(2)})` }); continue; }
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?, 'he', 'pro', ?)").run(b.id, b.name, Date.now());
  const t0 = Date.now();
  try {
    const p = await produce(b.id, b.brief, { send: critic, outDir: path.join(outDir, b.id), maxCorrections: 1 });
    const oUsd = p.critic.reduce((s, v) => s + ((v.usage?.input_tokens ?? 0) * OPENAI.in + (v.usage?.output_tokens ?? 0) * OPENAI.out) / 1e6, 0);
    openaiTotal += oUsd;
    results.push({ ...p, steps: p.steps.map(({ data, ...s }) => ({ ...s, data })), ms: Date.now() - t0, usd: { anthropic: anthropicUsd(b.id), openai: oUsd } });
  } catch (e) {
    results.push({ business: b.id, failed: (e as Error).message, ms: Date.now() - t0, usd: { anthropic: anthropicUsd(b.id) } });
  }
  fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify(results, null, 2));
}
const usage = db().prepare("SELECT workspace_id, feature, SUM(input_tokens) i, SUM(output_tokens) o FROM usage GROUP BY workspace_id, feature").all();
fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify({ results, usage, totalUsd: anthropicUsd() + openaiTotal }, null, 2));
console.log(`done: $${(anthropicUsd() + openaiTotal).toFixed(2)}`);
