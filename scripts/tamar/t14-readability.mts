/**
 * T14 A: readability-in-the-feed proof pack, Hebrew (Tamar) and Italian (Giada). No model, no network, no money.
 *
 * Every layer fixture goes through the REAL designer tool `compose_layers` (visualTools.ts renderDoc): schema repair →
 * code autofix (fixDoc) → compose (protected-product and cover check) → inspectPage in Chromium → techCheck (the T5
 * readability gate) → renderStill (the piece is saved as a draft production with its findings). The owner's closing
 * message is the real `jobStatusMessage` (ownerMessage.ts) on that piece. The "before autofix" verdict is the same
 * gate run on the document as written, so the autofix's effect is visible.
 *
 * Raw-HTML fixtures (render_still) use the real render_still measure and local fix (autofix.ts measure/localFix).
 * Export-resize fixtures (a 540 or 2160 canvas delivered as 1080) are measured directly with inspectPage + techCheck,
 * because compose_layers always draws on the delivered format's own size (it overrides width/height): the resize
 * branch of the gate (k = canvas / format) is real code but is not reached from the chat path. Said in the report.
 *
 * T22: render_still fixtures now go through the real renderStill (tools.ts: the same measure, local fix and gate as the
 * designer's render_still tool) with an ad job open, so the owner's message is the real jobStatusMessage there too; and
 * fixtures for the T22 gaps (story interface, a split price, quantity offers, the owner's reason naming the text).
 * T22_ONLY=1 runs only the fixtures whose name starts with "t22-".
 *
 * Usage: npx tsx scripts/tamar/t14-readability.mts [outDir]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const out = path.resolve(process.argv[2] ?? "docs/agents-audit/tamar/T14/readability");
const imgDir = path.join(out, "img");
fs.mkdirSync(imgDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t14rd-"));
process.env.ANTHROPIC_API_KEY = "dry-run-not-a-key";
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
const sharp = (await import("sharp")).default;
const L = await import("../../server/modules/visual/layers");
const { inspectPage, closeBrowser } = (await import("../../server/modules/studio/render")) as typeof import("../../server/modules/studio/render") & { closeBrowser?: () => Promise<void> };
const { techCheck, FORMAT_SPECS } = await import("../../server/modules/design/techCheck");
const { closeFixer, localFix, measure } = await import("../../server/modules/design/autofix");
const { putAsset, getAsset } = await import("../../server/modules/visual/assets");
const { installTeam } = await import("../../server/modules/team");
const { listAgents } = await import("../../server/modules/agents");
const { visualTools } = await import("../../server/modules/design/visualTools");
const { presetDelivery, startJob } = await import("../../server/modules/design/adJob");
const { jobStatusMessage, readabilityLine } = await import("../../server/modules/design/ownerMessage");
const { readabilityBlocks, readThresholds } = await import("../../server/modules/design/readability");
const { FEED_CSS_WIDTH } = await import("../../server/modules/visual/textSpacing");
const { pricesIn, discountsIn } = await import("../../server/precedence");

type Market = "he" | "it";
type Format = keyof typeof FORMAT_SPECS;
const BRAND: Record<Market, string> = { he: "קפה דוגמה", it: "Caffè Esempio" };
const FAM: Record<Market, string> = { he: "Heebo", it: "Inter Var" };

let wsN = 0;
async function business(m: Market, format: Format) {
  const ws = `ws_t14_${m}_${++wsN}`;
  db().prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)")
    .run(ws, BRAND[m], m === "he" ? "בית קפה שכונתי (עסק בדוי לבדיקה)" : "Bar di quartiere (attività fittizia di prova)", m, Date.now(), JSON.stringify({ services: [], hours: "", address: "" }));
  installTeam(ws);
  presetDelivery(ws, { platform: (format === "story" ? "instagram_story" : "instagram_feed") as never, format: format as never });
  const designer = listAgents(ws).find((a) => a.catalog_key === "designer")!;
  return { ws, designer };
}

// Synthetic pictures (generated here; no real photo, no person).
async function busyPhoto(ws: string, w: number, h: number) {
  const cells: string[] = [];
  let s = 7;
  const r = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 520; i++) {
    const x = r() * w, y = r() * h, rw = 20 + r() * 160, rh = 20 + r() * 160;
    const l = Math.round(r() * 255);
    cells.push(`<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${rw.toFixed(0)}" height="${rh.toFixed(0)}" fill="rgb(${l},${Math.round(l * 0.85)},${Math.round(l * 0.7)})" transform="rotate(${(r() * 60 - 30).toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)})"/>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#7a6a58"/>${cells.join("")}</svg>`;
  return (await putAsset(ws, await sharp(Buffer.from(svg)).png().toBuffer(), { origin: "upload", parents: [], note: "T14 synthetic busy background" } as never)).id;
}
async function productCutout(ws: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect x="210" y="40" width="180" height="140" rx="20" fill="#2f4f3a"/><rect x="120" y="160" width="360" height="600" rx="90" fill="#3f6b4c"/><rect x="170" y="360" width="260" height="200" rx="16" fill="#f1e6cf"/></svg>`;
  return (await putAsset(ws, await sharp(Buffer.from(svg)).png().toBuffer(), { origin: "upload", parents: [], note: "T14 synthetic product cut-out" } as never)).id;
}

/**
 * The fixtures' prices are registered as the business's own (profile services), so the offer check (a price the
 * business does not have blocks "ready") does not mix into the readability verdicts. Discounts likewise.
 */
function knownPrices(ws: string, m: Market, doc: unknown) {
  const texts: string[] = [];
  const walk = (x: unknown) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === "object") { const o = x as Record<string, unknown>; if (typeof o.text === "string") texts.push(o.text); Object.values(o).forEach(walk); } };
  walk(doc);
  const all = texts.join("\n");
  const nums = [...new Set(pricesIn(all))];
  const disc = [...new Set(discountsIn(all))];
  const cur = m === "he" ? "₪" : "€";
  const services = nums.map((n, i) => ({ name: `item ${i + 1}`, price: `${String(n).replace(".", m === "it" ? "," : ".")} ${cur}`, duration: "", notes: disc.length ? (m === "he" ? `${disc[0]}% הנחה` : `sconto ${disc[0]}%`) : "" }));
  db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services, hours: "", address: "", otherPolicies: disc.map((d) => (m === "he" ? `${d}% הנחה` : `sconto ${d}%`)).join("; ") }), ws);
}

const T = (m: Market) => (id: string, box: number[], text: string, size: number, x: Record<string, unknown> = {}) => ({ id, kind: "text", box, text, size, lang: m, family: FAM[m], fill: "#141414", weight: 500, ...x });

type Fx = {
  name: string;
  market: Market;
  format: Format;
  covers: string[]; // what it demonstrates
  path: "compose_layers" | "render_still" | "direct";
  doc?: (ws: string) => Promise<Record<string, unknown>>;
  html?: string;
  canvas?: { w: number; h: number };
};

const he = T("he"), it = T("it");
const FX: Fx[] = [
  // --- effective size after transforms ------------------------------------------------------------------------
  { name: "he-transforms", market: "he", format: "portrait", path: "compose_layers", covers: ["effective size: group scale", "effective size: layer scale", "price inside a scaled group"],
    doc: async () => ({ background: "#F4EFE6", layers: [
      he("h", [80, 100, 920, 160], "בוקר של שבת", 110, { weight: 800, role: "headline" }),
      { id: "g", kind: "group", box: [80, 420, 920, 300], scale: 0.6, anchor: { x: 1, y: 0 }, children: [he("msg", [0, 0, 920, 70], "קרואסון חמאה וקפה הפוך", 44, { role: "message" }), he("price", [0, 110, 920, 70], "רק ב-29 ₪", 44, { role: "price", weight: 700 })] },
      he("note", [80, 900, 920, 60], "כל יום משש בבוקר", 40, { scale: 0.8, anchor: { x: 1, y: 0 }, role: "message" }),
      he("brand", [80, 1180, 920, 70], BRAND.he, 40, { role: "brand", weight: 700 }),
    ] }) },
  { name: "it-transforms", market: "it", format: "portrait", path: "compose_layers", covers: ["effective size: group scale", "effective size: layer scale", "price inside a scaled group"],
    doc: async () => ({ background: "#F4EFE6", layers: [
      it("h", [80, 100, 920, 160], "Colazione al bar", 104, { weight: 800, role: "headline" }),
      { id: "g", kind: "group", box: [80, 420, 920, 300], scale: 0.6, anchor: { x: 0, y: 0 }, children: [it("msg", [0, 0, 920, 70], "Cornetto e cappuccino", 44, { role: "message" }), it("price", [0, 110, 920, 70], "a soli 2,80 €", 44, { role: "price", weight: 700 })] },
      it("note", [80, 900, 920, 60], "Tutti i giorni dalle 7", 40, { scale: 0.8, anchor: { x: 0, y: 0 }, role: "message" }),
      it("brand", [80, 1180, 920, 70], BRAND.it, 40, { role: "brand", weight: 700 }),
    ] }) },
  { name: "he-fit-autoshrink", market: "he", format: "post", path: "compose_layers", covers: ["effective size: fit/auto-shrink (fit: box)", "terms role"],
    doc: async () => ({ background: "#F4EFE6", layers: [
      he("h", [80, 100, 920, 180], "סדנת לאטה ארט", 110, { weight: 800, role: "headline" }),
      he("terms", [80, 820, 420, 50], "ההרשמה מראש, מספר המקומות מוגבל, בכפוף לתקנון", 80, { fit: "box", wrap: "manual", role: "terms" }),
      he("cta", [80, 920, 920, 70], "הרשמה בקישור שבביו", 44, { role: "cta", weight: 700 }),
    ] }) },
  { name: "it-fit-autoshrink", market: "it", format: "post", path: "compose_layers", covers: ["effective size: fit/auto-shrink (fit: box)", "cta role"],
    doc: async () => ({ background: "#F4EFE6", layers: [
      it("h", [80, 100, 920, 180], "Corso di latte art", 100, { weight: 800, role: "headline" }),
      it("cta", [80, 820, 400, 50], "Prenota al numero 055 123 4567 entro venerdì", 80, { fit: "box", wrap: "manual", role: "cta" }),
      it("msg", [80, 920, 920, 70], "Posti limitati, iscrizione obbligatoria", 40, { role: "message" }),
    ] }) },
  // --- export resize (direct gate: compose_layers always draws at the format size) ------------------------------
  { name: "he-export-540", market: "he", format: "portrait", path: "direct", canvas: { w: 540, h: 675 }, covers: ["export resize: a 540x675 canvas delivered as 1080x1350 (k = 0.5)"],
    doc: async () => ({ background: "#F4EFE6", layers: [he("h", [40, 50, 460, 80], "בוקר טוב", 55, { weight: 800 }), he("a", [40, 300, 460, 30], "קפה ומאפה ב-19 ₪", 13, { role: "price" }), he("b", [40, 400, 460, 30], "פתוח כל יום משש", 16)] }) },
  { name: "it-export-2160", market: "it", format: "portrait", path: "direct", canvas: { w: 2160, h: 2700 }, covers: ["export resize: a 2160x2700 master delivered as 1080x1350 (k = 2)"],
    doc: async () => ({ background: "#F4EFE6", layers: [it("h", [160, 200, 1840, 320], "Buongiorno", 210, { weight: 800 }), it("a", [160, 900, 1840, 80], "Cornetto e caffè a 2,50 €", 48, { role: "price" }), it("b", [160, 1200, 1840, 90], "Aperti tutti i giorni dalle 7", 64)] }) },
  // --- overlaps ------------------------------------------------------------------------------------------------
  { name: "he-overlap-text", market: "he", format: "portrait", path: "compose_layers", covers: ["overlap: text over text"],
    doc: async () => ({ background: "#F4EFE6", layers: [
      he("h", [80, 300, 920, 160], "קפה קר בקיץ", 120, { weight: 800, role: "headline" }),
      he("price", [80, 340, 920, 80], "רק 16 ₪", 64, { role: "price", weight: 700, fill: "#8a2d1d" }),
      he("brand", [80, 1180, 920, 70], BRAND.he, 40, { role: "brand", weight: 700 }),
    ] }) },
  { name: "it-overlap-product", market: "it", format: "portrait", path: "compose_layers", covers: ["overlap: text over the protected product"],
    doc: async (ws) => ({ background: "#E9E2D3", layers: [
      { id: "product", kind: "image", assetId: await productCutout(ws), box: [240, 330, 600, 800], fit: "contain", protected: true },
      it("h", [80, 80, 920, 160], "Il nostro olio", 100, { weight: 800, role: "headline" }),
      it("price", [180, 700, 720, 90], "Bottiglia 0,75 l a 14,90 €", 56, { role: "price", weight: 700, fill: "#141414" }),
    ] }) },
  { name: "he-overlap-product-heavy", market: "he", format: "portrait", path: "compose_layers", covers: ["overlap: heavy type over the protected product (cover check)"],
    doc: async (ws) => ({ background: "#E9E2D3", layers: [
      { id: "product", kind: "image", assetId: await productCutout(ws), box: [240, 330, 600, 800], fit: "contain", protected: true },
      he("h", [80, 80, 920, 160], "השמן שלנו", 100, { weight: 800, role: "headline" }),
      he("price", [140, 640, 800, 260], "רק 49 ₪", 190, { role: "price", weight: 900, fill: "#C0392B", wrap: "manual" }),
    ] }) },
  { name: "he-clip-canvas", market: "he", format: "portrait", path: "compose_layers", covers: ["overlap: text clipped by the canvas"],
    doc: async () => ({ background: "#F4EFE6", layers: [
      he("h", [80, 100, 920, 160], "מבצע סוף שבוע", 110, { weight: 800, role: "headline" }),
      he("cta", [500, 700, 900, 80], "הזמינו עכשיו באתר", 64, { role: "cta", weight: 700, wrap: "manual" }),
      he("brand", [80, 1180, 920, 70], BRAND.he, 40, { role: "brand", weight: 700 }),
    ] }) },
  { name: "it-story-safe-area", market: "it", format: "story", path: "compose_layers", covers: ["text under the story's interface (safe area)", "1080x1920 story"],
    doc: async () => ({ background: "#F4EFE6", layers: [
      it("price", [80, 90, 920, 90], "Aperitivo a 8 €", 64, { role: "price", weight: 700 }),
      it("h", [80, 700, 920, 200], "Venerdì sera", 120, { weight: 800, role: "headline" }),
      it("cta", [80, 1700, 920, 80], "Prenota al bancone", 56, { role: "cta", weight: 700 }),
    ] }) },
  { name: "he-story-safe-area", market: "he", format: "story", path: "compose_layers", covers: ["text under the story's interface (safe area)", "1080x1920 story"],
    doc: async () => ({ background: "#F4EFE6", layers: [
      he("h", [80, 700, 920, 200], "ערב ג'אז", 130, { weight: 800, role: "headline" }),
      he("price", [80, 1720, 920, 90], "כניסה 40 ₪", 64, { role: "price", weight: 700 }),
    ] }) },
  // --- contrast against the real pixels ------------------------------------------------------------------------
  { name: "he-busy-photo", market: "he", format: "portrait", path: "compose_layers", covers: ["contrast on a busy photo (real pixels)", "a scrim that passes"],
    doc: async (ws) => ({ background: "#333333", layers: [
      { id: "photo", kind: "image", assetId: await busyPhoto(ws, 1080, 1350), box: [0, 0, 1080, 1350], fit: "cover" },
      he("h", [80, 120, 920, 160], "פתחנו סניף חדש", 96, { weight: 800, fill: "#FFFFFF", role: "headline" }),
      he("msg", [80, 520, 920, 70], "קפה, מאפים וארוחות בוקר", 44, { fill: "#FFFFFF", role: "message" }),
      { id: "card", kind: "shape", shape: "rect", box: [60, 1020, 960, 180], fill: "#141414", radius: 24 },
      he("price", [100, 1060, 880, 90], "ארוחת בוקר ב-59 ₪", 56, { fill: "#FFFFFF", role: "price", weight: 700 }),
    ] }) },
  { name: "it-busy-photo", market: "it", format: "portrait", path: "compose_layers", covers: ["contrast on a busy photo (real pixels)", "a scrim that passes"],
    doc: async (ws) => ({ background: "#333333", layers: [
      { id: "photo", kind: "image", assetId: await busyPhoto(ws, 1080, 1350), box: [0, 0, 1080, 1350], fit: "cover" },
      it("h", [80, 120, 920, 160], "Nuova apertura", 96, { weight: 800, fill: "#FFFFFF", role: "headline" }),
      it("msg", [80, 520, 920, 70], "Caffè, dolci e colazioni", 44, { fill: "#FFFFFF", role: "message" }),
      { id: "card", kind: "shape", shape: "rect", box: [60, 1020, 960, 180], fill: "#141414", radius: 24 },
      it("price", [100, 1060, 880, 90], "Colazione a 6,50 €", 56, { fill: "#FFFFFF", role: "price", weight: 700 }),
    ] }) },
  // --- weight --------------------------------------------------------------------------------------------------
  { name: "he-weights", market: "he", format: "portrait", path: "compose_layers", covers: ["hairline weight (100)", "light weight (300)"],
    doc: async () => ({ background: "#F4EFE6", layers: [
      he("h", [80, 100, 920, 160], "תפריט ערב", 110, { weight: 800, role: "headline" }),
      he("thin", [80, 500, 920, 70], "מנות ערב מהמטבח הפתוח", 44, { weight: 100, role: "message" }),
      he("light", [80, 700, 920, 60], "בכל ימות השבוע מהשעה שש", 30, { weight: 300, role: "message" }),
      he("price", [80, 900, 920, 80], "מנה ראשונה מ-42 ₪", 56, { weight: 100, role: "price" }),
    ] }) },
  { name: "it-weights", market: "it", format: "portrait", path: "compose_layers", covers: ["hairline weight (wght 100)", "light weight (wght 300)"],
    doc: async () => ({ background: "#F4EFE6", layers: [
      it("h", [80, 100, 920, 160], "Menù della sera", 104, { weight: 800, role: "headline" }),
      it("thin", [80, 500, 920, 70], "Piatti dalla cucina a vista", 44, { weight: 100, axes: { wght: 100 }, role: "message" }),
      it("light", [80, 700, 920, 60], "Tutti i giorni dalle diciotto", 30, { weight: 300, axes: { wght: 300 }, role: "message" }),
      it("price", [80, 900, 920, 80], "Antipasti da 9 €", 56, { weight: 100, axes: { wght: 100 }, role: "price" }),
    ] }) },
  // --- direction -----------------------------------------------------------------------------------------------
  { name: "he-bidi-layers", market: "he", format: "portrait", path: "compose_layers", covers: ["Hebrew RTL with numerals, ₪, Latin words and punctuation (layer engine isolates them)"],
    doc: async () => ({ background: "#F4EFE6", layers: [
      he("h", [80, 90, 920, 150], "מבצע חנוכה!", 104, { weight: 800, role: "headline" }),
      he("p1", [80, 330, 920, 80], "2 סופגניות ב-18 ₪, עד 31.12.", 48, { role: "price", weight: 700 }),
      he("p2", [80, 470, 920, 80], "פתוח א׳–ה׳, 07:00–13:00", 48, { role: "contact" }),
      he("p3", [80, 610, 920, 140], "הזמנות ב-WhatsApp או ב-Instagram (@cafe_demo).", 44, { role: "cta" }),
      he("p4", [80, 820, 920, 80], "Espresso כפול: 12₪ בלבד; 20% הנחה לסטודנטים.", 44, { role: "message" }),
    ] }) },
  { name: "he-bidi-raw-html", market: "he", format: "portrait", path: "render_still", covers: ["Hebrew bidi fault in raw HTML (no isolation): a reversed time range, a split price"],
    html: `<div style="position:absolute;inset:0;background:#F4EFE6;font-family:Heebo;direction:rtl;color:#141414;padding:80px"><h1 style="font-size:104px;margin:0 0 80px;font-weight:800">שעות חדשות</h1><p style="font-size:52px;margin:0 0 40px">פתוח 09:00–13:00 בימי שישי</p><p style="font-size:52px;margin:0 0 40px;width:520px">ארוחת בוקר זוגית רק 89 ₪ כולל שתייה</p><p style="font-size:48px;margin:0">הזמנות: WhatsApp 050-1234567</p></div>` },
  { name: "it-typography-layers", market: "it", format: "portrait", path: "compose_layers", covers: ["Italian LTR with €, decimals, apostrophes (straight and curly), a time range"],
    doc: async () => ({ background: "#F4EFE6", layers: [
      it("h", [80, 90, 920, 150], "L’offerta dell’estate", 92, { weight: 800, role: "headline" }),
      it("p1", [80, 330, 560, 140], "Due caffè e un cornetto a soli 3,50 €", 48, { role: "price", weight: 700 }),
      it("p2", [80, 560, 920, 80], "Dall'1 al 15 luglio, ore 8:30–12:30", 44, { role: "contact" }),
      it("p3", [80, 700, 920, 80], "Sconto del 20% — solo 12,90 €", 48, { role: "price" }),
      it("p4", [80, 840, 920, 80], "Un po’ di dolcezza all’italiana", 44, { role: "message" }),
    ] }) },
  { name: "it-price-raw-html", market: "it", format: "portrait", path: "render_still", covers: ["Italian price split over two lines in raw HTML (the € alone on the next line)"],
    html: `<div style="position:absolute;inset:0;background:#F4EFE6;font-family:'Inter Var',Inter;color:#141414;padding:80px"><h1 style="font-size:100px;margin:0 0 80px;font-weight:800">L'aperitivo</h1><p style="font-size:56px;margin:0 0 40px;width:470px">Spritz e stuzzichini 12,90 €</p><p style="font-size:48px;margin:0">Dalle 18:00 alle 21:00</p></div>` },
  // --- T22 ----------------------------------------------------------------------------------------------------
  // Story interface: the price inside a group (the code autofix moves only top-level text boxes), so it stays covered.
  { name: "t22-he-story-grouped-price", market: "he", format: "story", path: "compose_layers", covers: ["T22: price under the story's interface that the autofix cannot move (inside a group)", "owner's reason names the price"],
    doc: async () => ({ background: "#F4EFE6", layers: [
      he("h", [80, 700, 920, 200], "ערב ג'אז", 130, { weight: 800, role: "headline" }),
      { id: "g", kind: "group", box: [80, 1660, 920, 200], children: [he("price", [0, 20, 920, 90], "כניסה 40 ₪", 64, { role: "price", weight: 700 }), he("cta", [0, 110, 920, 70], "הזמנה בקישור בביו", 48, { role: "cta" })] },
    ] }) },
  { name: "t22-it-story-grouped-cta", market: "it", format: "story", path: "compose_layers", covers: ["T22: call to action under the story's interface that the autofix cannot move (inside a group)", "owner's reason names the CTA"],
    doc: async () => ({ background: "#F4EFE6", layers: [
      it("h", [80, 700, 920, 200], "Venerdì jazz", 120, { weight: 800, role: "headline" }),
      { id: "g", kind: "group", box: [80, 1660, 920, 200], children: [it("price", [0, 20, 920, 90], "Ingresso 8 €", 64, { role: "price", weight: 700 }), it("cta", [0, 110, 920, 70], "Prenota al bancone", 48, { role: "cta" })] },
    ] }) },
  // Story interface in raw HTML (render_still: the local fix does not move boxes).
  { name: "t22-he-story-raw-html", market: "he", format: "story", path: "render_still", covers: ["T22: raw-HTML story with the price and the call to action under the interface"],
    html: `<div style="position:absolute;inset:0;background:#F4EFE6;font-family:Heebo;direction:rtl;color:#141414"><h1 style="position:absolute;top:760px;right:80px;left:80px;font-size:120px;margin:0;font-weight:800">ערב ג'אז</h1><p style="position:absolute;top:1700px;right:80px;left:80px;font-size:60px;margin:0;font-weight:700">כניסה <span style="white-space:nowrap">40 ₪</span> · הזמנה בביו</p></div>` },
  { name: "t22-it-story-raw-html", market: "it", format: "story", path: "render_still", covers: ["T22: raw-HTML story with the price under the interface (top)"],
    html: `<div style="position:absolute;inset:0;background:#F4EFE6;font-family:'Inter Var',Inter;color:#141414"><p style="position:absolute;top:110px;left:80px;right:80px;font-size:60px;margin:0;font-weight:700">Aperitivo a <span style="white-space:nowrap">8 €</span></p><h1 style="position:absolute;top:760px;left:80px;right:80px;font-size:120px;margin:0;font-weight:800">Venerdì sera</h1></div>` },
  // Split price that the local fix cannot keep together (a line break inside it), and the false-positive guard.
  { name: "t22-it-price-split-br", market: "it", format: "portrait", path: "render_still", covers: ["T22: price broken by a <br> (number and € on two lines): blocks, the local fix cannot join it"],
    html: `<div style="position:absolute;inset:0;background:#F4EFE6;font-family:'Inter Var',Inter;color:#141414;padding:80px"><h1 style="font-size:100px;margin:0 0 80px;font-weight:800">L'aperitivo</h1><p style="font-size:64px;margin:0;font-weight:700">Spritz 12,90<br>€</p></div>` },
  { name: "t22-he-price-split-br", market: "he", format: "portrait", path: "render_still", covers: ["T22: Hebrew price broken by a <br> (89 and ₪ on two lines)"],
    html: `<div style="position:absolute;inset:0;background:#F4EFE6;font-family:Heebo;direction:rtl;color:#141414;padding:80px"><h1 style="font-size:104px;margin:0 0 80px;font-weight:800">ארוחת בוקר</h1><p style="font-size:64px;margin:0;font-weight:700">זוגית 89<br>₪</p></div>` },
  { name: "t22-he-price-two-sizes", market: "he", format: "portrait", path: "render_still", covers: ["T22 guard: a price set in two sizes on one baseline (420 large, ₪ small) is NOT a split"],
    html: `<div style="position:absolute;inset:0;background:#F4EFE6;font-family:Heebo;direction:rtl;color:#141414;padding:80px"><h1 style="font-size:96px;margin:0 0 80px;font-weight:800">סדנה זוגית</h1><p style="margin:0;font-weight:800"><span style="font-size:220px">420</span> <span style="font-size:60px">₪</span></p></div>` },
  { name: "t22-it-price-two-sizes", market: "it", format: "portrait", path: "render_still", covers: ["T22 guard: a price in two sizes on one baseline (12,90 large, € small) is NOT a split"],
    html: `<div style="position:absolute;inset:0;background:#F4EFE6;font-family:'Inter Var',Inter;color:#141414;padding:80px"><h1 style="font-size:96px;margin:0 0 80px;font-weight:800">Il tagliando</h1><p style="margin:0;font-weight:800"><span style="font-size:200px">45</span><span style="font-size:60px">,00 €</span></p></div>` },
  // Overlap that the local fix cannot resolve (raw HTML): the owner's reason names the two texts.
  { name: "t22-he-overlap-raw-html", market: "he", format: "portrait", path: "render_still", covers: ["T22: two texts on top of each other (raw HTML): the owner reads which"],
    html: `<div style="position:absolute;inset:0;background:#F4EFE6;font-family:Heebo;direction:rtl;color:#141414"><h1 style="position:absolute;top:300px;right:80px;left:80px;font-size:120px;margin:0;font-weight:800">קפה קר בקיץ</h1><p style="position:absolute;top:330px;right:80px;left:80px;font-size:64px;margin:0;font-weight:700;color:#8a2d1d">רק <span style="white-space:nowrap">16 ₪</span></p></div>` },
  { name: "t22-it-overlap-raw-html", market: "it", format: "portrait", path: "render_still", covers: ["T22: two texts on top of each other (raw HTML): the owner reads which"],
    html: `<div style="position:absolute;inset:0;background:#F4EFE6;font-family:'Inter Var',Inter;color:#141414"><h1 style="position:absolute;top:300px;left:80px;right:80px;font-size:120px;margin:0;font-weight:800">Caffè freddo</h1><p style="position:absolute;top:330px;left:80px;right:80px;font-size:64px;margin:0;font-weight:700;color:#8a2d1d">Solo <span style="white-space:nowrap">3 €</span></p></div>` },
  // Covered product (Italian counterpart of he-overlap-product-heavy): the owner reads which text covers it.
  { name: "t22-it-overlap-product-heavy", market: "it", format: "portrait", path: "compose_layers", covers: ["T22: heavy price over the protected product: the owner reads which text covers it"],
    doc: async (ws) => ({ background: "#E9E2D3", layers: [
      { id: "product", kind: "image", assetId: await productCutout(ws), box: [240, 330, 600, 800], fit: "contain", protected: true },
      it("h", [80, 80, 920, 160], "Il nostro olio", 100, { weight: 800, role: "headline" }),
      it("price", [140, 640, 800, 260], "Solo 14 €", 170, { role: "price", weight: 900, fill: "#141414", wrap: "manual" }),
    ] }) },
].filter((f) => process.env.T22_ONLY !== "1" || f.name.startsWith("t22-"));

type RunOut = { text: string; font: number; eff: number | undefined; xh: number | null | undefined; wght: number | undefined; contrast: number | null; box: number[]; role: string; lines: number | undefined };
const runsOf = (ins: Awaited<ReturnType<typeof inspectPage>>): RunOut[] =>
  ins.runs.map((r) => ({ text: r.text, font: Math.round(r.size * 10) / 10, eff: r.eff, xh: r.xh, wght: r.wght, contrast: r.contrast, box: [r.box.x0, r.box.y0, r.box.x1, r.box.y1].map((v) => Math.round(v)), role: r.trole || "", lines: r.lines }));
const verdict = (tech: { severity: string }[]) => (tech.some((f) => f.severity === "block") ? "draft" : tech.some((f) => f.severity === "warn") ? "warning" : "ready-eligible");
const READ = new Set(["legibility", "contrast", "overflow", "overlap", "rtl", "safe_zone", "spacing", "resolution", "price_split"]);
const rel = (f: { check: string; severity: string; detail: string }[]) => f.filter((x) => READ.has(x.check)).map((x) => `${x.severity} ${x.check}: ${x.detail}`);

async function phone(png: Buffer, file: string) {
  await sharp(png).resize({ width: FEED_CSS_WIDTH }).png().toFile(path.join(imgDir, file));
}

const results: Record<string, unknown>[] = [];
for (const f of FX) {
  const spec = FORMAT_SPECS[f.format];
  const th = readThresholds(spec.w, spec.h);
  const row: Record<string, unknown> = { name: f.name, market: f.market, format: `${f.format} ${spec.w}x${spec.h}`, path: f.path, covers: f.covers, thresholds: { min: th.min, target: th.target, feedCssWidth: FEED_CSS_WIDTH } };
  try {
    if (f.path === "compose_layers") {
      const b = await business(f.market, f.format);
      const doc = { width: spec.w, height: spec.h, ...(await f.doc!(b.ws)) };
      knownPrices(b.ws, f.market, doc);
      // Before autofix: the same gate on the document as written.
      const parsed = L.LayerDoc.parse(doc);
      const ins0 = await inspectPage(L.compile(b.ws, parsed).html, spec.w, spec.h, { prepare: L.FIT_AND_PROBE });
      const tech0 = techCheck(ins0, { w: spec.w, h: spec.h }, f.format, { intent: L.checkIntent(parsed), brandName: BRAND[f.market] });
      fs.writeFileSync(path.join(imgDir, `${f.name}.before.png`), ins0.image);
      await phone(ins0.image, `${f.name}.before.phone.png`);
      // The real tool, with an ad job open (method chosen) so the owner's closing message can be written.
      const job = startJob(b.ws, { request: "T14 readability fixture", mediaId: "", brief: { sells: "x", audience: "x", goal: "x", stopper: "unknown", desire: "unknown", unique: "unknown" }, format: f.format as never });
      db().prepare("UPDATE ad_jobs SET method = ? WHERE id = ?").run(JSON.stringify({ methods: ["creative_typography"], reason: "T14 fixture", paidReason: "", whyNotFree: "", at: 0 }), job.id);
      const tools = visualTools(b.ws, b.designer.id, { take: () => null });
      const tool = tools.find((t) => t.name === "compose_layers")!;
      const result = String(await (tool as unknown as { run: (i: unknown) => Promise<string> }).run({ format: f.format, subject: f.name, request: "T14 readability fixture", rationale: "T14 fixture: measure readability in the feed", doc }));
      const assetId = /layered asset (\S+?)\)/.exec(result)?.[1];
      const pieceId = /piece (p_\S+?|\S+?), picture/.exec(result)?.[1];
      const final = assetId ? getAsset(b.ws, assetId)!.data : null;
      if (final) { fs.writeFileSync(path.join(imgDir, `${f.name}.png`), final); await phone(final, `${f.name}.phone.png`); }
      const crit = db().prepare("SELECT tech FROM design_critiques WHERE workspace_id = ? ORDER BY rowid DESC LIMIT 1").get(b.ws) as { tech: string } | undefined;
      const tech1 = crit ? (JSON.parse(crit.tech) as { check: string; severity: string; detail: string }[]) : [];
      // The document as the autofix left it (read back through the designer's own read_layers tool), measured again.
      const ids = ((doc as { layers: { id: string }[] }).layers).map((l) => l.id);
      const read = tools.find((t) => t.name === "read_layers") as unknown as { run: (i: unknown) => Promise<string> };
      const fixedLayers = JSON.parse((await read.run({ subject: f.name, ids })).split("\n")[0]);
      const ins1 = await inspectPage(L.compile(b.ws, L.LayerDoc.parse({ ...doc, layers: fixedLayers })).html, spec.w, spec.h, { prepare: L.FIT_AND_PROBE });
      const owner = await jobStatusMessage(b.ws, { close: true, showCost: false });
      const autofix = /Fixed in code before measuring[^:]*: (.*?)\.\n/s.exec(result)?.[1] ?? "nothing";
      Object.assign(row, {
        measuredBefore: runsOf(ins0),
        gateBefore: { verdict: verdict(tech0.filter((x) => READ.has(x.check))), findings: rel(tech0) },
        autofix,
        measuredAfter: runsOf(ins1),
        gateAfter: { verdict: verdict(tech1.filter((x) => READ.has(x.check))), findings: rel(tech1), readabilityBlocks: readabilityBlocks(tech1) },
        designerSees: result.replace(/⟦see:[^⟧]+⟧/g, "[her render, attached as an image]"),
        ownerMessage: owner?.text ?? "",
        pieceId,
        images: { before: `img/${f.name}.before.png`, beforePhone: `img/${f.name}.before.phone.png`, after: final ? `img/${f.name}.png` : null, afterPhone: final ? `img/${f.name}.phone.png` : null },
      });
    } else if (f.path === "render_still") {
      const m0 = await measure(f.market, f.format, f.html!, undefined, {});
      // T22: the real renderStill (tools.ts: local fix, measure, gate, saved as a draft piece) in an open ad job, so the
      // owner's message below is the real jobStatusMessage on that piece.
      const b = await business(f.market, f.format);
      knownPrices(b.ws, f.market, { layers: [{ text: m0.ins.runs.map((r) => r.text).join(" ") }] });
      const job = startJob(b.ws, { request: "T14 readability fixture", mediaId: "", brief: { sells: "x", audience: "x", goal: "x", stopper: "unknown", desire: "unknown", unique: "unknown" }, format: f.format as never });
      db().prepare("UPDATE ad_jobs SET method = ? WHERE id = ?").run(JSON.stringify({ methods: ["creative_typography"], reason: "T14 fixture", paidReason: "", whyNotFree: "", at: 0 }), job.id);
      const { renderStill } = await import("../../server/modules/design/tools");
      const still = await renderStill(b.ws, b.designer.id, { format: f.format, html: f.html!, subject: f.name, request: "T14 readability fixture", rationale: "T14 fixture: measure readability in the feed" });
      const stillOwner = await jobStatusMessage(b.ws, { close: true, showCost: false });
      fs.writeFileSync(path.join(imgDir, `${f.name}.before.png`), m0.ins.image);
      await phone(m0.ins.image, `${f.name}.before.phone.png`);
      const fx = await localFix(f.market, f.format, f.html!, {});
      const m1 = await measure(f.market, f.format, fx.html, undefined, {});
      fs.writeFileSync(path.join(imgDir, `${f.name}.png`), m1.ins.image);
      await phone(m1.ins.image, `${f.name}.phone.png`);
      const blocks = readabilityBlocks(m1.tech);
      Object.assign(row, {
        measuredBefore: runsOf(m0.ins),
        bidi: (m0.ins.bidi ?? []).map((x) => ({ logical: x.logical.replace(/\n/g, " / "), screenLinesLtr: x.lines })),
        gateBefore: { verdict: verdict(m0.tech.filter((x) => READ.has(x.check))), findings: rel(m0.tech) },
        autofix: fx.applied.length ? fx.applied.join("; ") : "nothing",
        gateAfter: { verdict: verdict(m1.tech.filter((x) => READ.has(x.check))), findings: rel(m1.tech), readabilityBlocks: blocks },
        designerSeesFindings: still.tech.map((x) => `[${x.severity}] ${x.check}: ${x.detail}`),
        ownerMessage: stillOwner?.text ?? "",
        ownerMessageNote: "render_still: the real renderStill on an open ad job, then the real jobStatusMessage on that piece",
        images: { before: `img/${f.name}.before.png`, beforePhone: `img/${f.name}.before.phone.png`, after: `img/${f.name}.png`, afterPhone: `img/${f.name}.phone.png` },
      });
    } else {
      const b = await business(f.market, f.format);
      const doc = L.LayerDoc.parse({ width: f.canvas!.w, height: f.canvas!.h, ...(await f.doc!(b.ws)) });
      const ins = await inspectPage(L.compile(b.ws, doc).html, f.canvas!.w, f.canvas!.h, { prepare: L.FIT_AND_PROBE });
      const tech = techCheck(ins, f.canvas!, f.format, { intent: L.checkIntent(doc), brandName: BRAND[f.market] }).filter((x) => x.check !== "format");
      fs.writeFileSync(path.join(imgDir, `${f.name}.png`), ins.image);
      await phone(ins.image, `${f.name}.phone.png`);
      const blocks = readabilityBlocks(tech);
      Object.assign(row, {
        canvas: f.canvas,
        measuredBefore: runsOf(ins),
        gateBefore: { verdict: verdict(tech.filter((x) => READ.has(x.check))), findings: rel(tech) },
        autofix: "not applied (direct gate measurement; compose_layers always draws at the format size, so this canvas never reaches the code autofix)",
        gateAfter: null,
        ownerMessage: blocks.length ? readabilityLine(f.market, blocks) : "(no blocking finding)",
        ownerMessageNote: "the owner line ownerMessage.ts writes for these findings (readabilityLine)",
        images: { before: `img/${f.name}.png`, beforePhone: `img/${f.name}.phone.png`, after: null, afterPhone: null },
      });
    }
    console.log(`OK ${f.name}: ${(row.gateBefore as { verdict: string }).verdict} → ${(row.gateAfter as { verdict: string } | null)?.verdict ?? "-"}`);
  } catch (e) {
    row.error = (e as Error).stack ?? String(e);
    console.log(`FAIL ${f.name}: ${(e as Error).message}`);
  }
  results.push(row);
}
fs.writeFileSync(path.join(out, "fixtures.json"), JSON.stringify({ generated: "scripts/tamar/t14-readability.mts (local, no model, no network)", engine: "Chromium via playwright-core (server/modules/studio/render.ts inspectPage); gate: server/modules/design/techCheck.ts + readability.ts", fixtures: results }, null, 1));
await closeBrowser?.();
await closeFixer();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
