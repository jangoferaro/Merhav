/**
 * Tamar certification (T4): seal the certification cases so the people writing Tamar's guidance cannot read them.
 *
 *   tsx scripts/tamar/cert/seal.mts <plainCasesDir> <sealedOutDir> [--annex=<file> ...] [--pub=<public key>] [--append]
 *       --append adds a second market's cases (and annex) to an existing MANIFEST.json; an id or box already there refuses
 *   tsx scripts/tamar/cert/seal.mts --open-annex <sealedDir> <outDir> --priv=<private key>  (photo day: annexes only)
 *   tsx scripts/tamar/cert/seal.mts --open <sealedDir> <outDir> --priv=<private key>     (test day only)
 *   tsx scripts/tamar/cert/seal.mts --seal-materials <v2Dir> <srcDir> [--pub=<public key>]
 *       V2: each case's frozen material (<srcDir>/<ID>/<file>, its sha256 must equal v2/materials.json) is sealed,
 *       unchanged, into <v2Dir>/materials/<ID>.box; materials.json records the box and its hash
 *   tsx scripts/tamar/cert/seal.mts --open-materials <v2Dir> <casesDir> --priv=<private key>   (lab, test day)
 *       writes <casesDir>/<ID>/<file> byte for byte; refuses a changed box or any file whose sha256 or size is not
 *       the frozen one, and never overwrites a different file
 *
 * One box per case (lib.ts packCase: case.json, business.json, brief.txt, followup.txt), plus optional annex files
 * (the exact photo subjects for Tal). MANIFEST.json keeps, in clear, only ids, kinds, the Acceptance item, the photo
 * slot, and sha256 hashes (of every plaintext file and of every box), so a run can refuse cases that changed.
 * The owner's photos are not sealed here: they do not exist yet, and run.json records their hashes on the day.
 */
import fs from "node:fs";
import path from "node:path";
import { listCases, openBox, packCase, sealBox, sha256, unpackCase, SEAL_PUB_DEFAULT, type Manifest } from "./lib";
import type { Materials } from "./guards";

const args = process.argv.slice(2);
const pos = args.filter((a) => !a.startsWith("--"));
const opt = (k: string) => args.filter((a) => a.startsWith(`--${k}=`)).map((a) => a.slice(k.length + 3));

type MatFile = Materials & { cases: Record<string, { box?: string; boxSha256?: string }> };
if (args.includes("--seal-materials")) {
  const [v2Dir, srcDir] = pos;
  const pub = fs.readFileSync(opt("pub")[0] ?? SEAL_PUB_DEFAULT, "utf8");
  const mf = path.join(v2Dir, "materials.json");
  const m = JSON.parse(fs.readFileSync(mf, "utf8")) as MatFile;
  fs.mkdirSync(path.join(v2Dir, "materials"), { recursive: true });
  const done: string[] = [];
  for (const [id, e] of Object.entries(m.cases)) {
    if (!e.sha256 || !e.file) continue;
    const b = fs.readFileSync(path.join(srcDir, id, e.file));
    if (sha256(b) !== e.sha256 || b.length !== e.bytes) throw new Error(`${id}: not the frozen material`);
    const box = sealBox(b, pub);
    e.box = `materials/${id}.box`;
    e.boxSha256 = sha256(box);
    fs.writeFileSync(path.join(v2Dir, e.box), box);
    done.push(id);
  }
  fs.writeFileSync(mf, JSON.stringify(m, null, 2) + "\n");
  console.log(JSON.stringify({ sealedMaterials: done }));
} else if (args.includes("--open-materials")) {
  const [v2Dir, casesDir] = pos;
  const priv = fs.readFileSync(opt("priv")[0], "utf8");
  const m = JSON.parse(fs.readFileSync(path.join(v2Dir, "materials.json"), "utf8")) as MatFile;
  const done: string[] = [];
  for (const [id, e] of Object.entries(m.cases)) {
    if (!e.box) continue;
    const box = fs.readFileSync(path.join(v2Dir, e.box));
    if (sha256(box) !== e.boxSha256) throw new Error(`${id}: the material's box changed`);
    const b = openBox(box, priv);
    if (sha256(b) !== e.sha256 || b.length !== e.bytes) throw new Error(`${id}: the opened material is not the frozen file`);
    const to = path.join(casesDir, id, e.file!);
    if (fs.existsSync(to) && sha256(fs.readFileSync(to)) !== e.sha256) throw new Error(`${id}: ${e.file} already exists and is a different file`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, b);
    done.push(id);
  }
  console.log(JSON.stringify({ openedMaterials: done, into: casesDir }));
} else if (args.includes("--open-annex")) {
  // Photo day, before the test: opens ONLY the photo annexes (objects and labels). The case boxes (briefs) stay sealed.
  const [sealedDir, outDir] = pos;
  const priv = fs.readFileSync(opt("priv")[0], "utf8");
  const m = JSON.parse(fs.readFileSync(path.join(sealedDir, "MANIFEST.json"), "utf8")) as Manifest;
  fs.mkdirSync(outDir, { recursive: true });
  for (const a of m.annex) {
    const box = fs.readFileSync(path.join(sealedDir, a.box));
    if (sha256(box) !== a.boxSha256) throw new Error(`${a.box}: the box changed`);
    const plain = openBox(box, priv);
    if (sha256(plain) !== a.sha256) throw new Error(`${a.box}: the annex changed`);
    fs.writeFileSync(path.join(outDir, a.box.replace(/\.box$/, "")), plain);
  }
  console.log(JSON.stringify({ openedCases: 0, annex: m.annex.map((a) => a.box), into: outDir }));
} else if (args.includes("--open")) {
  const [sealedDir, outDir] = pos;
  const priv = fs.readFileSync(opt("priv")[0], "utf8");
  const m = JSON.parse(fs.readFileSync(path.join(sealedDir, "MANIFEST.json"), "utf8")) as Manifest;
  for (const c of m.cases) {
    const box = fs.readFileSync(path.join(sealedDir, c.box));
    if (sha256(box) !== c.boxSha256) throw new Error(`${c.box}: the box changed`);
    unpackCase(openBox(box, priv), path.join(outDir, c.id));
  }
  for (const a of m.annex) {
    const plain = openBox(fs.readFileSync(path.join(sealedDir, a.box)), priv);
    if (sha256(plain) !== a.sha256) throw new Error(`${a.box}: the annex changed`);
    fs.writeFileSync(path.join(outDir, a.box.replace(/\.box$/, "")), plain);
  }
  console.log(JSON.stringify({ opened: m.cases.map((c) => c.id), annex: m.annex.length, into: outDir }));
} else {
  const [plainDir, sealedDir] = pos;
  const pubPath = opt("pub")[0] ?? SEAL_PUB_DEFAULT;
  const pub = fs.readFileSync(pubPath, "utf8");
  fs.mkdirSync(sealedDir, { recursive: true });
  const mf = path.join(sealedDir, "MANIFEST.json");
  const m: Manifest = args.includes("--append") ? (JSON.parse(fs.readFileSync(mf, "utf8")) as Manifest) : { sealedWith: pubPath, pubSha256: sha256(pub), cases: [], annex: [] };
  if (m.pubSha256 !== sha256(pub)) throw new Error("--append with another public key");
  const before = new Set([...m.cases.map((c) => c.box), ...m.annex.map((a) => a.box)]);
  for (const c of listCases(plainDir)) {
    const { buf, files } = packCase(c.dir);
    const box = sealBox(buf, pub);
    const name = `${c.meta.id}.box`;
    if (before.has(name)) throw new Error(`${name} is already sealed`);
    fs.writeFileSync(path.join(sealedDir, name), box);
    m.cases.push({ id: c.meta.id, market: c.business.market, kind: c.meta.kind, acceptance: c.meta.acceptance, photoSlot: c.meta.photoSlot, box: name, boxSha256: sha256(box), files });
  }
  for (const f of opt("annex")) {
    const plain = fs.readFileSync(f);
    const box = sealBox(plain, pub);
    const name = `${path.basename(f)}.box`;
    if (before.has(name)) throw new Error(`${name} is already sealed`);
    fs.writeFileSync(path.join(sealedDir, name), box);
    m.annex.push({ box: name, boxSha256: sha256(box), sha256: sha256(plain) });
  }
  fs.writeFileSync(mf, JSON.stringify(m, null, 2) + "\n");
  console.log(JSON.stringify({ sealed: m.cases.map((c) => `${c.market}:${c.id}`), annex: m.annex.map((a) => a.box) }));
}
