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

export function saveDirections(ws: string, brief: string, ds: DesignDirection[]) {
  const id = `dd_${newId()}`;
  db().prepare("INSERT INTO design_directions (id, workspace_id, brief, directions, created_at) VALUES (?,?,?,?,?)").run(id, ws, brief.slice(0, 2000), JSON.stringify(ds), now());
  return id;
}

export function chooseDirection(ws: string, id: string, index: number, reason: string) {
  const r = db().prepare("SELECT directions FROM design_directions WHERE workspace_id = ? AND id = ?").get(ws, id) as { directions: string } | undefined;
  if (!r) return null;
  const ds = JSON.parse(r.directions) as DesignDirection[];
  if (!ds[index]) return null;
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
