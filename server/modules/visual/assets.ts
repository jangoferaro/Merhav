/**
 * 7D.4 visual assets: every picture the visual engine touches, kept per business, by content.
 *
 * - A file is named by the sha256 of its bytes and is written once: a source is never overwritten,
 *   and the same bytes are stored once.
 * - Next to it, a small record says where it came from: uploaded, generated (provider, model, prompt,
 *   cost), cut out, edited, composed; with the parent assets and the exact operation and parameters.
 *   So any result can be traced back to its sources and made again step by step.
 * - Only this business's folder is ever read: an id from another business is "not found".
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ENV } from "../../env";

export type AssetOrigin = "upload" | "generated" | "edit_ai" | "processed" | "cutout" | "composed" | "rendered" | "fixture";
export type AssetMeta = {
  id: string;
  workspaceId: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  origin: AssetOrigin;
  /** The assets this one was made from (none for an upload or a generation from a prompt alone). */
  parents: string[];
  /** The operation that made it, exactly, so it can be made again. */
  op?: { name: string; params: unknown };
  /** For generated or AI-edited pictures: who made it and what it cost. */
  provider?: { name: string; model: string; prompt?: string; costUsd?: number };
  /** Areas that must not change (a product, a logo, a label), in this asset's pixels. */
  protected?: { x: number; y: number; w: number; h: number; label: string }[];
  note?: string;
  createdAt: string;
};

const SAFE_ID = /^[a-f0-9]{24}$/;
const dir = (ws: string) => {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(ws)) throw new Error("bad workspace id");
  const d = path.join(ENV.dataDir, "visual", ws);
  fs.mkdirSync(d, { recursive: true });
  return d;
};

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/avif": "avif", "image/svg+xml": "svg" };

export async function putAsset(ws: string, data: Buffer, meta: Omit<AssetMeta, "id" | "workspaceId" | "mime" | "width" | "height" | "bytes" | "createdAt"> & { mime?: string }): Promise<AssetMeta> {
  const sharp = (await import("sharp")).default;
  const info = await sharp(data, { failOn: "error" }).metadata(); // a broken file fails here, before it is stored
  const mime = meta.mime ?? `image/${info.format === "jpeg" ? "jpeg" : info.format}`;
  if (!EXT[mime]) throw new Error(`unsupported picture type: ${mime}`);
  const id = crypto.createHash("sha256").update(data).digest("hex").slice(0, 24);
  const d = dir(ws);
  const file = path.join(d, `${id}.${EXT[mime]}`);
  const metaFile = path.join(d, `${id}.json`);
  if (fs.existsSync(metaFile)) return JSON.parse(fs.readFileSync(metaFile, "utf8")) as AssetMeta; // same bytes: same asset
  fs.writeFileSync(file, data, { flag: "wx" });
  const m: AssetMeta = { ...meta, id, workspaceId: ws, mime, width: info.width ?? 0, height: info.height ?? 0, bytes: data.length, createdAt: new Date().toISOString() };
  fs.writeFileSync(metaFile, JSON.stringify(m, null, 1), { flag: "wx" });
  return m;
}

export function getAsset(ws: string, id: string): { meta: AssetMeta; data: Buffer } | null {
  if (!SAFE_ID.test(id)) return null;
  const metaFile = path.join(dir(ws), `${id}.json`);
  if (!fs.existsSync(metaFile)) return null;
  const meta = JSON.parse(fs.readFileSync(metaFile, "utf8")) as AssetMeta;
  if (meta.workspaceId !== ws) return null;
  return { meta, data: fs.readFileSync(path.join(dir(ws), `${id}.${EXT[meta.mime]}`)) };
}

export function assetMeta(ws: string, id: string) {
  return getAsset(ws, id)?.meta ?? null;
}

/** The chain of operations that made an asset, oldest first: what to replay to make it again. */
export function lineage(ws: string, id: string, seen = new Set<string>()): AssetMeta[] {
  const m = assetMeta(ws, id);
  if (!m || seen.has(id)) return [];
  seen.add(id);
  return [...m.parents.flatMap((p) => lineage(ws, p, seen)), m];
}

export function listAssets(ws: string): AssetMeta[] {
  return fs
    .readdirSync(dir(ws))
    // 7D.11: the folder also holds the business's own records (_allowance.json): they are not assets. Reading one as an
    // asset crashed every AI picture plan of a business whose owner had set a monthly allowance.
    .filter((f) => f.endsWith(".json") && !f.startsWith("_"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir(ws), f), "utf8")) as AssetMeta)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export const dataUri = (a: { meta: AssetMeta; data: Buffer }) => `data:${a.meta.mime};base64,${a.data.toString("base64")}`;
