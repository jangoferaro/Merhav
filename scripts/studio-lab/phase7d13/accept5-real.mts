/**
 * 7D.13: the real acceptance run of the five frozen businesses. PREPARED ONLY: it runs on the lab, after the owner
 * approves the spend, with keys the owner put in the lab's Railway variables. It never runs by accident:
 *
 *   ACCEPT5_REAL=yes tsx scripts/studio-lab/phase7d13/accept5-real.mts <businessesDir> <outDir> [--only=01,02]
 *
 * <businessesDir> holds one folder per business, as convert-brief.mts writes them (business.json, brief.txt, photo.*),
 * and an optional decisions.json: {"<folder>": "approve" | "decline"} for a spend request the owner answered ahead
 * of time in writing. A folder not listed there gets no answer, so its spend request waits (and the run says so).
 *
 * Caps, all enforced by the product's own budget ledger before each call goes out:
 *   per business $1.50 (business_month)   the whole run $7.50 (system_month and system_day)
 * Nothing here touches the model, the brief, the photo or the pipeline: it is the same runPipeline the dry run used.
 * Every dollar in the results is labelled by how it is known (costBasis.ts): measured or estimated.
 */
import fs from "node:fs";
import path from "node:path";

const PER_BUSINESS_USD = 1.5;
const RUN_USD = 7.5;

if (process.env.ACCEPT5_REAL !== "yes") {
  console.error("refused: this run spends money. Set ACCEPT5_REAL=yes only on the lab, after the owner approved it.");
  process.exit(2);
}
if (!process.env.ANTHROPIC_API_KEY || !process.env.OPENAI_API_KEY) {
  console.error("refused: the model and picture keys are not in this machine's environment (never pass them on the command line).");
  process.exit(2);
}

const args = process.argv.slice(2);
const [inArg, outArg] = args.filter((a) => !a.startsWith("--"));
const only = (args.find((a) => a.startsWith("--only="))?.slice(7) ?? "").split(",").filter(Boolean);
const inRoot = path.resolve(inArg);
const out = path.resolve(outArg);
fs.mkdirSync(out, { recursive: true });

const { ENV } = await import("../../../server/env");
Object.assign(ENV, { dataDir: path.join(out, "data"), market: null });
fs.mkdirSync(ENV.dataDir, { recursive: true });
const { openDb, setDb, db } = await import("../../../server/db");
setDb(openDb(path.join(out, "run.db")));
const { installTeam } = await import("../../../server/modules/team");
const { listAgents } = await import("../../../server/modules/agents");
const B = await import("../../../server/modules/economy/budget");
const { presetDelivery } = await import("../../../server/modules/design/adJob");
const { runPipeline } = await import("../../../server/modules/design/pipeline");
const { classify, ledgerRows } = await import("./costBasis");

B.setCap("system_month", "*", RUN_USD, "accept5 run");
B.setCap("system_day", "*", RUN_USD, "accept5 run");

const decisionsFile = path.join(inRoot, "decisions.json");
const decisions = fs.existsSync(decisionsFile) ? (JSON.parse(fs.readFileSync(decisionsFile, "utf8")) as Record<string, string>) : {};
const folders = fs
  .readdirSync(inRoot)
  .filter((f) => fs.existsSync(path.join(inRoot, f, "business.json")))
  .filter((f) => !only.length || only.some((o) => f.startsWith(o)))
  .sort();

const results: unknown[] = [];
for (const f of folders) {
  const dir = path.join(inRoot, f);
  const bout = path.join(out, f);
  fs.mkdirSync(bout, { recursive: true });
  const b = JSON.parse(fs.readFileSync(path.join(dir, "business.json"), "utf8")) as { market: string; name: string; about?: string; delivery?: { platform?: string; format?: string } } & Record<string, unknown>;
  const { market, name, about, delivery, ...profile } = b;
  const request = fs.readFileSync(path.join(dir, "brief.txt"), "utf8").trim();
  const photoFile = ["photo.jpg", "photo.jpeg", "photo.png", "photo.webp"].map((p) => path.join(dir, p)).find((p) => fs.existsSync(p));
  const ws = `ws_${f.replace(/[^a-z0-9]/gi, "").slice(0, 20)}`;
  db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, name, about ?? "", market, Date.now(), JSON.stringify(profile));
  if (!listAgents(ws).length) installTeam(ws);
  presetDelivery(ws, { platform: (delivery?.platform ?? "instagram_feed") as never, format: (delivery?.format ?? "portrait") as never });
  B.setCap("business_month", ws, PER_BUSINESS_USD, "accept5 run");
  let mediaId: string | null = null;
  if (photoFile) {
    const { saveUpload } = await import("../../../server/modules/studio");
    mediaId = (saveUpload(ws, "owner photo", fs.readFileSync(photoFile).toString("base64")) as { id: string }).id;
  }
  const answer = decisions[f];
  const asked: { summary: string; estimateUsd: number; answer: boolean }[] = [];
  // No written answer: no askOwner, so a spend request waits exactly as it does in the product.
  const askOwner =
    answer === "approve" || answer === "decline"
      ? async (r: { requestId: string; summary: string; estimateUsd: number }) => (asked.push({ summary: r.summary, estimateUsd: r.estimateUsd, answer: answer === "approve" }), answer === "approve")
      : undefined;
  const t0 = Date.now();
  let res: Awaited<ReturnType<typeof runPipeline>> | null = null;
  let error = "";
  try {
    res = await runPipeline(ws, { request, mediaId, askOwner, log: (s) => console.log(`[${f}] ${s.step}: ${s.out.slice(0, 120).replace(/\n/g, " ")}`) });
  } catch (e) {
    error = String((e as Error).message ?? e).slice(0, 600);
  }
  const cost = classify(ledgerRows(db(), ws), false);
  const summary = {
    business: f,
    photo: !!photoFile,
    ms: Date.now() - t0,
    status: res?.status,
    stoppedBy: res?.stoppedBy,
    ready: res?.status === "ready",
    ownerAsked: asked,
    error,
    cost: { label: cost.label, totalUsd: cost.totalUsd, measuredUsd: cost.measuredUsd, estimatedUsd: cost.estimatedUsd, byBasis: cost.byBasis },
    ledger: cost.lines.map((l) => ({ what: l.what, model: l.model, usd: l.usd, basis: l.basis })),
    message: res?.message,
    steps: (res?.steps ?? []).map((s) => ({ step: s.step, out: s.out.slice(0, 400) })),
  };
  if (res?.mediaId) {
    const { getMedia, mediaPath } = await import("../../../server/modules/studio");
    const m = getMedia(ws, res.mediaId);
    if (m) fs.copyFileSync(mediaPath(m), path.join(bout, "piece.png"));
  }
  fs.writeFileSync(path.join(bout, "summary.json"), JSON.stringify(summary, null, 2));
  results.push({ business: f, status: summary.status, ready: summary.ready, cost: cost.label });
  console.log(JSON.stringify(results.at(-1)));
}
const all = classify(ledgerRows(db()), false);
fs.writeFileSync(path.join(out, "total.json"), JSON.stringify({ results, cost: { label: all.label, totalUsd: all.totalUsd, measuredUsd: all.measuredUsd, estimatedUsd: all.estimatedUsd, byBasis: all.byBasis }, caps: { perBusinessUsd: PER_BUSINESS_USD, runUsd: RUN_USD } }, null, 2));
console.log(`total: ${all.label}`);
process.exit(0);
