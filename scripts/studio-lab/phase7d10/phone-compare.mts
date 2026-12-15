/**
 * 7D.10: how several ads look in a phone feed, side by side. Code only: each ad is scaled to the width it takes in
 * a phone's feed (390 points; drawn at 2x = 780 px), on a plain neutral frame. Nothing in the ads is changed.
 *   npx tsx scripts/studio-lab/phase7d10/phone-compare.mts <out.png> <label1>=<ad1.png> <label2>=<ad2.png> ...
 */
import sharp from "sharp";

const [out, ...items] = process.argv.slice(2);
const ads = items.map((x) => {
  const i = x.indexOf("=");
  return { label: x.slice(0, i), file: x.slice(i + 1) };
});
const W = 780;
const pad = 40, gap = 80, top = 110;
const tiles = await Promise.all(ads.map((a) => sharp(a.file).resize({ width: W }).png().toBuffer()));
const h = Math.max(...(await Promise.all(tiles.map(async (t) => (await sharp(t).metadata()).height!))));
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const label = (t: string) => Buffer.from(`<svg width="${W}" height="80"><text x="${W / 2}" y="52" font-size="34" font-family="Heebo, Arial" text-anchor="middle" fill="#222">${esc(t)}</text></svg>`);
const frame = Buffer.from(`<svg width="${W + 2 * pad}" height="${h + 2 * pad}"><rect x="2" y="2" width="${W + 2 * pad - 4}" height="${h + 2 * pad - 4}" rx="48" fill="#111"/></svg>`);
const col = W + 2 * pad + gap;
await sharp({ create: { width: ads.length * col - gap, height: top + h + 2 * pad + 20, channels: 3, background: "#f2f2f2" } })
  .composite(ads.flatMap((a, i) => [
    { input: label(a.label), left: i * col + pad, top: 20 },
    { input: frame, left: i * col, top },
    { input: tiles[i], left: i * col + pad, top: top + pad },
  ]))
  .png()
  .toFile(out);
console.log(out);
