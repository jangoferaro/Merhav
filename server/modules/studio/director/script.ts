/**
 * The director's script (studio phase 6): a film as a list of shots, each one fully directed:
 * how long it lasts, what it is for, the feeling, the place, the objects, what they do, the
 * composition, the camera, the type, the motion, the sound and the way into the next shot.
 *
 * It is plain data (JSON): the model writes it, the engine draws it. No code from the model ever
 * runs; a value the engine does not know (a part, a motion, a sound) is caught by the feasibility
 * check before anything is drawn.
 */

import { z } from "zod";

const unit = z.number().min(0).max(1);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
/** A colour: one of the film's palette roles, or a hex colour. */
const color = z.union([z.enum(["bg", "ink", "accent", "soft", "light"]), hex]);
const direction = z.enum(["up", "down", "left", "right", "in", "out", "none"]);

export const ObjectUse = z.object({
  id: z.string().min(1).max(40).describe("a name for this object in the shot, used by motions and sounds"),
  part: z.string().describe("a part from the parts library"),
  why: z.string().max(200).describe("what this object shows the viewer, in the story"),
  essential: z.boolean().describe("true when the story cannot be understood without it"),
  x: z.number().min(-0.5).max(1.5).describe("where its anchor sits, 0 left .. 1 right (beyond: partly off the frame)"),
  y: z.number().min(-0.5).max(1.5).describe("where its anchor sits, 0 top .. 1 bottom (beyond: partly off the frame)"),
  scale: z.number().min(0.1).max(5).default(1),
  flip: z.boolean().default(false).describe("mirror it left-right (parts face left by default)"),
  rotate: z.number().min(-180).max(180).default(0),
  layer: z.number().int().min(-5).max(10).default(0).describe("higher is in front"),
  cropBottom: unit.optional().describe("cut the object off below this height of the frame (under a blanket, in the water, behind a counter)"),
  pose: z.record(z.string(), z.number()).default({}).describe("the part's pose values at the start of the shot"),
  poseTo: z
    .array(z.object({ at: z.number().min(0), seconds: z.number().min(0.05).default(0.5), pose: z.record(z.string(), z.number()) }))
    .default([])
    .describe("pose changes over the shot (ears lift, eyes close, the hand opens)"),
  colors: z.object({ fill: color.optional(), shade: color.optional(), light: color.optional(), ink: color.optional() }).default({}),
});

export const TypeUse = z.object({
  id: z.string().min(1).max(40),
  role: z.enum(["word", "line", "brand", "cta", "caption"]).describe("word: the shot's big word; line: a sentence; brand: the business's name; cta: the action"),
  text: z.string().min(1).max(80),
  essential: z.boolean(),
  x: unit,
  y: unit.describe("the baseline"),
  size: z.number().min(24).max(420).describe("font size in px on a 1080x1920 frame"),
  weight: z.union([z.literal(400), z.literal(700), z.literal(800)]).default(800),
  color: color.default("ink"),
  perLetter: z.boolean().default(false).describe("each letter moves on its own (trembling letters)"),
  layer: z.number().int().min(-5).max(10).default(5),
  box: z.boolean().default(false).describe("set on a filled pill (for the action)"),
});

export const MotionUse = z.object({
  target: z.string().describe("an object id, an object's joint as id.joint (dog.tail), or a type id"),
  verb: z.string().describe("a motion from the motion library, chosen for what it means"),
  start: z.number().min(0).describe("seconds from the start of the shot"),
  seconds: z.number().min(0.1).max(20),
  intensity: unit.default(0.5),
  speed: z.number().min(0.25).max(4).default(1),
  direction: direction.default("none"),
});

export const SoundUse = z.object({
  at: z.number().min(0).describe("seconds from the start of the shot"),
  sound: z.string().describe("a sound id from the sound library, or 'external' to ask an outside source"),
  describe: z.string().max(200).describe("what is heard, in plain words (a short scared whimper of a small dog)"),
  volume: unit.default(0.7),
  essential: z.boolean().describe("true when the story needs this sound at this moment"),
});

export const Shot = z.object({
  id: z.string().min(1).max(30),
  seconds: z.number().min(0.6).max(8).describe("משך: how long the shot is on screen"),
  purpose: z.string().min(3).max(240).describe("מטרת השוט: what the viewer must understand by its end"),
  emotion: z.string().min(2).max(80).describe("רגש: the feeling of the shot"),
  setting: z
    .object({
      kind: z.enum(["color", "gradient", "floor", "spot"]),
      color: color,
      color2: color.optional().describe("for a gradient (bottom) or a floor (the floor's colour)"),
      floorY: unit.default(0.78).describe("for a floor: where the floor begins"),
      place: z.string().max(120).describe("סביבה: where we are, in words (a living room at home, a clinic floor, an indoor pool)"),
    })
    .describe("סביבה"),
  objects: z.array(ObjectUse).max(8).describe("אובייקטים"),
  actions: z.string().max(300).describe("פעולות: what happens in the shot, in words"),
  composition: z.object({ focus: z.string().describe("the id of what the eye goes to first"), layout: z.string().max(120) }).describe("קומפוזיציה"),
  camera: z
    .object({
      move: z.enum(["static", "push-in", "pull-out", "pan-left", "pan-right", "tilt-up", "tilt-down", "shake", "drift"]),
      amount: unit.default(0.4),
      focusX: unit.default(0.5),
      focusY: unit.default(0.5),
    })
    .describe("תנועת מצלמה"),
  type: z.array(TypeUse).max(4).describe("טיפוגרפיה"),
  motion: z.array(MotionUse).max(14).describe("תנועה"),
  sound: z.array(SoundUse).max(4).describe("סאונד"),
  transition: z
    .object({ kind: z.enum(["cut", "crossfade", "push-left", "push-right", "push-up", "wipe-down", "iris", "dip"]), seconds: z.number().min(0).max(1.2).default(0.3) })
    .describe("מעבר לשוט הבא"),
});

export const Palette = z.object({ bg: hex, ink: hex, accent: hex, soft: hex, light: hex });

export const DirectorScript = z.object({
  title: z.string().max(80),
  idea: z.string().max(300).describe("the one idea of the film, in a sentence"),
  story: z.string().max(400).describe("what a viewer should be able to tell after watching, with the sound off and with it on"),
  palette: Palette,
  shots: z.array(Shot).min(2).max(8),
  /** Set when the script was written by a stand-in and not by the director model. */
  simulated: z.boolean().optional(),
});

export type DirectorScript = z.infer<typeof DirectorScript>;
export type Shot = z.infer<typeof Shot>;
export type ObjectUse = z.infer<typeof ObjectUse>;
export type TypeUse = z.infer<typeof TypeUse>;
export type MotionUse = z.infer<typeof MotionUse>;
export type SoundUse = z.infer<typeof SoundUse>;
export type Palette = z.infer<typeof Palette>;
