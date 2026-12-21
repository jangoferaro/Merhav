/**
 * 7D.12: one business through the reduced production path (server/modules/design/pipeline.ts), dry.
 * A business may come with the owner's photo or without one (then nothing is invented in its place).
 * The model is scripted (placeholders, sized from measured runs, no design judgement), the picture service is a
 * local fake (a plain gradient, never a network call), and every other step is the product's own code: the
 * render, the measured check, the autofix, the AI spend approval, the job records and the closing message.
 *
 *   tsx scripts/studio-lab/phase7d12/studio-dry.mts <businessDir> <outDir> [--cap=1.00] [--heavy=1]
 *       [--allowance=<usd>]   the owner's monthly AI-picture allowance (without it an AI step waits for the owner)
 *       [--ai-asked]           script the planner reading an AI-picture request in the owner's words
 *       [--ai-fails]           the fake picture service fails (the path must end honestly)
 *       [--free]               script a choice of free methods only
 *       [--weak-reasons]       the paid method is given without its reasons (it must not be made or paid)
 *       [--ask-first]          script the planner reading "ask me before any spend" in the owner's words
 *       [--owner=approve|decline]  a mock owner answers a spend request put to them (none: it waits)
 *       [--approve]            the scripted critic prefers the fix and calls it publishable
 *
 * <businessDir>: business.json (market, name, about?, delivery?, profile fields), brief.txt (the owner's words),
 * and optionally photo.jpg / photo.jpeg / photo.png / photo.webp.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const args = process.argv.slice(2);
const [inArg, outArg] = args.filter((a) => !a.startsWith("--"));
const flag = (k: string, d: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => args.includes(`--${k}`);
const inDir = path.resolve(inArg);
const out = path.resolve(outArg);
const CAP = Number(flag("cap", "1"));
const HEAVY = Number(flag("heavy", "1"));
const ALLOWANCE = flag("allowance", "");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// No key reaches a real service, and no request leaves this machine.
delete process.env.ANTHROPIC_API_KEY;
process.env.OPENAI_API_KEY = "dry-run-fake-picture-service"; // only "connected" for the fake below
const realFetch = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  const url = String(u instanceof Request ? u.url : u);
  if (/^(https?:\/\/)?(localhost|127\.0\.0\.1)|^data:|^file:/.test(url)) return realFetch(u as never, init);
  throw new Error(`dry run: no network (${url.slice(0, 80)})`);
}) as typeof fetch;

const { ENV } = await import("../../../../../server/env");
Object.assign(ENV, { dataDir: path.join(out, "data"), market: null });
fs.mkdirSync(ENV.dataDir, { recursive: true });
const { openDb, setDb, db } = await import("../../../../../server/db");
setDb(openDb(path.join(out, "sim.db")));
const { installTeam } = await import("../../../../../server/modules/team");
const { listAgents } = await import("../../../../../server/modules/agents");
const { llm, PRICE } = await import("../../../../../server/llm");
const B = await import("../../../../../server/modules/economy/budget");
const { presetDelivery } = await import("../../../../../server/modules/design/adJob");
const { runPipeline } = await import("../../../../../server/modules/design/pipeline");
const P = await import("../../../../../server/modules/visual/provider");

// The fake picture service: a plain gradient the size asked for; usage like a real low-quality picture.
let pictures = 0;
P.setProvider({
  name: "fake",
  async generate(r) {
    if (has("ai-fails")) throw new P.ProviderError("failed", "dry run: the fake picture service failed on purpose");
    pictures++;
    const [w, h] = r.size.split("x").map(Number);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w || 1024}" height="${h || 1536}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6d8fa8"/><stop offset="1" stop-color="#2b2f36"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
    return { png: await sharp(Buffer.from(svg)).png().toBuffer(), usage: { input_tokens: 300, output_tokens: 1056, input_tokens_details: { text_tokens: 300, image_tokens: 0 } } };
  },
  async edit() {
    throw new P.ProviderError("failed", "dry run: edits are not faked");
  },
});

const b = JSON.parse(fs.readFileSync(path.join(inDir, "business.json"), "utf8")) as { market: string; name: string; about?: string; delivery?: { platform?: string; format?: string } } & Record<string, unknown>;
const { market, name, about, delivery, ...profile } = b;
const request = fs.readFileSync(path.join(inDir, "brief.txt"), "utf8").trim();
const photoFile = ["photo.jpg", "photo.jpeg", "photo.png", "photo.webp"].map((f) => path.join(inDir, f)).find((f) => fs.existsSync(f));

const { installScripted8, SIZE } = await import("../phase7d8/scripted8");
const aiAsked = has("ai-asked");
const free = has("free");
// The scripted planner: an AI request is "read" by quoting the owner's first words (only to walk the path; the real
// model reads the brief itself). The scripted designer: a free choice, or an AI picture behind type, with or
// without the owner's photo. Placeholders only: no creative content is written here.
const quote = request.replace(/\s+/g, " ").slice(0, 24);
// --approve: the scripted critic prefers the fix and calls it publishable (to prove "ready" is reachable, and that
// code still refuses it when a requirement is unmet).
const calls = installScripted8(llm(), HEAVY, PRICE, {
  ...(has("approve") ? { outcome: "take_fix", publishable: true } : {}),
  plan: (a) => ({ ...a, ai_picture: { required: aiAsked, owner_words: aiAsked ? quote : "" }, ask_before_spend: { required: has("ask-first"), owner_words: has("ask-first") ? quote : "" } }),
  produce: (a) => {
    const text = { id: "w", kind: "text", lang: market === "it" ? "it" : "he", text: market === "it" ? "prova" : "ניסוי", family: market === "it" ? "Inter" : "Heebo", size: 150, x: 200, y: 80, w: 680, h: 200, fill: "#f3d9a4" };
    if (free) {
      if (photoFile) return a;
      return { ...a, methods: ["creative_typography"], prep: [], doc_json: JSON.stringify({ background: "#1c120c", layers: [text] }) };
    }
    return {
      ...a,
      methods: ["ai_environment", "creative_typography"],
      method_reason: "dry run: an AI picture behind type, to walk that path",
      paid_reason: has("weak-reasons") ? "short" : "dry run placeholder for the paid reason (no judgement)",
      why_not_free: "dry run placeholder for why not free (no judgement)",
      prep: [{ id: "p1", tool: "ai_image", from: photoFile ? "$photo" : "", args_json: JSON.stringify({ purpose: "dry run placeholder", spec: { kind: "background", subject: "placeholder", environment: "studio", format: "portrait", quality: "low", textFree: [{ zone: "top", share: 30 }] } }) }],
      doc_json: JSON.stringify({ background: "#1c120c", layers: [{ id: "pic", kind: "image", assetId: "$p1", x: 0, y: 0, w: 1080, h: 1350, fit: "cover" }, text] }),
    };
  },
});

const ws = `ws_${path.basename(inDir).replace(/[^a-z0-9]/gi, "").slice(0, 20) || "biz"}`;
db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, name, about ?? "", market, Date.now(), JSON.stringify(profile));
if (!listAgents(ws).length) installTeam(ws);
presetDelivery(ws, { platform: (delivery?.platform ?? "instagram_feed") as never, format: (delivery?.format ?? "portrait") as never });
B.setCap("business_month", ws, CAP, "dry run");
if (ALLOWANCE) (await import("../../../../../server/modules/visual/spend")).setAllowance(ws, Number(ALLOWANCE), "dry run");
let mediaId: string | null = null;
if (photoFile) {
  const { saveUpload } = await import("../../../../../server/modules/studio");
  mediaId = (saveUpload(ws, "owner photo", fs.readFileSync(photoFile).toString("base64")) as { id: string }).id;
}

const owner = flag("owner", "");
const asked: { requestId: string; summary: string; estimateUsd: number; answer: boolean }[] = [];
const askOwner = owner ? async (r: { requestId: string; summary: string; estimateUsd: number }) => (asked.push({ ...r, answer: owner === "approve" }), owner === "approve") : undefined;
const t0 = Date.now();
let res: Awaited<ReturnType<typeof runPipeline>> | null = null;
let error = "";
try {
  res = await runPipeline(ws, { request, mediaId, askOwner, log: (s) => console.log(`${s.step}: ${s.out.slice(0, 140).replace(/\n/g, " ")}`) });
} catch (e) {
  error = (e as Error).stack ?? String(e);
}
const steps = res?.steps ?? [];
const summary = {
  business: path.basename(inDir),
  photo: !!photoFile,
  aiAsked,
  allowanceUsd: ALLOWANCE ? Number(ALLOWANCE) : null,
  capUsd: CAP,
  heavy: HEAVY,
  ms: Date.now() - t0,
  error,
  status: res?.status,
  stoppedBy: res?.stoppedBy,
  ready: res?.status === "ready",
  fakePictures: pictures,
  ownerAsked: asked,
  aiPath: steps.filter((s) => /ai_|plan_ai|make_ai|requirement_unmet|owner_/.test(s.step)).map((s) => `${s.step}: ${s.out.slice(0, 200)}`),
  costUsd: res?.costUsd,
  modelCalls: calls.length,
  calls: calls.map((c) => ({ kind: c.kind, in: c.usage.input_tokens, out: c.usage.output_tokens, usd: Math.round(c.usd * 1e4) / 1e4, basis: SIZE[c.kind]?.basis })),
  ledger: res?.calls,
  message: res?.message,
  steps: steps.map((s) => ({ step: s.step, out: s.out.slice(0, 400) })),
};
fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 2));
if (res?.mediaId) {
  const { getMedia, mediaPath } = await import("../../../../../server/modules/studio");
  const m = getMedia(ws, res.mediaId);
  if (m) {
    fs.copyFileSync(mediaPath(m), path.join(out, "piece.png"));
    const meta = await sharp(mediaPath(m)).metadata();
    Object.assign(summary, { file: `${meta.width}x${meta.height}` });
    fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 2));
  }
}
console.log(JSON.stringify({ business: summary.business, photo: summary.photo, aiAsked, status: summary.status, ready: summary.ready, file: (summary as { file?: string }).file, cost: summary.costUsd, pictures, ownerAsked: asked.length, aiPath: summary.aiPath.map((x) => x.slice(0, 90)), error: error.slice(0, 300) }));
process.exit(0);
