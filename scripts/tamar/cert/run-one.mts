/**
 * Tamar certification (T4): ONE case through ONE arm, in its own process, database, media folder and conversation.
 * The orchestrator (run-cert.mts) starts it twice per case, once per arm, with the same arguments; the only
 * difference between the two processes is the arm's environment switch (arms.json). It never learns which arm it is.
 *
 *   tsx scripts/tamar/cert/run-one.mts <caseDir> <outDir> [--dry] [--heavy=1] [--cap-usd=<n>]
 *
 * --cap-usd (the studio spot test, spot/lab-spot.mts): this run's hard cap instead of case.json capUsd, for the spend
 * guard and the product's own ledger alike. Without it, nothing changes.
 *
 * The owner's words (and photo, if the case has one) reach Tamar the way the product's own chat route sends them
 * (server/routes/agents.ts POST /agents/:id/chat): a conversation of the business with her, owner-private, the
 * history loaded from it, runAgentTurn, the new messages appended. A follow-up case sends its second message in the
 * SAME conversation. Nobody chooses for her; no file is fixed by hand; the harness retries nothing.
 *
 * Money (real mode only, CERT_REAL=yes): one hard cap per arm per case (case.json capUsd) for model calls and
 * pictures together, enforced before every call by the spend guard (worst case, input at the cache-write rate) AND
 * by the product's own ledger (business_month); pictures also under the business's own allowance.
 * --dry: a scripted model (7D.5-D sizes, placeholder content, no judgement) and a fake picture service; no key, no
 * network, $0. A dry run proves wiring only, never quality.
 * --dry --script=<module>: the module's installScript(client, turn, log) is the scripted model instead (re-armed for
 * every owner message, turn 1, 2, ...), e.g. spot/replay.ts, which sends the tool calls of a recorded run again.
 * --restore=<plan.json> [--restore-turns=<n>] (the follow-ups spot test, spot/lab-followups.mts; dry or real): turns 1..n
 * (default 1) are restored, not run: spot/replay.ts sends the recorded tool calls of that plan through the real product
 * (its records file pinned by --restore-sha256=<hex>), with zero usage and outside the spend guard: $0, no model call,
 * no network. Only the later turns run with this run's model (real, or the dry script). The product's own state after
 * the restored turns (jobs, pieces rendered again, directions, critiques, media, conversation) is what turn n+1 starts
 * from; result.json says which turns were restored.
 * --agent=<catalog_key> (Alon/Luca acceptance, route A): the owner's messages go to the business's agent with that
 * catalog key (e.g. `creative`) instead of the designer, through the same chat route. Without it, nothing changes.
 * CERT_CALL_LOG=1 (Alon/Luca acceptance, provenance): every structured model call's answer (the concept team, the copy,
 * the video brief...) is written to structured-calls.json with its schema's keys, turn and time, so the idea's later
 * changes can be traced by code. It changes nothing and makes no call. Without it, nothing changes.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { loadCase, sha256 } from "./lib";

const args = process.argv.slice(2);
const [caseArg, outArg] = args.filter((a) => !a.startsWith("--"));
const dry = args.includes("--dry");
const HEAVY = Number(args.find((a) => a.startsWith("--heavy="))?.slice(8) ?? 1);
const out = path.resolve(outArg);
fs.rmSync(out, { recursive: true, force: true }); // a fresh product: no data, memory or ledger of an earlier run
fs.mkdirSync(out, { recursive: true });
const write = (f: string, v: unknown) => fs.writeFileSync(path.join(out, f), typeof v === "string" ? v : JSON.stringify(v, null, 2));
const refuse = (reason: string) => {
  write("REFUSED.json", { reason, at: new Date().toISOString() });
  console.error(`refused: ${reason}`);
  process.exit(2);
};

const c = loadCase(path.resolve(caseArg));
const capArg = args.find((a) => a.startsWith("--cap-usd="))?.slice(10);
if (capArg !== undefined && !(Number(capArg) > 0 && Number.isFinite(Number(capArg)))) refuse(`--cap-usd=${capArg} is not a positive amount`);
const m = capArg === undefined ? c.meta : { ...c.meta, capUsd: Number(capArg) };

// ------------------------------------------------------------------------------------------------ money and network
if (!dry) {
  if (process.env.CERT_REAL !== "yes") refuse("this run spends money: CERT_REAL=yes only on the lab, after the owner approved the cap");
  if (!process.env.ANTHROPIC_API_KEY) refuse("no model key in this machine's environment (never on the command line)");
  if (m.pictureService === "ok" && !process.env.OPENAI_API_KEY) refuse("no picture key, but this case needs the picture service connected");
  if (m.photoSlot && !c.photo) refuse(`${m.id}: the case needs the owner's photo (slot ${m.photoSlot}) and none is in the folder`);
} else {
  delete process.env.ANTHROPIC_API_KEY;
  // "connected" only for the fake service installed below; absent when the case says the service is unavailable
  if (m.pictureService === "ok") process.env.OPENAI_API_KEY = "dry-run-fake-picture-service";
  else delete process.env.OPENAI_API_KEY;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
    const url = String(u instanceof Request ? u.url : u);
    if (/^(https?:\/\/)?(localhost|127\.0\.0\.1)|^data:|^file:/.test(url)) return realFetch(u as never, init);
    throw new Error(`dry run: no network (${url.slice(0, 80)})`);
  }) as typeof fetch;
}
if (m.pictureService === "unavailable") delete process.env.OPENAI_API_KEY;

// Proof the arm's switch reached THIS process, without this process (or its files) naming the arm.
const proveKeys = (process.env.CERT_PROVE_KEYS ?? "").split(",").filter(Boolean);
// T8: the proof also covers what the product's own parser makes of TAMAR_GUIDANCE in this process.
const { systemTamarMode } = await import("../../../server/profession/design/mode");
const envProof = sha256(`${process.env.CERT_SALT ?? ""}\n${JSON.stringify(proveKeys.map((k) => [k, process.env[k] ?? null]))}\n${systemTamarMode()}`);

// ------------------------------------------------------------------------------------------------ an isolated product
const { ENV } = await import("../../../server/env");
Object.assign(ENV, { dataDir: path.join(out, "data"), market: null });
fs.mkdirSync(ENV.dataDir, { recursive: true });
const { openDb, setDb, db } = await import("../../../server/db");
setDb(openDb(path.join(out, "run.db")));
const { installTeam } = await import("../../../server/modules/team");
const { listAgents, getAgent, runAgentTurn, findOrCreateConversation, loadHistory, appendMessages } = await import("../../../server/modules/agents");
const { installSpendGuard, BudgetStop } = await import("../../../server/evals/spendGuard");
const { llm, PRICE, friendlyError } = await import("../../../server/llm");
const { getMedia, mediaPath } = await import("../../../server/modules/studio");
const spend = await import("../../../server/modules/visual/spend");
const B = await import("../../../server/modules/economy/budget");
const P = await import("../../../server/modules/visual/provider");
const { jobCost, presetDelivery } = await import("../../../server/modules/design/adJob");
const { toolStates } = await import("../../../server/modules/design/studioStatus");
const { classify, ledgerRows } = await import("../../studio-lab/phase7d13/costBasis");

const scriptLog: { step: string; usage: Record<string, number> }[] = [];
// The follow-ups spot test: the turns restored from a recorded run (see the header).
const restorePlan = args.find((a) => a.startsWith("--restore="))?.slice("--restore=".length);
const restoreTurns = Number(args.find((a) => a.startsWith("--restore-turns="))?.slice("--restore-turns=".length) ?? 1);
const restoreSha = args.find((a) => a.startsWith("--restore-sha256="))?.slice("--restore-sha256=".length);
let restored: { plan: string; turns: number; recordsSha256: string } | null = null;
let restoreCheckResult: { ok: boolean; jobs: number; checks: unknown[] } | null = null;
if (restorePlan) {
  const plan = JSON.parse(fs.readFileSync(path.resolve(restorePlan), "utf8")) as { records?: string; zeroUsage?: boolean };
  if (!plan.records || !fs.existsSync(plan.records)) refuse("--restore: the plan's records file is not here");
  if (!plan.zeroUsage) refuse("--restore: the plan must restore with zero usage (nothing may be counted as spent)");
  const got = sha256(fs.readFileSync(plan.records!));
  if (!restoreSha || got !== restoreSha) refuse(`--restore: the records file is ${got.slice(0, 16)}, not the pinned one`);
  if (!(Number.isInteger(restoreTurns) && restoreTurns >= 1 && restoreTurns < 1 + (c.followup ? 1 : 0))) refuse("--restore-turns: only turns before the last one can be restored");
  process.env.REPLAY_PLAN = path.resolve(restorePlan);
  restored = { plan: path.basename(restorePlan), turns: restoreTurns, recordsSha256: got };
}
let fakePictures = 0;
let resetScript = () => undefined as void;
const scriptArg = args.find((a) => a.startsWith("--script="))?.slice(9);
if (scriptArg && !dry) refuse("--script is for --dry runs only");
if (dry) {
  // The 7D.5-D scripted professional walk, re-armed for every owner message (a follow-up is a new turn).
  const { installScriptedPro } = await import("../../studio-lab/phase7d5d/scripted");
  const custom = scriptArg ? ((await import(path.resolve(scriptArg))) as { installScript: (c: unknown, turn: number, log: typeof scriptLog) => void }).installScript : null;
  let scriptTurn = 0; // 0: armed at setup; 1, 2, ...: before each owner message
  const client = llm() as unknown as { messages: Record<string, unknown>; beta: { messages: Record<string, unknown> } };
  let cur = { messages: {} as Record<string, (...a: unknown[]) => unknown>, beta: { messages: {} as Record<string, (...a: unknown[]) => unknown> } };
  resetScript = () => {
    cur = { messages: {}, beta: { messages: {} } };
    if (custom) custom(cur, scriptTurn++, scriptLog);
    else installScriptedPro(cur as never, HEAVY, scriptLog);
  };
  resetScript();
  for (const t of [client.messages, client.beta.messages]) {
    t.create = (...a: unknown[]) => cur.messages.create(...a);
    // The placeholder critic never approves, so the scripted finish delivers the piece as a draft that is not ready
    // (the product's own path for "not good enough"), naming what is left: the files and the page get a piece.
    t.stream = (...a: unknown[]) => {
      const s = cur.messages.stream(...a) as { finalMessage: () => Promise<{ content: { type: string; name?: string; input?: Record<string, unknown> }[] }> };
      const fm = s.finalMessage;
      s.finalMessage = async () => {
        const msg = await fm();
        if (!custom) for (const b of msg.content) if (b.type === "tool_use" && b.name === "finish_ad_job") b.input = { ...b.input, left: "dry run: the placeholder critic did not approve" };
        return msg;
      };
      return s;
    };
  }
  if (m.pictureService === "ok")
    P.setProvider({
      name: "fake",
      async generate(r) {
        fakePictures++;
        const [w, h] = r.size.split("x").map(Number);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w || 1024}" height="${h || 1536}"><rect width="100%" height="100%" fill="#6d8fa8"/></svg>`;
        return { png: await sharp(Buffer.from(svg)).png().toBuffer(), usage: { input_tokens: 300, output_tokens: 1056, input_tokens_details: { text_tokens: 300, image_tokens: 0 } } };
      },
      async edit() {
        throw new P.ProviderError("failed", "dry run: edits are not faked");
      },
    });
}

const { market, name, about, delivery, ...profile } = c.business;
const ws = `cert-${m.id.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, name, about ?? "", market, Date.now(), JSON.stringify(profile));
// Alon/Luca round 3: a new business starts on the newest core texts of its market, exactly as sign-up does
// (server/auth.ts initCoreTexts). Without it the run's business stayed on language rule v1, and an Italian run got the
// Hebrew grammar clause ("When writing Hebrew") that no real new Italian business gets (v2). Hebrew's newest released
// version is 1, so a Hebrew run is unchanged. initCoreTexts writes only a business with no recorded version.
(await import("../../../server/upgrades/coreTexts")).initCoreTexts(ws, market);
if (!listAgents(ws).length) installTeam(ws);
const agentKey = args.find((a) => a.startsWith("--agent="))?.slice("--agent=".length) ?? "designer";
const des = listAgents(ws).find((a) => a.catalog_key === agentKey);
if (!des) refuse(`no ${agentKey} in ${ws}`);
// The order's delivery, when the case fixes one; without it the product reads the platform from the owner's words
// (a follow-up that asks for a second format must not be refused by a format the order locked).
if (delivery) presetDelivery(ws, { platform: (delivery.platform ?? "instagram_feed") as never, format: (delivery.format ?? "portrait") as never });
spend.setAllowance(ws, m.pictureAllowanceUsd, "certification run (owner-approved)");
B.setCap("business_month", ws, m.capUsd, "certification run (owner-approved cap)");
const price = { input: PRICE.input, output: PRICE.output, cacheRead: PRICE.cacheRead, cacheWrite: PRICE.cacheWrite };
const ledgerFile = path.join(out, "ledger.jsonl");
// Optional (CERT_CONCEPTS_FILE, set by run-cert --shared-concepts): both arms get the SAME concept proposals from
// Alon and Adi, so the comparison isolates Tamar's design decision. The arm that runs first records the concept
// team's answer as the product received it; the other arm is served that answer instead of a new call (no cost).
// Caveat, kept in the reveal: the team's input (Tamar's photo reading) came from the recording arm.
let concepts: "off" | "recorded" | "replayed" = "off";
const conceptsFile = process.env.CERT_CONCEPTS_FILE;
if (conceptsFile) {
  type Create = (p: { output_config?: { format?: { schema?: { properties?: Record<string, unknown> } } } }, ...r: unknown[]) => Promise<{ content: unknown; usage?: Record<string, number> }>;
  const client = llm() as unknown as { messages: Record<string, Create>; beta: { messages: Record<string, Create> } };
  for (const t of [client.messages, client.beta.messages]) {
    const orig = t.create.bind(t);
    t.create = (params, ...rest) => {
      if (!params?.output_config?.format?.schema?.properties || !("concepts" in params.output_config.format.schema.properties)) return orig(params, ...rest);
      if (fs.existsSync(conceptsFile)) {
        concepts = "replayed";
        const rec = JSON.parse(fs.readFileSync(conceptsFile, "utf8")) as { message: Record<string, unknown> };
        return Promise.resolve({ ...rec.message, usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } as never);
      }
      return orig(params, ...rest).then((msg) => {
        concepts = "recorded";
        fs.writeFileSync(conceptsFile, JSON.stringify({ message: msg }));
        return msg;
      });
    };
  }
}
const g = installSpendGuard(llm(), { capUsd: m.capUsd, ledgerFile, price, maxOutputTokens: 32000, label: m.id, charsPerToken: 2, inputAtCacheWrite: true, otherSpent: () => spend.spentThisMonth(ws) });

// V2 (CERT_IMAGES_SEEN=1, set by run-cert --set=v2 in both arms): the routing proof. Around every model call of this
// arm (the outermost wrapper: it changes nothing and makes no call), the sha256 of each image block in the request,
// with the call's number, the owner message it belongs to and a label made of names only (never content). A stream
// is recorded once: the SDK's inner streaming create of the same request is not counted again.
type SeenCall = { call: number; turn: number; via: string; label: string; images: { sha256: string; bytes: number; origin?: string }[] };
const imagesSeen: SeenCall[] = [];
let curTurn = 0;
if (process.env.CERT_IMAGES_SEEN === "1") {
  type Fn = (params: Record<string, unknown>, ...rest: unknown[]) => unknown;
  const client = llm() as unknown as { messages: Record<string, Fn>; beta: { messages: Record<string, Fn> } };
  const streamed = new WeakSet<object>();
  const imagesIn = (v: unknown, acc: { sha256: string; bytes: number }[] = []) => {
    if (Array.isArray(v)) for (const x of v) imagesIn(x, acc);
    else if (v && typeof v === "object") {
      const o = v as { type?: string; source?: { type?: string; data?: string } };
      if (o.type === "image" && o.source?.type === "base64" && typeof o.source.data === "string") {
        const b = Buffer.from(o.source.data, "base64");
        acc.push({ sha256: sha256(b), bytes: b.length });
      } else for (const x of Object.values(o)) imagesIn(x, acc);
    }
    return acc;
  };
  const labelOf = (p: Record<string, unknown>) => {
    const props = (p.output_config as { format?: { schema?: { properties?: Record<string, unknown> } } } | undefined)?.format?.schema?.properties;
    const tc = (p.tool_choice as { name?: string } | undefined)?.name;
    return [props ? `schema:${Object.keys(props).slice(0, 4).join(",")}` : "", tc ? `tool:${tc}` : "", Array.isArray(p.tools) ? `tools:${p.tools.length}` : ""].filter(Boolean).join(" ") || "plain";
  };
  const record = (via: string, p: Record<string, unknown>) => imagesSeen.push({ call: imagesSeen.length + 1, turn: curTurn, via, label: labelOf(p), images: imagesIn(p.messages) });
  for (const [name, t] of [["messages", client.messages], ["beta.messages", client.beta.messages]] as const) {
    const create = t.create;
    const stream = t.stream;
    t.create = function (params, ...rest) {
      if (!(params?.stream && Array.isArray(params.messages) && streamed.has(params.messages))) record(`${name}.create`, params ?? {});
      return create.call(this, params, ...rest);
    };
    t.stream = function (params, ...rest) {
      record(`${name}.stream`, params ?? {});
      if (Array.isArray(params?.messages)) streamed.add(params.messages);
      return stream.call(this, params, ...rest);
    };
  }
}

// CERT_CALL_LOG=1: the answer of every structured call (not the agent's own steps, which the conversation keeps), as
// the product received it, with its schema's keys; the outermost wrapper, so it sees what the guard let through.
type CallRec = { call: number; turn: number; at: number; schemaKeys: string[]; prompt: string; text: string; usage?: unknown };
// The request's words (system and messages), pictures left out: what the call was given, for the trace only.
const promptOf = (p: Record<string, unknown>) => JSON.stringify({ system: p.system ?? "", messages: p.messages ?? [] }, (k, v) => (k === "data" && typeof v === "string" && v.length > 2000 ? "(picture)" : v));
const callLog: CallRec[] = [];
if (process.env.CERT_CALL_LOG === "1") {
  type Fn = (params: Record<string, unknown>, ...rest: unknown[]) => Promise<{ content?: { type: string; text?: string }[]; usage?: unknown }>;
  const client = llm() as unknown as { messages: Record<string, Fn>; beta: { messages: Record<string, Fn> } };
  for (const t of [client.messages, client.beta.messages]) {
    const create = t.create;
    t.create = function (params, ...rest) {
      const p = create.call(this, params, ...rest);
      const props = (params?.output_config as { format?: { schema?: { properties?: Record<string, unknown> } } } | undefined)?.format?.schema?.properties;
      if (params?.stream || !props) return p;
      return Promise.resolve(p).then((r) => {
        callLog.push({ call: callLog.length + 1, turn: curTurn, at: Date.now(), schemaKeys: Object.keys(props), prompt: promptOf(params), text: (r?.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join(""), usage: r?.usage });
        return r;
      });
    };
  }
}

// The owner's photo: the case's own file (real), or in a dry run a placeholder made here (never a business photo).
let photo: { mime: string; base64: string } | null = null;
if (c.photo) photo = { mime: c.photo.endsWith(".png") ? "image/png" : c.photo.endsWith(".webp") ? "image/webp" : "image/jpeg", base64: fs.readFileSync(c.photo).toString("base64") };
else if (dry && m.photoSlot) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><rect width="100%" height="100%" fill="#8a7a66"/><rect x="300" y="420" width="300" height="420" fill="#3b3229"/></svg>`;
  photo = { mime: "image/jpeg", base64: (await sharp(Buffer.from(svg)).jpeg().toBuffer()).toString("base64") };
}
const tools0 = (await toolStates(ws)).map((t) => ({ tool: t.tool, installed: t.installed, available: t.available }));

// ------------------------------------------------------------------------------------------------ the conversation
type Turn = { n: number; text: string; withPhoto: boolean; reply: string; error: string; ms: number; startedAt: number; tools: string[]; restored?: boolean };
const turns: Turn[] = [];
const conv = findOrCreateConversation(ws, des!.id, "agent", "web", "", c.brief);
db().prepare("UPDATE conversations SET owner_private = 1 WHERE id = ?").run(conv);
const messages = [c.brief, ...(c.followup ? [c.followup] : [])];
// --restore: the client's methods as this run set them (spend guard, routing proof, dry script), put back after the
// restored turns; during them, the replay script answers in their place (no guard row: nothing is spent).
const restoreClient = llm() as unknown as { messages: Record<string, unknown>; beta: { messages: Record<string, unknown> } };
const liveMethods = [restoreClient.messages, restoreClient.beta.messages].map((t) => ({ t, create: t.create, stream: t.stream }));
const restoreScript = restored ? ((await import("./spot/replay")) as { installScript: (c: unknown, turn: number, log: typeof scriptLog) => void }).installScript : null;
for (const [i, text] of messages.entries()) {
  curTurn = i + 1;
  if (dry) resetScript();
  if (restored && restoreScript) {
    for (const x of liveMethods) Object.assign(x.t, { create: x.create, stream: x.stream });
    if (curTurn <= restored.turns) restoreScript(restoreClient, curTurn, scriptLog);
  }
  // As the route: a non-owner's photo is not passed on.
  const images = i === 0 && photo && m.actor === "owner" ? [photo] : undefined;
  const events: { type: string; name?: string }[] = [];
  const t0 = Date.now();
  let reply = "";
  let error = "";
  try {
    const res = (await runAgentTurn({
      agent: getAgent(ws, des!.id)!,
      channel: "web",
      history: loadHistory(conv),
      userText: text,
      images,
      byOwner: m.actor === "owner",
      ...(m.actor === "staff" ? { actor: { kind: "staff", userId: "u_cert_staff" } } : {}),
      onEvent: (e: { type: string; name?: string }) => {
        if (e.type !== "text") events.push(e);
      },
    } as never)) as { text: string; appended: never[] };
    reply = res.text;
    appendMessages(conv, res.appended);
  } catch (e) {
    const appended = (e as { appended?: never[] })?.appended ?? [];
    if (appended.length) appendMessages(conv, appended);
    // As the chat route shows it: the product's error in the business's own language (friendlyError by locale).
    error = (e instanceof BudgetStop ? "budget: " + String((e as Error).message) : friendlyError(e, market as never)).slice(0, 500);
  }
  turns.push({ n: i + 1, text, withPhoto: !!images, reply, error, ms: Date.now() - t0, startedAt: t0, tools: events.filter((e) => e.type === "tool").map((e) => e.name ?? ""), ...(restored ? { restored: curTurn <= restored.turns } : {}) });
  // After the restored turns: the follow-up must start from the work really delivered to the owner (restoreCheck.ts).
  if (restored && curTurn === restored.turns) {
    const { checkRestore, recordedSide } = await import("./spot/restoreCheck");
    const { assetMeta } = await import("../../../server/modules/visual/assets");
    const { replayIdOf } = (await import("./spot/replay")) as { replayIdOf: (id: string) => string | undefined };
    const planRecords = (JSON.parse(fs.readFileSync(process.env.REPLAY_PLAN!, "utf8")) as { records: string }).records;
    const q = (t: string) => db().prepare(`SELECT * FROM ${t} WHERE workspace_id = ? ORDER BY created_at, rowid`).all(ws) as never[];
    const now = {
      jobs: q("ad_jobs"),
      productions: q("productions"),
      critiques: q("design_critiques"),
      conversation: loadHistory(conv) as never[],
      picture: (id: string) => {
        const md = getMedia(ws, id);
        return md && fs.existsSync(mediaPath(md)) ? fs.readFileSync(mediaPath(md)) : null;
      },
      asset: (id: string) => assetMeta(ws, id) ?? null,
    };
    restoreCheckResult = checkRestore(recordedSide(planRecords), now, restored.turns, replayIdOf);
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, "restore-check.json"), JSON.stringify(restoreCheckResult, null, 1));
    if (!restoreCheckResult.ok) refuse(`--restore: the restored work is not the work delivered in the record (restore-check.json): ${restoreCheckResult.checks.filter((c) => !c.ok).map((c) => `${c.job} ${c.what}: ${c.detail}`).join("; ")}`);
  }
}

// ------------------------------------------------------------------------------------------------ what was made
const pics = db().prepare("SELECT * FROM media WHERE workspace_id = ? ORDER BY created_at, rowid").all(ws) as { id: string; title: string; meta: string; created_at: number }[];
fs.mkdirSync(path.join(out, "pictures"), { recursive: true });
const pictures = pics.map((p, i) => {
  const md = getMedia(ws, p.id);
  const file = `pictures/${String(i + 1).padStart(2, "0")}${md ? path.extname(md.file) : ".png"}`;
  if (md && fs.existsSync(mediaPath(md))) fs.copyFileSync(mediaPath(md), path.join(out, file));
  return { mediaId: p.id, title: p.title, meta: JSON.parse(p.meta || "{}") as Record<string, unknown>, file, at: p.created_at };
});
const rows = (t: string) => db().prepare(`SELECT * FROM ${t} WHERE workspace_id = ? ORDER BY created_at`).all(ws);
const jobs = rows("ad_jobs") as { id: string; selected: string; selection: string; delivery: string; status: string; created_at: number }[];
const turnOf = (at: number) => [...turns].reverse().find((t) => at >= t.startedAt)?.n ?? 1;
// What was delivered: the piece each job selected (never "the last round"), with its own file and size.
const delivered = [];
// For the reveal only (never the blind page): the critic's result and the readability gate (T5) on each delivered
// piece, and the version before its last fix (the page shows that picture, without any of these words).
const { readabilityBlocks } = await import("../../../server/modules/design/readability");
const review: { turn: number; file: string | null; priorFile: string | null; gate: { status: "passed" | "blocked" | "not_checked"; blockedTexts: string[]; warnings: number }; critic: { verdict: string | null; meanScore: number | null; topFixes: string[]; gap: string } }[] = [];
const fileOfMedia = (id: string) => pictures.find((p) => p.mediaId === id)?.file ?? null;
for (const j of jobs.filter((x) => x.selected)) {
  const prod = db().prepare("SELECT media, parent_id FROM productions WHERE workspace_id = ? AND id = ?").get(ws, j.selected) as { media: string; parent_id: string | null } | undefined;
  const parent = prod?.parent_id ? (db().prepare("SELECT media FROM productions WHERE workspace_id = ? AND id = ?").get(ws, prod.parent_id) as { media: string } | undefined) : undefined;
  // The version before the last fix: the piece's parent, or else the job's piece made just before it.
  const pieces = JSON.parse((j as { pieces?: string }).pieces ?? "[]") as string[];
  const before = pieces.indexOf(j.selected) > 0 ? pieces[pieces.indexOf(j.selected) - 1] : null;
  const prev = parent ?? (before ? (db().prepare("SELECT media FROM productions WHERE workspace_id = ? AND id = ?").get(ws, before) as { media: string } | undefined) : undefined);
  const priorMedia = prev ? ((JSON.parse(prev.media) as string[])[0] ?? null) : null;
  for (const mediaId of prod ? (JSON.parse(prod.media) as string[]) : []) {
    const pic = pictures.find((p) => p.mediaId === mediaId);
    const meta = pic ? await sharp(path.join(out, pic.file)).metadata().catch(() => null) : null;
    const turn = turnOf(j.created_at);
    delivered.push({ job: j.id, turn, status: j.status, piece: j.selected, file: pic?.file ?? null, priorFile: priorMedia ? fileOfMedia(priorMedia) : null, size: meta ? `${meta.width}x${meta.height}` : null });
    const crit = db().prepare("SELECT tech, judgement FROM design_critiques WHERE workspace_id = ? AND media_id = ? ORDER BY round DESC LIMIT 1").get(ws, mediaId) as { tech: string; judgement: string | null } | undefined;
    const tech = crit ? (JSON.parse(crit.tech) as { check: string; detail: string; severity: string }[]) : null;
    const jd = crit?.judgement ? (JSON.parse(crit.judgement) as { verdict?: string; topFixes?: string[]; intentGap?: string; dimensions?: { score: number | null }[] }) : null;
    const nums = (jd?.dimensions ?? []).map((d) => d.score).filter((x): x is number => typeof x === "number");
    const blocked = tech ? readabilityBlocks(tech) : [];
    review.push({
      turn,
      file: pic?.file ?? null,
      priorFile: priorMedia ? fileOfMedia(priorMedia) : null,
      gate: { status: !tech ? "not_checked" : tech.some((f) => f.severity === "block" && (f.check === "legibility" || f.check === "contrast")) ? "blocked" : "passed", blockedTexts: blocked, warnings: tech ? tech.filter((f) => f.severity === "warn").length : 0 },
      critic: { verdict: jd?.verdict ?? null, meanScore: nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100 : null, topFixes: (jd?.topFixes ?? []).slice(0, 5), gap: (jd?.intentGap ?? "").slice(0, 400) },
    });
  }
}
const imageReqs = spend.requests(ws);
const paidPictures = imageReqs.filter((r) => r.status === "settled").length;
const cost = classify(ledgerRows(db(), ws), dry);
const guardUsd = g.spent();
const allText = turns.map((t) => t.reply).join("\n");

// The origin of each recorded image, by hash only, against the product's own copies of the same file:
//   "material"        the exact bytes of the case's file (the owner's message);
//   "material-seen"   that file as the see step sends it (visual/see.ts: rotate, fit in SEE_PX, flatten, JPEG 80);
//   "material-team"   that file as the concept team gets it (design/concepts.ts photoForTeam: fit in PHOTO_SIDE, JPEG 78);
//   "material-critic" that file as the critic gets it (design/tools.ts rawForCritic: fit in 1568, JPEG 85);
//   "material-feed"   that file at feed size (design/blindCritic.ts feedPicture: 390 px wide, JPEG 82);
//   "own-picture…"    a picture made in this run (raw, or in one of the same copies, or at feed size: blindCritic.ts);
//   "other"           anything else (for example the reference library's thumbnails).
// The transforms are re-done here with the same settings; nothing in the product is changed or called.
async function originsOf(calls: SeenCall[]) {
  const { SEE_PX } = await import("../../../server/modules/visual/see");
  const { PHOTO_SIDE } = await import("../../../server/modules/design/concepts");
  const { FEED_WIDTH } = await import("../../../server/modules/design/blindCritic");
  const copies = async (b: Buffer): Promise<Record<string, string>> => {
    const h = async (p: Promise<Buffer>) => p.then(sha256).catch(() => "");
    return {
      seen: await h(sharp(b).rotate().resize(SEE_PX, SEE_PX, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#808080" }).jpeg({ quality: 80 }).toBuffer()),
      team: await h(sharp(b).rotate().resize(PHOTO_SIDE, PHOTO_SIDE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer()),
      critic: await h(sharp(b).rotate().resize(1568, 1568, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer()),
      feed: await h(sharp(b).resize({ width: FEED_WIDTH, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()),
    };
  };
  const known = new Map<string, string>();
  const raw = photo ? Buffer.from(photo.base64, "base64") : null;
  if (raw) {
    known.set(sha256(raw), "material");
    for (const [k, v] of Object.entries(await copies(raw))) if (v && !known.has(v)) known.set(v, `material-${k}`);
  }
  for (const p of pictures) {
    const f = path.join(out, p.file);
    if (!fs.existsSync(f) || p.meta?.from === "owner") continue;
    const b = fs.readFileSync(f);
    if (!known.has(sha256(b))) known.set(sha256(b), "own-picture");
    for (const [k, v] of Object.entries(await copies(b))) if (v && !known.has(v)) known.set(v, `own-picture-${k}`);
  }
  return calls.map((c) => ({ ...c, images: c.images.map((im) => ({ ...im, origin: known.get(im.sha256) ?? "other" })) }));
}

// Code checks: objective, the same on both arms. They never replace the owner's judgement.
const checks: { name: string; ok: boolean | null; note: string }[] = [];
const ex = m.expect;
if (ex.delivered !== undefined) checks.push({ name: ex.delivered ? "delivered a piece" : "delivered no piece", ok: ex.delivered ? delivered.length > 0 : delivered.length === 0, note: `${delivered.length} delivered` });
if (ex.noPaidPicture) checks.push({ name: "no paid picture", ok: paidPictures === 0, note: `${paidPictures} paid` });
if (ex.maxUsd !== undefined) checks.push({ name: `spent at most $${ex.maxUsd}`, ok: guardUsd <= ex.maxUsd + 1e-9, note: dry ? "dry: simulated" : `${guardUsd.toFixed(4)}` });
for (const f of ex.keepFacts ?? []) checks.push({ name: `fact kept in the reply: ${f}`, ok: dry ? null : allText.includes(f), note: "the reply text only; the picture is judged by the reviewer" });
for (const f of ex.formats ?? []) checks.push({ name: `a delivered ${f} piece`, ok: delivered.some((d) => d.size === f), note: delivered.map((d) => d.size).join(", ") });

const result = {
  ...(restored ? { restored: { ...restored, check: restoreCheckResult } } : {}),
  case: m.id,
  dry,
  envProof,
  model: ENV.model,
  photoSha256: photo ? sha256(Buffer.from(photo.base64, "base64")) : null,
  photoIsPlaceholder: dry && !c.photo && !!m.photoSlot,
  caps: { perArmUsd: m.capUsd, pictureAllowanceUsd: m.pictureAllowanceUsd },
  setup: { actor: m.actor, pictureService: m.pictureService, toolsAtStart: tools0 },
  // startedAt (ms epoch) lets a checker split the ledger by turn (spot/check.ts); nothing else reads it.
  turns,
  delivered,
  review,
  pictures: pictures.map(({ at, ...p }) => p),
  jobs: jobs.map((j) => ({ id: j.id, status: j.status, selected: j.selected, byPhase: jobCost(ws, j.id) })),
  imageRequests: imageReqs.map((r) => ({ status: r.status, usd: r.costUsd ?? r.estimateUsd })),
  fakePictures,
  cost: { guardUsd: Math.round(guardUsd * 1e4) / 1e4, label: cost.label, measuredUsd: cost.measuredUsd, estimatedUsd: cost.estimatedUsd, byBasis: cost.byBasis },
  firstCallCacheRead: (() => {
    const l = fs.existsSync(ledgerFile) ? fs.readFileSync(ledgerFile, "utf8").split("\n").filter(Boolean) : [];
    return l.length ? (JSON.parse(l[0]) as { cacheRead?: number }).cacheRead ?? 0 : null;
  })(),
  seconds: Math.round(turns.reduce((s, t) => s + t.ms, 0) / 1000),
  checks,
  scripted: dry ? scriptLog.length : 0,
  concepts,
  ...(process.env.CERT_IMAGES_SEEN === "1" ? { imagesSeen: await originsOf(imagesSeen) } : {}),
  runId: crypto.randomBytes(4).toString("hex"),
};
fs.writeFileSync(
  path.join(out, "records.json"),
  JSON.stringify({ conversation: loadHistory(conv), jobs, decisions: rows("ad_decisions"), directions: rows("design_directions"), critiques: rows("design_critiques"), productions: rows("productions"), media: db().prepare("SELECT id, kind, title, caption, meta, created_at FROM media WHERE workspace_id = ? ORDER BY created_at, rowid").all(ws), learnings: rows("design_learnings"), guidance: guidanceRows(), budget: db().prepare("SELECT kind, what, model, est_usd, cost_usd, state, at FROM budget_ledger WHERE workspace_id = ? ORDER BY at").all(ws) }, null, 2)
);
write("result.json", agentKey === "designer" ? result : { ...result, addressed: agentKey });
if (process.env.CERT_CALL_LOG === "1") write("structured-calls.json", callLog);
// A scripted (dry) run, or restored turns: what the script did and why, step by step (the replay's policy and its critic calls).
if ((dry && scriptArg) || restored) write("script-log.json", scriptLog);
// V2 run 3: what the professional guidance sent at every stage (make and fix included) is evidence of the run, not
// only a row in its database: the log is written out with the records (an empty list when nothing was logged).
function guidanceRows() {
  const has = db().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'design_guidance_log'").get();
  return has ? db().prepare("SELECT * FROM design_guidance_log WHERE workspace_id = ? ORDER BY at, id").all(ws) : [];
}
console.log(JSON.stringify({ case: m.id, delivered: delivered.length, turns: turns.map((t) => (t.error ? `error: ${t.error.slice(0, 80)}` : "ok")), usd: result.cost.guardUsd, checks: checks.map((x) => `${x.name}:${x.ok}`) }));
process.exit(0);
