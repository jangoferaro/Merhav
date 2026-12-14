/**
 * The creative director's side before any frame is made: the questions to answer, and at least three
 * directions that differ in how they work, not in colour. Each direction names its technique and says
 * why the story needs it; "it is available" or "it is cheap" is not a reason.
 */
import { z } from "zod";
import { tokens } from "../refbank.js";
import { jaccard, TECHNIQUE_TAGS } from "./units.js";
import { noAiVideo, type Step } from "./techniques.js";
import { estimate, type Line } from "./costs.js";

/** Answered before directions are written. Each answer must be concrete enough to draw. */
export const QUESTIONS = [
  { id: "truth", q: "What is true about this business that a customer feels, in one sentence?" },
  { id: "change", q: "What changes in the film, from what to what?" },
  { id: "moment", q: "Which single moment carries the change? Describe it as one frame." },
  { id: "pov", q: "Whose eyes are we in, and how close?" },
  { id: "feel", q: "What should the viewer feel at the end, and what should they do?" },
  { id: "world", q: "What is the world made of: material, light, sound?" },
  { id: "avoid", q: "What would the obvious, generic version look like, so we can avoid it?" },
  { id: "proof", q: "What must the viewer see so no line of copy needs to explain it?" },
  { id: "brand", q: "What in the brand stays fixed, and what may this campaign change?" },
  { id: "limits", q: "What can we not show truthfully (claims, faces, places), and what replaces it?" },
] as const;

export const Direction = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  logline: z.string().min(20),
  mechanism: z.string().min(20),
  keyFrame: z.string().min(20),
  technique: z.array(z.enum(TECHNIQUE_TAGS)).min(1),
  whyTechnique: z.string().min(30),
  camera: z.string().min(1),
  light: z.string().min(1),
  motion: z.string().min(1),
  sound: z.string().min(1),
  type: z.string().min(1),
  risk: z.strictObject({ artistic: z.string().min(10), mitigation: z.string().min(10) }),
  steps: z.array(z.strictObject({ tool: z.string(), kind: z.enum(["still", "edit", "plate", "texture", "audio", "judge", "frames", "video"]), count: z.number().int().min(0) })),
  cost: z.array(z.strictObject({ price: z.string(), qty: z.number().min(0), why: z.string() })),
  references: z.array(z.string()).default([]),
});
export type Direction = z.infer<typeof Direction>;

const LAZY = /\b(available|already have|cheap(est)?|easy|easiest|default|quick(est)?|simple(st)?)\b|זמין|זול|קל |ברירת מחדל/i;

/** Problems with a set of directions for one brief. Empty means the set may go to the owner. */
export function review(ds: Direction[], seconds: number): string[] {
  const issues: string[] = [];
  if (ds.length < 3) issues.push(`only ${ds.length} directions; at least 3 are needed`);
  for (const d of ds) {
    const story = tokens(`${d.logline} ${d.mechanism} ${d.keyFrame}`);
    const why = tokens(d.whyTechnique);
    const tied = [...why].filter((w) => story.has(w) && w.length > 3).length;
    if (LAZY.test(d.whyTechnique) && tied < 3) issues.push(`${d.id}: the technique is justified by convenience, not by the story`);
    else if (tied < 2) issues.push(`${d.id}: the reason for the technique does not mention the story`);
    for (const w of noAiVideo(d.steps as Step[], seconds)) issues.push(`${d.id}: ${w}`);
  }
  for (let i = 0; i < ds.length; i++) for (let j = i + 1; j < ds.length; j++) {
    const a = ds[i], b = ds[j];
    const lead = a.technique[0] === b.technique[0];
    const mech = jaccard(tokens(a.mechanism), tokens(b.mechanism));
    const frame = jaccard(tokens(a.keyFrame), tokens(b.keyFrame));
    if (lead && mech >= 0.35) issues.push(`${a.id} and ${b.id}: same lead technique and a similar mechanism (${mech.toFixed(2)})`);
    else if (mech >= 0.5) issues.push(`${a.id} and ${b.id}: the mechanisms are nearly the same (${mech.toFixed(2)})`);
    if (frame >= 0.5) issues.push(`${a.id} and ${b.id}: the key frames are nearly the same (${frame.toFixed(2)})`);
  }
  return issues;
}

/** What the owner sees before approving: each direction's paid lines and total, unchecked prices named. */
export function costSheet(ds: Direction[]) {
  return ds.map((d) => ({ id: d.id, title: d.title, ...estimate(d.cost as Line[]) }));
}
