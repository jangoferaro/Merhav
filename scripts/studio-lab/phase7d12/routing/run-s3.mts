/**
 * 7D.12, routing stage S3: the whole reduced production path (server/modules/design/pipeline.ts, runPipeline, as it
 * is) per business and per candidate MAKER. The maker answers the making calls (plan = photo reading and brief,
 * concepts, produce = method and layer document, fix); the critic stays Opus for everyone (blind description and
 * judgement / comparison), so the finished ads are judged by the same eye. Same inputs for every maker; the product's
 * own prompts, schemas, tools, engine and measured checks; router12 only changes who answers.
 *
 * Out: results.json (per run: status, verdict, steps, the router's ledger), ledger.json, blind-sheet.md + pieces/
 * (finished ads behind letters per business) and blind-key.json (kept apart), openai-requests.json (translated bodies).
 *
 *   npx tsx scripts/studio-lab/phase7d12/routing/run-s3.mts <inputs dir with NN/business.json, brief.txt, photo.jpg> <out dir>
 *       [--dry] [--simulate-spend] [--heavy=1] [--cap=USD] [--makers=opus,sonnet,luna] [--critic=opus] [--concepts=maker|<id>] [--fixes=1]
 * Without --dry it spends money: only with the owner's approval of the cap. --dry never touches the network.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const args = process.argv.slice(2);
const [inArg, outArg] = args.filter((a) => !a.startsWith("--"));
const IN = path.resolve(inArg);
const OUT = path.resolve(outArg ?? "s3-out");
const DRY = args.includes("--dry");
const flag = (k: string, d: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const MAKERS = flag("makers", "opus,sonnet,luna").split(",");
const CRITIC = flag("critic", "opus");
const CONCEPTS = flag("concepts", "maker");
const HEAVY = Number(flag("heavy", "1"));
const FIXES = Number(flag("fixes", "1"));
fs.mkdirSync(path.join(OUT, "pieces"), { recursive: true });
if (DRY) {
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
  // No network at all in a dry run: any fetch is a bug.
  globalThis.fetch = (async (u: unknown) => {
    throw new Error(`dry run: network call refused (${String(u).slice(0, 80)})`);
  }) as typeof fetch;
}
const { ENV } = await import("../../../../server/env");
Object.assign(ENV, { dataDir: path.join(OUT, "data"), market: null });
fs.mkdirSync(ENV.dataDir, { recursive: true });
const { openDb, setDb, db } = await import("../../../../server/db");
setDb(openDb(path.join(OUT, "s3.db")));
const { llm, PRICE } = await import("../../../../server/llm");
const { installTeam } = await import("../../../../server/modules/team");
const { listAgents } = await import("../../../../server/modules/agents");
const B = await import("../../../../server/modules/economy/budget");
const { presetDelivery } = await import("../../../../server/modules/design/adJob");
const { runPipeline } = await import("../../../../server/modules/design/pipeline");
const { saveUpload, getMedia, mediaPath } = await import("../../../../server/modules/studio");
const { installRouter12 } = await import("./router12");
const { s3Plan } = await import("./plan");
if (DRY) (await import("../../phase7d8/scripted8")).installScripted8(llm(), HEAVY, PRICE, { outcome: "take_fix" });

const businesses = fs.readdirSync(IN).filter((d) => fs.existsSync(path.join(IN, d, "business.json"))).sort();
const plan = s3Plan(MAKERS, businesses.length, FIXES);
const CAP = Number(flag("cap", String(plan.capUsd)));
const ledger: import("./router12").LedgerLine[] = [];
const requests: { kind: string; candidate: string; body: unknown }[] = [];
const cfg: import("./router12").RouterCfg = { assign: {}, fallback: CRITIC, capUsd: CAP, dry: DRY, simulateSpend: args.includes("--simulate-spend"), ledger, requests };
installRouter12(llm(), cfg);

type Run = Record<string, unknown> & { business: string; maker: string; status?: string; capStop?: string };
const runs: Run[] = [];
let stopped = "";
outer: for (const biz of businesses) {
  const b = JSON.parse(fs.readFileSync(path.join(IN, biz, "business.json"), "utf8")) as { market: string; name: string; about?: string; delivery?: { platform?: string; format?: string } } & Record<string, unknown>;
  const request = fs.readFileSync(path.join(IN, biz, "brief.txt"), "utf8").trim();
  const photoFile = path.join(IN, biz, "photo.jpg");
  for (const maker of MAKERS) {
    cfg.assign = { plan: maker, concepts: CONCEPTS === "maker" ? maker : CONCEPTS, produce: maker, fix: maker, blind: CRITIC, judge: CRITIC };
    cfg.fallback = CRITIC;
    cfg.tag = `${biz}/${maker}`;
    const ws = `s3_${biz}_${maker}`;
    const { market, name, about, delivery, ...profile } = b;
    db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, name, about ?? "", market, Date.now(), JSON.stringify(profile));
    if (!listAgents(ws).length) installTeam(ws);
    presetDelivery(ws, { platform: (delivery?.platform ?? "instagram_feed") as never, format: (delivery?.format ?? "portrait") as never });
    // The product's own budget must not decide the comparison: the same generous job money for every maker
    // (the experiment's hard cap is the router's). It prices every call as Opus, so it never under-reserves.
    B.setCap("business_month", ws, 20, "routing experiment S3");
    const media = saveUpload(ws, "owner photo", fs.readFileSync(photoFile).toString("base64")) as { id: string };
    const before = ledger.length;
    const res = await runPipeline(ws, { request, mediaId: media.id, fixes: FIXES });
    const mine = ledger.slice(before);
    const capStep = res.steps.find((s) => /cap \$/.test(s.out));
    const verdicts = res.steps.filter((s) => /verdict/i.test(s.out)).map((s) => /(ready_for_owner|fix_first|not_ready|rework)/.exec(s.out)?.[1] ?? "?");
    let piece = "";
    if (res.mediaId) {
      const m = getMedia(ws, res.mediaId);
      if (m) {
        piece = path.join(OUT, "pieces", `${biz}-${crypto.randomBytes(4).toString("hex")}.png`);
        fs.copyFileSync(mediaPath(m), piece);
      }
    }
    runs.push({
      business: biz,
      market,
      maker,
      status: res.status,
      stoppedBy: res.stoppedBy,
      capStop: capStep?.out.slice(0, 300),
      renderedFirstTry: !res.steps.some((s) => s.step === "compose_layers" && /refused|Not run|not valid/i.test(s.out)),
      verdicts,
      fixes: res.steps.filter((s) => s.step === "revise_layers").length,
      calls: mine.map((l) => `${l.kind}:${l.candidate}`),
      usd: Math.round(mine.reduce((s, l) => s + l.usd, 0) * 1e4) / 1e4,
      worstUsd: Math.round(mine.reduce((s, l) => s + l.worst, 0) * 1e4) / 1e4,
      piece: piece ? path.basename(piece) : null,
      message: res.message.slice(0, 600),
      steps: res.steps.map((s) => ({ step: s.step, out: s.out.slice(0, 300) })),
    });
    if (capStep) {
      stopped = capStep.out.slice(0, 300);
      break outer;
    }
  }
}

// Blind sheet per business (letters in a random order; the key is a separate file).
const key: Record<string, Record<string, string>> = {};
const sheet = ["# S3 - blind sheet (makers hidden). Per business: which ad would you publish as it is? Score each 1-10.", ""];
for (const biz of businesses) {
  const mine = runs.filter((r) => r.business === biz);
  if (!mine.length) continue;
  const order = [...mine].sort(() => crypto.randomInt(3) - 1);
  key[biz] = Object.fromEntries(order.map((r, i) => [String.fromCharCode(65 + i), r.maker]));
  sheet.push(`## ${biz}`, ...order.map((r, i) => `### ${String.fromCharCode(65 + i)}\n${r.piece ? `![](pieces/${r.piece})` : "(no ad)"}\n\nstatus: ${r.status}`));
}
const per = MAKERS.map((m) => {
  const mine = runs.filter((r) => r.maker === m);
  return { maker: m, runs: mine.length, ready: mine.filter((r) => r.status === "ready").length, withAd: mine.filter((r) => r.piece).length, renderedFirstTry: mine.filter((r) => r.renderedFirstTry).length, usd: Math.round(mine.reduce((s, r) => s + (r.usd as number), 0) * 1e4) / 1e4 };
});
const byCall = Object.entries(
  ledger.reduce<Record<string, number>>((a, l) => {
    const k = `${l.kind} -> ${l.candidate}`;
    a[k] = (a[k] ?? 0) + 1;
    return a;
  }, {})
).map(([k, n]) => `${k} x${n}`);
const summary = { dry: DRY, simulateSpend: !!cfg.simulateSpend, heavy: HEAVY, cap: CAP, plan, stopped, calls: ledger.length, routing: byCall, spent: Math.round(ledger.reduce((s, l) => s + l.usd, 0) * 1e4) / 1e4, per };
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ ...summary, runs }, null, 2));
fs.writeFileSync(path.join(OUT, "ledger.json"), JSON.stringify(ledger, null, 1));
fs.writeFileSync(path.join(OUT, "openai-requests.json"), JSON.stringify(requests, null, 2));
fs.writeFileSync(path.join(OUT, "blind-sheet.md"), sheet.join("\n\n"));
fs.writeFileSync(path.join(OUT, "blind-key.json"), JSON.stringify(key));
console.log(JSON.stringify(summary, null, 1));
process.exit(0);
