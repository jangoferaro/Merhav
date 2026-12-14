/**
 * Art direction per brand. Two things kept apart on purpose:
 *  - BrandIdentity: what stays the same in every film of this business (palette, type, voice, motifs).
 *  - CampaignDirection: what this one film is about and how it works (idea, technique, shots).
 *
 * A brand's identity may colour a campaign; it may never be the only thing that differs between two
 * campaigns of two businesses. `sameFilm` catches that: one film, recoloured and retitled.
 */
import { z } from "zod";
import { tokens } from "../refbank.js";
import { jaccard, TECHNIQUE_TAGS } from "./units.js";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const BrandIdentity = z.strictObject({
  business: z.string().min(1),
  palette: z.strictObject({ ink: hex, paper: hex, accent: hex, extra: z.array(hex).max(3).default([]) }),
  type: z.strictObject({ display: z.string().min(1), text: z.string().min(1) }),
  voice: z.string().min(1),
  motifs: z.array(z.string().min(1)).max(6).default([]),
  never: z.array(z.string().min(1)).default([]),
});
export type BrandIdentity = z.infer<typeof BrandIdentity>;

export const Shot = z.strictObject({
  seconds: z.number().positive(),
  subject: z.string().min(1),
  action: z.string().min(1),
  framing: z.enum(["extreme-close", "close", "medium", "wide", "abstract"]),
  camera: z.enum(["locked", "push", "pull", "pan", "tilt", "track", "orbit", "handheld"]),
});
export type Shot = z.infer<typeof Shot>;

export const CampaignDirection = z.strictObject({
  brief: z.string().min(1),
  idea: z.string().min(1),
  mechanism: z.string().min(1),
  technique: z.array(z.enum(TECHNIQUE_TAGS)).min(1),
  shots: z.array(Shot).min(1),
  /** Colours this film adds on top of the brand, each with its job in the story. */
  storyColors: z.array(z.strictObject({ hex, job: z.string().min(1) })).default([]),
});
export type CampaignDirection = z.infer<typeof CampaignDirection>;

/** Words that belong to the brand, not to the film's structure: names, colours, motifs. */
function brandWords(b: BrandIdentity) {
  return tokens([b.business, b.voice, ...b.motifs, b.type.display, b.type.text].join(" "));
}

/** The structure of a film with the brand taken out: what happens, how it is shot, how it works. */
export function fingerprint(c: CampaignDirection, b: BrandIdentity) {
  const own = brandWords(b);
  const strip = (s: string) => new Set([...tokens(s)].filter((w) => !own.has(w)));
  return {
    technique: new Set(c.technique as string[]),
    mechanism: strip(`${c.idea} ${c.mechanism}`),
    grammar: c.shots.map((s) => `${s.framing}/${s.camera}`),
    actions: strip(c.shots.map((s) => s.action).join(" ")),
  };
}

function sequenceSimilarity(a: string[], b: string[]) {
  const n = Math.max(a.length, b.length);
  if (!n) return 1;
  let same = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] === b[i]) same++;
  return same / n;
}

/**
 * Is campaign A the same film as campaign B with other colours and words? Compares structure only,
 * after removing each brand's own words. Returns a score 0..1 and the parts that match.
 */
export function sameFilm(a: { c: CampaignDirection; b: BrandIdentity }, z2: { c: CampaignDirection; b: BrandIdentity }) {
  const fa = fingerprint(a.c, a.b), fb = fingerprint(z2.c, z2.b);
  const parts = {
    technique: jaccard(fa.technique, fb.technique),
    mechanism: jaccard(fa.mechanism, fb.mechanism),
    grammar: sequenceSimilarity(fa.grammar, fb.grammar),
    actions: jaccard(fa.actions, fb.actions),
  };
  const score = 0.15 * parts.technique + 0.35 * parts.mechanism + 0.3 * parts.grammar + 0.2 * parts.actions;
  return { score: +score.toFixed(3), parts, same: score >= 0.6 };
}

/** Where a campaign breaks the brand: colours with no brand root and no story job, things the brand never does. */
export function brandFaults(c: CampaignDirection, b: BrandIdentity): string[] {
  const faults: string[] = [];
  const brand = new Set([b.palette.ink, b.palette.paper, b.palette.accent, ...b.palette.extra].map((h) => h.toLowerCase()));
  for (const s of c.storyColors) if (brand.has(s.hex.toLowerCase())) faults.push(`${s.hex} is already a brand colour; a story colour must add something`);
  const text = `${c.idea} ${c.mechanism} ${c.shots.map((s) => `${s.subject} ${s.action}`).join(" ")}`.toLowerCase();
  for (const n of b.never) if (text.includes(n.toLowerCase())) faults.push(`uses "${n}", which the brand never does`);
  return faults;
}
