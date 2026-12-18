/**
 * Tamar track T2: visual evidence of WIRING AND ENGINE ONLY. Not Tamar's or Giada's work, and no model call.
 *
 * Two example businesses from the repo's fixtures (scripts/studio-lab/phase7d7/businesses.ts: "bakery" in Hebrew,
 * "pizza" in Italian; neither is a learning sketch nor a certification brief). For each, the same render engine and
 * the same dimensions draw two SCRIPTED layer documents written here by hand:
 *   source  the shape the scripted off-path walk produces (a big headline, the price as small print);
 *   guided  the same material after the decision cards that fire for this business under TAMAR_GUIDANCE=apply
 *           (price_fact, many_prices / vertical safety, reading order), applied by hand to show what they ask for.
 * Code then measures both renders (measure.ts: feed text size against both minimums, focal contrast, blur order,
 * text cover). The picture is a generated placeholder, not a photo.
 *
 *   npx tsx scripts/tamar/T2-evidence.mts [outDir]   (default docs/agents-audit/tamar/T2/evidence)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, "docs/agents-audit/tamar/T2/evidence"));
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t2-evidence-"));
delete process.env.ANTHROPIC_API_KEY;
const { ENV } = await import("../../server/env");
Object.assign(ENV, { dataDir: tmp, market: null });
const { openDb, setDb, db } = await import("../../server/db");
setDb(openDb(":memory:"));
const { BUSINESSES } = await import("../studio-lab/phase7d7/businesses");
const { putAsset } = await import("../../server/modules/visual/assets");
const L = await import("../../server/modules/visual/layers");
const { measureRender, layersOf, measuresText } = await import("../../server/profession/design/measure");
const { selectCards } = await import("../../server/profession/design/select");
const sharp = (await import("sharp")).default;

type Pick = { key: "bakery" | "pizza"; price: string; name: string; headline: string; offer: string; cta: string };
const PICKS: Pick[] = [
  { key: "bakery", price: "28 ₪", name: "מאפיית השכונה", headline: "לחם מחמצת, כל בוקר", offer: "כיכר מחמצת · 28 ₪", cta: "הזמינו לסוף השבוע" },
  { key: "pizza", price: "9,50 €", name: "Pizzeria del quartiere", headline: "La pizza del venerdì", offer: "Margherita al forno a legna · 9,50 €", cta: "Ordina per venerdì" },
];

const report: unknown[] = [];
for (const p of PICKS) {
  const b = BUSINESSES.find((x) => x.key === p.key)!;
  const ws = `ev_${p.key}`;
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)").run(ws, p.name, b.lang, JSON.stringify({ services: [{ name: b.sells.slice(0, 40), price: p.price }] }));
  // A generated placeholder picture (shapes on a warm field): stands where the owner's photo would be.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080"><defs><radialGradient id="g" cx="50%" cy="45%" r="60%"><stop offset="0" stop-color="${p.key === "bakery" ? "#e9c38a" : "#f0a04b"}"/><stop offset="1" stop-color="${p.key === "bakery" ? "#5a3a22" : "#2a1208"}"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><ellipse cx="540" cy="560" rx="330" ry="210" fill="${p.key === "bakery" ? "#8a5a32" : "#d8b24a"}"/><ellipse cx="540" cy="530" rx="250" ry="140" fill="${p.key === "bakery" ? "#c79a62" : "#f4e7c2"}"/></svg>`;
  const pic = await putAsset(ws, await sharp(Buffer.from(svg)).png().toBuffer(), { origin: "upload", note: "generated placeholder, not a photo" } as never);
  const lang = b.lang;
  const dir = lang === "he" ? "rtl" : "ltr";
  const photo = { id: "photo", kind: "image", assetId: pic.id, x: 0, y: 0, w: 1080, h: 1080, fit: "cover" };
  const source = {
    width: 1080, height: 1080, background: "#111",
    layers: [
      photo,
      { id: "headline", kind: "text", lang, dir, text: p.headline, family: "Heebo", weight: 800, size: 96, x: 60, y: 60, w: 960, h: 240, fill: "#ffffff" },
      { id: "offer", kind: "text", lang, dir, text: p.offer, family: "Heebo", weight: 400, size: 20, x: 60, y: 1000, w: 960, h: 40, fill: "#ffffff" },
      { id: "brand", kind: "text", lang, dir, text: p.name, family: "Heebo", weight: 400, size: 18, x: 60, y: 1040, w: 960, h: 30, fill: "#dddddd" },
    ],
  };
  const guided = {
    width: 1080, height: 1080, background: "#111",
    layers: [
      { ...photo, h: 760 },
      { id: "band", kind: "shape", shape: "rect", x: 0, y: 760, w: 1080, h: 320, fill: "#1b120c" },
      { id: "offer", kind: "text", lang, dir, text: p.offer, family: "Heebo", weight: 800, size: 54, x: 60, y: 790, w: 960, h: 140, fill: "#ffffff" },
      { id: "cta", kind: "text", lang, dir, text: p.cta, family: "Heebo", weight: 600, size: 36, x: 60, y: 940, w: 600, h: 60, fill: "#f3c76b" },
      { id: "brand", kind: "text", lang, dir, text: p.name, family: "Heebo", weight: 700, size: 32, x: 60, y: 1010, w: 960, h: 50, fill: "#e8e0d6" },
    ],
  };
  const cards = selectCards({ locale: lang, stages: ["compose"], signals: ["price_fact", "owner_photo", "first_piece"], remaining: 2 }).items.map((c) => c.id);
  const row: Record<string, unknown> = { business: p.key, locale: lang, cards_that_fire: cards, label: "WIRING/ENGINE DEMONSTRATION: scripted layer documents written by hand, not the designer's work" };
  for (const [name, doc] of [["source", source], ["guided", guided]] as const) {
    const c = await L.compose(ws, doc, `T2 evidence ${name}`);
    const { getAsset } = await import("../../server/modules/visual/assets");
    const png = getAsset(ws, c.asset.id)!.data;
    fs.writeFileSync(path.join(OUT, `${p.key}-${name}.png`), png);
    const sizes = Object.fromEntries(c.probe.layers.filter((l) => l.text).map((l) => [l.id, Math.round((l.text as { size?: number }).size ?? 0)]));
    const m = await measureRender(png, { format: "post" as never, layers: layersOf(doc, sizes as never), intent: name === "guided" ? { focal: "photo", offer: "offer", brand: "brand" } : { focal: "photo", offer: "offer", brand: "brand" } });
    row[name] = { measures: m, text: measuresText(m) };
  }
  report.push(row);
}
fs.writeFileSync(path.join(OUT, "evidence.json"), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report.map((r) => ({ ...(r as object), source: ((r as { source: { text: string } }).source.text), guided: ((r as { guided: { text: string } }).guided.text) })), null, 1));
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
