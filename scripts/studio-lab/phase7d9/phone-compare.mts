/**
 * 7D.9 part 3: how the two ads look in a phone feed. Code only: each ad is scaled to the width it takes in a
 * phone's feed (390 points; drawn at 2x = 780 px), on a plain neutral frame. Nothing in the ads is changed.
 *   npx tsx scripts/studio-lab/phase7d9/phone-compare.mts <before.png> <after.png> <out.png>
 */
import sharp from "sharp";

const [before, after, out] = process.argv.slice(2);
const W = 780; // 390 pt at 2x
const pad = 40, gap = 80, top = 110;
const tile = async (f: string) => sharp(f).resize({ width: W }).png().toBuffer();
const [a, b] = await Promise.all([tile(before), tile(after)]);
const h = Math.max((await sharp(a).metadata()).height!, (await sharp(b).metadata()).height!);
const label = (t: string) => Buffer.from(`<svg width="${W}" height="80"><text x="${W / 2}" y="52" font-size="36" font-family="Heebo, Arial" text-anchor="middle" fill="#222">${t}</text></svg>`);
const frame = (x: number) => Buffer.from(`<svg width="${W + 2 * pad}" height="${h + 2 * pad}"><rect x="2" y="2" width="${W + 2 * pad - 4}" height="${h + 2 * pad - 4}" rx="48" fill="#111"/></svg>`);
const width = 2 * (W + 2 * pad) + gap;
await sharp({ create: { width, height: top + h + 2 * pad + 20, channels: 3, background: "#f2f2f2" } })
  .composite([
    { input: label("לפני"), left: pad, top: 20 },
    { input: label("אחרי"), left: W + 2 * pad + gap + pad, top: 20 },
    { input: frame(0), left: 0, top },
    { input: frame(0), left: W + 2 * pad + gap, top },
    { input: a, left: pad, top: top + pad },
    { input: b, left: W + 2 * pad + gap + pad, top: top + pad },
  ])
  .png()
  .toFile(out);
console.log(out);
