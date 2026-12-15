/**
 * 7D.12: the acceptance package's business format → the runner's input, word for word.
 * Package: business.json {name, market IL|IT, language he|it, city, industry, facts[]}, brief.txt, photo.jpg?
 * Runner:  business.json {market he|it, name, about}, brief.txt, photo.jpg?
 * `about` is the industry and city, then every fact on its own line, unchanged. Nothing is added, summarised or
 * reworded; the brief and the photo are copied as they are. A business without a photo gets none.
 *
 *   tsx scripts/studio-lab/phase7d12/convert-brief.mts <packageDir> <outDir>
 */
import fs from "node:fs";
import path from "node:path";

const [pkgArg, outArg] = process.argv.slice(2);
const pkg = path.resolve(pkgArg);
const out = path.resolve(outArg);
fs.mkdirSync(out, { recursive: true });
const rows: Record<string, unknown>[] = [];
for (const id of fs.readdirSync(pkg).filter((d) => fs.statSync(path.join(pkg, d)).isDirectory()).sort()) {
  const src = path.join(pkg, id);
  const b = JSON.parse(fs.readFileSync(path.join(src, "business.json"), "utf8")) as { name: string; market: string; language: string; city?: string; industry?: string; facts?: string[] };
  if (b.language !== "he" && b.language !== "it") throw new Error(`${id}: language must be he or it, got ${b.language}`);
  const dst = path.join(out, id);
  fs.mkdirSync(dst, { recursive: true });
  const head = [b.industry, b.city].filter(Boolean).join(" · ");
  const about = [head, ...(b.facts ?? [])].filter(Boolean).join("\n");
  fs.writeFileSync(path.join(dst, "business.json"), JSON.stringify({ market: b.language, name: b.name, about }, null, 2));
  fs.copyFileSync(path.join(src, "brief.txt"), path.join(dst, "brief.txt"));
  const photo = ["photo.jpg", "photo.jpeg", "photo.png", "photo.webp"].find((f) => fs.existsSync(path.join(src, f)));
  if (photo) fs.copyFileSync(path.join(src, photo), path.join(dst, photo));
  // Proof that nothing was lost: every fact and the whole brief are in the converted input, byte for byte.
  const conv = fs.readFileSync(path.join(dst, "business.json"), "utf8");
  const lost = (b.facts ?? []).filter((f) => !JSON.parse(conv).about.includes(f));
  const briefSame = fs.readFileSync(path.join(src, "brief.txt")).equals(fs.readFileSync(path.join(dst, "brief.txt")));
  rows.push({ id, name: b.name, market: b.market, language: b.language, photo: photo ?? null, facts: (b.facts ?? []).length, factsLost: lost.length, briefSame });
}
fs.writeFileSync(path.join(out, "conversion.json"), JSON.stringify(rows, null, 2));
console.log(JSON.stringify(rows));
