/**
 * 7D.2: a business's visual language: the brand kit's logo, colours and fonts, plus everything a designer
 * needs to keep a brand recognisable without turning it into a template: how it photographs, illustrates,
 * composes, lights, moves and speaks; what fitted before; what was rejected; the constraints.
 *
 * Versioned per business (brand_visual_language): every change is a new version with a note, so a change
 * can be undone. "Rules" are what must hold in every piece; "range" is where campaigns may differ, and is
 * what stops the identity from becoming one repeated layout.
 */
import { z } from "zod";
import { db, now } from "../../db";
import { getBrandKit } from "../brandkit";

const line = z.string().trim().max(400);
const list = z.array(z.string().trim().min(2).max(240)).max(12);
export const VisualLanguage = z.object({
  graphic: line.default(""),
  photographic: line.default(""),
  illustrative: line.default(""),
  typeHierarchy: line.default(""),
  colorRules: line.default(""),
  logoRules: line.default(""),
  composition: line.default(""),
  materiality: line.default(""),
  minimalism: z.number().int().min(1).max(5).nullable().default(null),
  lighting: line.default(""),
  motion: line.default(""),
  voice: line.default(""),
  /** What must hold in every piece (the identity). */
  rules: list.default([]),
  /** Where campaigns may differ (the range). */
  range: list.default([]),
  fitted: list.default([]),
  rejected: list.default([]),
  constraints: list.default([]),
  preferences: list.default([]),
});
export type VisualLanguage = z.infer<typeof VisualLanguage>;

export function visualLanguage(ws: string): { version: number; data: VisualLanguage; note: string } {
  const r = db().prepare("SELECT version, data, note FROM brand_visual_language WHERE workspace_id = ? ORDER BY version DESC LIMIT 1").get(ws) as { version: number; data: string; note: string | null } | undefined;
  return r ? { version: r.version, data: VisualLanguage.parse(JSON.parse(r.data)), note: r.note ?? "" } : { version: 0, data: VisualLanguage.parse({}), note: "" };
}

/** 7D.4 diagnosis: a designer's own first proposal was read back as the brand's fixed rule (a cream background
 * locked in after one piece). A version the owner has not agreed to is marked so, and read as a suggestion. */
export const PROPOSAL = "proposal:";
export const isProposal = (note: string) => note.trim().toLowerCase().startsWith(PROPOSAL);

/** A new version from a partial change. Lists replace (not append) so a rejected item can be removed. */
export function updateVisualLanguage(ws: string, patch: Partial<VisualLanguage>, note: string) {
  const cur = visualLanguage(ws);
  const data = VisualLanguage.parse({ ...cur.data, ...patch });
  const version = cur.version + 1;
  db().prepare("INSERT INTO brand_visual_language (workspace_id, version, data, note, created_at) VALUES (?,?,?,?,?)").run(ws, version, JSON.stringify(data), note.slice(0, 300), now());
  return { version, data };
}

/** Back to an earlier version, as a new version (history is never rewritten). */
export function restoreVisualLanguage(ws: string, version: number) {
  const r = db().prepare("SELECT data FROM brand_visual_language WHERE workspace_id = ? AND version = ?").get(ws, version) as { data: string } | undefined;
  if (!r) return null;
  return updateVisualLanguage(ws, VisualLanguage.parse(JSON.parse(r.data)), `restored version ${version}`);
}

/** What the designer reads: the brand kit's facts and the language, empty fields left out. */
export function visualLanguageText(ws: string) {
  const k = getBrandKit(ws);
  const { version, data, note } = visualLanguage(ws);
  const kit = [
    k.name && `Name in the logo: ${k.name}`,
    k.tagline && `Tagline: ${k.tagline}`,
    `Brand voice preset: ${k.voice}; logo layout: ${k.layout}${k.logoMediaId ? " (the owner's own logo file: use it as is)" : k.drawn ? " (a drawn logo the owner chose: use it as is, flat, never set again in type)" : ""}`,
    k.palette && `Palette: ${JSON.stringify(k.palette)}`,
    (k.font || k.bodyFont) && `Fonts: name ${k.font || "(by voice)"}, text ${k.bodyFont || "(by voice)"}`,
    `Motion: ${k.motion}`,
  ].filter(Boolean);
  const lang = Object.entries(data)
    .filter(([, v]) => (Array.isArray(v) ? v.length : v !== "" && v !== null))
    .map(([key, v]) => `${key}: ${Array.isArray(v) ? v.join("; ") : v}`);
  return [
    `Brand kit:\n${kit.join("\n")}`,
    version
      ? isProposal(note)
        ? `Visual language (version ${version}): a PROPOSAL by the designer, not yet agreed by the owner. Read it as suggestions, not rules: a new piece may depart from it (colours, layout) when the brief calls for it; say why.\n${lang.join("\n")}`
        : `Visual language (version ${version}):\n${lang.join("\n")}`
      : "Visual language: not written yet. Propose one from the business and the brand kit, and save it once the owner agrees.",
  ].join("\n\n");
}
