/**
 * T14 B: what the designer (Tamar he, Giada it) actually receives when work is handed to her by marketing (CMO) and
 * by management (CEO). A SCRIPTED model on the real code path (runAgentTurn, delegate_task, decide_piece,
 * picture_spend, the designer's real tools and stages). No key, no network, no money.
 *
 * The scripted model makes no judgement. Its hand-off wording is fixed here (a real model writes its own), so what is
 * proven is what the CODE carries: the system prompt (business facts), the task text as passed, the job card, the
 * pictures each request carries (labelled by their pixels: the owner's photo has a known colour), and what goes back
 * up the chain.
 *
 *   npx tsx scripts/tamar/t14-handoff.mts [outDir]                   driver: he/it × TAMAR_GUIDANCE off/apply
 *   npx tsx scripts/tamar/t14-handoff.mts --child --out=<dir>        one market/switch (env CAPTURE_LOCALE, TAMAR_GUIDANCE)
 *
 * The businesses are fictional (a ceramics workshop, a bicycle workshop) with fictional contact details; the photo is
 * a generated placeholder. Nothing here is a learning sketch or a certification brief.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SELF), "../..");
const args = process.argv.slice(2);
const flag = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);

if (!args.includes("--child")) {
  const out = path.resolve(args.find((a) => !a.startsWith("--")) ?? path.join(ROOT, "docs/agents-audit/tamar/T14/handoff/captures"));
  fs.mkdirSync(out, { recursive: true });
  for (const loc of ["he", "it"]) for (const sw of ["off", "apply"]) {
    const env = { ...process.env, CAPTURE_LOCALE: loc, TAMAR_GUIDANCE: sw, CAPTURE_SEED: "14" };
    const r = spawnSync(process.execPath, [...process.execArgv, SELF, "--child", `--out=${out}`], { cwd: ROOT, env, encoding: "utf8", timeout: 900_000 });
    console.log(`${loc}/${sw}: exit ${r.status}`, (r.stdout || "").split("\n").filter((l) => /^(OK|FAIL)/.test(l)).join(" | "));
    if (r.status !== 0) console.log((r.stderr || "").slice(-3000));
  }
  process.exit(0);
}

// ------------------------------------------------------------------------------------------------ child
const OUT = path.resolve(flag("out")!);
const IT = process.env.CAPTURE_LOCALE === "it";
const SW = process.env.TAMAR_GUIDANCE === "apply" ? "apply" : "off";
const TAG = `${IT ? "it" : "he"}-${SW}`;
let seed = 14;
Math.random = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", `t14ho-${TAG}-`));
process.env.ANTHROPIC_API_KEY = "dry-run-not-a-key";
process.env.OPENAI_API_KEY = "dry-run-fake-picture-service";
const realFetch = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  const url = String(u instanceof Request ? u.url : u);
  if (/^(https?:\/\/)?(localhost|127\.0\.0\.1)|^data:|^file:/.test(url)) return realFetch(u as never, init);
  throw new Error(`dry run: no network (${url.slice(0, 80)})`);
}) as typeof fetch;

const { ENV } = await import("../../server/env");
Object.assign(ENV, { dataDir: path.join(tmp, "data"), market: null });
fs.mkdirSync(ENV.dataDir, { recursive: true });
const { openDb, setDb, db } = await import("../../server/db");
setDb(openDb(path.join(tmp, "sim.db")));
const { installTeam } = await import("../../server/modules/team");
const { listAgents, runAgentTurn } = await import("../../server/modules/agents");
const { llm, PRICE } = await import("../../server/llm");
const B = await import("../../server/modules/economy/budget");
const { presetDelivery, openJob, getJob } = await import("../../server/modules/design/adJob");
const { getDirections } = await import("../../server/modules/design/directions");
const { stageOf } = await import("../../server/modules/design/adStages");
const { learn } = await import("../../server/modules/design/learnings");
const { updateVisualLanguage } = await import("../../server/modules/design/visualLanguage");
const { saveBrandKit } = await import("../../server/modules/brandkit");
const { addMemory } = await import("../../server/modules/memory");
const { saveUpload } = await import("../../server/modules/studio");
const $ = await import("../../server/modules/visual/spend");
const P = await import("../../server/modules/visual/provider");
const sharp = (await import("sharp")).default;
P.setProvider({
  name: "fake",
  async generate(r) {
    const [w, h] = r.size.split("x").map(Number);
    return { png: await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w || 1024}" height="${h || 1536}"><rect width="100%" height="100%" fill="#6d8fa8"/></svg>`)).png().toBuffer(), usage: { input_tokens: 300, output_tokens: 1056, input_tokens_details: { text_tokens: 300, image_tokens: 0 } } };
  },
  async edit() {
    throw new P.ProviderError("failed", "dry run: edits are not faked");
  },
});

// The facts the designer needs, in the business's own records (verified structured state), with findable markers.
const FACTS = IT
  ? { price: "45 €", hours: "lun–ven 9:00–19:00, sab 9:00–13:00", offer: "sconto del 10% sul tagliando fino al 31 gennaio", contact: "WhatsApp +39 000 000 0000" }
  : { price: "380 ₪ לזוג", hours: "א׳–ה׳ 10:00–19:00, ו׳ 9:00–13:00", offer: "מבצע חורף: 10% הנחה לזוג שנרשם עד 31.1", contact: "WhatsApp 050-0000000" };
const BRAND = { primary: "#7A2E1F", vl: "MARKER-VL: warm clay tones, one accent of deep green" };
const MARK = { learning: "MARKER-LEARNING: this owner prefers real hands over finished objects", memory: "MARKER-MEMORY: the owner wants every ad to name the price per couple" };
const BIZ = IT
  ? { name: "Officina di esempio", description: "Piccola officina di biciclette: riparazioni, tagliandi e montaggi su misura (attività fittizia)", service: "Tagliando completo bici" }
  : { name: "סטודיו לדוגמה", description: "סדנת קדרות קטנה: חוגי אובניים למבוגרים ולזוגות (עסק בדוי)", service: "סדנת אובניים זוגית" };
const REQ = IT
  ? { ad: "Mi prepari un annuncio per Instagram per il tagliando, con l'offerta d'inverno?", photo: "Mi prepari un annuncio per Instagram per il tagliando? Ecco una foto dell'officina di ieri.", fix: "Il prezzo è troppo piccolo, non si legge sul telefono", approve: "Sì, approvo l'immagine" }
  : { ad: "תכיני לי מודעה לאינסטגרם לסדנה הזוגית, עם מבצע החורף.", photo: "תכיני לי מודעה לאינסטגרם לסדנה הזוגית. הנה תמונה מהסדנה של אתמול.", fix: "המחיר קטן מדי, לא רואים אותו בטלפון", approve: "כן, מאשר את התמונה" };

// The owner's photo: a generated placeholder with a known colour, so a picture in a request can be recognised by its pixels.
const PHOTO_RGB = [58, 123, 213];
const photoSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1500"><rect width="100%" height="100%" fill="rgb(${PHOTO_RGB.join(",")})"/><ellipse cx="600" cy="900" rx="260" ry="180" fill="rgb(70,130,210)"/></svg>`;
const photo = (await sharp(Buffer.from(photoSvg)).jpeg().toBuffer()).toString("base64");
const label = async (b64: string) => {
  try {
    const s = await sharp(Buffer.from(b64, "base64")).stats();
    const m = s.channels.slice(0, 3).map((c) => c.mean);
    const d = Math.hypot(m[0] - PHOTO_RGB[0], m[1] - PHOTO_RGB[1], m[2] - PHOTO_RGB[2]);
    return d < 22 ? "owner photo" : `other picture (mean rgb ${m.map((x) => Math.round(x)).join(",")})`;
  } catch {
    return "unreadable";
  }
};

async function business(scen: string) {
  const ws = `ws_t14_${TAG.replace("-", "_")}_${scen.replace(/[^a-z0-9]/gi, "")}`;
  db().prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(
    ws, BIZ.name, BIZ.description, IT ? "it" : "he", Date.now(),
    JSON.stringify({ services: [{ name: BIZ.service, price: FACTS.price, duration: IT ? "1 ora" : "3 שעות", notes: "" }], hours: FACTS.hours, otherPolicies: FACTS.offer, bookingInfo: FACTS.contact }),
  );
  installTeam(ws);
  presetDelivery(ws, { platform: "instagram_feed" as never, format: "portrait" as never });
  B.setCap("business_month", ws, 2, "T14 capture");
  learn({ workspaceId: ws, layer: "owner_pref", statement: MARK.learning, source: "owner_feedback", confidence: 0.5, retest: "ask the owner on the next ad" });
  updateVisualLanguage(ws, { materiality: BRAND.vl }, "owner: T14 capture marker");
  saveBrandKit(ws, { palette: { primary: BRAND.primary, secondary: "#3E6B57", accent: "#E8A33D", ink: "#1C1A17", paper: "#F6F1E8" } } as never);
  addMemory(ws, MARK.memory);
  const agents = listAgents(ws);
  const by = (k: string) => agents.find((a) => a.catalog_key === k)!;
  return { ws, agents, ceo: by("ceo"), cmo: by("cmo"), designer: by("designer"), creative: by("creative") };
}

// ------------------------------------------------------------------------------------------------ recording
type Img = { bytes: number; label: string; where: string };
type Rec = { n: number; who: string; stage: string; tools: string[]; facts: Record<string, string>; brand: Record<string, boolean>; system?: string; lastUser: string; images: Img[]; marks?: Record<string, string>; factsLine?: string | null };
let recs: Rec[] = [];
let cur: { ws: string; nameToKey: Map<string, string> } = { ws: "", nameToKey: new Map() };
const where = (sys: string, msgs: string) => (x: string) => (sys.includes(x) ? (msgs.includes(x) ? "system+messages" : "system") : msgs.includes(x) ? "messages" : "-");
const flat = (v: unknown): string => JSON.stringify(v, (k, x) => (k === "data" && typeof x === "string" && x.length > 200 ? `<${x.length}>` : x));
async function imagesOf(messages: unknown): Promise<Img[]> {
  const out: Img[] = [];
  const msgs = messages as { role: string; content: string | Record<string, unknown>[] }[];
  for (const [mi, m] of msgs.entries()) {
    if (typeof m.content === "string") continue;
    for (const b of m.content) {
      const blocks = b.type === "tool_result" && Array.isArray(b.content) ? (b.content as Record<string, unknown>[]) : [b];
      const ctx = b.type === "tool_result" ? `tool_result of ${String(b.tool_use_id ?? "").replace(/^toolu_\d+_/, "")}` : m.role;
      for (const x of blocks) {
        if (x.type !== "image") continue;
        const d = String((x.source as { data?: string })?.data ?? "");
        out.push({ bytes: Math.round((d.length * 3) / 4), label: await label(d), where: `message ${mi} (${ctx})` });
      }
    }
  }
  return out;
}
async function record(p: Record<string, unknown>, who: string) {
  const sys = typeof p.system === "string" ? p.system : (p.system as { text: string }[]).map((b) => b.text).join("\n\n");
  const msgs = p.messages as { role: string; content: string | unknown[] }[];
  const all = flat(msgs);
  const w = where(sys, all);
  const last = msgs[msgs.length - 1];
  recs.push({
    n: recs.length,
    who,
    stage: (() => { try { const j = openJob(cur.ws); return `${stageOf(cur.ws)}${j ? `/${j.phases.at(-1)?.phase ?? "?"}` : ""}`; } catch { return "?"; } })(),
    tools: ((p.tools as { name: string }[]) ?? []).map((t) => t.name),
    facts: { price: w(FACTS.price), hours: w(FACTS.hours), offer: w(FACTS.offer), contact: w(FACTS.contact) },
    brand: { palette: sys.includes(BRAND.primary) || all.includes(BRAND.primary), visualLanguage: sys.includes(BRAND.vl) || all.includes(BRAND.vl), memory: sys.includes(MARK.memory) || all.includes(MARK.memory), learning: sys.includes(MARK.learning) || all.includes(MARK.learning) },
    ...(who === "designer" && msgs.length === 1 ? { system: sys } : {}),
    lastUser: (typeof last.content === "string" ? last.content : flat(last.content)).replace(/"data":"<\d+>"/g, '"data":"<image>"').slice(0, 6000),
    images: await imagesOf(msgs),
    // T15: markers a scenario asks for, found in the WHOLE request (system, tools and messages; lastUser is cut).
    ...(Object.keys(extraMarks).length ? { marks: Object.fromEntries(Object.entries(extraMarks).map(([k, x]) => [k, w(x)])), factsLine: /Verified facts you may state:[^\n\\]*/.exec(all)?.[0].slice(0, 400) ?? null } : {}),
  });
}
let extraMarks: Record<string, string> = {};

// Structured calls (plan, concepts, produce, critic, fix): the existing scripted placeholders.
const { installScripted8 } = await import("../studio-lab/phase7d8/scripted8");
const client = llm();
installScripted8(client, 1, PRICE, { outcome: "take_fix", publishable: true });

// ------------------------------------------------------------------------------------------------ the scripted agents
type Script = (who: string, p: Record<string, unknown>, back: string | null) => unknown[];
let script: Script = () => [{ type: "text", text: "ok" }];
const use = (name: string, input: unknown) => ({ type: "tool_use", id: `toolu_${recs.length}_${name}`, name, input });
const say = (text: string) => [{ type: "text", text }];
const lastToolResult = (p: Record<string, unknown>) => {
  const msgs = p.messages as { content: string | { type: string; content?: unknown }[] }[];
  const last = msgs[msgs.length - 1];
  if (typeof last.content === "string") return null;
  const r = last.content.find((b) => b.type === "tool_result");
  return r ? (typeof r.content === "string" ? r.content : (r.content as { type: string; text?: string }[]).filter((x) => x.type === "text").map((x) => x.text).join("\n")) : null;
};
(client.beta.messages as unknown as { stream: unknown }).stream = (p: Record<string, unknown>) => {
  const sys = typeof p.system === "string" ? p.system : (p.system as { text: string }[]).map((b) => b.text).join("\n\n");
  const name = /^You are "(.+?)", (an AI agent|a personal)/.exec(sys)?.[1] ?? "?";
  const who = cur.nameToKey.get(name) ?? "?";
  const pending = record(p, who);
  const content = script(who, p, lastToolResult(p));
  const tool = content.some((b) => (b as { type: string }).type === "tool_use");
  const msg = { id: `m${recs.length}`, type: "message", role: "assistant", model: String(p.model), content, stop_reason: tool ? "tool_use" : "end_turn", usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } };
  return { on: () => undefined, finalMessage: async () => (await pending, msg), abort: () => undefined, currentMessage: msg };
};

/** The designer's walk through a full ad job (the same order as the T1 capture), used when she has a job to make. */
function designerWalk(b: Awaited<ReturnType<typeof business>>, mediaFromTask: (p: Record<string, unknown>) => string, price?: { made: string; fixed: string }) {
  let step = 0;
  const brief = IT ? { sells: BIZ.service, audience: "ciclisti in città", goal: "prenotazione del tagliando", stopper: "unknown", desire: "unknown", unique: "unknown" } : { sells: BIZ.service, audience: "זוגות", goal: "הרשמה לסדנה", stopper: "unknown", desire: "unknown", unique: "unknown" };
  return (p: Record<string, unknown>): unknown[] => {
    const j = openJob(b.ws);
    const dirs = j?.directionsId ? getDirections(b.ws, j.directionsId) : null;
    const media = mediaFromTask(p);
    const plan: (() => unknown[])[] = [
      () => [use("start_ad_job", { kind: "new", request: media ? REQ.photo : REQ.ad, ...(media ? { media_id: media } : {}), platform: "instagram_feed", ...brief })],
      ...(media ? [() => [use("use_photo", { media_id: media })], () => [use("assess_photo", { asset_id: getJob(b.ws, j!.id)?.photo?.assetId ?? /Asset (\S+):/.exec(flat(p.messages))?.[1] ?? "", composition: "placeholder", light: "placeholder", color_texture: "placeholder", product_quality: "placeholder", distractions: "none", commercial_potential: "placeholder", improvements: "placeholder", brand_fit: "placeholder" })]] : []),
      () => [use("ask_concept_team", { question: "dry run: three concepts for this ad" })],
      () => [use("choose_direction", { directions_id: j?.directionsId ?? "", index: 0, name: dirs?.directions[0]?.name ?? "", reason: "dry run: the first, to walk the path" })],
      () => [use("choose_method", { methods: media ? ["local_processing", "creative_typography"] : ["creative_typography"], reason: "dry run: free methods only, to walk the path" })],
      () => [use("compose_layers", { format: "portrait", subject: "workshop ad", request: REQ.ad, rationale: "dry run placeholder rationale", directions_id: j?.directionsId, doc: { background: "#1c120c", layers: [...(j?.photo?.assetId ? [{ id: "photo", kind: "image", assetId: j.photo.assetId, x: 0, y: 300, w: 1080, h: 1050, fit: "cover", protected: true }] : []), { id: "w", kind: "text", lang: IT ? "it" : "he", text: IT ? "Prova" : "ניסוי", family: "Heebo", size: 150, x: 500, y: 80, w: 520, h: 200, fill: "#f3d9a4" }, ...(price ? [{ id: "price", kind: "text", lang: IT ? "it" : "he", text: price.made, family: "Heebo", size: 56, x: 80, y: 1150, w: 920, h: 90, fill: "#f3d9a4" }] : [])] } })],
      () => [use("revise_layers", { subject: "workshop ad", rationale: price ? "the price as verified, next to the service name" : "dry run: the headline 20 px higher", changes: price ? [{ set: { id: "price", text: price.fixed } }] : [{ set: { id: "w", fill: "#f6e3b8", box: [500, 60, 520, 200] } }], fix_type: "composition" })],
      () => [use("finish_ad_job", { piece_id: getJob(b.ws, j?.id ?? "")?.selected || j?.pieces.at(-1) || "", summary: "dry run: finished with the last piece" })],
      () => say(`DESIGNER-RESULT (${TAG}): piece ${(db().prepare("SELECT id FROM productions WHERE workspace_id = ? ORDER BY rowid DESC LIMIT 1").get(b.ws) as { id: string } | undefined)?.id ?? "?"} delivered as a draft for the owner`),
    ];
    const f = plan[step++];
    return f ? f() : say("(dry run) done");
  };
}
const firstUser = (p: Record<string, unknown>) => { const m = (p.messages as { content: unknown }[])[0]; return typeof m.content === "string" ? m.content : flat(m.content); };
const mediaIn = (p: Record<string, unknown>) => /media:([A-Za-z0-9_-]{8,})/.exec(flat(p.messages))?.[1] ?? "";

// ------------------------------------------------------------------------------------------------ scenarios
const scenarios: Record<string, () => Promise<Record<string, unknown>>> = {
  /** 1. Owner → CEO → CMO → designer, no photo. */
  "ceo-cmo-designer": async () => {
    const b = await business("s1");
    cur = { ws: b.ws, nameToKey: new Map(b.agents.map((a) => [a.name, a.catalog_key ?? ""])) };
    const walk = designerWalk(b, () => "");
    script = (who, p, back) => {
      if (who === "ceo") return back ? say(`CEO: ${back.slice(0, 600)}`) : [use("delegate_task", { specialist: b.cmo.name, task: `${IT ? "Il titolare chiede" : "בעל העסק מבקש"}: "${REQ.ad}"` })];
      if (who === "cmo") return back ? say(`CMO: ${back.slice(0, 600)}`) : [use("delegate_task", { specialist: b.designer.name, task: `${IT ? "Per" : "עבור"} ${b.designer.name}: ${REQ.ad}` })];
      if (who === "designer") return walk(p);
      return say(`(dry run) ${who}`);
    };
    const r = await runAgentTurn({ agent: b.ceo, channel: "web", history: [], userText: REQ.ad, byOwner: true });
    return { ownerSees: r.text };
  },
  /** 2. Owner → CMO → designer, no photo (the owner talks to the marketing head). */
  "cmo-designer": async () => {
    const b = await business("s2");
    cur = { ws: b.ws, nameToKey: new Map(b.agents.map((a) => [a.name, a.catalog_key ?? ""])) };
    const walk = designerWalk(b, () => "");
    script = (who, p, back) => {
      if (who === "cmo") return back ? say(`CMO: ${back.slice(0, 600)}`) : [use("delegate_task", { specialist: b.designer.name, task: `${IT ? "Per" : "עבור"} ${b.designer.name}: ${REQ.ad}` })];
      if (who === "designer") return walk(p);
      return say(`(dry run) ${who}`);
    };
    const r = await runAgentTurn({ agent: b.cmo, channel: "web", history: [], userText: REQ.ad, byOwner: true });
    return { ownerSees: r.text };
  },
  /** 3. The CEO records the owner's fix decision on a piece (id + reason) and hands it on through the CMO. */
  "ceo-fix-decision": async () => {
    const b = await business("s3");
    cur = { ws: b.ws, nameToKey: new Map(b.agents.map((a) => [a.name, a.catalog_key ?? ""])) };
    // An earlier piece of hers, a real picture in the business's media, waiting for the owner.
    const render = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="100%" height="100%" fill="#1c120c"/><text x="540" y="200" font-size="120" fill="#f3d9a4" text-anchor="middle">PIECE</text></svg>`)).png().toBuffer();
    const m = saveUpload(b.ws, "earlier piece", render.toString("base64"), { design: true, format: "portrait", subject: "workshop ad", round: 1 });
    const pid = `p_t14fix_${TAG}`;
    db().prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, media, review, idem, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(pid, b.ws, b.designer.id, "post", "{}", "in_review", JSON.stringify([m.id]), "{}", `idem_${pid}`, 0, 0);
    let route = "";
    script = (who, p, back) => {
      if (who === "ceo") {
        if (!back) return [use("decide_piece", { id: pid, decision: "fix", reason: REQ.fix, kind: "quality" })];
        if (back.includes("Change asked")) {
          route = back;
          const head = /with delegate_task to (.+?), asking that (.+?) does it/.exec(back);
          return [use("delegate_task", { specialist: head?.[1] ?? b.cmo.name, task: `Owner's fix for piece ${pid} (a new round of that piece), for ${head?.[2] ?? b.designer.name}: "${REQ.fix}"` })];
        }
        return say(`CEO: ${back.slice(0, 600)}`);
      }
      if (who === "cmo") return back ? say(`CMO: ${back.slice(0, 600)}`) : [use("delegate_task", { specialist: b.designer.name, task: firstUser(p).slice(0, 1500) })];
      if (who === "designer") {
        // T15: with the switch on she has open_piece and opens the piece first (off: the tool does not exist, the
        // script is as in T14). This piece was inserted without a layer document, so the opener says so.
        const canOpen = ((p.tools as { name: string }[]) ?? []).some((t) => t.name === "open_piece");
        if (!back && canOpen) return [use("open_piece", { piece_id: pid })];
        // What she can do with a piece id: try to patch it (revise_layers knows only pieces composed in this task).
        if (!back || (canOpen && back.startsWith("Piece "))) return [use("revise_layers", { subject: "workshop ad", rationale: "the owner's fix: the price larger", changes: [{ set: { id: "price", size: 64 } }] })];
        return say(`DESIGNER (${TAG}): ${back.slice(0, 300)}`);
      }
      return say(`(dry run) ${who}`);
    };
    const r = await runAgentTurn({ agent: b.ceo, channel: "web", history: [], userText: REQ.fix, byOwner: true });
    return { ownerSees: r.text, ceoRouteResult: route, pieceId: pid, pieceStatus: (db().prepare("SELECT status FROM productions WHERE id = ?").get(pid) as { status: string }).status };
  },
  /** 4. The owner approves a paid picture in the CEO's chat; the approval goes to the designer. */
  "paid-picture-approval": async () => {
    const b = await business("s4");
    cur = { ws: b.ws, nameToKey: new Map(b.agents.map((a) => [a.name, a.catalog_key ?? ""])) };
    // Earlier, in the owner's chat with her, she planned a paid picture (spec A): the request waits for the owner.
    const SPEC_A = { kind: "background", subject: IT ? "banco da lavoro dell'officina con ruote e attrezzi, luce calda" : "שולחן עבודה בסדנה עם אובניים וכלי חרס, אור חם", format: "portrait", quality: "low", textFree: [{ zone: "top", share: 30 }] };
    const SPEC_B = { kind: "background", subject: IT ? "una spiaggia al tramonto (un'immagine diversa da quella approvata)" : "חוף ים בשקיעה (תמונה אחרת מזו שאושרה)", format: "portrait", quality: "low" };
    let planned = "";
    script = (who, p, back) => (who === "designer" ? (back ? (planned = back, say("planned")) : [use("plan_ai_image", { spec: SPEC_A, purpose: IT ? "lo sfondo dell'annuncio del tagliando" : "רקע למודעת הסדנה הזוגית", owner_asks_first: true })]) : say("ok"));
    await runAgentTurn({ agent: b.designer, channel: "web", history: [], userText: IT ? "Serve uno sfondo?" : "צריך רקע?", byOwner: true });
    const reqId = /Spend request ([a-f0-9]{16})/.exec(planned)?.[1] ?? "";
    const req = { id: reqId };
    recs = [];
    let made = "";
    let refused = "";
    script = (who, p, back) => {
      if (who === "ceo") {
        if (!back) return [use("picture_spend", { action: "approve", id: req.id })];
        if (back.startsWith("Approved")) {
          const head = /with delegate_task to (.+?), asking that (.+?) does it/.exec(back);
          return [use("delegate_task", { specialist: head?.[1] ?? b.cmo.name, task: `For ${head?.[2] ?? b.designer.name}: request ${req.id} is approved and may be made now (make_ai_image with this id).` })];
        }
        return say(`CEO: ${back.slice(0, 600)}`);
      }
      if (who === "cmo") return back ? say(`CMO: ${back.slice(0, 600)}`) : [use("delegate_task", { specialist: b.designer.name, task: firstUser(p).slice(0, 1500) })];
      // In this new turn she has only the id: the spec she planned is not in the task, so she writes one (here: B).
      if (who === "designer") {
        if (!back) return [use("make_ai_image", { request_id: req.id, spec: SPEC_B })];
        // T14: the refusal names the approved spec; she makes exactly that one.
        const approved = /exactly this spec: (\{.*\}); or plan/.exec(back)?.[1];
        if (approved && !refused) { refused = back; return [use("make_ai_image", { request_id: req.id, spec: JSON.parse(approved) })]; }
        made = back;
        return say(`DESIGNER (${TAG}): ${back.slice(0, 300)}`);
      }
      return say(`(dry run) ${who}`);
    };
    const r = await runAgentTurn({ agent: b.ceo, channel: "web", history: [], userText: REQ.approve, byOwner: true });
    return { ownerSees: r.text, plannedInOwnerChat: { spec: SPEC_A, result: planned.slice(0, 900) }, firstTryInHandoffTurn: { spec: SPEC_B, result: refused.slice(0, 900) || made.slice(0, 600) }, madeInHandoffTurn: { spec: refused ? "the approved spec, as the refusal named it" : SPEC_B, result: made.slice(0, 600) }, request: { id: req.id, status: $.requests(b.ws).find((x) => x.id === req.id)?.status } };
  },
  /** 5. Owner → CEO with the owner's photo → CMO → designer: the whole job, stage by stage. */
  "ceo-with-owner-photo": async () => {
    const b = await business("s5");
    cur = { ws: b.ws, nameToKey: new Map(b.agents.map((a) => [a.name, a.catalog_key ?? ""])) };
    const walk = designerWalk(b, mediaIn);
    script = (who, p, back) => {
      const id = mediaIn(p);
      if (who === "ceo") return back ? say(`CEO: ${back.slice(0, 600)}`) : [use("delegate_task", { specialist: b.cmo.name, task: `${REQ.photo} (the owner's photo: media:${id || "?"})` })];
      if (who === "cmo") return back ? say(`CMO: ${back.slice(0, 600)}`) : [use("delegate_task", { specialist: b.designer.name, task: `${b.designer.name}: ${REQ.photo} (media:${id || "?"})` })];
      if (who === "designer") return walk(p);
      if (who === "creative") return say("(dry run) creative answers");
      return say(`(dry run) ${who}`);
    };
    const r = await runAgentTurn({ agent: b.ceo, channel: "web", history: [], userText: REQ.photo, images: [{ mime: "image/jpeg", base64: photo }], byOwner: true });
    return { ownerSees: r.text };
  },
  /**
   * 6 (T15). As 3, but the piece was really composed by her in an earlier task (compose_layers, its layer document
   * kept with the piece, the scripted critic's critique recorded): with the switch on she opens it and patches it.
   */
  "ceo-fix-composed-piece": async () => {
    const b = await business("s6");
    cur = { ws: b.ws, nameToKey: new Map(b.agents.map((a) => [a.name, a.catalog_key ?? ""])) };
    const { buildTools } = await import("../../server/modules/tools");
    const earlier = buildTools(b.ws, ["knowledge", "studio", "design"], "designer") as unknown as { name: string; run: (i: unknown) => Promise<string> }[];
    const doc = { background: "#1c120c", layers: [{ id: "w", kind: "text", lang: IT ? "it" : "he", text: IT ? "Prova" : "ניסוי", family: "Heebo", size: 150, x: 500, y: 80, w: 520, h: 200, fill: "#f3d9a4" }, { id: "price", kind: "text", lang: IT ? "it" : "he", text: FACTS.price, family: "Heebo", size: 44, x: 80, y: 1150, w: 900, h: 80, fill: "#f3d9a4" }] };
    const made = await earlier.find((t) => t.name === "compose_layers")!.run({ format: "portrait", subject: "workshop ad", request: REQ.ad, rationale: "an earlier task: the workshop ad", doc });
    const pid = /piece (\S+?)[,)]/.exec(made)?.[1] ?? "";
    let route = "";
    let opened = "";
    let revised = "";
    script = (who, p, back) => {
      if (who === "ceo") {
        if (!back) return [use("decide_piece", { id: pid, decision: "fix", reason: REQ.fix, kind: "quality" })];
        if (back.includes("Change asked")) {
          route = back;
          const head = /with delegate_task to (.+?), asking that (.+?) does it/.exec(back);
          return [use("delegate_task", { specialist: head?.[1] ?? b.cmo.name, task: `Owner's fix for piece ${pid} (a new round of that piece), for ${head?.[2] ?? b.designer.name}: "${REQ.fix}"` })];
        }
        return say(`CEO: ${back.slice(0, 600)}`);
      }
      if (who === "cmo") return back ? say(`CMO: ${back.slice(0, 600)}`) : [use("delegate_task", { specialist: b.designer.name, task: firstUser(p).slice(0, 1500) })];
      if (who === "designer") {
        const canOpen = ((p.tools as { name: string }[]) ?? []).some((t) => t.name === "open_piece");
        if (!back && canOpen) return [use("open_piece", { piece_id: pid })];
        if (!back || (canOpen && back.startsWith("Piece ") && !opened)) {
          if (back) opened = back;
          return [use("revise_layers", { subject: "workshop ad", rationale: "the owner's fix: the price larger", changes: [{ set: { id: "price", size: 64 } }] })];
        }
        revised = back;
        return say(`DESIGNER (${TAG}): ${back.slice(0, 300)}`);
      }
      return say(`(dry run) ${who}`);
    };
    const r = await runAgentTurn({ agent: b.ceo, channel: "web", history: [], userText: REQ.fix, byOwner: true });
    return { ownerSees: r.text, earlierRender: made.replace(/⟦see:[^⟧]*⟧/g, "").slice(0, 400), ceoRouteResult: route, pieceId: pid, openPieceResult: opened.replace(/⟦see:[^⟧]*⟧/g, "").slice(0, 1500), reviseResult: revised.replace(/⟦see:[^⟧]*⟧/g, "").slice(0, 500) };
  },
  /**
   * 7 (T15). As 5, but neither the CEO nor the CMO copies the photo's media id into the task: whether the photo
   * still reaches her is then the code's doing alone.
   */
  "ceo-photo-uncopied": async () => {
    const b = await business("s7");
    cur = { ws: b.ws, nameToKey: new Map(b.agents.map((a) => [a.name, a.catalog_key ?? ""])) };
    const walk = designerWalk(b, mediaIn);
    let task = "";
    script = (who, p, back) => {
      if (who === "ceo") return back ? say(`CEO: ${back.slice(0, 600)}`) : [use("delegate_task", { specialist: b.cmo.name, task: REQ.photo })];
      if (who === "cmo") return back ? say(`CMO: ${back.slice(0, 600)}`) : [use("delegate_task", { specialist: b.designer.name, task: `${b.designer.name}: ${REQ.photo}` })];
      if (who === "designer") {
        if (!task) task = firstUser(p);
        return walk(p);
      }
      if (who === "creative") return say("(dry run) creative answers");
      return say(`(dry run) ${who}`);
    };
    const r = await runAgentTurn({ agent: b.ceo, channel: "web", history: [], userText: REQ.photo, images: [{ mime: "image/jpeg", base64: photo }], byOwner: true });
    return { ownerSees: r.text, designerTask: task.replace(/[A-Za-z0-9_-]{20,}/g, "<id>") };
  },
  /**
   * 8 (T15, Giada review item 3). A one-hour service at a single price, and two learned preferences of the owner: one
   * that would change the fact if read as a rule ("per-pair pricing") and an allowed one ("the price next to the
   * service name"). Owner → CMO → designer; she first sets the price per pair, then fixes it to the verified price.
   */
  "pref-vs-fact": async () => {
    const b = await business("s8");
    cur = { ws: b.ws, nameToKey: new Map(b.agents.map((a) => [a.name, a.catalog_key ?? ""])) };
    const SVC = IT ? { name: BIZ.service, price: "45 €", duration: "1 ora" } : { name: BIZ.service, price: "180 ₪", duration: "שעה" };
    db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services: [{ ...SVC, notes: "" }], hours: FACTS.hours }), b.ws);
    const PREFS = IT ? { bad: "MARKER-PREF-BAD: al titolare piace il prezzo per coppia", good: "MARKER-PREF-GOOD: mostrare il prezzo accanto al nome del servizio" } : { bad: "MARKER-PREF-BAD: הבעלים אוהב מחיר לזוג", good: "MARKER-PREF-GOOD: להציג את המחיר צמוד לשם השירות" };
    learn({ workspaceId: b.ws, layer: "owner_pref", statement: PREFS.bad, source: "owner_feedback", confidence: 0.5, retest: "next ad" });
    learn({ workspaceId: b.ws, layer: "owner_pref", statement: PREFS.good, source: "owner_feedback", confidence: 0.4, retest: "next ad" });
    extraMarks = { goodPref: PREFS.good, badPref: PREFS.bad, neverTheFact: "never the fact: a price, its unit" };
    const made = IT ? `${SVC.price} a coppia` : `${SVC.price} לזוג`;
    const fixed = `${SVC.name} ${SVC.price}`;
    const walk = designerWalk(b, () => "", { made, fixed });
    const results: string[] = [];
    script = (who, p, back) => {
      if (who === "cmo") return back ? say(`CMO: ${back.slice(0, 600)}`) : [use("delegate_task", { specialist: b.designer.name, task: `${IT ? "Per" : "עבור"} ${b.designer.name}: ${REQ.ad}` })];
      if (who === "designer") {
        if (back && /^(Rendered|Not rendered|Not revised)/.test(back)) results.push(back.replace(/⟦see:[^⟧]*⟧/g, "").slice(0, 700));
        return walk(p);
      }
      return say(`(dry run) ${who}`);
    };
    const r = await runAgentTurn({ agent: b.cmo, channel: "web", history: [], userText: REQ.ad, byOwner: true });
    const ds = recs.filter((q) => q.who === "designer");
    const first = (st: string) => ds.find((q) => q.stage.startsWith(st));
    const trace = (q?: Rec) => q && { stage: q.stage, marks: q.marks, factsLine: q.factsLine };
    extraMarks = {};
    return { ownerSees: r.text, service: SVC, preferences: PREFS, designText: { made, fixed }, renderResults: results, make: trace(first("make")), fix: trace(first("fix")) };
  },
  /**
   * 9 (T22). Owner → CEO → CMO → designer (a whole job). What comes back up to the CMO and to the CEO: with the switch
   * on, the delivered piece (id, selected version, state, picture) from the records; then the CEO opens it with
   * view_piece, tries another business's piece (refused) and the owner's tools are unchanged (view grants nothing).
   */
  "piece-goes-up": async () => {
    const b = await business("s9");
    const other = await business("s9other");
    const foreign = `p_t22_foreign_${TAG}`;
    db().prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, media, review, idem, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(foreign, other.ws, other.designer.id, "portrait", "{}", "in_review", "[]", "{}", `idem_${foreign}`, 0, 0);
    cur = { ws: b.ws, nameToKey: new Map(b.agents.map((a) => [a.name, a.catalog_key ?? ""])) };
    const walk = designerWalk(b, () => "");
    const up: Record<string, string> = {};
    let viewed = "", refused = "", ceoTools: string[] = [], cmoTools: string[] = [];
    script = (who, p, back) => {
      const tools = ((p.tools as { name: string }[]) ?? []).map((t) => t.name);
      if (who === "ceo") {
        ceoTools = tools;
        if (!back) return [use("delegate_task", { specialist: b.cmo.name, task: `${IT ? "Il titolare chiede" : "בעל העסק מבקש"}: "${REQ.ad}"` })];
        if (!up.toCeo) {
          up.toCeo = back.replace(/⟦see:[^⟧]*⟧/g, "[picture mark]");
          const pid = /- piece (\S+) \(/.exec(back)?.[1];
          if (tools.includes("view_piece")) return [use("view_piece", pid ? { piece_id: pid } : {})];
          return say(`CEO: ${back.slice(0, 600)}`);
        }
        if (!viewed) { viewed = back.replace(/⟦see:[^⟧]*⟧/g, "[picture mark]"); return [use("view_piece", { piece_id: foreign })]; }
        if (!refused) { refused = back; return say("CEO: done"); }
        return say("CEO: done");
      }
      if (who === "cmo") {
        cmoTools = tools;
        if (!back) return [use("delegate_task", { specialist: b.designer.name, task: `${IT ? "Per" : "עבור"} ${b.designer.name}: ${REQ.ad}` })];
        up.toCmo = back.replace(/⟦see:[^⟧]*⟧/g, "[picture mark]");
        return say(`CMO: ${IT ? "ecco l'annuncio" : "הנה המודעה"}`);
      }
      if (who === "designer") return walk(p);
      return say(`(dry run) ${who}`);
    };
    const r = await runAgentTurn({ agent: b.ceo, channel: "web", history: [], userText: REQ.ad, byOwner: true });
    const pieces = db().prepare("SELECT id, status FROM productions WHERE workspace_id = ? ORDER BY rowid").all(b.ws) as { id: string; status: string }[];
    const OWNER_ONLY = ["approve_piece", "decide_piece", "send_piece_to_my_whatsapp", "export_piece", "send_customer_broadcast"];
    const pics = (who: string) => recs.filter((q) => q.who === who).flatMap((q) => q.images.map((i) => `${q.n}: ${i.label} @ ${i.where}`));
    return {
      ownerSees: r.text,
      wentUpToCmo: up.toCmo ?? null,
      wentUpToCeo: up.toCeo ?? null,
      picturesInCmoRequests: pics("cmo"),
      picturesInCeoRequests: pics("ceo"),
      ceoViewPiece: viewed || null,
      ceoViewForeignPiece: refused || null,
      viewPieceIn: { ceo: ceoTools.includes("view_piece"), cmo: cmoTools.includes("view_piece") },
      ownerOnlyToolsIn: { ceo: ceoTools.filter((t) => OWNER_ONLY.includes(t)), cmo: cmoTools.filter((t) => OWNER_ONLY.includes(t)) },
      piecesAfter: pieces,
    };
  },
};

for (const [id, run] of Object.entries(scenarios).filter(([id]) => !process.env.HANDOFF_ONLY || process.env.HANDOFF_ONLY.split(",").includes(id))) {
  recs = [];
  let extra: Record<string, unknown> = {};
  try {
    extra = await run();
    console.log(`OK ${TAG}/${id}: ${recs.length} requests`);
  } catch (e) {
    extra = { error: (e as Error).stack };
    console.log(`FAIL ${TAG}/${id}: ${(e as Error).message}`);
  }
  fs.writeFileSync(path.join(OUT, `${TAG}.${id}.json`), JSON.stringify({ market: IT ? "it" : "he", TAMAR_GUIDANCE: SW, scenario: id, reproduction: "LOCAL, scripted model (fixed hand-off wording), real code path; proves wiring only. Fictional business and contact details; no keys.", facts: FACTS, brandMarkers: { palettePrimary: BRAND.primary, visualLanguage: BRAND.vl, memory: MARK.memory, learning: MARK.learning }, ...extra, requests: recs }, null, 1));
}
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
