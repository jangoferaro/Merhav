/**
 * Tamar certification (T8): the checks a real run makes on the day, before any money is spent. No model, no network.
 *   - the owner's photos are real phone photos (PHOTOS.he.md): the camera's own metadata is there, no AI marker, not a
 *     file that is already in the repository, not the same photo in two slots;
 *   - each case's business type is still absent from the designer's training sources at THIS commit (the sources grew
 *     after T4 screened them: T2's profession core, T5's gate);
 *   - the plan's hard caps and the lab ledger (what earlier invocations reserved and spent).
 * Nothing here prints a case's words: only case ids, file names and counts.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { sha256, type CaseInput } from "./lib";

// ------------------------------------------------------------------------------------------------ photos
/** Words that mark a generated or composited picture in its metadata (C2PA, IPTC digital source type, tools). */
export const AI_MARKERS = ["c2pa", "jumbf", "trainedalgorithmicmedia", "compositesynthetic", "algorithmicmedia", "openai", "dall-e", "dall·e", "midjourney", "stable diffusion", "stablediffusion", "firefly", "imagen", "made with ai", "ai generated", "ai-generated", "gpt-image"];

/** Make / Model / Software from a JPEG's EXIF (IFD0), read without any library. */
export function exifCamera(file: Buffer): { make: string; model: string; software: string } | null {
  const soi = file.readUInt16BE(0) === 0xffd8;
  if (!soi) return null;
  let i = 2;
  while (i + 4 < file.length) {
    if (file[i] !== 0xff) return null;
    const marker = file[i + 1];
    const len = file.readUInt16BE(i + 2);
    if (marker === 0xe1 && file.subarray(i + 4, i + 10).toString("latin1") === "Exif\0\0") {
      const t = file.subarray(i + 10, i + 2 + len);
      const le = t.toString("latin1", 0, 2) === "II";
      const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
      const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
      const ifd = u32(4);
      const n = u16(ifd);
      const out = { make: "", model: "", software: "" };
      for (let e = 0; e < n; e++) {
        const o = ifd + 2 + e * 12;
        const tag = u16(o);
        const type = u16(o + 2);
        const count = u32(o + 4);
        if (type !== 2) continue;
        const at = count > 4 ? u32(o + 8) : o + 8;
        const v = t.toString("latin1", at, at + count).replace(/\0+$/, "").trim();
        if (tag === 0x010f) out.make = v;
        if (tag === 0x0110) out.model = v;
        if (tag === 0x0131) out.software = v;
      }
      return out;
    }
    if (marker === 0xda) return null;
    i += 2 + len;
  }
  return null;
}

/** The JPEG's metadata segments (APP1..APP15, COM) as text: where C2PA, XMP and IPTC live (never the picture data). */
export function jpegMetadataText(file: Buffer): string {
  if (file.length < 4 || file.readUInt16BE(0) !== 0xffd8) return file.subarray(0, 65536).toString("latin1");
  let i = 2;
  let out = "";
  while (i + 4 < file.length && file[i] === 0xff) {
    const marker = file[i + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const len = file.readUInt16BE(i + 2);
    if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) out += file.toString("latin1", i + 4, i + 2 + len) + "\n";
    i += 2 + len;
  }
  return out;
}

/** Images tracked in the repository (any of them reused as "the owner's photo" is not new raw material). */
export function repoImageHashes(root: string): Set<string> {
  const r = spawnSync("git", ["ls-files", "*.jpg", "*.jpeg", "*.png", "*.webp", "*.heic"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
  const out = new Set<string>();
  for (const f of r.stdout.split("\n").filter(Boolean)) {
    const p = path.join(root, f);
    if (fs.existsSync(p)) out.add(sha256(fs.readFileSync(p)));
  }
  return out;
}

export function photoProblems(cases: CaseInput[], repoHashes: Set<string>): string[] {
  const bad: string[] = [];
  const seen = new Map<string, string>();
  for (const c of cases) {
    if (!c.meta.photoSlot) {
      if (c.photo) bad.push(`${c.meta.id}: has a photo, but its slot is "none" (the missing photo is part of the test)`);
      continue;
    }
    if (!c.photo) {
      bad.push(`${c.meta.id}: slot ${c.meta.photoSlot} needs Tal's photo (PHOTOS.he.md) and the folder has none`);
      continue;
    }
    const b = fs.readFileSync(c.photo);
    const h = sha256(b);
    if (repoHashes.has(h)) bad.push(`${c.meta.id}: the photo is a file that is already in the repository`);
    if (seen.has(h)) bad.push(`${c.meta.id}: the same photo as ${seen.get(h)}`);
    seen.set(h, c.meta.id);
    if (!/\.jpe?g$/i.test(c.photo)) bad.push(`${c.meta.id}: the photo must be the camera's JPEG (PHOTOS.he.md)`);
    const cam = exifCamera(b);
    if (!cam || !(cam.make || cam.model)) bad.push(`${c.meta.id}: no camera make/model in the photo's metadata: send the original file from the phone (not a screenshot, not a chat app copy)`);
    const low = jpegMetadataText(b).toLowerCase();
    const hit = AI_MARKERS.filter((w) => low.includes(w));
    if (hit.length) bad.push(`${c.meta.id}: the photo's metadata marks a generated or edited picture (${hit.join(", ")})`);
    if (cam?.software && AI_MARKERS.some((w) => cam.software.toLowerCase().includes(w))) bad.push(`${c.meta.id}: made by ${cam.software}`);
  }
  return bad;
}

// ------------------------------------------------------------------------------------------------ external materials (V2)
/**
 * V2 intake: the raw material of each case is an image file the owner supplied for the test, frozen by its sha256 in
 * v2/materials.json. No camera make/model is required and nothing here calls it a phone photo. Refuses: a case whose
 * material is missing; any changed byte (sha256 or size differs from the frozen value); a file that is already tracked
 * in the repository; two cases with the same file (in this run or in materials.json); a file that is not a readable
 * image; a photo in a case that has no frozen material. Ids, file names and counts only: never the picture's content.
 */
export type MaterialEntry = { market: "he" | "it"; tier: "quality" | "regular" | "challenging" | "failure"; file?: string; sha256?: string; bytes?: number };
export type Materials = { cases: Record<string, MaterialEntry> };

export async function materialProblems(cases: CaseInput[], materials: Materials, repoHashes: Set<string>): Promise<string[]> {
  const bad: string[] = [];
  const frozen = new Map<string, string>();
  for (const [id, e] of Object.entries(materials.cases)) {
    if (!e.sha256) continue;
    if (frozen.has(e.sha256)) bad.push(`materials.json: ${id} and ${frozen.get(e.sha256)} freeze the same file`);
    frozen.set(e.sha256, id);
  }
  const seen = new Map<string, string>();
  for (const c of cases) {
    const id = c.meta.id;
    const e = materials.cases[id];
    if (!e) {
      bad.push(`${id}: not in materials.json`);
      continue;
    }
    if (!e.sha256) {
      if (c.photo) bad.push(`${id}: has an image, but materials.json freezes none for it (the missing material is part of the test)`);
      if (c.meta.photoSlot) bad.push(`${id}: case.json expects a material, but materials.json freezes none`);
      continue;
    }
    if (!c.photo) {
      bad.push(`${id}: the frozen material is not in the case folder`);
      continue;
    }
    if (e.file && path.basename(c.photo) !== e.file) bad.push(`${id}: the material must be ${e.file}`);
    const b = fs.readFileSync(c.photo);
    const h = sha256(b);
    if (h !== e.sha256 || (e.bytes !== undefined && b.length !== e.bytes)) bad.push(`${id}: the material is not the frozen file (a byte changed)`);
    if (repoHashes.has(h)) bad.push(`${id}: the material is a file that is already in the repository`);
    if (seen.has(h)) bad.push(`${id}: the same material as ${seen.get(h)}`);
    seen.set(h, id);
    try {
      const sharp = (await import("sharp")).default;
      const m = await sharp(b).metadata();
      if (!m.width || !m.height || !["jpeg", "png", "webp"].includes(m.format ?? "")) bad.push(`${id}: the material is not a readable JPEG, PNG or WebP image`);
    } catch {
      bad.push(`${id}: the material is not a readable image`);
    }
  }
  return bad;
}

// ------------------------------------------------------------------------------------------------ screening
/** The designer's training sources at this commit (T4's list, plus the profession core T2 added). */
export const TRAINING_SOURCES = ["server/modules/design", "server/modules/studio", "server/guidance", "server/profession", "shared/team", "scripts/studio-lab", "docs/studio"];

/** Cases whose screened business-type words now appear in a training source. Reports ids and files, never the words. */
export function screenProblems(root: string, cases: CaseInput[]): string[] {
  const bad: string[] = [];
  for (const c of cases) {
    for (const [i, w] of (c.meta.screen ?? []).entries()) {
      const r = spawnSync("git", ["grep", "-l", "-i", "-F", w, "--", ...TRAINING_SOURCES], { cwd: root, encoding: "utf8" });
      const files = r.stdout.split("\n").filter(Boolean);
      if (files.length) bad.push(`${c.meta.id}: screen word #${i + 1} now appears in ${files.length} training source file(s), e.g. ${files[0]}: the case is exposed, use the reserve or write a new one`);
    }
  }
  return bad;
}

// ------------------------------------------------------------------------------------------------ exposure (V2)
/**
 * V2 (owner's waiver, 2026-12-19, scope V2): knowing the INDUSTRY is part of the designer's training, so a screen word
 * (the business type) found in the training sources is reported as an accepted overlap, not refused. What stays
 * refused is prior exposure of the SPECIFIC case:
 *   - identity: any of the case's identity terms (case.json "identity": business name, people, address, handles,
 *     phone, distinctive product names) in any tracked file under the training sources, docs/ or scripts/ (the
 *     encrypted V2 boxes excluded);
 *   - substantive similarity: the share of the brief's (and follow-up's) word 5-grams found in any one tracked text
 *     file there (already-solved cases: the dry fixtures, demo businesses, studio-lab briefs, docs) at or above
 *     SIMILARITY.threshold.
 * The material's bytes are checked by materialProblems. Reports ids, counts and file paths, never the words.
 */
export const SIMILARITY = { n: 5, threshold: 0.15 };
export const EXPOSURE_SOURCES = [...new Set([...TRAINING_SOURCES, "server", "shared", "docs", "scripts"])];
const EXPOSURE_EXCLUDE = [":(exclude)scripts/tamar/cert/v2/sealed", ":(exclude)scripts/tamar/cert/v2/materials", ":(exclude)scripts/tamar/cert/final/sealed", ":(exclude)scripts/tamar/cert/final/materials"];
const TEXT_EXT = /\.(txt|md|json|ts|mts|cts|js|mjs|cjs|html|csv|yml|yaml)$/i;

export const wordsOf = (t: string) => t.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
export function grams(t: string, n = SIMILARITY.n): Set<string> {
  const w = wordsOf(t);
  const out = new Set<string>();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(" "));
  return out;
}

export type Exposure = {
  waiver: string;
  industry: { case: string; word: number; files: number; example: string }[];
  identity: { case: string; term: number; files: number; example: string }[];
  similarity: { case: string; max: number; file: string | null; grams: number }[];
  problems: string[];
};

export function exposureCheck(root: string, cases: CaseInput[], o: { waiver: string; corpus?: { file: string; text: string }[] }): Exposure {
  const ex: Exposure = { waiver: o.waiver, industry: [], identity: [], similarity: [], problems: [] };
  const grep = (w: string, paths: string[]) => spawnSync("git", ["grep", "-l", "-i", "-F", "-e", w, "--", ...paths], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 }).stdout.split("\n").filter(Boolean);
  for (const c of cases) {
    for (const [i, w] of (c.meta.screen ?? []).entries()) {
      const files = grep(w, TRAINING_SOURCES);
      if (files.length) ex.industry.push({ case: c.meta.id, word: i + 1, files: files.length, example: files[0] });
    }
    for (const [i, w] of (c.meta.identity ?? []).entries()) {
      const files = o.corpus ? o.corpus.filter((f) => f.text.toLowerCase().includes(w.toLowerCase())).map((f) => f.file) : grep(w, [...EXPOSURE_SOURCES, ...EXPOSURE_EXCLUDE]);
      if (files.length) {
        ex.identity.push({ case: c.meta.id, term: i + 1, files: files.length, example: files[0] });
        ex.problems.push(`${c.meta.id}: identity term #${i + 1} of the case already appears in ${files.length} file(s), e.g. ${files[0]}: the case is contaminated, replace it`);
      }
    }
  }
  // substantive similarity of each brief against every tracked text file
  const mine = cases.map((c) => ({ id: c.meta.id, g: grams(`${c.brief}\n${c.followup ?? ""}`) }));
  const index = new Map<string, number[]>();
  mine.forEach((m, k) => m.g.forEach((x) => index.set(x, [...(index.get(x) ?? []), k])));
  const best = mine.map(() => ({ max: 0, file: null as string | null }));
  const corpus =
    o.corpus ??
    spawnSync("git", ["ls-files", "--", ...EXPOSURE_SOURCES, ...EXPOSURE_EXCLUDE], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 })
      .stdout.split("\n")
      .filter((f) => TEXT_EXT.test(f) && fs.existsSync(path.join(root, f)) && fs.statSync(path.join(root, f)).size < 4 << 20)
      .map((file) => ({ file, text: fs.readFileSync(path.join(root, file), "utf8") }));
  for (const f of corpus) {
    const w = wordsOf(f.text);
    const hit = mine.map(() => new Set<string>());
    for (let i = 0; i + SIMILARITY.n <= w.length; i++) {
      const x = w.slice(i, i + SIMILARITY.n).join(" ");
      for (const k of index.get(x) ?? []) hit[k].add(x);
    }
    hit.forEach((h, k) => {
      const share = mine[k].g.size ? h.size / mine[k].g.size : 0;
      if (share > best[k].max) best[k] = { max: share, file: f.file };
    });
  }
  mine.forEach((m, k) => {
    const max = Math.round(best[k].max * 1000) / 1000;
    ex.similarity.push({ case: m.id, max, file: best[k].file, grams: m.g.size });
    if (max >= SIMILARITY.threshold) ex.problems.push(`${m.id}: ${Math.round(max * 100)}% of the brief's word ${SIMILARITY.n}-grams are in ${best[k].file}: substantively similar to an existing case, replace it`);
  });
  return ex;
}

// ------------------------------------------------------------------------------------------------ plan and ledger
export type Plan = { waiver?: { date: string; scope: string; by: string; what: string }; markets: Record<string, { options: Record<string, { comparison: string; cases: string[]; capUsd: number; disabled?: string }>; ceilingUsd: Record<string, number>; marketCeilingUsd?: number }> };

/**
 * The owner's approved budget per market (owner decisions 5): $12.90, the recommended option, and no reserve. A hard
 * limit in the code as well as in plan.json: an edited plan cannot raise it. Raising it needs the owner's approval and
 * a change here.
 */
export const APPROVED_MARKET_USD = 12.9;
export type LedgerEntry = { at: string; market: string; comparison: string; option: string; reservedUsd: number; spentUsd: number | null; commit: string; out: string };

export function readLedger(file: string): LedgerEntry[] {
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as LedgerEntry[]) : [];
}
/** What earlier invocations used of a market's ceiling: their spend, or their whole reservation when unknown. */
export const usedOf = (l: LedgerEntry[], market: string, comparison: string) => l.filter((e) => e.market === market && e.comparison === comparison).reduce((s, e) => s + (e.spentUsd ?? e.reservedUsd), 0);

export function planProblems(plan: Plan, o: { market: string; option: string; comparison: string; caseIds: string[]; approvedUsd: number; neededUsd: number; ledger: LedgerEntry[] }): string[] {
  const bad: string[] = [];
  const m = plan.markets[o.market];
  const opt = m?.options[o.option];
  if (!m || !opt) return [`no option "${o.option}" for market ${o.market} in plan.json`];
  if (opt.disabled) bad.push(`option ${o.option} is disabled: ${opt.disabled}`);
  if (o.approvedUsd > APPROVED_MARKET_USD + 1e-9) bad.push(`the approved total $${o.approvedUsd} is above the owner's budget of $${APPROVED_MARKET_USD} per market`);
  if (opt.capUsd > APPROVED_MARKET_USD + 1e-9) bad.push(`plan.json gives ${o.market}/${o.option} a cap of $${opt.capUsd}, above the owner's budget of $${APPROVED_MARKET_USD} per market`);
  if (opt.comparison !== o.comparison) bad.push(`option ${o.option} is for the comparison "${opt.comparison}", not "${o.comparison}"`);
  const extra = o.caseIds.filter((id) => !opt.cases.includes(id));
  if (extra.length) bad.push(`cases outside the option ${o.option}: ${extra.join(", ")}`);
  if (!(o.approvedUsd > 0)) bad.push("CERT_TOTAL_CAP_USD (the owner-approved total for this invocation) is not set");
  if (o.approvedUsd > opt.capUsd + 1e-9) bad.push(`the approved total $${o.approvedUsd} is above the plan's hard cap for ${o.market}/${o.option}: $${opt.capUsd}`);
  if (o.approvedUsd + 1e-9 < o.neededUsd) bad.push(`the approved total $${o.approvedUsd} is below the sum of the per-arm caps $${o.neededUsd}; run fewer cases (--only) or ask for more`);
  const used = usedOf(o.ledger, o.market, o.comparison);
  const ceiling = m.ceilingUsd[o.comparison] ?? 0;
  if (used + o.approvedUsd > ceiling + 1e-9) bad.push(`the lab ledger shows $${used.toFixed(2)} already used of the ${o.market} ${o.comparison} ceiling $${ceiling}; $${o.approvedUsd} more would pass it`);
  // One budget per market, across every comparison and invocation (the owner approved $12.90 per market in all).
  const marketCeiling = Math.min(m.marketCeilingUsd ?? APPROVED_MARKET_USD, APPROVED_MARKET_USD);
  const usedAll = o.ledger.filter((e) => e.market === o.market).reduce((s, e) => s + (e.spentUsd ?? e.reservedUsd), 0);
  if (usedAll + o.approvedUsd > marketCeiling + 1e-9) bad.push(`the lab ledger shows $${usedAll.toFixed(2)} already used of the ${o.market} market budget $${marketCeiling}; $${o.approvedUsd} more would pass it`);
  return bad;
}

/**
 * Final acceptance: every must-appear fact of a case is in what the designer is given (brief, follow-up or the
 * business's details), word for word up to spaces and letter case. A missing one refuses the run: the designer
 * cannot be scored on a fact the case never gave her.
 */
export function requirementProblems(cases: CaseInput[]): string[] {
  const norm = (t: string) => t.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase();
  const out: string[] = [];
  for (const c of cases) {
    const given = norm([c.brief, c.followup ?? "", JSON.stringify(c.business)].join("\n"));
    for (const f of c.meta.mustAppear ?? []) if (!given.includes(norm(f))) out.push(`${c.meta.id}: must-appear fact "${f}" is not in the brief, the follow-up or the business's details`);
    const both = (c.meta.mustAppear ?? []).filter((f) => (c.meta.background ?? []).includes(f));
    for (const f of both) out.push(`${c.meta.id}: "${f}" is both a must-appear fact and background`);
  }
  return out;
}
