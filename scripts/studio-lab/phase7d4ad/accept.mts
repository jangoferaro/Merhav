/**
 * 7D.4 part 6 acceptance: a real autonomous photo-to-ad run on three businesses (staging only, not started
 * without the owner's approval of its cap).
 *
 *   tsx scripts/studio-lab/phase7d4ad/accept.mts <inDir> <outDir> [--dry]
 *
 * <inDir> holds exactly three folders (b01, b02, b03), each with exactly:
 *   business.json  {"market": "he" | "it", "name": "...", "about": "...", ...the profile a real owner fills in}
 *   brief.txt      the owner's words, as they would write them
 *   photo.jpg|png|webp  the owner's ordinary photo
 * They are given by the owner after the freeze; nothing here was prepared for them.
 *
 * What the run does, and what it never does:
 *   - Refuses to start unless the designer is exactly what was frozen (freeze.json, sha256).
 *   - Its own database and media folder: a new business per folder, the real team installed.
 *   - The owner's words and photo go to the designer (Tamar / Giada) through the product's own agent turn,
 *     as when the owner writes in her chat and attaches the photo. Nobody chooses for her: no direction,
 *     colour, font, copy or method is given, no file is fixed by hand, nothing is retried by the harness.
 *   - Money, per business: the model calls under a crash-safe ledger with a hard cap (LLM_USD); pictures under
 *     the business's own monthly allowance (IMAGE_USD), the product's mechanism: inside it she needs no one's
 *     approval, beyond it her request waits (and the run reports it). Retries are new calls and are counted.
 *   - Everything is kept: the turn, every tool call, the job record (brief, photo reading, directions, method,
 *     pieces, phases), critiques, every round's picture and every AI picture, spend by phase, time.
 *   - --dry: a fake model, no keys, no money; proves the files and the ledgers. --dry --scripted: a fake model
 *     that walks every photo-to-ad tool in the real turn (placeholder content, never used with real briefs).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dry = process.argv.includes("--dry");
const [inArg, outArg] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const inDir = path.resolve(inArg ?? "");
const out = path.resolve(outArg ?? "/data/7d4ad");
const LLM_USD = Number(process.env.ACCEPT_LLM_USD ?? 0.9);
const IMAGE_USD = Number(process.env.ACCEPT_IMAGE_USD ?? 0.15);
fs.mkdirSync(out, { recursive: true });
const log = (m: string) => console.log(`${new Date().toISOString()} ${m}`);
const write = (f: string, v: unknown) => fs.writeFileSync(path.join(out, f), typeof v === "string" ? v : JSON.stringify(v, null, 2));
const stop = (reason: string, extra: Record<string, unknown> = {}) => {
  write("REFUSED.json", { reason, ...extra, at: new Date().toISOString() });
  log(`refused: ${reason}`);
  process.exit(2);
};

// 1. The input: exactly three businesses, exactly the three files each.
type Order = { platform?: string; format?: string };
type Input = { id: string; market: "he" | "it"; name: string; about: string; profile: Record<string, unknown>; order: Order; brief: string; photo: { file: string; mime: string } };
const MIME: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
if (!inArg || !fs.existsSync(inDir)) stop("no input folder");
const folders = fs.readdirSync(inDir).filter((n) => fs.statSync(path.join(inDir, n)).isDirectory()).sort();
if (folders.length !== 3) stop(`expected 3 business folders, found ${folders.length}`);
const inputs: Input[] = folders.map((id) => {
  const d = path.join(inDir, id);
  const files = fs.readdirSync(d).sort();
  const photos = files.filter((f) => /^photo\.(jpe?g|png|webp)$/i.test(f));
  const extra = files.filter((f) => f !== "business.json" && f !== "brief.txt" && !photos.includes(f));
  if (!files.includes("business.json") || !files.includes("brief.txt") || photos.length !== 1 || extra.length) stop(`${id}: needs exactly business.json, brief.txt and one photo`, { files });
  const b = JSON.parse(fs.readFileSync(path.join(d, "business.json"), "utf8")) as { market?: string; name?: string } & Record<string, unknown>;
  if (b.market !== "he" && b.market !== "it") stop(`${id}: market must be he or it`);
  if (!b.name) stop(`${id}: name is missing`);
  const brief = fs.readFileSync(path.join(d, "brief.txt"), "utf8").trim();
  if (brief.length < 3) stop(`${id}: the brief is empty`);
  // An optional "delivery" in business.json is the order (platform, format): fixed before the designer starts.
  const { market, name, about, delivery, ...profile } = b as typeof b & { delivery?: Order };
  const file = path.join(d, photos[0]);
  if (fs.statSync(file).size > 12 * 1024 * 1024) stop(`${id}: the photo is over 12 MB`);
  return { id, market: market as "he" | "it", name: name as string, about: typeof about === "string" ? about : "", profile, order: delivery ?? {}, brief, photo: { file, mime: MIME[path.extname(file).toLowerCase()] } };
});

// 2. The freeze.
const { fingerprint } = await import("./fingerprint");
const freezeFile = path.join(here, "freeze.json");
if (!fs.existsSync(freezeFile)) stop("no freeze.json: freeze the designer first (fingerprint.ts freeze.json)");
const frozen = JSON.parse(fs.readFileSync(freezeFile, "utf8")) as { sha256: string; files: Record<string, string> };
const nowFp = await fingerprint();
if (nowFp.sha256 !== frozen.sha256) {
  const changed = Object.keys({ ...frozen.files, ...nowFp.files }).filter((f) => frozen.files[f] !== nowFp.files[f]);
  stop("the designer is not what was frozen", { frozen: frozen.sha256, now: nowFp.sha256, changed });
}
write("freeze-check.json", { ok: true, sha256: nowFp.sha256, model: nowFp.model, checkedAt: new Date().toISOString(), dry });

// 3. Its own database and media.
const { ENV } = await import("../../../server/env");
Object.assign(ENV, { dataDir: path.join(out, "data"), market: null });
fs.mkdirSync(ENV.dataDir, { recursive: true });
if (dry) {
  delete process.env.OPENAI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
}
const { openDb, setDb, db } = await import("../../../server/db");
setDb(openDb(path.join(out, "experiment.db")));
const { installTeam } = await import("../../../server/modules/team");
const { listAgents, getAgent, runAgentTurn } = await import("../../../server/modules/agents");
const { installSpendGuard, BudgetStop } = await import("../../../server/evals/spendGuard");
const { llm, PRICE } = await import("../../../server/llm");
const { getMedia, mediaPath } = await import("../../../server/modules/studio");
const spend = await import("../../../server/modules/visual/spend");
const B = await import("../../../server/modules/economy/budget");
const { jobCost, presetDelivery } = await import("../../../server/modules/design/adJob");
const scriptLog: { step: string; usage: Record<string, number> }[] = [];
if (dry) {
  // 7D.5-D: --scripted-pro walks the professional track with the simulation's real-sized usage (ACCEPT_HEAVY times).
  if (process.argv.includes("--scripted-pro")) (await import("../phase7d5d/scripted")).installScriptedPro(llm(), Number(process.env.ACCEPT_HEAVY ?? 1), scriptLog);
  else if (process.argv.includes("--scripted")) (await import("./scripted")).installScripted(llm());
  else (await import("./fake")).installFake(llm());
}
const price = { input: PRICE.input, output: PRICE.output, cacheRead: PRICE.cacheRead, cacheWrite: PRICE.cacheWrite };

const summary: Record<string, unknown>[] = [];
// 7D.5-D: ACCEPT_ONLY=<id> runs one business of the three (the owner approved 02 alone); the others are not touched.
const only = process.env.ACCEPT_ONLY;
if (only && !inputs.some((b) => b.id === only)) stop(`ACCEPT_ONLY=${only}: no such business folder`);
const track = process.env.STUDIO_TRACK ?? null;
for (const b of inputs) {
  if (only && b.id !== only) continue;
  const dir = path.join(out, b.id);
  if (fs.existsSync(path.join(dir, "result.json"))) {
    summary.push(JSON.parse(fs.readFileSync(path.join(dir, "result.json"), "utf8")));
    continue; // done in an earlier run: never again
  }
  fs.mkdirSync(dir, { recursive: true });
  const ws = `x7d4ad-${b.id}`;
  db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, b.name, b.about, b.market, Date.now(), JSON.stringify(b.profile));
  if (!listAgents(ws).length) installTeam(ws);
  const des = listAgents(ws).find((a) => a.catalog_key === "designer");
  if (!des) throw new Error(`no designer in ${ws}`);
  // The product's own picture allowance: inside it the designer needs no one's yes.
  // The order fixes the delivery (default: an Instagram feed post, 4:5), so a piece in another format is refused.
  presetDelivery(ws, { platform: (b.order.platform ?? "instagram_feed") as never, format: (b.order.format ?? "portrait") as never });
  if (!dry && IMAGE_USD > 0) spend.setAllowance(ws, IMAGE_USD, "acceptance run (owner-approved cap)");
  // 7D.5-D: one hard cap for everything (LLM_USD): AI pictures count inside it, and each call's input is priced at
  // its dearest (the cache-write rate, about 2 characters a token as measured), so the cap holds on a cache miss too.
  const g = installSpendGuard(llm(), { capUsd: LLM_USD, ledgerFile: path.join(dir, "ledger.jsonl"), price, maxOutputTokens: 32000, label: b.id, charsPerToken: 2, inputAtCacheWrite: true, otherSpent: () => spend.spentThisMonth(ws) });
  // 7D.5: the product's own budget knows the cap too, so each step's allowance is sized to its task and to what
  // is left, with money kept for the critique and the final answer (no fixed 12,000-token reservation).
  // 7D.5 fix: one cap in both counters. The runner's guard (LLM_USD, real cost) and the product's own cap were
  // $1.00 and $1.10, so the product planned with $0.10 the guard would never give. Now the product's cap is the
  // guard's, and pictures (their own allowance, IMAGE_USD) count inside it too: stricter, never looser.
  B.setCap("business_month", ws, LLM_USD, "acceptance run (owner-approved cap)");
  const events: unknown[] = [];
  const t0 = Date.now();
  let reply = "";
  let appended: unknown[] = [];
  let error = "";
  log(`${b.id}: the owner's words and photo to ${des.name}`);
  try {
    const res = (await runAgentTurn({
      agent: getAgent(ws, des.id)!,
      channel: "web",
      history: [],
      userText: b.brief,
      images: [{ mime: b.photo.mime, base64: fs.readFileSync(b.photo.file).toString("base64") }],
      byOwner: true,
      onEvent: (e: { type: string }) => {
        if (e.type !== "text") events.push({ t: Date.now() - t0, ...e });
      },
    } as never)) as { text: string; appended: unknown[] };
    reply = res.text;
    appended = res.appended;
  } catch (e) {
    // 7D.5: the messages of a turn that stopped are kept (the transcript and its cost are not lost with it).
    appended = (e as { appended?: unknown[] })?.appended ?? [];
    error = (e instanceof BudgetStop ? "budget: " : "") + String((e as Error)?.message ?? e).slice(0, 500);
    log(`${b.id}: turn stopped: ${error}`);
  }
  const turnMs = Date.now() - t0;

  // Keep everything: every picture of the business (the owner's photo, every round) and every visual asset.
  const pics = db().prepare("SELECT * FROM media WHERE workspace_id = ? ORDER BY created_at, rowid").all(ws) as { id: string; title: string; meta: string }[];
  const pictures = pics.map((p, i) => {
    const m = getMedia(ws, p.id);
    const file = `${String(i + 1).padStart(2, "0")}-${p.id}${m ? path.extname(m.file) : ".png"}`;
    if (m && fs.existsSync(mediaPath(m))) fs.copyFileSync(mediaPath(m), path.join(dir, file));
    return { order: i + 1, mediaId: p.id, title: p.title, meta: JSON.parse(p.meta || "{}"), file };
  });
  const assetDir = path.join(ENV.dataDir, "visual", ws);
  if (fs.existsSync(assetDir)) fs.cpSync(assetDir, path.join(dir, "assets"), { recursive: true });
  const rows = (t: string) => db().prepare(`SELECT * FROM ${t} WHERE workspace_id = ? ORDER BY created_at`).all(ws);
  const jobs = rows("ad_jobs") as { id: string; selected: string; selection: string; delivery: string; status: string }[];
  // What was delivered: the piece the job selected (never "the last round"), and its own file.
  const delivered = jobs
    .filter((j) => j.selected)
    .map((j) => {
      const prod = db().prepare("SELECT media FROM productions WHERE workspace_id = ? AND id = ?").get(ws, j.selected) as { media: string } | undefined;
      const mediaId = prod ? ((JSON.parse(prod.media) as string[])[0] ?? "") : "";
      const pic = pictures.find((p) => p.mediaId === mediaId);
      if (pic) fs.copyFileSync(path.join(dir, pic.file), path.join(dir, `DELIVERED-${j.id}${path.extname(pic.file)}`));
      return { job: j.id, status: j.status, piece: j.selected, mediaId, file: pic?.file ?? null, selection: JSON.parse(j.selection || "null"), delivery: JSON.parse(j.delivery || "{}") };
    });
  const images = spend.requests(ws);
  fs.writeFileSync(path.join(dir, "turn.json"), JSON.stringify({ request: b.brief, reply, error, events, appended }, null, 2));
  fs.writeFileSync(
    path.join(dir, "records.json"),
    JSON.stringify({ jobs, decisions: rows("ad_decisions"), directions: rows("design_directions"), critiques: rows("design_critiques"), productions: rows("productions"), learnings: rows("design_learnings"), visualLanguage: rows("brand_visual_language"), imageRequests: images, budget: db().prepare("SELECT kind, what, model, est_usd, cost_usd, state, at FROM budget_ledger WHERE workspace_id = ? ORDER BY at").all(ws) }, null, 2)
  );
  const imageUsd = images.filter((r) => r.status === "settled").reduce((s, r) => s + (r.costUsd ?? 0), 0);
  const llmUsd = g.spent();
  const result = {
    id: b.id,
    market: b.market,
    business: b.name,
    designer: des.name,
    llmUsd: Math.round(llmUsd * 10000) / 10000,
    imageUsd: Math.round(imageUsd * 10000) / 10000,
    totalUsd: Math.round((llmUsd + imageUsd) * 10000) / 10000,
    caps: { llmUsd: LLM_USD, imageUsd: IMAGE_USD, oneCapForAll: true },
    track,
    delivered,
    byPhase: jobs.map((j) => ({ job: j.id, ...jobCost(ws, j.id) })),
    imageRequestsWaiting: images.filter((r) => r.status === "awaiting_approval").map((r) => ({ id: r.id, usd: r.estimateUsd, for: r.summary })),
    turnSeconds: Math.round(turnMs / 1000),
    pictures,
    toolsCalled: events.filter((e) => (e as { type: string }).type === "tool").map((e) => (e as { name: string }).name),
    error,
  };
  fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify(result, null, 2));
  summary.push(result);
  // A fault of the system (not of the money cap, not a design choice) stops the run before the next business
  // spends on the same fault.
  const made = (db().prepare("SELECT count(*) AS n FROM productions WHERE workspace_id = ?").get(ws) as { n: number }).n;
  if ((error && !error.startsWith("budget:")) || !made) {
    write("STOPPED.json", { after: b.id, reason: error || "no piece was produced", at: new Date().toISOString() });
    log(`stopped after ${b.id}: ${error || "no piece was produced"}`);
    break;
  }
  log(`${b.id}: ${pictures.length} pictures, $${result.totalUsd} (model $${result.llmUsd}, pictures $${result.imageUsd}), ${result.turnSeconds}s${error ? `, ${error}` : ""}`);
}
if (scriptLog.length) write("scripted-usage.json", scriptLog);
write("summary.json", { dry, totalUsd: Math.round(summary.reduce((s, r) => s + ((r.totalUsd as number) ?? 0), 0) * 10000) / 10000, results: summary });
log("done");
