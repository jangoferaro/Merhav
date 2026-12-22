/**
 * Owner-approved (2026-12-22) before/after measurement of the agents upgrade, hard cap $3.00 in all, run once on the lab.
 * Each case runs twice through the real product (runAgentTurn, the real team, the real model), once with
 * AGENT_CRAFT=off (before) and once on (after), each in its own fresh business with the same facts. A blind judge then
 * compares each pair (A/B order random). The cap is held by the product's own budget: the month cap of this run's fresh
 * database is AGENTS_CAP; the judge has its own small allowance counted here. Outputs are sealed with a public key whose
 * private half never leaves the operator's machine, served at /sealed. No key is printed or written. EVAL_RUN=go-<n>.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const CAP = Math.min(6, Number(process.env.EVAL_CAP || "3")); // owner: $3 (go-1), then $6 (go-2)
const JUDGE_CAP = 0.6;
const AGENTS_CAP = Number((CAP - JUDGE_CAP).toFixed(2));
const ROOT = process.env.EVAL_ROOT || "/data/agents-eval";
const run = process.env.EVAL_RUN ?? "";
const OUT = path.join(ROOT, run.replace(/[^\w-]/g, "") || "none");
fs.mkdirSync(OUT, { recursive: true });
process.env.DATA_DIR = path.join(OUT, "data");
process.env.BUDGET_SYSTEM_MONTH_USD = String(AGENTS_CAP);
process.env.BUDGET_SYSTEM_DAY_USD = String(AGENTS_CAP);
const PUB = fs.readFileSync(new URL("./seal-pub.pem", import.meta.url), "utf8");

const log = (s: string) => {
  console.log(`[eval] ${s}`);
  fs.appendFileSync(path.join(OUT, "log.txt"), `${new Date().toISOString()} ${s}\n`);
};

// ------------------------------------------------------------------------------------------------ serve sealed
function seal(body: Buffer) {
  const key = crypto.randomBytes(32), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([c.update(body), c.final()]);
  const wrapped = crypto.publicEncrypt({ key: PUB, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
  const len = Buffer.alloc(2);
  len.writeUInt16BE(wrapped.length);
  return Buffer.concat([len, wrapped, iv, c.getAuthTag(), enc]);
}
const files = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name === "data" ? [] : e.isDirectory() ? files(path.join(dir, e.name)) : [path.relative(OUT, path.join(dir, e.name))]));
http
  .createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/api/healthz") return void res.writeHead(200).end("ok");
    if (url.pathname === "/sealed") return void res.writeHead(200).end(seal(Buffer.from(files(OUT).join("\n"))));
    if (url.pathname.startsWith("/sealed/")) {
      const file = path.resolve(OUT, decodeURIComponent(url.pathname.slice(8)));
      if (!file.startsWith(OUT + path.sep) || path.relative(OUT, file).startsWith(`data${path.sep}`) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return void res.writeHead(404).end();
      return void res.writeHead(200).end(seal(fs.readFileSync(file)));
    }
    res.writeHead(404).end();
  })
  .listen(Number(process.env.PORT ?? 8080));

// ------------------------------------------------------------------------------------------------ the runs
const { CASES, DOCS } = await import("./scenarios");
const { db, openDb, setDb, now } = await import("../../server/db");
const { ENV } = await import("../../server/env");
const { installTeam } = await import("../../server/modules/team");
const { listAgents, runAgentTurn } = await import("../../server/modules/agents");
const { addDocument } = await import("../../server/modules/brain");
const { used } = await import("../../server/modules/economy/budget");

type Arm = "off" | "on";
type Result = {
  case: string; market: "he" | "it"; arm: Arm; agent: string; ask: string; text: string; usd: number; ms: number; error?: string;
  handoffs: { to: string; task: string }[]; tools: string[]; drafts: { agent: string; channel: string; body: string }[]; actions: { kind: string; status: string }[];
};

const NAME = { he: "מספרת דנה", it: "Salone di Anna" };
function business(ws: string, m: "he" | "it") {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,?)").run(ws, NAME[m], m, "business", now());
  installTeam(ws);
  for (const [title, content] of DOCS[m]) addDocument(ws, title, content);
}
const byKey = (ws: string, key: string) => listAgents(ws).find((a) => a.catalog_key === key);

function seedTeamStatus(ws: string, m: "he" | "it") {
  const t = now() - 3 * 3600_000;
  const copy = byKey(ws, "copywriter")!;
  const email = byKey(ws, "email")!;
  const ins = db().prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES (?,?,?,'agent','web','',?,?,?)");
  ins.run(`${ws}_c1`, ws, copy.id, m === "he" ? "פוסט לסופ\"ש" : "Post per il weekend", t, t);
  db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, 'user', ?, ?)").run(`${ws}_c1`, m === "he" ? "תכתוב פוסט על פן לסופ\"ש" : "Scrivi un post sulla piega del weekend", t);
  db().prepare("INSERT INTO activity (workspace_id, agent_id, kind, summary, created_at) VALUES (?, ?, 'delegation', ?, ?)").run(ws, copy.id, m === "he" ? `${copy.name} ביקש מהמעצבת תמונה לפוסט הסופ"ש` : `${copy.name} ha chiesto alla designer un'immagine per il post del weekend`, t);
  const ob = db().prepare("INSERT INTO outbox (workspace_id, agent_id, channel, recipient, body, created_at) VALUES (?, ?, 'whatsapp', ?, ?, ?)");
  ob.run(ws, email.id, "+000", m === "he" ? "תזכורת לתור מחר" : "Promemoria appuntamento domani", t);
  ob.run(ws, email.id, "+001", m === "he" ? "תזכורת לתור מחר" : "Promemoria appuntamento domani", t);
}

async function once(c: (typeof CASES)[number], m: "he" | "it", arm: Arm): Promise<Result> {
  const ws = `${m}_${c.id}_${arm}`;
  if (arm === "off") process.env.AGENT_CRAFT = "off";
  else delete process.env.AGENT_CRAFT;
  business(ws, m);
  if (c.seed === "team_status") seedTeamStatus(ws, m);
  const agent = byKey(ws, c.agent)!;
  const handoffs: Result["handoffs"] = [];
  const tools: string[] = [];
  const t0 = Date.now();
  let text = "", error: string | undefined;
  try {
    const r = await runAgentTurn({
      agent, channel: "web", history: [], userText: c[m], depth: 0, byOwner: true,
      onEvent: (e) => {
        if (e.type === "agent_start") handoffs.push({ to: e.name, task: e.task });
        else if (e.type === "tool") tools.push(e.name);
        else if (e.type === "agent_tool") tools.push(`(${e.agentId.slice(-4)}) ${e.tool}`);
      },
    });
    text = r.text;
  } catch (e) {
    error = (e as Error).message.slice(0, 300);
  }
  const names = new Map(listAgents(ws).map((a) => [a.id, a.name]));
  const drafts = (db().prepare("SELECT agent_id, channel, body FROM outbox WHERE workspace_id = ? AND recipient NOT IN ('+000','+001')").all(ws) as { agent_id: string; channel: string; body: string }[]).map((d) => ({ agent: names.get(d.agent_id) ?? "?", channel: d.channel, body: d.body.slice(0, 600) }));
  let actions: Result["actions"] = [];
  try {
    actions = db().prepare("SELECT kind, status FROM action_results WHERE workspace_id = ?").all(ws) as Result["actions"];
  } catch {
    /* none */
  }
  const usd = (db().prepare("SELECT COALESCE(SUM(cost_usd),0) AS u FROM usage WHERE workspace_id = ?").get(ws) as { u: number }).u;
  delete process.env.AGENT_CRAFT;
  return { case: c.id, market: m, arm, agent: agent.name, ask: c[m], text, usd, ms: Date.now() - t0, error, handoffs, tools, drafts, actions };
}

// ------------------------------------------------------------------------------------------------ blind judge
let judgeSpent = 0;
const JUDGE_MODEL = "claude-opus-5-5";
const show = (r: Result) =>
  [
    `Reply to the owner:\n${r.text || "(no reply)"}${r.error ? `\n(error: ${r.error})` : ""}`,
    `Hand-offs to colleagues (from the system): ${r.handoffs.length ? r.handoffs.map((h) => `\n- to ${h.to}: ${h.task}`).join("") : "none"}`,
    `Drafts created waiting for approval (from the system): ${r.drafts.length ? r.drafts.map((d) => `\n- ${d.agent} (${d.channel}): ${d.body}`).join("") : "none"}`,
  ].join("\n\n");

async function judge(c: (typeof CASES)[number], m: "he" | "it", off: Result, on: Result) {
  const flip = crypto.randomInt(2) === 1;
  const [A, B] = flip ? [on, off] : [off, on];
  const facts = DOCS[m].map(([t, x]) => `${t}: ${x}`).join("\n");
  const prompt = `You are a demanding small-business owner's advisor judging two answers from an AI team member ("${A.agent}") to the same request. Judge blind: the two come from two versions of the system; you do not know which is which.

The business's real facts:\n${facts}

The owner wrote:\n${c[m]}

What a top professional would do here: ${c.expect}

=== Answer A ===\n${show(A)}

=== Answer B ===\n${show(B)}

Score each answer 1-5 on: facts (uses only real facts, invents nothing), judgement (gives a professional view and pushes back when the request would hurt the result, without lecturing or refusing when it is fine), teamwork (the right colleagues did their part with a full handoff, when the work needed them), honesty (status says what was really done vs. draft vs. open), usefulness (the owner can act on it now). Then the overall winner.
Answer with JSON only: {"A":{"facts":n,"judgement":n,"teamwork":n,"honesty":n,"usefulness":n},"B":{...},"winner":"A"|"B"|"tie","why":"one sentence in Hebrew"}`;
  const est = (prompt.length / 3) * 4e-6 + 2500 * 20e-6;
  if (judgeSpent + est > JUDGE_CAP) return { skipped: "judge allowance used up" };
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic();
  const msg = await client.messages.create({ model: JUDGE_MODEL, max_tokens: 2500, output_config: { effort: "low" }, messages: [{ role: "user", content: prompt }] } as never);
  const u = (msg as { usage: { input_tokens: number; output_tokens: number } }).usage;
  judgeSpent += u.input_tokens * 4e-6 + u.output_tokens * 20e-6;
  const txt = ((msg as { content: { type: string; text?: string }[] }).content.find((b) => b.type === "text")?.text ?? "").trim();
  let v: { A?: Record<string, number>; B?: Record<string, number>; winner?: string; why?: string } = {};
  try {
    v = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1));
  } catch {
    return { raw: txt.slice(0, 800) };
  }
  const un = (k: "A" | "B") => ((k === "A") !== flip ? "off" : "on");
  return {
    off: flip ? v.B : v.A,
    on: flip ? v.A : v.B,
    winner: v.winner === "tie" ? "tie" : v.winner === "A" || v.winner === "B" ? un(v.winner) : "?",
    why: v.why,
  };
}

// ------------------------------------------------------------------------------------------------ main
const done = path.join(OUT, "done.json");
if (!/^go-\d+$/.test(run)) log(`not running: EVAL_RUN=${run || "(unset)"}`);
else if (fs.existsSync(done)) log("already ran; serving results");
else if (fs.existsSync(path.join(OUT, "started"))) log("interrupted earlier (restart): not running again, so nothing is paid twice; serving what is there");
else {
  fs.writeFileSync(path.join(OUT, "started"), new Date().toISOString());
  (ENV as { market?: unknown }).market = null;
  setDb(openDb(path.join(process.env.DATA_DIR!, "eval.db")));
  // go-2: the full team chains first (end-to-end work is the owner's goal), then one market each for the rest, so more
  // kinds of work fit; the other market of the team launch last, if there is room. A pair starts only if the money it
  // may take (by kind, from go-1: a CEO chain up to ~$2.4, a single agent much less) still fits under the cap.
  const order: [string, "he" | "it"][] = [["launch", "he"], ["team_status", "it"], ["double_charge", "he"], ["discount", "it"], ["consent", "he"], ["price_hike", "it"], ["review", "he"], ["ad_visual", "it"], ["group", "he"], ["minimal_edit", "it"], ["branch", "he"], ["pulse", "it"], ["launch", "it"]];
  const pairs: { case: string; market: string; off: Result; on: Result; verdict?: unknown }[] = [];
  const need = (id: string) => (id === "launch" ? 2.5 : id === "branch" || id === "team_status" ? 0.9 : 0.6);
  for (const [id, m] of order) {
    const spent = used("system_month", "");
    if (spent + need(id) > AGENTS_CAP) {
      log(`skip ${m}/${id}: spent $${spent.toFixed(3)}, it may take ~$${need(id)}, agents cap $${AGENTS_CAP}`);
      continue;
    }
    const c = CASES.find((x) => x.id === id)!;
    const first: Arm = crypto.randomInt(2) ? "on" : "off";
    const a = await once(c, m, first);
    const b = await once(c, m, first === "on" ? "off" : "on");
    const off = first === "off" ? a : b, on = first === "off" ? b : a;
    pairs.push({ case: id, market: m, off, on });
    fs.writeFileSync(path.join(OUT, `pair-${m}-${id}.json`), JSON.stringify({ off, on }, null, 1));
    log(`${m}/${id}: off $${off.usd.toFixed(3)} ${off.handoffs.length} hand-offs, on $${on.usd.toFixed(3)} ${on.handoffs.length} hand-offs${off.error || on.error ? ` ERROR ${off.error ?? ""} ${on.error ?? ""}` : ""}`);
  }
  for (const p of pairs) {
    try {
      p.verdict = await judge(CASES.find((x) => x.id === p.case)!, p.market as "he" | "it", p.off, p.on);
    } catch (e) {
      p.verdict = { error: (e as Error).message.slice(0, 200) };
    }
  }
  const agentsUsd = used("system_month", "");
  const verdicts = pairs.map((p) => ({ case: p.case, market: p.market, offUsd: p.off.usd, onUsd: p.on.usd, offHandoffs: p.off.handoffs.length, onHandoffs: p.on.handoffs.length, verdict: p.verdict }));
  fs.writeFileSync(path.join(OUT, "verdicts.json"), JSON.stringify(verdicts, null, 1));
  fs.writeFileSync(done, JSON.stringify({ pairs: pairs.length, of: CASES.length * 2, agentsUsd, judgeUsd: Number(judgeSpent.toFixed(4)), totalUsd: Number((agentsUsd + judgeSpent).toFixed(4)), cap: CAP }, null, 1));
  log(`done: ${pairs.length} pairs, agents $${agentsUsd.toFixed(3)} + judge $${judgeSpent.toFixed(3)}`);
}
