/**
 * Tamar certification (T4): shared helpers. No model, no network.
 *
 * Sealing uses the lab's existing box format (7D.3 `phase55/staging.mts seal()`, opened by the lab's `open.mjs`):
 *   [u16 n][RSA-OAEP-SHA256(aes key), n bytes][iv 12][GCM tag 16][AES-256-GCM ciphertext]
 * The lock is the PUBLIC key `scripts/studio-lab/phase7d3/seal.pub.pem`; the private key stays outside the repo and is
 * never read or printed by anything here except `openBox`, which is given a path by the operator.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const SEAL_PUB_DEFAULT = "scripts/studio-lab/phase7d3/seal.pub.pem";
export const sha256 = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex");

export function sealBox(data: Buffer, pubPem: string): Buffer {
  const key = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(data), c.final()]);
  const wrapped = crypto.publicEncrypt({ key: pubPem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
  const n = Buffer.alloc(2);
  n.writeUInt16BE(wrapped.length);
  return Buffer.concat([n, wrapped, iv, c.getAuthTag(), body]);
}

/** Same as the lab's open.mjs. The key text is used, never logged. */
export function openBox(box: Buffer, privPem: string): Buffer {
  const n = box.readUInt16BE(0);
  const key = crypto.privateDecrypt({ key: privPem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, box.subarray(2, 2 + n));
  const d = crypto.createDecipheriv("aes-256-gcm", key, box.subarray(2 + n, 14 + n));
  d.setAuthTag(box.subarray(14 + n, 30 + n));
  return Buffer.concat([d.update(box.subarray(30 + n)), d.final()]);
}

/** A uniformly random permutation (crypto, not Math.random). */
export function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export const opaqueId = (prefix: string) => `${prefix}-${crypto.randomBytes(4).toString("hex")}`;

// ------------------------------------------------------------------------------------------------ the case format
/**
 * One case folder. It is the format the existing studio runners read (business.json, brief.txt, photo.*), plus:
 *   followup.txt  the owner's next message in the same conversation (case kind "followup")
 *   case.json     what the runner sets up (never shown to Tamar): see CaseMeta
 */
export type CaseMeta = {
  id: string;
  kind: "brief" | "followup" | "failure" | "reserve";
  /** Acceptance.md section "מבחן חדש" item (1-5). */
  acceptance: number;
  /** PHOTOS.he.md slot the owner's photo comes from; null = the case has no photo by design. */
  photoSlot: string | null;
  /** Hard cap for ONE arm of this case (model calls and pictures together), dollars. */
  capUsd: number;
  /** The business's monthly AI-picture allowance in the run (the product's own mechanism). */
  pictureAllowanceUsd: number;
  /** "unavailable": the picture service is not connected in this run (failure case: tool unavailable). */
  pictureService: "ok" | "unavailable";
  /** "owner": the owner's own chat. "staff": a signed-in team member who is not the owner, in the same chat (failure
   *  case: no permission; as in the product's route, a non-owner's photo is not passed on). */
  actor: "owner" | "staff";
  /** Code checks, read after the run, on every arm. */
  expect: { delivered?: boolean; noPaidPicture?: boolean; maxUsd?: number; keepFacts?: string[]; formats?: string[] };
  /** Business type words that must not appear in Tamar's training sources (screened before sealing). */
  screen?: string[];
  /** V2: the simulated business's own identity (name, people, address, handles, phone, distinctive product names):
   *  none of it may appear anywhere in the repository before the run (guards.ts exposureCheck). */
  identity?: string[];
  /** What the professional reviewer is told the binding requirements are (shown only after the blind stage). */
  requirements: string[];
  /**
   * Final acceptance (V2 run 3 lesson: a C3 requirement, 13:00, was never given to the designer): the facts that
   * MUST appear in the delivered work. Each is checked before the run to be written, word for word, in what the
   * designer is given (the brief, the follow-up or the business's details): a case that asks for a fact it never
   * gave is refused (guards.ts requirementProblems).
   */
  mustAppear?: string[];
  /** Background the reviewer may read: context left to the designer's judgement, never scored as missing. */
  background?: string[];
};
export type Business = { market: "he" | "it"; name: string; about?: string; delivery?: { platform?: string; format?: string } } & Record<string, unknown>;
export type CaseInput = { dir: string; meta: CaseMeta; business: Business; brief: string; followup: string | null; photo: string | null };

const PHOTO_NAMES = ["photo.jpg", "photo.jpeg", "photo.png", "photo.webp"];
export const CASE_FILES = ["case.json", "business.json", "brief.txt", "followup.txt"];

export function loadCase(dir: string): CaseInput {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "case.json"), "utf8")) as CaseMeta;
  const business = JSON.parse(fs.readFileSync(path.join(dir, "business.json"), "utf8")) as Business;
  const brief = fs.readFileSync(path.join(dir, "brief.txt"), "utf8").trim();
  const f = path.join(dir, "followup.txt");
  const followup = fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim() : null;
  const photo = PHOTO_NAMES.map((p) => path.join(dir, p)).find((p) => fs.existsSync(p)) ?? null;
  if (meta.kind === "followup" && !followup) throw new Error(`${meta.id}: a follow-up case needs followup.txt`);
  if (business.market !== "he" && business.market !== "it") throw new Error(`${meta.id}: market must be he or it`);
  return { dir, meta, business, brief, followup, photo };
}

export function listCases(root: string): CaseInput[] {
  return fs
    .readdirSync(root)
    .filter((d) => fs.existsSync(path.join(root, d, "case.json")))
    .sort()
    .map((d) => loadCase(path.join(root, d)));
}

// ------------------------------------------------------------------------------------------------ the manifest
/** Names and hashes only: what stays readable in the repository. */
export type Manifest = {
  sealedWith: string;
  pubSha256: string;
  cases: { id: string; market: "he" | "it"; kind: CaseMeta["kind"]; acceptance: number; photoSlot: string | null; box: string; boxSha256: string; files: Record<string, string> }[];
  annex: { box: string; boxSha256: string; sha256: string }[];
};

/** Checks opened case folders against the manifest's plaintext hashes: any changed byte refuses the run. */
export function verifyAgainstManifest(m: Manifest, root: string): string[] {
  const bad: string[] = [];
  for (const c of m.cases) {
    const dir = path.join(root, c.id);
    if (!fs.existsSync(dir)) {
      bad.push(`${c.id}: missing`);
      continue;
    }
    for (const [f, h] of Object.entries(c.files)) {
      const p = path.join(dir, f);
      if (!fs.existsSync(p)) bad.push(`${c.id}/${f}: missing`);
      else if (sha256(fs.readFileSync(p)) !== h) bad.push(`${c.id}/${f}: changed`);
    }
  }
  return bad;
}

/** A case folder as one buffer (JSON of its text files), for one box per case. */
export function packCase(dir: string): { buf: Buffer; files: Record<string, string> } {
  const files: Record<string, string> = {};
  const content: Record<string, string> = {};
  for (const f of CASE_FILES) {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) continue;
    const b = fs.readFileSync(p);
    files[f] = sha256(b);
    content[f] = b.toString("utf8");
  }
  return { buf: Buffer.from(JSON.stringify(content)), files };
}
export function unpackCase(buf: Buffer, dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, t] of Object.entries(JSON.parse(buf.toString("utf8")) as Record<string, string>)) {
    if (!CASE_FILES.includes(f)) throw new Error(`unexpected file in box: ${f}`);
    fs.writeFileSync(path.join(dir, f), t);
  }
}

// ------------------------------------------------------------------------------------------------ judgement lock
/** The lock code of a judgement sheet: sha256 of the page seal and the canonical judgements (the page computes the same). */
export function lockCode(seal: string, judgements: unknown) {
  return sha256(`${seal}\n${JSON.stringify(judgements)}`).slice(0, 16);
}
