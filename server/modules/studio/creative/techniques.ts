/**
 * Production techniques A..J: what each can do in our engine today, what it lacks, what it costs.
 *
 * The rule that holds for all of them: AI may make stills, edits, audio and judgements. Motion, camera,
 * compositing and rendering happen in our engine. No AI video service, and no workaround that makes a
 * video out of generated frames.
 */
import type { TechniqueTag } from "./units.js";

export type Status = "built" | "partial" | "missing";
export type Technique = {
  id: string;
  letter: string;
  name: string;
  tag: TechniqueTag;
  status: Status;
  can: string[];
  cannot: string[];
  engine: string[];
  needs: string[];
  /** Paid calls for one 15 s film, as a range in USD. Engine time is not counted. */
  usd15s: [number, number];
  test: string;
};

export const TECHNIQUES: Technique[] = [
  {
    id: "kinetic-type", letter: "A", name: "Kinetic typography", tag: "kinetic-type", status: "built",
    can: ["Hebrew and Latin type set per letter, with weight, fold and hierarchy", "words that act: break, sink, rebuild", "type inside a lit, refracting world (cinema engine)"],
    cannot: ["type cannot carry a face or a hand: the emotion must live in the sentence"],
    engine: ["wordFilm.ts", "typeset.ts", "cinema/water.js", "cinema/scenes/swim-letgo.js"],
    needs: [],
    usd15s: [0, 0.02],
    test: "Render, then a blind viewer retells the film from stills without the brief; the retelling must name the change.",
  },
  {
    id: "vector", letter: "B", name: "Vector animation", tag: "vector", status: "built",
    can: ["characters from parts with joints and poses", "30+ motion verbs", "brand colours without drift"],
    cannot: ["rich material, light and texture: vector reads as explainer unless lit and textured"],
    engine: ["vectorFilm.ts", "motionKit.ts", "director/"],
    needs: [],
    usd15s: [0, 0.3],
    test: "Comprehension gate (6A/6B) plus the art critic's anti-pattern check for 'icon collection'.",
  },
  {
    id: "ai-photo", letter: "C", name: "AI still photography", tag: "ai-photo", status: "partial",
    can: ["photoreal stills of places, hands, products, light", "edits with up to 16 reference images and a mask"],
    cannot: ["consistency of one face across stills without references", "motion: stills move only in our engine"],
    engine: ["imagegen.ts"],
    needs: ["budget per still", "layer split and depth to move a still in 2.5D (see 2.5d)"],
    usd15s: [0.2, 1.4],
    test: "Generate the key still at low quality first, critic reads it for anatomy and light, then one high-quality pass.",
  },
  {
    id: "ai-illustration", letter: "D", name: "AI illustration", tag: "ai-illustration", status: "partial",
    can: ["painted or printed looks with texture, grain and real light", "a style sheet held across stills by reference images"],
    cannot: ["style drift between stills without references", "hands and anatomy need a check every time"],
    engine: ["imagegen.ts"],
    needs: ["budget per still", "a style reference set per brand"],
    usd15s: [0.2, 1.4],
    test: "Style sheet first; every still compared against it by the critic; anatomy flagged frame by frame.",
  },
  {
    id: "2.5d", letter: "E", name: "2.5D cinematic", tag: "2.5d", status: "partial",
    can: ["WebGL camera moves, refraction, caustics, light rays, grain (built)", "parallax between layers we draw (built)"],
    cannot: ["split a photo into depth layers: needs a depth model and a matting model"],
    engine: ["cinema/water.js", "cinema/film.ts"],
    needs: ["onnxruntime-node (MIT)", "Depth Anything V2 Small (Apache-2.0)", "BiRefNet (MIT)"],
    usd15s: [0, 0],
    test: "Depth and matte on a test still, then a slow push-in; check for stretched edges and halo at 2x.",
  },
  {
    id: "collage", letter: "F", name: "Collage and mixed media", tag: "collage", status: "missing",
    can: ["paper, print and halftone textures procedurally", "cut-outs once matting exists"],
    cannot: ["clean cut-outs of photos without a matting model"],
    engine: [],
    needs: ["BiRefNet via onnxruntime-node", "paper and print texture shaders"],
    usd15s: [0, 0.6],
    test: "Cut-out edges at 2x zoom; the critic checks that each piece casts a believable paper shadow.",
  },
  {
    id: "product", letter: "G", name: "Product visualisation", tag: "product", status: "missing",
    can: ["a product still lit and cut out, moved in 2.5D with contact shadow (once matting exists)"],
    cannot: ["true 3D turns without a 3D model of the product"],
    engine: [],
    needs: ["matting model", "three (MIT) for a real 3D model when the business has one"],
    usd15s: [0, 0.4],
    test: "The product must sit on a surface: contact shadow present, no float; label legible at phone size.",
  },
  {
    id: "procedural", letter: "H", name: "Procedural", tag: "procedural", status: "partial",
    can: ["water, light, particles, noise fields in shaders, deterministic per frame"],
    cannot: ["organic subjects such as people and animals"],
    engine: ["cinema/water.js"],
    needs: [],
    usd15s: [0, 0],
    test: "Same seed renders the same frame twice; motion has a cause the viewer can name.",
  },
  {
    id: "footage", letter: "I", name: "Real footage editing", tag: "footage", status: "built",
    can: ["the owner's own clips: transcribe, cut, vertical, Hebrew captions"],
    cannot: ["footage we do not have: we never generate video"],
    engine: ["clips.ts"],
    needs: ["the business's footage or licensed footage"],
    usd15s: [0, 0.1],
    test: "Cuts land on speech boundaries; captions match the words heard.",
  },
  {
    id: "hybrid", letter: "J", name: "Hybrid", tag: "hybrid", status: "partial",
    can: ["type over a lit procedural world (built)", "AI stills inside our camera and light (once 2.5D layers exist)"],
    cannot: ["mixing registers without one rule that says why each register is there"],
    engine: ["cinema/"],
    needs: ["what each part needs"],
    usd15s: [0, 2],
    test: "Every register must have a stated job; the critic flags a register that adds nothing.",
  },
];

export const technique = (id: string) => {
  const t = TECHNIQUES.find((x) => x.id === id);
  if (!t) throw new Error(`unknown technique ${id}`);
  return t;
};

/** A paid or generative step in a production plan. */
export type Step = { tool: string; kind: "still" | "edit" | "plate" | "texture" | "audio" | "judge" | "frames" | "video"; count: number };

const VIDEO_SERVICES = /\b(runway|kling|veo|sora|luma|pika|hailuo|minimax[- ]?video|seedance|gen-?[234])\b|text-?to-?video|image-?to-?video/i;

/**
 * Refuse any plan that makes motion with AI. Generated stills are fine; generated frames that become
 * video are not, whatever they are called. Two or more generated images per second of film is treated
 * as a frame sequence.
 */
export function noAiVideo(steps: Step[], seconds: number): string[] {
  const why: string[] = [];
  for (const s of steps) {
    if (VIDEO_SERVICES.test(s.tool)) why.push(`${s.tool}: an AI video service`);
    if (s.kind === "video" || s.kind === "frames") why.push(`${s.tool}: makes ${s.kind}, motion must come from our engine`);
  }
  const images = steps.filter((s) => s.kind === "still" || s.kind === "edit" || s.kind === "plate").reduce((n, s) => n + s.count, 0);
  if (seconds > 0 && images / seconds >= 2) why.push(`${images} generated images for ${seconds}s is a frame sequence`);
  return why;
}
