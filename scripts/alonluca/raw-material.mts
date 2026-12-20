/**
 * Alon/Luca acceptance: prepares the photo slots' raw material from a candidates file, with its origin recorded in a
 * PRIVATE file and every piece of metadata removed. It never adds camera data (no fake EXIF): the output is a plain
 * JPEG re-encoded by sharp, which writes no EXIF, ICC, XMP or GPS unless asked.
 *
 *   npx tsx scripts/alonluca/raw-material.mts <candidates.json> <outDir> <privateOrigin.json> [--fetch]
 *
 * candidates.json: [{ "id": "P01", "source": "unsplash" | "pexels" | "ai_generated" | "local_render" | "own_file",
 *                     "url"?: "https://images.unsplash.com/...", "file"?: "<local path>",
 *                     "pageUrl"?: "...", "author"?: "...", "licence": "Unsplash License", "licenceUrl"?: "..." }]
 * A remote candidate is downloaded ONLY with --fetch, and only from the hosts below (no login, no API key, no cookie).
 * The prep team has NOT run --fetch: the candidates are to be chosen first (RAW-MATERIAL-SPEC.md).
 * Output: <outDir>/<id>.jpg (vertical 3:4, at most 2048 px high, JPEG q88, no metadata) and, in the private origin
 * file, per id: source, URLs, author, licence, the sha256 of the original bytes and of the prepared file, and what was
 * done to it. The readers never see the origin file.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const [candFile, outDir, originFile] = process.argv.slice(2);
const FETCH = process.argv.includes("--fetch");
const HOSTS = new Set(["images.unsplash.com", "images.pexels.com"]);
type Cand = { id: string; source: string; url?: string; file?: string; pageUrl?: string; author?: string; licence: string; licenceUrl?: string };
const cands = JSON.parse(fs.readFileSync(candFile, "utf8")) as Cand[];
const sha = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");
fs.mkdirSync(outDir, { recursive: true });
const origin: Record<string, unknown> = fs.existsSync(originFile) ? JSON.parse(fs.readFileSync(originFile, "utf8")) : {};
for (const c of cands) {
  let raw: Buffer;
  if (c.file) raw = fs.readFileSync(c.file);
  else if (c.url) {
    const u = new URL(c.url);
    if (u.protocol !== "https:" || !HOSTS.has(u.hostname)) throw new Error(`${c.id}: host ${u.hostname} is not an allowed free stock host`);
    if (!FETCH) {
      console.log(`${c.id}: not fetched (no --fetch)`);
      continue;
    }
    const r = await fetch(u, { redirect: "follow" });
    if (!r.ok || !/^image\//.test(r.headers.get("content-type") ?? "")) throw new Error(`${c.id}: ${r.status} ${r.headers.get("content-type")}`);
    raw = Buffer.from(await r.arrayBuffer());
  } else throw new Error(`${c.id}: neither file nor url`);
  // Upright by its own orientation flag, cropped to vertical 3:4 around the centre, re-encoded with nothing kept.
  const img = sharp(raw).rotate();
  const m = await img.metadata();
  const [w0, h0] = m.orientation && m.orientation >= 5 ? [m.height!, m.width!] : [m.width!, m.height!];
  const w = Math.min(w0, Math.round((h0 * 3) / 4));
  const h = Math.round((w * 4) / 3);
  const out = await sharp(raw).rotate().extract({ left: Math.floor((w0 - w) / 2), top: Math.floor((h0 - h) / 2), width: w, height: h }).resize({ height: Math.min(h, 2048) }).jpeg({ quality: 88 }).toBuffer();
  const om = await sharp(out).metadata();
  if (om.exif || om.icc || om.xmp || om.iptc) throw new Error(`${c.id}: metadata left in the output`);
  fs.writeFileSync(path.join(outDir, `${c.id}.jpg`), out);
  origin[c.id] = { ...c, file: c.file ? path.basename(c.file) : undefined, originalSha256: sha(raw), preparedSha256: sha(out), prepared: `rotate by its own flag, centre crop to 3:4 (${w}x${h}), height <= 2048, JPEG q88, all metadata removed, no camera data added`, at: new Date().toISOString() };
  console.log(`${c.id}: ${om.width}x${om.height}, no metadata`);
}
fs.writeFileSync(originFile, JSON.stringify(origin, null, 1), { mode: 0o600 });
