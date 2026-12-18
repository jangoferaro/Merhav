/**
 * Tamar track T1: capture the exact requests the designer model (and its peers) receive, stage by stage and path by
 * path, with a SCRIPTED model. No key, no network, no money. The scripted model makes no design judgement: it only
 * walks the product's own code (tools, stages, job card, critic, budget, guidance switches) so the requests can be
 * recorded. Every request is saved with pictures replaced by their size.
 *
 *   npx tsx scripts/tamar/capture.mts [outDir]          all scenarios (each in its own process), then the matrix
 *   npx tsx scripts/tamar/capture.mts --scenario=<id> --out=<dir>   one scenario (used by the driver)
 *
 * The business is fictional and synthetic (a small ceramics workshop, a generated placeholder photo). It is not one
 * of the learning sketches and not a certification brief. Default outDir: docs/agents-audit/tamar/T1/requests.
 *
 * What this proves: wiring (what text and pictures reach which model call). It proves nothing about quality.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SELF), "../..");
const args = process.argv.slice(2);
const flag = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);

/** Scenario id -> env overrides (applied before the product modules load). */
export const SCENARIOS: Record<string, { env: Record<string, string>; what: string }> = {
  "chat-owner-direct": { env: {}, what: "owner chats with Tamar directly (web, owner signed in), photo attached; full ad job: open -> make -> fix; then a price-only follow-up turn" },
  "chat-ceo-delegated": { env: {}, what: "owner asks Maya (CEO); Maya delegates to Gal (CMO); Gal delegates to Tamar; Tamar asks Alon with ask_teammate" },
  "chat-stages-off": { env: { DESIGN_STAGES: "0" }, what: "as chat-owner-direct with DESIGN_STAGES=0 (one long conversation, no restarts)" },
  "chat-guidance-apply": { env: { PROFESSIONAL_GUIDANCE: "apply" }, what: "as chat-owner-direct with PROFESSIONAL_GUIDANCE=apply (K1 turn layer + K2 studio layer on)" },
  // T11: the price-only follow-up walked on the chat path. Turn 2 is an adapt job (start_ad_job kind adapt, the same
  // owner photo, the method, one render). -profile: between the turns the owner changes the price in the business
  // details (the structured screen, saveProfile). -said: the new price exists only in the owner's chat words.
  "chat-price-profile": { env: {}, what: "as chat-owner-direct; between the turns the owner changes the price in the business details; turn 2 is an adapt job" },
  "chat-price-said": { env: {}, what: "as chat-owner-direct; the new price only in the owner's follow-up words; turn 2 is an adapt job" },
  "pipeline-off": { env: {}, what: "the reduced production path (pipeline.ts runPipeline): plan, concepts, produce, critic, one fix" },
  "pipeline-guidance-apply": { env: { PROFESSIONAL_GUIDANCE: "apply" }, what: "the reduced path with PROFESSIONAL_GUIDANCE=apply" },
  "pipeline-economy": { env: { STUDIO_TRACK: "professional", ROUTES_PROVEN: "design_critic_blind", CONCEPT_PHOTO: "0", PIPELINE_FIXES: "1" }, what: "the reduced path on the economy settings: one critique per piece, Sonnet blind viewer (as if proven), no photo for the concept team" },
  "pipeline-cap-060": { env: { CAP: "0.60" }, what: "the reduced path with a business cap of $0.60 (scripted usage): the critic runs, the fix is not paid" },
  "pipeline-cap-045": { env: { CAP: "0.45" }, what: "the reduced path with a business cap of $0.45 (scripted usage): stops after the concepts, no piece" },
};

// ------------------------------------------------------------------------------------------------ driver
if (!flag("scenario")) {
  const out = path.resolve(args.find((a) => !a.startsWith("--")) ?? path.join(ROOT, "docs/agents-audit/tamar/T1/requests"));
  fs.mkdirSync(out, { recursive: true });
  const only = flag("only")?.split(",");
  for (const [id, s] of Object.entries(SCENARIOS)) {
    if (only && !only.includes(id)) continue;
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [...process.execArgv, SELF, `--scenario=${id}`, `--out=${out}`], { cwd: ROOT, env: { ...process.env, ...s.env }, encoding: "utf8", timeout: 600_000 });
    const tail = (r.stdout + r.stderr).trim().split("\n").filter((l) => /^(OK|FAIL|WARN)/.test(l));
    console.log(`${id}: exit ${r.status} in ${Math.round((Date.now() - t0) / 1000)} s`, tail.join(" | ").slice(0, 400));
    if (r.status !== 0) console.log((r.stderr || "").slice(-2000));
  }
  const { analyse } = await import("./materials.mts");
  const m = await analyse(out);
  fs.writeFileSync(path.join(out, "matrix.json"), JSON.stringify(m, null, 1));
  console.log(`matrix: ${path.join(out, "matrix.json")}`);
  process.exit(0);
}

// ------------------------------------------------------------------------------------------------ one scenario
const SCEN = flag("scenario")!;
const OUT = path.resolve(flag("out")!);
// T2: CAPTURE_SEED=<n> makes the product's random choices (the concept shuffle, ids) repeatable, so two captures of
// different code can be compared request by request.
if (process.env.CAPTURE_SEED) {
  let a = Number(process.env.CAPTURE_SEED) >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", `tamar-${SCEN}-`));

delete process.env.ANTHROPIC_API_KEY;
process.env.ANTHROPIC_API_KEY = "dry-run-not-a-key"; // the SDK wants one; no request leaves this process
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
const { addMemory } = await import("../../server/modules/memory");
const P = await import("../../server/modules/visual/provider");
const sharp = (await import("sharp")).default;

P.setProvider({
  name: "fake",
  async generate(r) {
    const [w, h] = r.size.split("x").map(Number);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w || 1024}" height="${h || 1536}"><rect width="100%" height="100%" fill="#6d8fa8"/></svg>`;
    return { png: await sharp(Buffer.from(svg)).png().toBuffer(), usage: { input_tokens: 300, output_tokens: 1056, input_tokens_details: { text_tokens: 300, image_tokens: 0 } } };
  },
  async edit() {
    throw new P.ProviderError("failed", "dry run: edits are not faked");
  },
});

// The synthetic business: a ceramics workshop (the M042 question), with markers we can find in the requests.
export const MARK = {
  learning: "MARKER-LEARNING: this owner prefers real hands over finished objects",
  vl: "MARKER-VL: warm clay tones, one accent of deep green",
  memory: "MARKER-MEMORY: the owner wants every ad to name the price per couple",
};
const ws = `ws_t1_${SCEN.replace(/[^a-z0-9]/gi, "").slice(0, 24)}`;
// T2: CAPTURE_LOCALE=it captures the Italian market (Giada) with a synthetic Italian business (a bicycle workshop);
// the Hebrew business is T1's, unchanged.
const IT = process.env.CAPTURE_LOCALE === "it";
const BIZ = IT
  ? { name: "Officina di esempio", description: "Piccola officina di biciclette: riparazioni, tagliandi e montaggi su misura", locale: "it", services: [{ name: "Tagliando completo bici", price: "45 €", duration: "1 ora", notes: "" }] }
  : { name: "סטודיו לדוגמה", description: "סדנת קדרות קטנה: חוגי אובניים למבוגרים ולזוגות, וכלים בעבודת יד", locale: "he", services: [{ name: "סדנת אובניים זוגית", price: "380 ₪ לזוג", duration: "3 שעות", notes: "" }] };
db()
  .prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)")
  .run(ws, BIZ.name, BIZ.description, BIZ.locale, Date.now(), JSON.stringify({ services: BIZ.services, hours: "", address: "" }));
// T12: the business starts on the newest core texts of its market, as a new business does at sign-up (Italy: the
// language rule without the Hebrew grammar clause). CAPTURE_CORE_TEXTS=existing keeps version 1 (a business from before).
if (process.env.CAPTURE_CORE_TEXTS !== "existing") (await import("../../server/upgrades/coreTexts")).initCoreTexts(ws, BIZ.locale);
installTeam(ws);
presetDelivery(ws, { platform: "instagram_feed" as never, format: "portrait" as never });
B.setCap("business_month", ws, Number(process.env.CAP ?? "2"), "T1 capture");
learn({ workspaceId: ws, layer: "owner_pref", statement: MARK.learning, source: "owner_feedback", confidence: 0.5, retest: "ask the owner on the next ad" });
updateVisualLanguage(ws, { materiality: MARK.vl }, "owner: T1 capture marker");
addMemory(ws, MARK.memory);
const agents = listAgents(ws);
const byKey = (k: string) => agents.find((a) => a.catalog_key === k)!;
const tamar = byKey("designer");
const nameToKey = new Map(agents.map((a) => [a.name, a.catalog_key ?? ""]));

// A placeholder photo: a generated brown shape on beige, not a real photo of anyone.
const photoSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1500"><rect width="100%" height="100%" fill="#d9cbb5"/><ellipse cx="600" cy="900" rx="300" ry="200" fill="#8a5a3c"/><rect x="380" y="620" width="440" height="300" rx="60" fill="#a26a46"/></svg>`;
const photo = (await sharp(Buffer.from(photoSvg)).jpeg().toBuffer()).toString("base64");
const REQUEST = IT ? "Mi prepari un annuncio per Instagram per il tagliando? Ecco una foto dell'officina di ieri." : "תכיני לי מודעה לאינסטגרם לסדנה הזוגית. הנה תמונה מהסדנה של אתמול.";
const FOLLOW = IT ? "Cambia solo il prezzo a 49 €, il resto resta uguale." : "תשני רק את המחיר ל-400 ₪ לזוג, שאר המודעה נשארת.";

// ------------------------------------------------------------------------------------------------ recording
type Rec = { n: number; api: "stream" | "structured"; who: string; kind: string; stage: string; model: string; maxTokens: number; system: unknown; systemChars: number; toolNames: string[]; toolChars: number; messages: unknown; messagesChars: number; images: number; imageBytes: number[]; outputSchema?: unknown };
const recs: Rec[] = [];
let toolDefsSaved = new Set<string>();
const strip = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(strip);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (o.type === "image" && o.source && typeof o.source === "object") {
      const d = String((o.source as { data?: string }).data ?? "");
      return { type: "image", source: { type: "base64", media_type: (o.source as { media_type?: string }).media_type, data: `<base64 ${d.length} chars, ${Math.round((d.length * 3) / 4)} bytes>` } };
    }
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, strip(x)]));
  }
  return v;
};
const imgBytes = (v: unknown): number[] => {
  const out: number[] = [];
  const walk = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === "object") {
      const o = x as Record<string, unknown>;
      if (o.type === "image" && o.source) out.push(Math.round((String((o.source as { data?: string }).data ?? "").length * 3) / 4));
      else Object.values(o).forEach(walk);
    }
  };
  walk(v);
  return out;
};
const textOf = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(strip(v)));
function record(api: Rec["api"], p: Record<string, unknown>, who: string, kind: string) {
  const sys = p.system as unknown;
  const tools = (p.tools as { name: string }[] | undefined) ?? [];
  const sysText = typeof sys === "string" ? sys : Array.isArray(sys) ? (sys as { text: string }[]).map((b) => b.text).join("\n\n") : "";
  const ib = imgBytes(p.messages);
  const r: Rec = {
    n: recs.length,
    api,
    who,
    kind,
    stage: (() => {
      try {
        const j = openJob(ws);
        return `${stageOf(ws)}${j ? `/${j.phases.at(-1)?.phase ?? "?"}` : ""}`;
      } catch {
        return "?";
      }
    })(),
    model: String(p.model),
    maxTokens: Number(p.max_tokens ?? 0),
    system: sys,
    systemChars: sysText.length,
    toolNames: tools.map((t) => t.name),
    toolChars: tools.length ? JSON.stringify(tools).length : 0,
    messages: strip(p.messages),
    messagesChars: textOf(p.messages).length,
    images: ib.length,
    imageBytes: ib,
    // T7: the structured answer's schema (its field descriptions reach the model too); absent in an agent turn.
    ...(p.output_config ? { outputSchema: strip(p.output_config) } : {}),
  };
  recs.push(r);
  if (tools.length && !toolDefsSaved.has(who)) {
    toolDefsSaved.add(who);
    fs.writeFileSync(path.join(OUT, `${SCEN}.tools-${who}.json`), JSON.stringify(tools, null, 1));
  }
}

// Structured calls (plan, concepts, produce, critic, fix): the existing scripted placeholders (no judgement).
const { installScripted8 } = await import("../studio-lab/phase7d8/scripted8");
const client = llm();
// T16 (Giada review G171/G285): an Italian capture carries Italian test data only (the scripted model's text layer and
// the critic's note to the owner were Hebrew placeholders in both markets); the Hebrew capture is unchanged.
const itProduce = (a: Record<string, unknown>) => ({ ...a, doc_json: String(a.doc_json).replace('"lang":"he","text":"ניסוי"', '"lang":"it","text":"Prova"') });
installScripted8(client, 1, PRICE, { outcome: "take_fix", publishable: true, ...(IT ? { produce: itProduce } : {}) });
for (const t of [client.messages, client.beta.messages] as unknown as Record<string, (p: Record<string, unknown>) => Promise<unknown>>[]) {
  const inner = t.create;
  t.create = async (p: Record<string, unknown>) => {
    const props = ((p.output_config as { format?: { schema?: { properties?: Record<string, unknown> } } })?.format?.schema?.properties ?? {}) as Record<string, unknown>;
    const kind = "against_before" in props ? "postfix_look" : "team_question" in props ? "plan" : "concepts" in props ? "concepts" : "doc_json" in props && "decision" in props ? "produce" : "changes_json" in props ? "fix" : "verdict" in props ? "critic_judge" : "firstImpression" in props ? "critic_blind" : "other";
    const who = kind === "plan" || kind === "produce" || kind === "fix" || kind === "postfix_look" ? "designer" : kind === "concepts" ? "creative+copywriter" : kind.startsWith("critic") ? "critic" : "other";
    record("structured", p, who, kind);
    const res = await inner.call(t, p);
    if (IT && kind === "critic_judge") {
      const c = (res as { content: { type: string; text: string }[] }).content[0];
      c.text = c.text.replace("(ניסוי יבש) משפט לבעלים מהמבקר.", "(prova) Il prezzo si legge anche sul telefono.");
    }
    return res;
  };
}

// The agent loop (chat): a scripted stream. Tamar walks a fixed plan; other agents delegate or answer in one line.
const use = (name: string, input: unknown) => ({ type: "tool_use", id: `toolu_${recs.length}_${name}`, name, input });
const say = (text: string) => [{ type: "text", text }];
let step = 0;
const ownerPhotoId = () => /media:([A-Za-z0-9_-]{8,})/.exec(JSON.stringify(recs.find((r) => r.who === "designer" || r.who === "ceo" || r.who === "cmo")?.messages ?? ""))?.[1] ?? "";
function tamarPlan(p: Record<string, unknown>): unknown[] {
  const j = openJob(ws);
  const dirs = j?.directionsId ? getDirections(ws, j.directionsId) : null;
  const brief = IT ? { sells: "Tagliando completo bici", audience: "ciclisti in città", goal: "prenotazione del tagliando", stopper: "unknown", desire: "unknown", unique: "unknown" } : { sells: "סדנת אובניים זוגית", audience: "זוגות", goal: "הרשמה לסדנה", stopper: "unknown", desire: "unknown", unique: "unknown" };
  const alon = agents.find((a) => a.catalog_key === "creative")!.name;
  const plan: (() => unknown[])[] = [
    () => [use("recall_design_knowledge", { query: IT ? "officina biciclette tagliando prezzo" : "handmade ceramics workshop couples gift hands" })],
    () => [use("brand_visual_language", { action: "get" })],
    () => [use("start_ad_job", { kind: "new", request: REQUEST, media_id: ownerPhotoId(), platform: "instagram_feed", ...brief })],
    () => [use("use_photo", { media_id: ownerPhotoId() })],
    () => [use("assess_photo", { asset_id: getJob(ws, j!.id)?.photo?.assetId ?? /Asset (\S+):/.exec(JSON.stringify(p.messages))?.[1] ?? "", composition: "placeholder (dry run) composition", light: "placeholder (dry run) light", color_texture: "placeholder texture", product_quality: "placeholder quality", distractions: "none", commercial_potential: "placeholder potential", improvements: "placeholder improvements", brand_fit: "placeholder fit" })],
    () => (SCEN === "chat-ceo-delegated" ? [use("ask_teammate", { teammate: alon, request: "dry run: what is the idea for the couples workshop ad?" })] : [use("design_toolbox", {})]),
    () => [use("ask_concept_team", { question: "dry run: three concepts for the couples workshop ad from this photo" })],
    () => [use("choose_direction", { directions_id: j?.directionsId ?? "", index: 0, name: dirs?.directions[0]?.name ?? "", reason: "dry run: the first, to walk the path" })],
    () => [use("choose_method", { methods: ["local_processing", "creative_typography"], reason: "dry run: free methods only, to walk the path" })],
    () => [use("compose_layers", { format: "portrait", subject: "workshop ad", request: REQUEST, rationale: "dry run placeholder rationale", directions_id: j?.directionsId, doc: { background: "#1c120c", layers: [{ id: "photo", kind: "image", assetId: j?.photo?.assetId ?? "", x: 0, y: 300, w: 1080, h: 1050, fit: "cover", protected: true }, { id: "w", kind: "text", lang: IT ? "it" : "he", text: IT ? "Prova" : "ניסוי", family: "Heebo", size: 150, x: 500, y: 80, w: 520, h: 200, fill: "#f3d9a4" }] } })],
    () => [use("revise_layers", { subject: "workshop ad", rationale: "dry run: the headline 20 px higher", changes: [{ set: { id: "w", fill: "#f6e3b8", box: [500, 60, 520, 200] } }], fix_type: "composition" })],
    () => [use("finish_ad_job", { piece_id: getJob(ws, j?.id ?? "")?.selected || j?.pieces.at(-1) || "", summary: "dry run: finished with the last piece, to walk the path" })],
    () => say("(dry run) done"),
  ];
  const f = plan[step++];
  return f ? f() : say("(dry run) done");
}
// T11: turn 2 of the chat-price-* scenarios: an adapt job on the same photo (no concept step).
let step2 = 0;
function adaptPlan(p: Record<string, unknown>): unknown[] {
  const j = openJob(ws);
  const brief = IT ? { sells: "Tagliando completo bici", audience: "ciclisti in città", goal: "prenotazione del tagliando", stopper: "unknown", desire: "unknown", unique: "unknown" } : { sells: "סדנת אובניים זוגית", audience: "זוגות", goal: "הרשמה לסדנה", stopper: "unknown", desire: "unknown", unique: "unknown" };
  const plan: (() => unknown[])[] = [
    () => [use("start_ad_job", { kind: "adapt", request: FOLLOW, media_id: ownerPhotoId(), platform: "instagram_feed", ...brief })],
    () => [use("use_photo", { media_id: ownerPhotoId() })],
    () => [use("assess_photo", { asset_id: getJob(ws, j!.id)?.photo?.assetId ?? /Asset (\S+):/.exec(JSON.stringify(p.messages))?.[1] ?? "", composition: "placeholder (dry run) composition", light: "placeholder (dry run) light", color_texture: "placeholder texture", product_quality: "placeholder quality", distractions: "none", commercial_potential: "placeholder potential", improvements: "placeholder improvements", brand_fit: "placeholder fit" })],
    () => [use("propose_directions", { brief: "dry run: the same campaign, only the price changes", directions: [{ name: "Same campaign", idea: "the same idea as the delivered ad, kept", composition: "the delivered composition, kept", typography: "the delivered type, kept", color: "the delivered colours, kept", materiality: "the delivered materials, kept", imagery: "the owner's photo, kept", emotion: "trust", pros: "nothing changes but the price", cons: "none for a price change", cost: "free", concept: { insight: "the delivered insight, kept", need: "to see the right price", promise: "the delivered promise, kept", seen: "the delivered ad with the new price", copyRole: "the price line only", execution: "the delivered layers, new price", costEstimate: "free" } }] })],
    () => [use("choose_direction", { directions_id: openJob(ws)?.directionsId ?? "", index: 0, name: "Same campaign", reason: "dry run: an adaptation keeps the campaign's idea" })],
    () => [use("choose_method", { methods: ["local_processing", "creative_typography"], reason: "dry run: the same method, only the price changes" })],
    () => [use("compose_layers", { format: "portrait", subject: "workshop ad price", request: FOLLOW, rationale: "dry run placeholder rationale", directions_id: j?.directionsId, doc: { background: "#1c120c", layers: [{ id: "photo", kind: "image", assetId: j?.photo?.assetId ?? "", x: 0, y: 300, w: 1080, h: 1050, fit: "cover", protected: true }, { id: "w", kind: "text", lang: IT ? "it" : "he", text: IT ? "Prova" : "ניסוי", family: "Heebo", size: 150, x: 500, y: 80, w: 520, h: 200, fill: "#f3d9a4" }] } })],
    () => [use("finish_ad_job", { piece_id: getJob(ws, j?.id ?? "")?.selected || j?.pieces.at(-1) || "", summary: "dry run: finished, to walk the path" })],
    () => say("(dry run) done"),
  ];
  const f = plan[step2++];
  return f ? f() : say("(dry run) done");
}
let mode: "job" | "reply" = "job";
(client.beta.messages as unknown as { stream: unknown }).stream = (p: Record<string, unknown>) => {
  const sys = typeof p.system === "string" ? p.system : (p.system as { text: string }[]).map((b) => b.text).join("\n\n");
  const name = /^You are "(.+?)", (an AI agent|a personal)/.exec(sys)?.[1] ?? "?";
  const key = nameToKey.get(name) ?? "?";
  record("stream", p, key, "agent_turn");
  let content: unknown[];
  const tools = ((p.tools as { name: string }[]) ?? []).map((t) => t.name);
  const msgs = JSON.stringify(p.messages);
  if (key === "designer") content = mode === "job" ? tamarPlan(p) : SCEN.startsWith("chat-price-") ? adaptPlan(p) : say("(dry run) reply");
  else if (key === "ceo" && tools.includes("delegate_task") && !msgs.includes("tool_result")) content = [use("delegate_task", { specialist: byKey("cmo").name, task: `${REQUEST} (the owner's photo: media:${ownerPhotoId() || "see request"})` })];
  else if (key === "cmo" && tools.includes("delegate_task") && !msgs.includes("tool_result")) content = [use("delegate_task", { specialist: tamar.name, task: `Tamar, please make an Instagram ad for the couples workshop from the owner's photo (media:${ownerPhotoId() || "?"}) (dry run).` })];
  else content = say(`(dry run) ${key} answers`);
  const tool = content.some((b) => (b as { type: string }).type === "tool_use");
  const msg = { id: `m${recs.length}`, type: "message", role: "assistant", model: String(p.model), content, stop_reason: tool ? "tool_use" : "end_turn", usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } };
  return { on: () => undefined, finalMessage: async () => msg, abort: () => undefined, currentMessage: msg };
};

// ------------------------------------------------------------------------------------------------ run
const notes: string[] = [];
try {
  if (SCEN.startsWith("chat-")) {
    const images = [{ mime: "image/jpeg", base64: photo }];
    if (SCEN === "chat-ceo-delegated") {
      const ceo = byKey("ceo");
      const r = await runAgentTurn({ agent: ceo, channel: "web", history: [], userText: REQUEST, images, byOwner: true });
      notes.push(`ceo turn: ${r.text.slice(0, 200)}`);
    } else {
      const r1 = await runAgentTurn({ agent: tamar, channel: "web", history: [], userText: REQUEST, images, byOwner: true });
      notes.push(`turn 1: ${r1.text.slice(0, 300)}`);
      // The follow-up: a price-only change in the same conversation (history kept as the product keeps it).
      mode = "reply";
      if (SCEN === "chat-price-profile") {
        // The owner's business-details screen (routes/profile.ts -> saveProfile): structured, not read from words.
        const { saveProfile, getProfile } = await import("../../server/modules/profile");
        const cur = getProfile(ws);
        saveProfile(ws, cur.about, { ...cur.profile, services: cur.profile.services.map((x) => ({ ...x, price: IT ? "49 €" : "400 ₪ לזוג" })) });
      }
      const r2 = await runAgentTurn({ agent: tamar, channel: "web", history: r1.appended, userText: FOLLOW, byOwner: true });
      notes.push(`turn 2: ${r2.text.slice(0, 200)}`);
    }
  } else {
    const { runPipeline } = await import("../../server/modules/design/pipeline");
    const { saveUpload } = await import("../../server/modules/studio");
    const mediaId = (saveUpload(ws, "owner photo", photo, { from: "owner" }) as { id: string }).id;
    const res = await runPipeline(ws, { request: REQUEST, mediaId, log: (s) => notes.push(`${s.step}: ${s.out.slice(0, 160).replace(/\n/g, " ")}`) });
    notes.push(`status ${res.status} stoppedBy ${res.stoppedBy} cost ${res.costUsd}`);
    // T7: the owner's closing message, in full (written by code, in the business's language).
    notes.push(`owner_message: ${res.message}`);
  }
  console.log(`OK ${SCEN}: ${recs.length} requests`);
} catch (e) {
  notes.push(`ERROR ${(e as Error).stack ?? e}`);
  console.log(`FAIL ${SCEN}: ${(e as Error).message}`);
}
fs.writeFileSync(path.join(OUT, `${SCEN}.json`), JSON.stringify({ scenario: SCEN, what: SCENARIOS[SCEN].what, env: SCENARIOS[SCEN].env, reproduction: "LOCAL REPRODUCTION with a scripted model (no judgement, placeholder answers); proves wiring only", notes, requests: recs }, null, 1));
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
