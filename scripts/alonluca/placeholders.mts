/**
 * Alon/Luca acceptance: clearly labelled local PLACEHOLDER images for the dry run, one per photo slot. Made with sharp
 * from an SVG, written as JPEG with NO metadata at all (sharp writes none unless asked: no EXIF, no camera, no GPS).
 * They are not photos and never stand in for one in a paid run. No network, no model, $0.
 *   npx tsx scripts/alonluca/placeholders.mts <outDir> <slot>...
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const [out, ...slots] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const manifest: { slot: string; file: string; sha256: string; width: number; height: number; exif: boolean; origin: string }[] = [];
for (const slot of slots) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600">
  <rect width="100%" height="100%" fill="#7d8a93"/>
  <rect x="80" y="80" width="1040" height="1440" fill="none" stroke="#ffffff" stroke-width="8" stroke-dasharray="40 24"/>
  <text x="600" y="700" font-family="DejaVu Sans" font-size="96" font-weight="bold" fill="#ffffff" text-anchor="middle">PLACEHOLDER</text>
  <text x="600" y="830" font-family="DejaVu Sans" font-size="72" fill="#ffffff" text-anchor="middle">slot ${slot}</text>
  <text x="600" y="960" font-family="DejaVu Sans" font-size="44" fill="#ffffff" text-anchor="middle">NOT A PHOTO - DRY RUN ONLY</text>
</svg>`;
  const buf = await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();
  const meta = await sharp(buf).metadata();
  const file = `${slot}.placeholder.jpg`;
  fs.writeFileSync(path.join(out, file), buf);
  manifest.push({ slot, file, sha256: crypto.createHash("sha256").update(buf).digest("hex"), width: meta.width ?? 0, height: meta.height ?? 0, exif: !!meta.exif || !!meta.icc || !!meta.xmp, origin: "local synthetic placeholder (sharp, from SVG text); not a photograph; dry run only" });
}
fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 1));
console.log(JSON.stringify(manifest.map((m) => ({ slot: m.slot, exif: m.exif, sha: m.sha256.slice(0, 12) }))));
