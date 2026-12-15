/**
 * 7D.2: design directions. For significant creative work the designer proposes at least three directions
 * that differ in substance, weighs them and picks one; only the chosen one is produced.
 *
 * "Differ in substance" is checked in code: every pair of directions must differ in at least three of the
 * six craft fields, and one of those must be the idea or the composition. Two directions that share the
 * idea and the layout and change only colours and fonts are one direction, and are sent back.
 */
import { z } from "zod";
import { db, newId, now } from "../../db";
import { tokens } from "../studio/refbank.js";

const f = z.string().trim().min(12).max(600);
export const DesignDirection = z.object({
  name: z.string().trim().min(2).max(60),
  idea: f,
  composition: f,
  typography: f,
  color: f,
  materiality: f,
  imagery: f,
  emotion: z.string().trim().min(3).max(200),
  pros: z.string().trim().min(5).max(400),
  cons: z.string().trim().min(5).max(400),
  /** "free": our renderer and the business's own assets. "paid": needs a paid image (plan and cost first). */
  cost: z.enum(["free", "paid"]),
  /** 7D.5: the advertising concept behind the look (Alon's method). Required for an ad job's directions. */
  concept: z
    .object({
      insight: f, // the human truth the ad rests on
      need: f, // what the customer needs
      promise: f, // what the business can credibly promise (from its details only)
      seen: f, // what is seen in the ad
      copyRole: f, // what the words do (and what they leave to the picture)
      execution: f, // how it is made with our tools
      costEstimate: z.string().trim().min(2).max(200), // e.g. "free: photo + type", "$0.04 AI edit (owner's approval)"
    })
    .optional(),
  /** 7D.5: the reference whose principle this direction applies (retrieved for this job), and how. */
  reference: z.object({ id: z.string().min(2).max(120), principleApplied: z.string().trim().min(10).max(300) }).optional(),
});
export type DesignDirection = z.infer<typeof DesignDirection>;

export const CRAFT_FIELDS = ["idea", "composition", "typography", "color", "materiality", "imagery"] as const;

const jaccard = (a: string, b: string) => {
  const x = tokens(a),
    y = tokens(b);
  if (!x.size && !y.size) return 1;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
};

/** The fields in which two directions really differ (word overlap under 0.35). */
export function differences(a: DesignDirection, b: DesignDirection) {
  return CRAFT_FIELDS.filter((k) => jaccard(a[k], b[k]) < 0.35);
}

/** Problems with a set of directions; empty means they can be weighed. */
export function directionProblems(ds: DesignDirection[], min = 3): string[] {
  const out: string[] = [];
  if (ds.length < min) out.push(`${ds.length} direction(s): significant work needs at least ${min} that differ in substance`);
  for (let i = 0; i < ds.length; i++)
    for (let j = i + 1; j < ds.length; j++) {
      const d = differences(ds[i], ds[j]);
      if (d.length < 3 || !(d.includes("idea") || d.includes("composition")))
        out.push(`"${ds[i].name}" and "${ds[j].name}" differ only in ${d.length ? d.join(", ") : "nothing"}: change the idea or the composition, not just colours and fonts`);
    }
  return out;
}

/** The concept-level fields: a new look over the same insight, promise and idea is not a new concept. */
export const CONCEPT_FIELDS = ["insight", "need", "promise", "seen"] as const;

/**
 * 7D.5: problems with a set of ad concepts. Every concept states all of its parts; every pair differs in the
 * advertising idea AND in at least one concept field (insight, need, promise, what is seen). Moving the colour,
 * the font or the photo is not a new concept.
 */
export function conceptProblems(ds: DesignDirection[]): string[] {
  const out: string[] = [];
  for (const d of ds) if (!d.concept) out.push(`"${d.name}" has no concept: give insight, need, promise, seen, copyRole, execution and costEstimate (and the idea and emotion you already give)`);
  if (out.length) return out;
  for (let i = 0; i < ds.length; i++)
    for (let j = i + 1; j < ds.length; j++) {
      const a = ds[i], b = ds[j];
      const ideaDiffers = jaccard(a.idea, b.idea) < 0.35;
      const conceptDiffers = CONCEPT_FIELDS.filter((k) => jaccard(a.concept![k], b.concept![k]) < 0.35);
      if (!ideaDiffers || !conceptDiffers.length)
        out.push(`"${a.name}" and "${b.name}" are one concept (${!ideaDiffers ? "the same advertising idea" : "the same insight, need, promise and picture"}): a new colour, font or photo is a new execution, not a new concept`);
    }
  return out;
}

/**
 * Saves a set of directions in a SHUFFLED order (7D.5): the order they were written in is not the order they
 * are weighed in, so a preference for "the first one" can be told apart from a preference for the one written
 * first. `written[k]` is the written index of the direction shown at position k. DIRECTIONS_SHUFFLE=0 keeps the order.
 */
export function saveDirections(ws: string, brief: string, ds: DesignDirection[], o: { source?: string; seed?: number } = {}) {
  const id = `dd_${newId()}`;
  const written = ds.map((_, i) => i);
  if (process.env.DIRECTIONS_SHUFFLE !== "0") {
    let s = o.seed ?? (Math.random() * 2 ** 31) | 0;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = written.length - 1; i > 0; i--) {
      const k = Math.floor(rnd() * (i + 1));
      [written[i], written[k]] = [written[k], written[i]];
    }
  }
  const shown = written.map((w) => ds[w]);
  db()
    .prepare("INSERT INTO design_directions (id, workspace_id, brief, directions, written, source, created_at) VALUES (?,?,?,?,?,?,?)")
    .run(id, ws, brief.slice(0, 2000), JSON.stringify(shown), JSON.stringify(written), o.source ?? "", now());
  return { id, shown, written };
}

/** How the choices fall, by shown position and by written position (to see an order bias, not assume it). */
export function orderStats(ws?: string) {
  const rows = db()
    .prepare(`SELECT directions, written, chosen FROM design_directions WHERE chosen IS NOT NULL ${ws ? "AND workspace_id = ?" : ""}`)
    .all(...(ws ? [ws] : [])) as { directions: string; written: string | null; chosen: number }[];
  const byShown: Record<number, number> = {}, byWritten: Record<number, number> = {};
  for (const r of rows) {
    byShown[r.chosen] = (byShown[r.chosen] ?? 0) + 1;
    const w = r.written ? (JSON.parse(r.written) as number[])[r.chosen] : r.chosen;
    byWritten[w] = (byWritten[w] ?? 0) + 1;
  }
  return { choices: rows.length, byShown, byWritten };
}

export function chooseDirection(ws: string, id: string, index: number, reason: string, name?: string): DesignDirection | null | { mismatch: string } {
  const r = db().prepare("SELECT directions FROM design_directions WHERE workspace_id = ? AND id = ?").get(ws, id) as { directions: string } | undefined;
  if (!r) return null;
  const ds = JSON.parse(r.directions) as DesignDirection[];
  if (!ds[index]) return null;
  // Consistency: the index and the name must be the same direction (the order was shuffled).
  if (name && name.trim() !== ds[index].name) return { mismatch: `index ${index} is "${ds[index].name}", not "${name.trim()}"${ds.findIndex((d) => d.name === name.trim()) >= 0 ? ` (that one is index ${ds.findIndex((d) => d.name === name.trim())})` : ""}` };
  db().prepare("UPDATE design_directions SET chosen = ?, reason = ? WHERE id = ?").run(index, reason.slice(0, 600), id);
  return ds[index];
}

export function getDirections(ws: string, id: string) {
  const r = db().prepare("SELECT * FROM design_directions WHERE workspace_id = ? AND id = ?").get(ws, id) as { brief: string; directions: string; chosen: number | null; reason: string } | undefined;
  return r ? { brief: r.brief, directions: JSON.parse(r.directions) as DesignDirection[], chosen: r.chosen, reason: r.reason } : null;
}

/** The chosen direction as art direction for the producer's brief. */
export function directionBrief(d: DesignDirection) {
  return `Art direction "${d.name}". Idea: ${d.idea} Composition: ${d.composition} Typography: ${d.typography} Colour: ${d.color} Materiality: ${d.materiality} Imagery: ${d.imagery} Feeling: ${d.emotion}`;
}
