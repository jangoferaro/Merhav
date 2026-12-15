/**
 * 7D.5-D part 4: a picture of a reference, only when it may be used.
 *
 * The library keeps professional analysis (text) of each work, never a copy of it. The audit (2026-12) found no
 * reference with a picture stored here and none whose licence allows passing its picture on: the source pages
 * are editorial pages of studios and magazines (all rights reserved). So today every reference reaches the model
 * as text: its principle, what to learn without copying, and its limits.
 *
 * A picture can be added to a reference only with a licence that allows it (the owner's own work, a licence
 * granted in writing, CC0, CC BY with credit) and a local file. Then at most MAX_REF_PICTURES small thumbnails
 * (REF_THUMB_PX on the long side, enough to read composition, light and hierarchy, not to reproduce the work)
 * go with a request, and what was passed is written down. The goal is to learn principles, not to copy works.
 */
import fs from "node:fs";
import path from "node:path";
import type { DesignRef } from "./library";

export const MAX_REF_PICTURES = 2;
export const REF_THUMB_PX = 384;
/** Licences under which a picture of a reference may be passed to a model for study. */
export const PERMITTED = ["owner", "written_permission", "CC0", "CC-BY"] as const;
export type RefVisual = { file: string; licence: (typeof PERMITTED)[number] | string; credit: string };

const DIR = path.join(process.cwd(), "server/modules/design/refs/visuals");

/** The reference's picture, when one is stored with a permitted licence; else null (text only). */
export function visualFor(r: DesignRef & { visual?: RefVisual }): RefVisual | null {
  const v = r.visual;
  if (!v || !(PERMITTED as readonly string[]).includes(v.licence) || !v.credit?.trim()) return null;
  const f = path.join(DIR, path.basename(v.file));
  return fs.existsSync(f) ? { ...v, file: f } : null;
}

export type PassedRef = { id: string; as: "text" | "text+thumbnail"; chars: number; licence?: string };

/** What goes to the model for these references: text for each, a thumbnail only where permitted (at most two). */
export async function refsForModel(refs: (DesignRef & { visual?: RefVisual })[]): Promise<{ text: string; images: { type: "image"; source: { type: "base64"; media_type: "image/jpeg"; data: string } }[]; passed: PassedRef[] }> {
  const images: { type: "image"; source: { type: "base64"; media_type: "image/jpeg"; data: string } }[] = [];
  const passed: PassedRef[] = [];
  const lines: string[] = [];
  for (const r of refs) {
    const line = `- ${r.id} (${r.area}): ${r.principle} Learn without copying: ${r.learnWithoutCopying}${r.limits ? ` Limits: ${r.limits}` : ""}`;
    const v = images.length < MAX_REF_PICTURES ? visualFor(r) : null;
    if (v) {
      const sharp = (await import("sharp")).default;
      const jpg = await sharp(fs.readFileSync(v.file)).resize(REF_THUMB_PX, REF_THUMB_PX, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer();
      images.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpg.toString("base64") } });
      lines.push(`${line} [thumbnail ${images.length}: ${v.credit}, ${v.licence}; for study, not to copy]`);
      passed.push({ id: r.id, as: "text+thumbnail", chars: line.length, licence: v.licence });
    } else {
      lines.push(line);
      passed.push({ id: r.id, as: "text", chars: line.length });
    }
  }
  return { text: lines.join("\n"), images, passed };
}
