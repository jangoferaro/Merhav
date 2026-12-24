/**
 * The script as the director model writes it (studio phase 6B), and its translation into the
 * engine's script (script.ts).
 *
 * Structured output can only hold what a strict JSON schema can say: no free-form maps (a pose is
 * a list of name and value), no optional fields (every field is written; "" or 1 means "none", as
 * each field says), no colour patterns. Ranges are said in words. The translation then checks the
 * result against the engine's own schema. A number outside its range is brought into it, and every
 * such change is written down (never quiet); words a viewer reads are never changed.
 */

import { z } from "zod";
import { DirectorScript, type DirectorScript as Script } from "./script";

const Pair = z.object({ name: z.string(), value: z.number() });

const LObject = z.object({
  id: z.string().describe("a short name for this object in the shot, used by motions and sounds"),
  part: z.string().describe("a part id from the parts library"),
  why: z.string().describe("what this object shows the viewer, in the story"),
  essential: z.boolean().describe("true when the story cannot be understood without it"),
  x: z.number().describe("its anchor, 0 left .. 1 right (-0.5..1.5: partly off the frame)"),
  y: z.number().describe("its anchor, 0 top .. 1 bottom (-0.5..1.5)"),
  scale: z.number().describe("0.1..5, 1 is the part's own size"),
  flip: z.boolean().describe("mirror left-right (parts face left)"),
  rotate: z.number().describe("degrees, -180..180"),
  layer: z.number().describe("integer -5..10, higher is in front"),
  cropBottom: z.number().describe("cut the object off below this height of the frame, 0..1 (under a blanket, in water); 1 for no cut"),
  pose: z.array(Pair).describe("the part's pose values at the start of the shot (names from the part's pose list)"),
  poseTo: z.array(z.object({ at: z.number().describe("seconds into the shot"), seconds: z.number().describe("how long the change takes"), pose: z.array(Pair) })).describe("pose changes over the shot"),
  colors: z.object({ fill: z.string(), shade: z.string(), light: z.string(), ink: z.string() }).describe('a palette role (bg, ink, accent, soft, light) or #rrggbb each; "" keeps the part\'s own colour'),
});

const LType = z.object({
  id: z.string(),
  role: z.enum(["word", "line", "brand", "cta", "caption"]).describe("word: the shot's big word; line: a sentence; brand: the business's name; cta: the action"),
  text: z.string().describe("Hebrew, at most 80 characters"),
  essential: z.boolean(),
  x: z.number().describe("0..1, the centre of the text"),
  y: z.number().describe("0..1, the baseline"),
  size: z.number().describe("font size in px on a 1080x1920 frame, 24..420"),
  weight: z.enum(["400", "700", "800"]),
  color: z.string().describe("a palette role or #rrggbb"),
  perLetter: z.boolean().describe("each letter moves on its own"),
  layer: z.number().describe("integer -5..10"),
  box: z.boolean().describe("set on a filled pill (for the action)"),
});

const LMotion = z.object({
  target: z.string().describe("an object id, an object's joint as id.joint, or a type id"),
  verb: z.string().describe("a motion from the motion library, chosen for what it means"),
  start: z.number().describe("seconds from the start of the shot"),
  seconds: z.number().describe("0.1..20"),
  intensity: z.number().describe("0..1"),
  speed: z.number().describe("0.25..4"),
  direction: z.enum(["up", "down", "left", "right", "in", "out", "none"]),
});

const LSound = z.object({
  at: z.number().describe("seconds from the start of the shot"),
  sound: z.string().describe("a sound id from the sound library"),
  describe: z.string().describe("what is heard, in plain words"),
  volume: z.number().describe("0..1"),
  essential: z.boolean(),
});

const LShot = z.object({
  id: z.string(),
  seconds: z.number().describe("0.6..8"),
  purpose: z.string().describe("what the viewer must understand by the end of the shot"),
  emotion: z.string(),
  setting: z.object({
    kind: z.enum(["color", "gradient", "floor", "spot"]),
    color: z.string().describe("a palette role or #rrggbb"),
    color2: z.string().describe('the gradient\'s bottom or the floor\'s colour; "" for none'),
    floorY: z.number().describe("0..1, where a floor begins"),
    place: z.string().describe("where we are, in words"),
  }),
  objects: z.array(LObject).describe("at most 8"),
  actions: z.string().describe("what happens in the shot, in words"),
  composition: z.object({ focus: z.string().describe("the id of what the eye goes to first"), layout: z.string() }),
  camera: z.object({ move: z.enum(["static", "push-in", "pull-out", "pan-left", "pan-right", "tilt-up", "tilt-down", "shake", "drift"]), amount: z.number(), focusX: z.number(), focusY: z.number() }),
  type: z.array(LType).describe("at most 4"),
  motion: z.array(LMotion).describe("at most 14"),
  sound: z.array(LSound).describe("at most 4"),
  transition: z.object({ kind: z.enum(["cut", "crossfade", "push-left", "push-right", "push-up", "wipe-down", "iris", "dip"]), seconds: z.number().describe("0..1.2") }),
});

export const LlmScript = z.object({
  title: z.string(),
  idea: z.string().describe("the one idea of the film, in a sentence"),
  story: z.string().describe("what a viewer should be able to tell after watching"),
  palette: z.object({ bg: z.string(), ink: z.string(), accent: z.string(), soft: z.string(), light: z.string() }).describe("#rrggbb each"),
  shots: z.array(LShot).describe("2..8 shots"),
  wanted: z.array(z.string()).describe("what you would have used if the studio had it (a part, a motion, a sound, a camera, a font); empty if nothing"),
});
export type LlmScript = z.infer<typeof LlmScript>;

/** The engine script from the model's, with every number brought into range written down. */
export function fromLlm(l: LlmScript): { script: Script; notes: string[]; wanted: string[] } {
  const notes: string[] = [];
  const n = (where: string, v: number, lo: number, hi: number, int = false) => {
    let x = Math.min(hi, Math.max(lo, v));
    if (int) x = Math.round(x);
    if (x !== v) notes.push(`${where}: ${v} → ${x}`);
    return x;
  };
  const clip = (where: string, s: string, max: number) => {
    if (s.length <= max) return s;
    notes.push(`${where}: a note of ${s.length} characters shortened to ${max} (not shown on screen)`);
    return s.slice(0, max);
  };
  const pose = (ps: { name: string; value: number }[]) => Object.fromEntries(ps.map((p) => [p.name, p.value]));
  const col = (c: string) => (c === "" ? undefined : c);
  const raw = {
    title: clip("title", l.title, 80),
    idea: clip("idea", l.idea, 300),
    story: clip("story", l.story, 400),
    palette: l.palette,
    shots: l.shots.map((s) => {
      const at = (k: string) => `${s.id}.${k}`;
      return {
        id: s.id,
        seconds: n(at("seconds"), s.seconds, 0.6, 8),
        purpose: clip(at("purpose"), s.purpose, 240),
        emotion: clip(at("emotion"), s.emotion, 80),
        setting: { kind: s.setting.kind, color: s.setting.color, color2: col(s.setting.color2), floorY: n(at("floorY"), s.setting.floorY, 0, 1), place: clip(at("place"), s.setting.place, 120) },
        objects: s.objects.map((o) => ({
          id: o.id,
          part: o.part,
          why: clip(at(`${o.id}.why`), o.why, 200),
          essential: o.essential,
          x: n(at(`${o.id}.x`), o.x, -0.5, 1.5),
          y: n(at(`${o.id}.y`), o.y, -0.5, 1.5),
          scale: n(at(`${o.id}.scale`), o.scale, 0.1, 5),
          flip: o.flip,
          rotate: n(at(`${o.id}.rotate`), o.rotate, -180, 180),
          layer: n(at(`${o.id}.layer`), o.layer, -5, 10, true),
          ...(o.cropBottom < 1 ? { cropBottom: n(at(`${o.id}.cropBottom`), o.cropBottom, 0, 1) } : {}),
          pose: pose(o.pose),
          poseTo: o.poseTo.map((p) => ({ at: n(at(`${o.id}.poseTo.at`), p.at, 0, 1e3), seconds: n(at(`${o.id}.poseTo.seconds`), p.seconds, 0.05, 1e3), pose: pose(p.pose) })),
          colors: Object.fromEntries(Object.entries(o.colors).filter(([, v]) => v !== "")),
        })),
        actions: clip(at("actions"), s.actions, 300),
        composition: { focus: s.composition.focus, layout: clip(at("layout"), s.composition.layout, 120) },
        camera: { move: s.camera.move, amount: n(at("camera.amount"), s.camera.amount, 0, 1), focusX: n(at("camera.focusX"), s.camera.focusX, 0, 1), focusY: n(at("camera.focusY"), s.camera.focusY, 0, 1) },
        type: s.type.map((t) => ({
          id: t.id,
          role: t.role,
          text: t.text,
          essential: t.essential,
          x: n(at(`${t.id}.x`), t.x, 0, 1),
          y: n(at(`${t.id}.y`), t.y, 0, 1),
          size: n(at(`${t.id}.size`), t.size, 24, 420),
          weight: Number(t.weight),
          color: t.color,
          perLetter: t.perLetter,
          layer: n(at(`${t.id}.layer`), t.layer, -5, 10, true),
          box: t.box,
        })),
        motion: s.motion.map((m, i) => ({
          target: m.target,
          verb: m.verb,
          start: n(at(`motion${i}.start`), m.start, 0, 1e3),
          seconds: n(at(`motion${i}.seconds`), m.seconds, 0.1, 20),
          intensity: n(at(`motion${i}.intensity`), m.intensity, 0, 1),
          speed: n(at(`motion${i}.speed`), m.speed, 0.25, 4),
          direction: m.direction,
        })),
        sound: s.sound.map((x, i) => ({ at: n(at(`sound${i}.at`), x.at, 0, 1e3), sound: x.sound, describe: clip(at(`sound${i}.describe`), x.describe, 200), volume: n(at(`sound${i}.volume`), x.volume, 0, 1), essential: x.essential })),
        transition: { kind: s.transition.kind, seconds: n(at("transition"), s.transition.seconds, 0, 1.2) },
      };
    }),
  };
  // Whatever is still wrong (a colour that is not a colour, too many shots, a text over 80 characters) fails here, with its reasons.
  const r = DirectorScript.safeParse(raw);
  if (!r.success) throw new ScriptError(r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  return { script: r.data, notes, wanted: l.wanted };
}

export class ScriptError extends Error {
  constructor(readonly problems: string[]) {
    super(`the director's script does not fit the engine: ${problems.slice(0, 8).join("; ")}`);
  }
}

/** The engine script back in the model's form (for a revision: the model reads what it wrote). */
export function toLlm(s: Script, wanted: string[] = []): LlmScript {
  const pairs = (p: Record<string, number>) => Object.entries(p).map(([name, value]) => ({ name, value }));
  return {
    title: s.title,
    idea: s.idea,
    story: s.story,
    palette: s.palette,
    wanted,
    shots: s.shots.map((x) => ({
      ...x,
      setting: { ...x.setting, color2: x.setting.color2 ?? "" },
      objects: x.objects.map((o) => ({
        ...o,
        cropBottom: o.cropBottom ?? 1,
        pose: pairs(o.pose),
        poseTo: o.poseTo.map((p) => ({ ...p, pose: pairs(p.pose) })),
        colors: { fill: o.colors.fill ?? "", shade: o.colors.shade ?? "", light: o.colors.light ?? "", ink: o.colors.ink ?? "" },
      })),
      type: x.type.map((t) => ({ ...t, weight: String(t.weight) as "400" | "700" | "800" })),
    })),
  };
}
