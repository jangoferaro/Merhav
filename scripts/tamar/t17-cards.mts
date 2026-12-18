/**
 * Tamar track T17: the 23 decision cards on the REAL owner-chat path, in one market per process, with a SCRIPTED
 * model (no key, no network, no money). For every card the reviewer's positive and negative scenario
 * (scratchpad/giada-rev/giada-card-tests.json, read as data) is built through real product state only:
 *   business details (services and prices: saveProfile / the workspace row), the owner's photo in the chat message,
 *   the delivery format (presetDelivery), the stored visual language (updateVisualLanguage), an earlier critiqued
 *   piece (recordRound), an earlier delivered job (startJob), the job's kind (start_ad_job), the team's concepts
 *   (the concept call's structured answer) and the critic's structured answer (the judge call), the render (the
 *   real compose and its measured check).
 * Nothing is read from a business name or from free text. The designer is scripted: it walks the product's tools
 * (start_ad_job, use_photo, assess_photo, ask_concept_team, choose_direction, choose_method, compose_layers,
 * revise_layers) and the product's agent loop assembles every request. The FINAL request at the card's stage is
 * kept: open:brief (after start_ad_job), open:choose (after the concept step), make (the job card's restart), fix
 * (the job card's restart; a second owner turn when the evidence needs a fix round).
 * Three runs per card: pos and neg with TAMAR_GUIDANCE=apply, off = the positive state with the switch unset.
 * Plus four "compete" runs (every signal of a stage at once) for the cap of two.
 *
 *   npx tsx scripts/tamar/t17-cards.mts --market=he|it --out=<dir> [--only=G210,G215] [--variants=pos,neg,off]
 *
 * What this proves: which card text reaches the model, where, and why not. Nothing about design quality.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const args = process.argv.slice(2);
const flag = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const L = (flag("market") ?? "he") as "he" | "it";
const OUT = path.resolve(flag("out") ?? `/tmp/t17-${L}`);
const ONLY = flag("only")?.split(",");
const VARIANTS = (flag("variants") ?? "pos,neg,off").split(",");
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", `t17-${L}-`));

let seed = 17;
Math.random = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
process.env.ANTHROPIC_API_KEY = "dry-run-not-a-key";
process.env.OPENAI_API_KEY = "dry-run-fake-picture-service";
delete process.env.PROFESSIONAL_GUIDANCE;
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
setDb(openDb(path.join(tmp, "t17.db")));
const { installTeam } = await import("../../server/modules/team");
const { listAgents, runAgentTurn } = await import("../../server/modules/agents");
const { llm, PRICE } = await import("../../server/llm");
const B = await import("../../server/modules/economy/budget");
const { presetDelivery, openJob, getJob, startJob } = await import("../../server/modules/design/adJob");
const { getDirections } = await import("../../server/modules/design/directions");
const { stageOf } = await import("../../server/modules/design/adStages");
const { updateVisualLanguage } = await import("../../server/modules/design/visualLanguage");
const { recordRound } = await import("../../server/modules/design/blindCritic");
const { saveProfile, getProfile } = await import("../../server/modules/profile");
const { saveUpload } = await import("../../server/modules/studio");
const { cardsFor } = await import("../../server/profession/design/locale");
const { clearChatNotes } = await import("../../server/profession/design/chat");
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

// ------------------------------------------------------------------------------------------------ equivalent local data
// One synthetic business per market, the same trade and structure: a bicycle workshop, one service of one hour.
// Not a learning sketch and not a certification brief. Prices are the market's own (₪ / €).
const BIZ = {
  he: {
    name: "סדנת אופניים לבדיקה",
    description: "סדנת אופניים שכונתית: תיקונים, טיפולים תקופתיים והרכבות לפי מידה",
    s1: { name: "טיפול תקופתי לאופניים", price: "180 ₪", duration: "שעה" },
    s3: [{ name: "החלפת פנימית", price: "40 ₪", duration: "15 דקות" }, { name: "כיוון הילוכים", price: "70 ₪", duration: "30 דקות" }],
    newPrice: "195 ₪",
    request: "תכיני לי מודעה לאינסטגרם לטיפול התקופתי לאופניים.",
    requestPhoto: "תכיני לי מודעה לאינסטגרם לטיפול התקופתי לאופניים. הנה תמונה מהסדנה של אתמול.",
    adapt: "תעדכני את המודעה הקיימת של הטיפול התקופתי: רק המחיר משתנה, שאר המודעה נשארת.",
    more: "תמשיכי.",
    head: "טיפול תקופתי",
    foreign: "טיפול Full Service",
    brief: { sells: "טיפול תקופתי לאופניים", audience: "רוכבים בעיר", goal: "הזמנת טיפול", stopper: "unknown", desire: "unknown", unique: "unknown" },
    distinct: [
      ["מכונאי מול הלקוח", "המכונאי מכוון את ההילוכים מול הלקוח שמחזיק את הכידון", "ידיים על המעביר ומפתח קטן"],
      ["לפני ואחרי", "שרשרת נקייה ליד שרשרת חלודה על השולחן", "שתי שרשראות על הדלפק, לפני ואחרי"],
      ["יוצאים לדרך", "רוכב יוצא מהסדנה עם עלות השחר", "דלת פתוחה ורחוב רטוב"],
    ],
    style: [
      ["חם", "האופניים בחלון הראווה, גוונים חמים ומודרניים", "האופניים בחלון הראווה באור חם"],
      ["נקי", "האופניים בחלון הראווה, גוונים רעננים ואלגנטיים", "האופניים בחלון הראווה באור נקי"],
      ["רך", "האופניים בחלון הראווה, גוונים רכים ויוקרתיים", "האופניים בחלון הראווה באור רך"],
    ],
  },
  it: {
    name: "Officina ciclo di prova",
    description: "Officina di biciclette di quartiere: riparazioni, tagliandi e montaggi su misura",
    s1: { name: "Tagliando completo bici", price: "45 €", duration: "1 ora" },
    s3: [{ name: "Cambio camera d’aria", price: "10 €", duration: "15 minuti" }, { name: "Regolazione cambio", price: "18 €", duration: "30 minuti" }],
    newPrice: "49 €",
    request: "Mi prepari un annuncio per Instagram per il tagliando della bici?",
    requestPhoto: "Mi prepari un annuncio per Instagram per il tagliando della bici? Ecco una foto dell’officina di ieri.",
    adapt: "Aggiorna l’annuncio del tagliando che abbiamo già: cambia solo il prezzo, il resto resta uguale.",
    more: "Vai avanti.",
    head: "Tagliando completo",
    foreign: "Tagliando Full Service",
    brief: { sells: "Tagliando completo bici", audience: "ciclisti in città", goal: "prenotazione del tagliando", stopper: "unknown", desire: "unknown", unique: "unknown" },
    distinct: [
      ["Davanti al cliente", "il meccanico regola il cambio davanti al cliente che tiene il manubrio", "le mani sul deragliatore e una chiave piccola"],
      ["Prima e dopo", "una catena pulita accanto a una arrugginita sul banco", "due catene sul bancone, prima e dopo"],
      ["Si riparte", "un ciclista riparte dall’officina all’alba", "la porta aperta e la strada bagnata"],
    ],
    style: [
      ["Caldo", "la bici in vetrina, toni caldi e moderni", "la bici in vetrina con luci calde"],
      ["Pulito", "la bici in vetrina, toni freschi ed eleganti", "la bici in vetrina con luci fredde e pulite"],
      ["Morbido", "la bici in vetrina, toni morbidi e raffinati", "la bici in vetrina con luci soffuse e luminose"],
    ],
  },
}[L];
const CRAFT = [
  ["the subject large at the centre, the offer below it", "one heavy grotesque for the offer, the name small", "dark ink with one signal orange", "the owner's photo, cropped close"],
  ["two objects side by side on a white counter, the offer top left", "a light serif headline over a condensed price", "cold blue and white", "a flat still life set in code"],
  ["a wide street at dawn, a small figure low right", "small caps caption and a large numeral", "warm grey and one green", "a wide frame drawn in code"],
];
const concept = ([name, idea, seen]: string[], k = 0) => ({
  name, idea, composition: CRAFT[k % 3][0], typography: CRAFT[k % 3][1], color: CRAFT[k % 3][2], materiality: "matte paper and steel", imagery: CRAFT[k % 3][3], emotion: "trust and relief", pros: "clear at feed size", cons: "plain for a returning viewer", cost: "free",
  concept: { insight: `insight: ${idea}`, need: "to know the bike is in good hands", promise: `promise: ${idea}`, seen, copyRole: "one short line names the promise", execution: "the owner's photo set in code", costEstimate: "free" }, reference: null,
});

// ------------------------------------------------------------------------------------------------ the scenarios
type Photo = "none" | "good" | "weak";
type Doc = "ok" | "small" | "overlap" | "wrongprice" | "foreign" | "move";
type State = {
  stage: "brief" | "choose" | "make" | "fix";
  photo?: Photo; prices?: 0 | 1 | 3; format?: "portrait" | "story"; earlier?: boolean; vl?: boolean;
  kind?: "new" | "adapt-price" | "adapt-said"; concepts?: "distinct" | "style";
  critic?: { restates?: boolean; notOwned?: boolean; noStop?: boolean; material?: boolean };
  doc?: Doc; fix?: Doc; // fix: a revise_layers round in the fix stage, then a second owner turn
};
type Scen = { g: string; card: string; pos: State; neg: State; note?: string };
const base = { photo: "good" as Photo, prices: 0 as const };
const S: Scen[] = [
  { g: "G210", card: "design.brief.no_photo", pos: { stage: "brief", photo: "none" }, neg: { stage: "brief", photo: "good" } },
  { g: "G211", card: "design.brief.new_work", pos: { stage: "brief", photo: "good", prices: 1 }, neg: { stage: "brief", photo: "good", prices: 1, kind: "adapt-price" } },
  { g: "G212", card: "design.choose.similar_routes", pos: { stage: "choose", ...base, concepts: "style" }, neg: { stage: "choose", ...base, concepts: "distinct" } },
  { g: "G213", card: "design.choose.no_photo", pos: { stage: "choose", photo: "none", prices: 0 }, neg: { stage: "choose", ...base } },
  { g: "G214", card: "design.choose.new_work", pos: { stage: "choose", ...base }, neg: { stage: "choose", photo: "good", prices: 1, kind: "adapt-said" } },
  { g: "G215", card: "design.compose.price_only", pos: { stage: "make", photo: "good", prices: 1, kind: "adapt-price" }, neg: { stage: "make", photo: "good", prices: 1, kind: "adapt-said" } },
  { g: "G216", card: "design.compose.photo_weak", pos: { stage: "make", photo: "weak", prices: 0 }, neg: { stage: "make", ...base } },
  { g: "G217", card: "design.compose.many_prices", pos: { stage: "make", photo: "good", prices: 3 }, neg: { stage: "make", photo: "good", prices: 1 } },
  { g: "G218", card: "design.compose.price_fact", pos: { stage: "make", photo: "good", prices: 1 }, neg: { stage: "make", ...base } },
  { g: "G219", card: "design.compose.no_photo", pos: { stage: "make", photo: "none", prices: 0 }, neg: { stage: "make", ...base } },
  { g: "G220", card: "design.compose.owner_photo", pos: { stage: "make", ...base }, neg: { stage: "make", photo: "none", prices: 0 } },
  { g: "G221", card: "design.compose.vertical_format", pos: { stage: "make", ...base, format: "story" }, neg: { stage: "make", ...base, format: "portrait" } },
  { g: "G222", card: "design.compose.first_piece", pos: { stage: "make", ...base }, neg: { stage: "make", ...base, earlier: true } },
  { g: "G223", card: "design.compose.series", pos: { stage: "make", ...base, earlier: true }, neg: { stage: "make", ...base } },
  { g: "G224", card: "design.compose.brand_language", pos: { stage: "make", ...base, vl: true }, neg: { stage: "make", ...base } },
  { g: "G225", card: "design.compose.new_work", pos: { stage: "make", ...base }, neg: { stage: "make", photo: "good", prices: 1, kind: "adapt-price" } },
  { g: "G226", card: "design.revise.material", pos: { stage: "fix", photo: "good", prices: 1, fix: "wrongprice" }, neg: { stage: "fix", photo: "good", prices: 1, fix: "move" }, note: "pos: the fix round prints a price that is not in the business details (the measured offer check); neg: a preference-only move, compared by the critic" },
  { g: "G227", card: "design.revise.tech_block", pos: { stage: "fix", photo: "good", prices: 1, fix: "overlap" }, neg: { stage: "fix", photo: "good", prices: 1, fix: "foreign" } },
  { g: "G228", card: "design.revise.restates", pos: { stage: "fix", ...base, critic: { restates: true } }, neg: { stage: "fix", ...base } },
  { g: "G229", card: "design.revise.not_owned", pos: { stage: "fix", ...base, critic: { notOwned: true } }, neg: { stage: "fix", ...base } },
  { g: "G230", card: "design.revise.no_stop", pos: { stage: "fix", ...base, critic: { noStop: true } }, neg: { stage: "fix", ...base } },
  { g: "G231", card: "design.revise.typography", pos: { stage: "fix", ...base, fix: "small" }, neg: { stage: "fix", ...base, fix: "move" }, note: "pos: the fix round adds two lines set too tight (techCheck legibility warn, no block); neg: a clean preference move" },
  { g: "G232", card: "design.revise.compare", pos: { stage: "fix", ...base, fix: "move" }, neg: { stage: "fix", ...base } },
];
const COMPETE: { id: string; state: State }[] = [
  { id: "compete-brief", state: { stage: "brief", photo: "none", prices: 3 } },
  { id: "compete-choose", state: { stage: "choose", photo: "none", prices: 3, concepts: "style" } },
  { id: "compete-make", state: { stage: "make", photo: "weak", prices: 3, format: "story", earlier: true, vl: true, kind: "adapt-price" } },
  { id: "compete-fix", state: { stage: "fix", photo: "good", prices: 1, critic: { restates: true, notOwned: true, noStop: true, material: true }, fix: "wrongprice" } },
];

// ------------------------------------------------------------------------------------------------ pictures
async function photoB64(kind: Photo): Promise<string> {
  if (kind === "none") return "";
  if (kind === "weak") {
    // A soft, dark frame (sharpness and exposure measure weak or bad): a generated placeholder, nobody's photo.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1500"><rect width="100%" height="100%" fill="#2a241f"/><ellipse cx="600" cy="900" rx="300" ry="200" fill="#4a3a2c"/></svg>`;
    return (await sharp(Buffer.from(svg)).blur(8).jpeg().toBuffer()).toString("base64");
  }
  // A crisp, balanced, neutral frame (fine detail at the edges, a flat centre: sharp, no cast, no grain).
  const lines = Array.from({ length: 150 }, (_, i) => `<rect x="${i * 8}" y="0" width="3" height="420" fill="#222"/><rect x="${i * 8}" y="1080" width="3" height="420" fill="#eee"/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1500"><rect width="100%" height="100%" fill="#8c8c8c"/><rect y="420" width="1200" height="660" fill="#a0a0a0"/>${lines}</svg>`;
  return (await sharp(Buffer.from(svg)).jpeg({ quality: 95 }).toBuffer()).toString("base64");
}

// ------------------------------------------------------------------------------------------------ the scripted model
let CUR: { st: State; ws: string } | null = null;
const { installScripted8 } = await import("../studio-lab/phase7d8/scripted8");
const client = llm();
installScripted8(client, 1, PRICE, { outcome: "take_fix", publishable: false });
for (const t of [client.messages, client.beta.messages] as unknown as Record<string, (p: Record<string, unknown>) => Promise<{ content: { type: string; text: string }[] }>>[]) {
  const inner = t.create;
  t.create = async (p: Record<string, unknown>) => {
    const r = await inner.call(t, p);
    const props = ((p.output_config as { format?: { schema?: { properties?: Record<string, unknown> } } })?.format?.schema?.properties ?? {}) as Record<string, unknown>;
    const st = CUR?.st;
    if (!st) return r;
    if ("concepts" in props) r.content = [{ type: "text", text: JSON.stringify({ concepts: (st.concepts === "style" ? BIZ.style : BIZ.distinct).map((c, k) => concept(c, k)) }) }];
    else if ("verdict" in props) {
      const a = JSON.parse(r.content[0].text) as Record<string, unknown> & { commercial: Record<string, { answer: string; why: string }>; comparison?: { versions: { material: string[] }[] } };
      const c = st.critic ?? {};
      if (c.restates) a.commercial.restatesBrief = { answer: "yes", why: "scripted: the headline only repeats the brief" };
      if (c.notOwned) a.commercial.ideaOwnedByBusiness = { answer: "no", why: "scripted: any workshop could post it" };
      if (c.noStop) a.commercial.stopsScroll = { answer: "no", why: "scripted: nothing stops the eye" };
      if (c.material && a.comparison) a.comparison.versions[1].material = ["scripted: the price differs from the verified business details"];
      // Every round of these runs is sent back (fix_first): the scripted judge's own counter spans scenarios.
      a.verdict = "fix_first";
      r.content = [{ type: "text", text: JSON.stringify(a) }];
    }
    return r;
  };
}

type Rec = { n: number; who: string; stage: string; after: string; text: string; last: string; images: number; sha: string; request: unknown };
let recs: Rec[] = [];
let lastTool = "";
let plan: (() => unknown[])[] = [];
let step = 0;
const use = (name: string, input: unknown) => ({ type: "tool_use", id: `toolu_${recs.length}_${name}`, name, input });
const say = (text: string) => [{ type: "text", text }];
const strings = (v: unknown, out: string[] = []): string[] => {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (o.type === "image") return out;
    for (const [k, x] of Object.entries(o)) if (k !== "id" && k !== "tool_use_id" && k !== "input") strings(x, out);
  }
  return out;
};
const strip = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(strip);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (o.type === "image" && o.source) return { type: "image", source: `<${String((o.source as { data?: string }).data ?? "").length} base64 chars>` };
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, strip(x)]));
  }
  return v;
};
let names = new Map<string, string>();
(client.beta.messages as unknown as { stream: unknown }).stream = (p: Record<string, unknown>) => {
  const sys = typeof p.system === "string" ? p.system : (p.system as { text: string }[]).map((b) => b.text).join("\n\n");
  const name = /^You are "(.+?)", (an AI agent|a personal)/.exec(sys)?.[1] ?? "?";
  const who = names.get(name) ?? "?";
  const msgs = p.messages as { role: string; content: unknown }[];
  const ws = CUR!.ws;
  const stage = (() => {
    try {
      return stageOf(ws);
    } catch {
      return "?";
    }
  })();
  const req = { model: p.model, system: p.system, tools: ((p.tools as { name: string }[]) ?? []).map((t) => t.name), messages: strip(p.messages) };
  recs.push({ n: recs.length, who, stage, after: lastTool, text: strings(msgs).join("\n"), last: strings(msgs.at(-1)).join("\n"), images: JSON.stringify(p.messages).split('"type":"image"').length - 1, sha: crypto.createHash("sha256").update(JSON.stringify(req)).digest("hex").slice(0, 16), request: req });
  let content: unknown[] = say("(dry run) done");
  if (who === "designer") {
    const f = plan[step++];
    content = f ? (f() as unknown[]) : say("(dry run) done");
  }
  const tu = content.find((b) => (b as { type: string }).type === "tool_use") as { name: string } | undefined;
  lastTool = tu?.name ?? "";
  const msg = { id: `m${recs.length}`, type: "message", role: "assistant", model: String(p.model), content, stop_reason: tu ? "tool_use" : "end_turn", usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } };
  return { on: () => undefined, finalMessage: async () => msg, abort: () => undefined, currentMessage: msg };
};

// ------------------------------------------------------------------------------------------------ the designer's walk
function layers(st: State, kind: Doc, assetId: string) {
  const price = st.prices ? (kind === "wrongprice" ? (L === "it" ? "40 €" : "150 ₪") : BIZ.s1.price) : "";
  const T = (id: string, text: string, size: number, x: number, y: number, w: number, h: number) => ({ id, kind: "text", lang: L, text, family: "Heebo", size, x, y, w, h, fill: "#ffffff" });
  const out: unknown[] = [];
  if (assetId) out.push({ id: "photo", kind: "image", assetId, x: 0, y: 380, w: 1080, h: 970, fit: "cover", protected: true });
  out.push(T("head", kind === "foreign" ? BIZ.foreign : BIZ.head, 96, 80, 80, 920, 130));
  if (price) out.push(T("price", price, 80, 80, 230, 600, 110));
  // A hairline weight under 2x the minimum size: the readability gate blocks it and the autofix (size only) cannot clear it.
  if (kind === "small") out.push({ ...T("note", L === "it" ? "Su prenotazione, dal lunedì al sabato" : "בתיאום מראש, ראשון עד שישי", 40, 80, 1240, 900, 60), weight: 100 });
  return { background: "#1c120c", layers: out };
}
function changes(kind: Doc) {
  if (kind === "overlap") return [{ set: { id: "head", text: L === "it" ? "Tagliando completo con controllo dei freni, del cambio e delle ruote" : "טיפול תקופתי מלא עם בדיקת בלמים, הילוכים וגלגלים", box: [80, 80, 260, 130] } }];
  if (kind === "wrongprice") return [{ set: { id: "price", text: L === "it" ? "40 €" : "150 ₪" } }];
  if (kind === "foreign") return [{ set: { id: "head", text: BIZ.foreign } }];
  // A typographic warning with no block that the size-only autofix leaves alone: two lines set 0.7x apart (the
  // readability gate warns that the lines crowd each other; MIN_LEAD is 0.9).
  if (kind === "small") return [{ add: { id: "note", kind: "text", lang: L, text: L === "it" ? "Su prenotazione, dal lunedì al sabato, anche in pausa pranzo" : "בתיאום מראש בלבד, בימים ראשון עד שישי, גם בשעות הפסקת הצהריים", family: "Heebo", size: 40, leading: 0.7, x: 80, y: 1180, w: 560, h: 120, fill: "#ffffff" } }];
  return [{ set: { id: "head", box: [80, 60, 920, 130] } }];
}
function walk(st: State, photoId: () => string) {
  const kind = st.kind?.startsWith("adapt") ? "adapt" : "new";
  const j = () => openJob(CUR!.ws);
  const steps: (() => unknown[])[] = [() => [use("start_ad_job", { kind, request: kind === "adapt" ? BIZ.adapt : st.photo !== "none" ? BIZ.requestPhoto : BIZ.request, ...(photoId() ? { media_id: photoId() } : {}), platform: "instagram_feed", ...BIZ.brief })]];
  if (st.stage === "brief") return steps;
  if ((st.photo ?? "none") !== "none") {
    steps.push(() => [use("use_photo", { media_id: photoId() })]);
    steps.push(() => [use("assess_photo", { asset_id: getJob(CUR!.ws, j()!.id)?.photo?.assetId ?? (/Asset (\S+?)[:.]/.exec(recs.at(-1)!.last)?.[1] ?? ""), composition: "placeholder (dry run) composition", light: "placeholder (dry run) light", color_texture: "placeholder texture", product_quality: "placeholder quality", distractions: "none", commercial_potential: "placeholder potential", improvements: "placeholder improvements", brand_fit: "placeholder fit" })]);
  }
  steps.push(() => [use("ask_concept_team", { question: "dry run: three concepts for this ad" })]);
  if (st.stage === "choose") return steps;
  if (kind === "adapt")
    steps.push(() => [use("propose_directions", { brief: "dry run: the same campaign, only the price changes", directions: [{ ...concept(["Same campaign", "the same idea as the delivered ad, kept", "the delivered ad with the new price"]), name: "Same campaign" }] })]);
  steps.push(() => [use("choose_direction", { directions_id: j()?.directionsId ?? "", index: 0, name: getDirections(CUR!.ws, j()?.directionsId ?? "")?.directions[0]?.name ?? "", reason: "dry run: the first, to walk the path" })]);
  steps.push(() => [use("choose_method", { methods: (st.photo ?? "none") === "none" ? ["code_environment", "creative_typography"] : ["local_processing", "creative_typography"], reason: "dry run: free methods only, to walk the path" })]);
  if (st.stage === "make") return steps;
  steps.push(() => [use("compose_layers", { format: st.format ?? "portrait", subject: "t17 ad", request: BIZ.request, rationale: "dry run placeholder rationale", directions_id: j()?.directionsId, doc: layers(st, st.doc ?? "ok", j()?.photo?.assetId ?? "") })]);
  if (st.fix) steps.push(() => [use("revise_layers", { subject: "t17 ad", rationale: "dry run: one change", changes: changes(st.fix!), fix_type: "composition" })]);
  return steps;
}

// ------------------------------------------------------------------------------------------------ one run
const HE = new Map(cardsFor("he").map((c) => [c.id, c.text]));
const IT = new Map(cardsFor("it").map((c) => [c.id, c.text]));
const MINE = L === "he" ? HE : IT;
const OTHER = L === "he" ? IT : HE;
const ALL_IDS = [...new Set([...HE.keys(), ...IT.keys()])];
function cardsIn(text: string) {
  return ALL_IDS.map((id) => ({ id, at: MINE.get(id) ? text.indexOf(MINE.get(id)!) : -1, other: OTHER.get(id) ? text.includes(OTHER.get(id)!) : false }))
    .filter((x) => x.at >= 0 || x.other)
    .sort((a, b) => a.at - b.at);
}
const STAGE_LOG: Record<State["stage"], string> = { brief: "open:brief", choose: "open:choose", make: "make", fix: "fix" };

async function runOne(label: string, card: string | null, st: State, variant: string) {
  const ws = `t17_${L}_${label.replace(/[^a-z0-9]/gi, "")}_${variant}`.slice(0, 60);
  if (variant === "off") delete process.env.TAMAR_GUIDANCE;
  else process.env.TAMAR_GUIDANCE = "apply";
  CUR = { st, ws };
  recs = [];
  step = 0;
  lastTool = "";
  clearChatNotes();
  const services = st.prices === 3 ? [BIZ.s1, ...BIZ.s3] : st.prices === 1 ? [BIZ.s1] : [];
  db().prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, BIZ.name, BIZ.description, L, Date.now() - 86_400_000 * 30, JSON.stringify({ services: services.map((s) => ({ ...s, notes: "" })), hours: "", address: "" }));
  (await import("../../server/upgrades/coreTexts")).initCoreTexts(ws, L);
  installTeam(ws);
  presetDelivery(ws, { platform: "instagram_feed" as never, format: (st.format ?? "portrait") as never });
  B.setCap("business_month", ws, 5, "T17 capture");
  const agents = listAgents(ws);
  names = new Map(agents.map((a) => [a.name, a.catalog_key ?? ""]));
  const designer = agents.find((a) => a.catalog_key === "designer")!;
  if (st.vl) updateVisualLanguage(ws, { colorRules: "dark ink and one signal orange; never more than two colours", typeHierarchy: "one heavy sans for the offer, the name small" }, "owner: T17 capture");
  if (st.earlier) {
    const old = saveUpload(ws, "earlier ad render", (await photoB64("good")), { from: "render" } as never) as { id: string };
    recordRound(ws, "earlier ad", old.id, []);
    db().prepare("UPDATE design_critiques SET created_at = ? WHERE workspace_id = ?").run(Date.now() - 86_400_000 * 10, ws);
  }
  if (st.kind?.startsWith("adapt")) {
    // An earlier delivered job of this business (its verified facts as they were), then the follow-up.
    const prior = startJob(ws, { kind: "new", request: BIZ.request, mediaId: "", brief: BIZ.brief });
    db().prepare("UPDATE ad_jobs SET status = 'done', created_at = ?, updated_at = ? WHERE id = ?").run(Date.now() - 86_400_000 * 5, Date.now() - 86_400_000 * 5, prior.id);
    if (st.kind === "adapt-price") {
      // The owner's business-details screen (routes/profile.ts -> saveProfile): structured, not read from words.
      const cur = getProfile(ws);
      saveProfile(ws, cur.about, { ...cur.profile, services: cur.profile.services.map((x, i) => (i === 0 ? { ...x, price: BIZ.newPrice } : x)) });
    }
  }
  const b64 = await photoB64(st.photo ?? "none");
  const photoId = () => /media:([A-Za-z0-9_-]{8,})/.exec(recs.find((r) => r.who === "designer")?.text ?? "")?.[1] ?? "";
  plan = walk(st, photoId);
  const err: string[] = [];
  try {
    const r1 = await runAgentTurn({ agent: designer, channel: "web", history: [], userText: st.kind?.startsWith("adapt") ? BIZ.adapt : b64 ? BIZ.requestPhoto : BIZ.request, ...(b64 ? { images: [{ mime: "image/jpeg", base64: b64 }] } : {}), byOwner: true });
    if (st.stage === "fix" && st.fix) {
      plan = [];
      step = 0;
      await runAgentTurn({ agent: designer, channel: "web", history: r1.appended, userText: BIZ.more, byOwner: true });
    }
  } catch (e) {
    err.push(String((e as Error).stack ?? e).slice(0, 600));
  }
  const ds = recs.filter((r) => r.who === "designer");
  let target: Rec | undefined;
  if (st.stage === "brief") target = ds.find((r) => r.after === "start_ad_job");
  else if (st.stage === "choose") target = ds.find((r) => r.after === "ask_concept_team");
  else if (st.stage === "make") target = ds.find((r) => r.stage === "make");
  else target = st.fix ? ds.filter((r) => r.stage === "fix").at(-1) : ds.find((r) => r.stage === "fix");
  const logs = (() => { try { return db().prepare("SELECT stage, mode, signals, card_ids, sent_ids, units, reason FROM design_guidance_log WHERE workspace_id = ? ORDER BY id").all(ws); } catch { return []; /* the log table is made on the first logged turn */ } })() as { stage: string; mode: string; signals: string; card_ids: string; sent_ids: string; units: string; reason: string }[];
  const log = logs.filter((l) => l.stage === STAGE_LOG[st.stage]).at(-1) ?? null;
  const inReq = target ? cardsIn(target.text) : [];
  const inLast = target ? cardsIn(target.last) : [];
  const job = openJob(ws) ?? (db().prepare("SELECT id, kind, status FROM ad_jobs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 1").get(ws) as { id: string; kind: string } | undefined);
  const tech = db().prepare("SELECT round, tech, judgement IS NOT NULL AS judged FROM design_critiques WHERE workspace_id = ? AND subject = 't17 ad' ORDER BY round").all(ws) as { round: number; tech: string; judged: number }[];
  const result = {
    label, card, variant, market: L, stage: st.stage, path: `chat (owner -> designer, web), final request at ${STAGE_LOG[st.stage]}`,
    state: st, job: job ? { kind: (job as { kind?: string }).kind } : null,
    target: target ? { n: target.n, stage: target.stage, after: target.after || "(turn start / restart)", images: target.images, chars: target.text.length, sha: target.sha } : null,
    log: log ? { mode: log.mode, signals: JSON.parse(log.signals), selected: JSON.parse(log.card_ids), sent: JSON.parse(log.sent_ids), units: JSON.parse(log.units), reason: log.reason } : null,
    cardsInRequest: inReq.map((x) => ({ id: x.id, local: x.at >= 0, otherMarketText: x.other })),
    cardsInNewest: inLast.map((x, i) => ({ id: x.id, position: i + 1 })),
    techRounds: tech.map((t) => ({ round: t.round, judged: !!t.judged, findings: (JSON.parse(t.tech) as { check: string; severity: string }[]).map((f) => `${f.severity}:${f.check}`) })),
    errors: err,
    ...(target ? {} : { trail: ds.map((r) => `${r.stage} after ${r.after || "-"}: ${r.last.slice(0, 300)}`) }),
  };
  if (target) fs.writeFileSync(path.join(OUT, `${label}.${variant}.request.json`), JSON.stringify(target.request, null, 1));
  return result;
}

const results: unknown[] = [];
for (const sc of S) {
  if (ONLY && !ONLY.includes(sc.g)) continue;
  for (const v of VARIANTS) {
    const st = v === "neg" ? sc.neg : sc.pos;
    const r = await runOne(sc.g, sc.card, st, v);
    results.push({ ...r, note: sc.note ?? "" });
    const got = (r.cardsInNewest as { id: string }[]).map((x) => x.id);
    console.log(`${sc.g} ${v.padEnd(3)} ${sc.card.padEnd(32)} ${got.includes(sc.card) ? "SENT " : "-    "} newest=[${got.join(",")}] sig=[${r.log?.signals.join(",") ?? ""}]${r.errors.length ? ` ERR ${r.errors[0].slice(0, 160)}` : ""}`);
  }
}
if (!ONLY) for (const c of COMPETE) {
  const r = await runOne(c.id, null, c.state, "pos");
  results.push(r);
  console.log(`${c.id} newest=[${(r.cardsInNewest as { id: string }[]).map((x) => x.id).join(",")}] sig=[${r.log?.signals.join(",") ?? ""}]`);
}
fs.writeFileSync(path.join(OUT, `results-${L}.json`), JSON.stringify(results, null, 1));
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
