/**
 * Phase 5.5: five made-up businesses, brief only, through the real producer (server/modules/studio/producer.ts).
 * PAID: Claude (the product's agents) and the OpenAI critic, under one hard cap for all AI providers together.
 *
 *   STUDIO_VECTOR=on STUDIO_SFX=synth STUDIO_VISION_CRITIC=on STUDIO_VISION_SYNTHETIC=approved \
 *   STUDIO_VISION_BUDGET=approved OPENAI_VISION_MODEL=gpt-5.4-mini \
 *   npx tsx scripts/studio-lab/phase55/run.mts <outDir>
 *
 * - The gates are set for this one process only (never in env files or server defaults).
 * - Its own empty database under outDir: dummy businesses only, no customer data. One workspace per
 *   business, so no asset passes between businesses.
 * - Every request to a paid AI service passes the budget guard first (server/modules/studio/budget.ts),
 *   retries and correction rounds included. Image generation, music and speech are refused outright.
 * - The OpenAI key is taken out of the environment at start and given only to the critic's requests.
 */
import fs from "node:fs";
import path from "node:path";
import { openDb, db, setDb } from "../../../server/db";
import { installBudgetGuard, type Entry } from "../../../server/modules/studio/budget";
import { produce, type Production } from "../../../server/modules/studio/producer";
import { openaiSender, type Sender } from "../../../server/modules/studio/visionCritic";

const CAP_USD = 10;
// Per million tokens. Claude Opus 5.5 (the product's model): $4 in, $20 out, $0.20 cache read, $5 cache write; web search $10 per 1,000.
// gpt-5.4-mini (the critic, prices as given by the owner from OpenAI's page): $0.75 in, $4.50 out.
const PRICES = { anthropic: { in: 4, out: 20, cacheRead: 0.2, cacheWrite: 5, perSearch: 0.01 }, openai: { in: 0.75, out: 4.5 } };

const outDir = path.resolve(process.argv[2] ?? "phase55-out");
if (process.env.OPENAI_VISION_MODEL !== "gpt-5.4-mini") throw new Error("the approved critic is gpt-5.4-mini");
fs.mkdirSync(outDir, { recursive: true });
// One run per output folder: a restart never starts the experiment again on its own. After a crash it
// is continued by hand with --resume: finished businesses are kept, and everything spent still counts.
const resume = process.argv.includes("--resume");
const started = path.join(outDir, "STARTED");
if (fs.existsSync(started) && !resume) throw new Error(`this experiment already started in ${outDir}; continue it with --resume`);
if (!fs.existsSync(started) && resume) throw new Error("nothing to resume");
fs.appendFileSync(started, `${resume ? "resumed" : "started"} ${new Date().toISOString()}\n`);

// Keys: OpenAI only for the critic's requests; no music or speech key in this process at all.
const openaiKey = process.env.OPENAI_API_KEY ?? "";
for (const k of ["OPENAI_API_KEY", "ELEVENLABS_API_KEY"]) delete process.env[k];
const openai = openaiSender();
const critic: Sender = (body, opts) => {
  process.env.OPENAI_API_KEY = openaiKey; // read while the request is built, before the first await
  try {
    return openai(body, opts);
  } finally {
    delete process.env.OPENAI_API_KEY;
  }
};

const ledgerFile = path.join(outDir, "ledger.jsonl");
// Whatever an earlier attempt in this folder spent still counts against the cap.
const spentBefore = fs.existsSync(ledgerFile) ? fs.readFileSync(ledgerFile, "utf8").split("\n").filter(Boolean).reduce((s, l) => s + (JSON.parse(l).chargedUsd ?? 0), 0) : 0;
const guard = installBudgetGuard({
  capUsd: CAP_USD,
  spentBefore,
  prices: PRICES,
  allow: { anthropic: ["/v1/messages"], openai: ["/v1/responses"] },
  hosts: { anthropic: process.env.ANTHROPIC_BASE_URL, openai: process.env.OPENAI_BASE_URL },
  onEntry: (e: Entry) => fs.appendFileSync(ledgerFile, JSON.stringify(e) + "\n"),
});

setDb(openDb(path.join(outDir, "experiment.db")));
const { businesses } = JSON.parse(fs.readFileSync(new URL("./briefs.json", import.meta.url), "utf8")) as { businesses: { id: string; name: string; brief: string }[] };

type Row = { business: string; name: string; ms: number; usd: number; production?: Production; failed?: string };
const resultsFile = path.join(outDir, "results.json");
const rows: Row[] = resume && fs.existsSync(resultsFile) ? (JSON.parse(fs.readFileSync(resultsFile, "utf8")).rows as Row[]).filter((r) => r.production) : [];
// A business's cost, from the ledger on disk (attempts before a restart included).
const costOf = (id: string) => (fs.existsSync(ledgerFile) ? fs.readFileSync(ledgerFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Entry) : []).filter((e) => e.label.startsWith(`${id}:`)).reduce((s, e) => s + e.chargedUsd, 0);
const save = () => {
  const ledger = fs.existsSync(ledgerFile) ? fs.readFileSync(ledgerFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Entry) : [];
  fs.writeFileSync(`${resultsFile}.tmp`, JSON.stringify({ capUsd: CAP_USD, spentUsd: guard.spent(), prices: PRICES, rows, ledger }, null, 2));
  fs.renameSync(`${resultsFile}.tmp`, resultsFile);
};

for (const b of businesses) {
  if (rows.some((r) => r.business === b.id)) continue;
  // The brief is what the owner wrote about the business at sign-up: its name and description, nothing more.
  db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at) VALUES (?,?,?, 'he', 'pro', ?)").run(b.id, b.name, b.brief, Date.now());
  guard.setLabel(`${b.id}:start`);
  const t0 = Date.now();
  try {
    const production = await produce(b.id, b.brief, { send: critic, outDir: path.join(outDir, b.id), maxCorrections: 1, onStep: (s) => guard.setLabel(`${b.id}:${s}`) });
    await guard.settle();
    rows.push({ business: b.id, name: b.name, ms: Date.now() - t0, usd: costOf(b.id), production });
  } catch (e) {
    await guard.settle();
    rows.push({ business: b.id, name: b.name, ms: Date.now() - t0, usd: costOf(b.id), failed: (e as Error).message });
  }
  save();
}
console.log(`done: spent $${guard.spent().toFixed(4)} of $${CAP_USD}`);
