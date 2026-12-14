/**
 * Phase 6C: the stills for swim directions 1 (photoreal) and 2 (painted). Stills only: every motion,
 * camera move and composite is made later by our own engine. No video, no frame sequences.
 *
 *   tsx scripts/studio-lab/phase6c/stills.mts <outDir> [--only id,id] [--dry]
 *
 * Budget: a hard cap of $1.93 for all runs together, retries included. Before each request its worst
 * case is written to the ledger (fsync), so a crash cannot lose it; after the answer the reservation is
 * replaced by the cost read from the API's own usage. A request whose worst case would pass the cap is
 * never sent. A plate that already has its PNG is never asked for again.
 *
 * Reads OPENAI_API_KEY from the environment of the machine it runs on and never prints it.
 */
import fs from "node:fs";
import path from "node:path";

export const CAP_USD = 1.93;
/** Per 1M tokens. Text in is $5, image in $8 (we charge all input at $8, the higher), image out $30. */
const PRICE = { textIn: 5, imageIn: 8, out: 30 };
/** Worst case per request, above the published per-image price, plus each input image. */
const RESERVE = { low: 0.02, medium: 0.08, high: 0.25, perInputImage: 0.08 };

const MODEL = "gpt-image-2";
const SIZE = "1024x1536";
const NO_TEXT = "No text, no letters, no logos, no watermarks, no borders.";

const PHOTO =
  "Photorealistic, shot on a full-frame cinema camera, natural available light, real skin texture, real water. " +
  "A child's hand has exactly five fingers in child proportions, short nails, soft knuckles, nothing fused or extra. " +
  "Modest and safe: only hands and forearms of the child are visible, no faces. " + NO_TEXT;

const PAINT =
  "Gouache and coloured pencil illustration on warm textured watercolour paper, visible brush strokes and paper grain, " +
  "the quality of a award-winning picture book: rich material, real painted light, warm light in the air, cool turquoise light in the water. " +
  "Correct child anatomy: a five-year-old girl, hands with five fingers, kind real proportions, not a cartoon. " +
  "She wears a long-sleeved navy swim shirt and a swim cap. Modest and safe. " + NO_TEXT;

export type Plate = {
  id: string;
  direction: "photoreal" | "illustration";
  beat: string;
  quality: "low" | "medium" | "high";
  /** Generated from a prompt, or edited from earlier plates (their ids), which keeps the same hand or child. */
  from?: string[];
  prompt: string;
};

export const PLATES: Plate[] = [
  {
    id: "p-grip", direction: "photoreal", beat: "the wall: holding on", quality: "high",
    prompt:
      "Split-level photograph, half above and half below the water surface of a calm indoor swimming pool, the waterline crossing the frame horizontally at the upper third. " +
      "Below the water, large in frame: a small child's hand gripping the rounded edge of a pale blue tiled pool wall, all four fingers curled over the edge, thumb pressed to the tile, knuckles tense. " +
      "Caustic light patterns ripple across the skin and the tiles, tiny bubbles cling to the fingers, clear blue-green water. " +
      "Above the waterline: the wet stone coping and a dark, warm, out-of-focus pool hall with a few round lights. " +
      "Camera exactly at water level, very close, 35mm lens, shallow depth of field. " + PHOTO,
  },
  {
    id: "p-mom", direction: "photoreal", beat: "mom's hand", quality: "high",
    prompt:
      "Close photograph at the edge of an indoor swimming pool, seen from low near the water: a mother's hand holding a small child's hand tightly, the child's fingers wrapped around two of her fingers. " +
      "Both hands wet, droplets on the skin, the turquoise pool water glowing just below them with reflected caustic light on the undersides of the hands, the warm hall light from above. " +
      "Only hands and forearms in frame, the hands in the centre of a vertical frame, 85mm lens, very shallow depth of field. " + PHOTO,
  },
  {
    id: "p-coach", direction: "photoreal", beat: "the instructor's hand", quality: "high",
    prompt:
      "Split-level photograph at the surface of an indoor swimming pool, waterline across the upper third: a swimming instructor's open adult palm, under the water, gently supporting a small child's hand from below; " +
      "the child's fingers rest flat on her palm, loosening. Caustic light on both hands, soft turquoise water, a few bubbles, the instructor's forearm in a dark swim sleeve. " +
      "Above the waterline the blurred warm pool hall. Camera at water level, 35mm, shallow depth of field. Only hands and forearms. " + PHOTO,
  },
  {
    id: "p-release", direction: "photoreal", beat: "letting go", quality: "high", from: ["p-grip"],
    prompt:
      "The same photograph a moment later, identical camera, light, wall, tiles and waterline: the child's fingers have just let go of the pool edge, " +
      "the hand is opening and drifting back from the tiles in the water, fingers relaxed and spread, a small trail of bubbles rising from where the fingertips were. " +
      "Keep every other detail the same. " + PHOTO,
  },
  {
    id: "i-wall", direction: "illustration", beat: "the wall: holding on (style anchor)", quality: "high",
    prompt:
      "Vertical painted illustration: in an indoor swimming pool a small girl, about five, chin just above the water, both hands holding the tiled edge of the pool, " +
      "looking down at the water with a worried but brave face. Seen from slightly above and to the side. The water fills the lower two thirds of the frame: " +
      "painted ripples, painted caustic light on the tiles under the surface, her legs softly visible through the water. Warm hall light above, deep turquoise below. " + PAINT,
  },
  {
    id: "i-mom", direction: "illustration", beat: "mom's hand", quality: "high", from: ["i-wall"],
    prompt:
      "The same painted style, paper and light, and the same girl: sitting on the edge of the pool with her feet in the water, holding her mother's hand very tightly with both hands. " +
      "The mother is cropped by the frame, only her arm and hand are visible. The girl looks at the water, unsure. Vertical composition, the water in the lower half. " + PAINT,
  },
  {
    id: "i-coach", direction: "illustration", beat: "the instructor's hands", quality: "high", from: ["i-wall"],
    prompt:
      "The same painted style, paper and light, and the same girl: in the water, holding the open hands of a friendly young woman swimming instructor who faces her, " +
      "the instructor shown from the shoulders down in a dark swim shirt. The girl is kicking a little, concentrating. Painted ripples between them. Vertical composition. " + PAINT,
  },
  {
    id: "i-release", direction: "illustration", beat: "letting go", quality: "high", from: ["i-wall"],
    prompt:
      "The same painted style, paper and light, and the same girl, the same pool wall: her fingers have just opened from the tiled edge, " +
      "a ring of painted ripples spreads from where her hands were, she floats on her own with her arms out, surprised and proud, a few painted bubbles. Vertical composition. " + PAINT,
  },
];

type Entry = { at: string; id: string; kind: "reserve" | "settle" | "blocked"; usd: number; status?: number; usage?: unknown; note?: string };

const reserveFor = (p: Plate) => RESERVE[p.quality] + (p.from?.length ?? 0) * RESERVE.perInputImage + p.prompt.length * PRICE.imageIn / 1e6;

/** Cost from the API's usage, or null when it cannot be read (then the reservation stays charged). */
export function costFromUsage(u: any): number | null {
  if (!u || typeof u.output_tokens !== "number") return null;
  const d = u.input_tokens_details ?? {};
  const input = typeof d.text_tokens === "number" ? d.text_tokens * PRICE.textIn + (d.image_tokens ?? 0) * PRICE.imageIn : (u.input_tokens ?? 0) * PRICE.imageIn;
  return (input + u.output_tokens * PRICE.out) / 1e6;
}

export function spentIn(ledger: Entry[]) {
  return ledger.reduce((s, e) => s + e.usd, 0);
}

function readLedger(file: string): Entry[] {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

function append(file: string, e: Entry) {
  const fd = fs.openSync(file, "a");
  fs.writeSync(fd, JSON.stringify(e) + "\n");
  fs.fsyncSync(fd);
  fs.closeSync(fd);
}

async function request(p: Plate, dir: string, key: string): Promise<{ status: number; json: any }> {
  const base = "https://api.openai.com/v1";
  let res: Response;
  if (!p.from?.length) {
    res = await fetch(`${base}/images/generations`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, prompt: p.prompt, size: SIZE, quality: p.quality, n: 1 }),
      signal: AbortSignal.timeout(300_000),
    });
  } else {
    const form = new FormData();
    form.append("model", MODEL);
    form.append("prompt", p.prompt);
    form.append("size", SIZE);
    form.append("quality", p.quality);
    form.append("n", "1");
    for (const id of p.from) form.append("image[]", new Blob([fs.readFileSync(path.join(dir, `${id}.png`))], { type: "image/png" }), `${id}.png`);
    res = await fetch(`${base}/images/edits`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(300_000) });
  }
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

export async function run(outArg: string, o: { only?: string[] | null; dry?: boolean; plates?: Plate[] } = {}) {
  const plates = o.plates ?? PLATES;
  const only = o.only ?? null;
  const dry = !!o.dry;
  const dir = path.resolve(outArg, "phase6c-stills");
  fs.mkdirSync(dir, { recursive: true });
  const ledgerFile = path.join(dir, "ledger.jsonl");
  const key = process.env.OPENAI_API_KEY ?? "";
  if (!dry && !key) throw new Error("OPENAI_API_KEY is not set on this machine: nothing was sent");
  fs.writeFileSync(path.join(dir, "plan.json"), JSON.stringify({ model: MODEL, size: SIZE, cap: CAP_USD, plates }, null, 1));

  for (const p of plates) {
    if (only && !only.includes(p.id)) continue;
    const png = path.join(dir, `${p.id}.png`);
    if (fs.existsSync(png)) { console.log(`${p.id}: already made`); continue; }
    const missing = (p.from ?? []).filter((f) => !fs.existsSync(path.join(dir, `${f}.png`)));
    if (missing.length) { console.log(`${p.id}: waits for ${missing.join(", ")}`); continue; }
    const ledger = readLedger(ledgerFile);
    const reserve = +reserveFor(p).toFixed(4);
    const spent = spentIn(ledger);
    if (spent + reserve > CAP_USD) {
      append(ledgerFile, { at: new Date().toISOString(), id: p.id, kind: "blocked", usd: 0, note: `spent ${spent.toFixed(4)} + worst case ${reserve} > ${CAP_USD}` });
      console.log(`${p.id}: not sent, the cap would be passed (spent $${spent.toFixed(3)})`);
      continue;
    }
    if (dry) { console.log(`${p.id}: would reserve $${reserve} (spent $${spent.toFixed(3)})`); continue; }
    append(ledgerFile, { at: new Date().toISOString(), id: p.id, kind: "reserve", usd: reserve });
    let r: { status: number; json: any };
    try {
      r = await request(p, dir, key);
    } catch (e) {
      // It may have reached the service: the reservation stays charged.
      console.log(`${p.id}: request failed (${(e as Error).message}); reservation kept`);
      continue;
    }
    const ok = r.status < 300 && r.json?.data?.[0]?.b64_json;
    const cost = ok ? costFromUsage(r.json.usage) : 0;
    append(ledgerFile, { at: new Date().toISOString(), id: p.id, kind: "settle", usd: cost === null ? 0 : +(cost - reserve).toFixed(6), status: r.status, usage: r.json?.usage, note: ok ? (cost === null ? "usage unreadable: reservation kept" : undefined) : String(r.json?.error?.message ?? "").slice(0, 300) });
    if (ok) fs.writeFileSync(png, Buffer.from(r.json.data[0].b64_json, "base64"));
    console.log(`${p.id}: ${ok ? "made" : `HTTP ${r.status} ${r.json?.error?.code ?? ""}`} (spent $${spentIn(readLedger(ledgerFile)).toFixed(3)} of $${CAP_USD})`);
  }
  const ledger = readLedger(ledgerFile);
  fs.writeFileSync(path.join(dir, "summary.json"), JSON.stringify({ spentUsd: +spentIn(ledger).toFixed(4), cap: CAP_USD, made: plates.filter((p) => fs.existsSync(path.join(dir, `${p.id}.png`))).map((p) => p.id) }, null, 1));
  console.log(`done: spent $${spentIn(ledger).toFixed(3)} of $${CAP_USD}`);
  return { dir, spent: spentIn(ledger), ledger };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [outArg, ...rest] = process.argv.slice(2);
  if (!outArg) throw new Error("usage: stills.mts <outDir> [--only a,b] [--dry]");
  await run(outArg, { only: rest.includes("--only") ? rest[rest.indexOf("--only") + 1].split(",") : null, dry: rest.includes("--dry") });
}
