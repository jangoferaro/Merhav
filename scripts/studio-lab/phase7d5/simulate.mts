/**
 * 7D.5 fix: a full local simulation of the three acceptance jobs through the product's real budget path.
 * No model, no key, no money: a scripted model answers with real-sized usage (measured in 7D.4 and in the stopped
 * 7D.5 run), and every call goes through the real allowance, reservation and settlement, the job's phases
 * (planning → creative → technical fix → critique → artistic fix → re-critique → finish) and the critic's two
 * calls (generateStructured, as in the product).
 *
 *   tsx scripts/studio-lab/phase7d5/simulate.mts [outFile.json]
 *
 * Two runs per business: "measured" (the sizes as they were) and "heavy" (every output and every addition to the
 * conversation 1.5x, the first read 1.3x), to see the cap hold and the turn close with an answer when money runs
 * short. Caps as in the runner after the fix: $1.00 per business in both counters.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const outFile = path.resolve(process.argv[2] ?? "docs/agents-audit/7d5/fix/simulation.json");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sim7d5-"));
process.env.DATA_DIR = tmp;
process.env.ANTHROPIC_API_KEY = "simulation-not-a-key";
const { ENV } = await import("../../../server/env");
Object.assign(ENV, { dataDir: tmp, market: null });
const { openDb, setDb, db } = await import("../../../server/db");
setDb(openDb(":memory:"));
const B = await import("../../../server/modules/economy/budget");
const L = await import("../../../server/llm");
const { enterPhase, openJob } = await import("../../../server/modules/design/adJob");
const { stepOf } = await import("../../../server/modules/economy/outputBudget");
const { z } = await import("zod");

const CAP = 1.0;
/** Without a binding cap: what a whole job really costs, and the cap it needs under the strict reservation rule. */
const OPEN_CAP = 10;
const M = "claude-opus-5-5";
type Step = { phase?: "planning" | "creative" | "fixes"; out: number; grows: number; critique?: boolean; final?: boolean };

/**
 * One job, step by step. out: tokens the step writes; grows: tokens its tool result adds to the conversation.
 * Business 01 starts as the stopped run really went (its 9 calls), the others follow their 7D.4 jobs; all three
 * then do the stages the stopped run never reached.
 */
const JOBS: Record<string, { first: number; steps: Step[] }> = {
  "01 פריים חוזר": {
    first: 19952,
    steps: [
      { phase: "planning", out: 942, grows: 2850 },
      { out: 1127, grows: 2205 },
      { out: 1827, grows: 7800 },
      { out: 1905, grows: 8106 },
      { phase: "creative", out: 577, grows: 711 },
      { out: 288, grows: 1149 },
      { out: 2371, grows: 4523 },
      { out: 3554, grows: 5208 }, // the render the measured check blocked
      { out: 804, grows: 5000 }, // stopped here in the lab
      { out: 3200, grows: 5200 }, // technical fix: render again
      { critique: true, out: 600, grows: 3000 },
      { phase: "fixes", out: 3000, grows: 5200 }, // artistic fix
      { critique: true, out: 600, grows: 3000 }, // re-critique
      { out: 900, grows: 1500 }, // choose and deliver
      { final: true, out: 1029, grows: 0 },
    ],
  },
  "02 עכו": {
    first: 19800,
    steps: [
      { phase: "planning", out: 928, grows: 2800 },
      { out: 1272, grows: 2500 },
      { out: 4483, grows: 6000 },
      { phase: "creative", out: 2077, grows: 5000 },
      { out: 630, grows: 1200 },
      { out: 879, grows: 1500 },
      { out: 5406, grows: 6000 },
      { out: 3822, grows: 5200 }, // technical fix
      { critique: true, out: 600, grows: 3000 },
      { phase: "fixes", out: 3000, grows: 5200 },
      { critique: true, out: 600, grows: 3000 },
      { out: 900, grows: 1500 },
      { final: true, out: 1000, grows: 0 },
    ],
  },
  "03 Fuori Orario": {
    first: 19500,
    steps: [
      { phase: "planning", out: 877, grows: 2800 },
      { out: 982, grows: 2400 },
      { out: 1292, grows: 4000 },
      { out: 447, grows: 1500 },
      { phase: "creative", out: 572, grows: 1200 },
      { out: 1852, grows: 5000 },
      { out: 1728, grows: 5000 }, // technical fix
      { out: 515, grows: 1500 },
      { critique: true, out: 450, grows: 3000 },
      { phase: "fixes", out: 2000, grows: 5000 },
      { out: 744, grows: 1500 },
      { critique: true, out: 376, grows: 3000 },
      { out: 249, grows: 1200 },
      { final: true, out: 977, grows: 0 },
    ],
  },
};
/** The critic's two calls as measured (7D.4: input 2,654 and 4,540 tokens with a picture, output 1,338 and 1,763). */
const CRITIC = [
  { in: 2654, out: 1338 },
  { in: 4540, out: 1763 },
];

type Row = { step: number; phase: string; task: string; kept: string; allowed: number; wrote: number; reservedUsd: number; costUsd: number; leftUsd: number };
const { aheadUsd } = await import("../../../server/modules/economy/outputBudget");
async function simulate(name: string, heavy: boolean, cap = CAP) {
  const ws = `sim${Object.keys(JOBS).indexOf(name)}${heavy ? "h" : "m"}${cap}`;
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(ws, name, "he", "business");
  B.setCap("business_month", ws, cap, "simulation");
  // For each agent call: what was settled before it and what was kept ahead at that moment.
  const need: { before: number; ahead: number }[] = [];
  function settled() {
    return (db().prepare("SELECT COALESCE(SUM(cost_usd),0) AS s FROM budget_ledger WHERE workspace_id = ? AND state = 'settled'").get(ws) as { s: number }).s;
  }
  db().prepare("INSERT INTO ad_jobs (id, workspace_id, status, request, brief, phases, created_at, updated_at) VALUES (?,?,'open','r','{}',?,1,1)").run(`aj_${ws}`, ws, JSON.stringify([{ phase: "planning", at: 1 }]));
  const job = JOBS[name];
  const k = heavy ? 1.5 : 1;
  const rows: Row[] = [];
  let i = 0;
  // Tokens already in the cache, and what the last step added since (its output and its tool result).
  let prefix = 0;
  let added = Math.round(job.first * (heavy ? 1.3 : 1));
  let conv = added;
  let lastAllowed = 0;
  let lastReserved = 0;
  // The scripted model: answers step i with its measured size; usage priced by the product's own costOf.
  (L.llm().beta.messages as unknown as { stream: unknown }).stream = (p: { max_tokens: number }) => {
    const s = job.steps[Math.min(i, job.steps.length - 1)];
    lastAllowed = p.max_tokens;
    {
      const st = stepOf(ws);
      const P = { output: 20, cacheRead: 0.2, cacheWrite: 5 };
      need.push({ before: settled(), ahead: st.task === "critique" || st.task === "final" ? 0 : aheadUsd({ keep: st.reserveAhead, conversationTokens: conv, model: P, critic: P }).total });
    }
    const wrote = Math.min(Math.round(s.out * k), p.max_tokens);
    const usage = { input_tokens: 2, output_tokens: wrote, cache_read_input_tokens: prefix, cache_creation_input_tokens: added };
    prefix += added;
    added = wrote;
    conv = prefix + wrote;
    const tool = !s.final;
    const content = tool ? [{ type: "tool_use", id: `t${i}`, name: "work", input: {} }] : [{ type: "text", text: "סיום: היצירה מוכנה." }];
    const message = { id: `m${i}`, type: "message", role: "assistant", model: M, content, stop_reason: wrote >= p.max_tokens && tool ? "max_tokens" : tool ? "tool_use" : "end_turn", usage };
    return { on: () => undefined, finalMessage: async () => message };
  };
  (L.llm().messages as unknown as { parse: unknown }).parse = async (p: { max_tokens: number }) => {
    const c = CRITIC[(db().prepare("SELECT count(*) AS n FROM usage WHERE workspace_id = ? AND feature LIKE 'design_critic%'").get(ws) as { n: number }).n % 2];
    return { stop_reason: "end_turn", parsed_output: {}, usage: { input_tokens: c.in, output_tokens: Math.min(Math.round(c.out * k), p.max_tokens), cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } };
  };
  const ledgerAt = () => (db().prepare("SELECT count(*) AS n FROM budget_ledger WHERE workspace_id = ?").get(ws) as { n: number }).n;
  const tools = [
    {
      name: "work",
      description: "a step of the job",
      schema: z.object({}),
      inputSchema: { type: "object" as const, properties: {} },
      run: async () => {
        const s = job.steps[i];
        const before = ledgerAt();
        const cost0 = settled();
        const st = stepOf(ws);
        rows.push({ step: i + 1, phase: openJob(ws)?.phases.at(-1)?.phase ?? "", task: st.task, kept: st.reserveAhead.join("+") || "-", allowed: lastAllowed, wrote: Math.min(Math.round(s.out * k), lastAllowed), reservedUsd: lastReserved, costUsd: 0, leftUsd: 0 });
        if (s.critique) {
          enterPhase(ws, `aj_${ws}`, "critique");
          for (const f of ["design_critic_view", "design_critic_judge"]) await L.generateStructured({ workspaceId: ws, feature: f, schema: z.object({}), system: "s".repeat(4000), prompt: "p".repeat(5000), images: [{ mime: "image/png", data: "" }], maxTokens: f.endsWith("judge") ? 6000 : 4000 });
          db().prepare("INSERT INTO design_critiques (id, workspace_id, subject, round, media_id, tech, blind, judgement, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(`c${ws}${i}`, ws, "s", i, "m", "[]", "{}", "{}", Date.now());
          enterPhase(ws, `aj_${ws}`, "fixes");
        }
        if (job.steps[i + 1]?.phase) enterPhase(ws, `aj_${ws}`, job.steps[i + 1].phase!);
        void before;
        void cost0;
        added += Math.round(s.grows * k);
        conv += Math.round(s.grows * k);
        i++;
        return "r".repeat(Math.round(s.grows * k * 2.5));
      },
    },
  ];
  const t0 = settled();
  let text = "";
  let error = "";
  try {
    const r = await L.runToolLoop({ workspaceId: ws, feature: "agent", system: "s".repeat(Math.round(job.first * (heavy ? 1.3 : 1) * 2.5)), history: [{ role: "user", content: "brief" }], tools, maxIterations: 40 });
    text = r.text;
  } catch (e) {
    error = String((e as Error).message);
  }
  const ledger = db().prepare("SELECT what, est_usd, cost_usd, state FROM budget_ledger WHERE workspace_id = ? ORDER BY at, rowid").all(ws) as { what: string; est_usd: number; cost_usd: number; state: string }[];
  const spent = settled() - t0;
  const agentRows = ledger.filter((l) => l.what === "agent");
  // The strict rule: a call runs when what was settled before it, its own worst case and what is kept ahead fit.
  const requiredCap = Math.max(...agentRows.map((l, k2) => (need[k2]?.before ?? 0) + l.est_usd + (need[k2]?.ahead ?? 0)));
  const critiques = ledger.filter((l) => l.what.startsWith("design_critic")).length / 2;
  return {
    business: name,
    run: heavy ? "heavy (1.5x)" : "measured",
    capUsd: cap,
    requiredCapUsd: Math.round(requiredCap * 10000) / 10000,
    spentUsd: Math.round(spent * 10000) / 10000,
    maxReservedUsd: Math.round(Math.max(...ledger.map((l) => l.est_usd)) * 10000) / 10000,
    calls: ledger.length,
    critiques,
    stepsDone: i,
    stepsPlanned: job.steps.length,
    reachedFinal: i >= job.steps.length - 1 && /סיום/.test(text),
    closedBy: error ? `error: ${error}` : /סיום/.test(text) ? "the final answer" : /הכסף שהוקצב/.test(text) ? "the budget note (written)" : /נקטעה/.test(text) ? "a step cut at its task's output cap (not money)" : "the model's closing answer",
    underCap: spent <= cap + 1e-9,
    openReservations: ledger.filter((l) => l.state === "reserved").length,
    steps: rows,
  };
}

const results = [];
for (const name of Object.keys(JOBS)) for (const heavy of [false, true]) for (const cap of [CAP, OPEN_CAP]) results.push(await simulate(name, heavy, cap));
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
for (const r of results) console.log(`${r.business.padEnd(16)} ${r.run.padEnd(13)} $${r.spentUsd.toFixed(4)} of $${r.capUsd} (a full job needs $${r.requiredCapUsd.toFixed(2)}) · ${r.calls} calls · ${r.critiques} critiques · steps ${r.stepsDone}/${r.stepsPlanned} · closed by ${r.closedBy} · under cap ${r.underCap} · open ${r.openReservations}`);
fs.rmSync(tmp, { recursive: true, force: true });
