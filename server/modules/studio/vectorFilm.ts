import fs from "node:fs";
import path from "node:path";
import { FPS, FRAMES, H, W, ENGINE_FONTS, JOBS, cues, frame, type Options, type Rhythm, type SceneId } from "./motionKit";
import { filmFaults, type Copy } from "./frameCheck";
import type { SfxEvent, SfxKind } from "./sfx";

/**
 * Vector films (phase 4): a scene of the motion kit drawn frame by frame in the studio's own
 * browser (render.ts, its queue and its embedded Heebo), checked frame by frame, and given its sound
 * from the same frame numbers through sfx.ts, ending on the business's sonic signature. One sound
 * track only: the kit's demonstration score is not used here.
 *
 * Off unless the server sets STUDIO_VECTOR=on. The default ad route (brief -> conversation film or
 * word film) is unchanged; nothing calls this unless the flag is on.
 */
export const vectorReady = () => process.env.STUDIO_VECTOR === "on";

/** The sound of each scene event: the same frame draws it and plays it. Events without a sound stay silent. */
export const SOUND_OF: Record<string, SfxKind | "sig" | null> = {
  pour: "sent",
  tip: "pop",
  touch: "press",
  lift: "cut",
  reveal: null,
  turn: "cut",
  spine: "cut",
  front: "land",
  finish: "sig",
};

/** The carton's sounds come from its own moments: each wall that folds lands, the lid locks with a press, the offer carries the signature. */
export const BOX_SOUND_OF: Record<string, SfxKind | "sig" | null> = { right: "land", left: "land", front: "land", back: "land", seal: "press", offer: "sig" };

export function soundEvents(id: SceneId, seed: string, rhythm?: Rhythm): SfxEvent[] {
  return cues(id, rhythm).flatMap((c): SfxEvent[] => {
    const kind = (id === "box" ? BOX_SOUND_OF : SOUND_OF)[c.name];
    if (!kind) return [];
    return kind === "sig" ? [{ t: c.seconds, kind: "sig", seed }] : [{ t: c.seconds, kind }];
  });
}

/**
 * The engine's settings per scene, from its own frame check: in the reference print scene the stamp
 * starts (frames 0-2) and lifts away (84-87) inside the headline's line box, so the headline sits 34 px higher.
 */
export const SCENE_DEFAULTS: Partial<Record<SceneId, Options>> = { print: { headroom: 34 } };

export const copyOf = (id: SceneId, o: Options = {}): Copy => ({ headline: o.title ?? JOBS[id].title, service: o.service ?? JOBS[id].service, cta: o.cta ?? JOBS[id].cta });

/**
 * Renders a scene to `outFile` (MP4, 1080x1920, 30 fps, 6 s): picture, check, then sound.
 * Returns the frame check and the sound events; the marks of every frame are kept for a report.
 */
export async function renderVectorFilm(id: SceneId, given: Options, outFile: string, seed: string, how: { css?: string; silent?: boolean } = {}) {
  const o = { ...SCENE_DEFAULTS[id], ...given };
  const { renderFrameFilm, fontCss } = await import("./render");
  const { mixSfx } = await import("./sfx");
  const silent = outFile.replace(/\.mp4$/, "") + ".silent.mp4";
  const started = Date.now();
  const marks = await renderFrameFilm({ frame: (f) => frame(id, f, o, ENGINE_FONTS), width: W, height: H, count: FRAMES, fps: FPS, outFile: silent, head: how.css ?? fontCss("he"), measure: true });
  const pictureMs = Date.now() - started;
  const events = how.silent ? [] : soundEvents(id, seed, o.rhythm);
  if (how.silent) fs.renameSync(silent, outFile);
  else {
    await mixSfx(silent, events, outFile, FRAMES / FPS, false);
    fs.rmSync(silent, { force: true });
  }
  return { check: filmFaults(marks, copyOf(id, o), FPS), events, marks, pictureMs, totalMs: Date.now() - started, bytes: fs.statSync(outFile).size };
}

/** For an agent: the scene in a business's studio library (only with the flag on). */
export async function makeVectorFilm(ws: string, id: SceneId, o: Options = {}) {
  if (!vectorReady()) throw new Error("vector films are off (STUDIO_VECTOR)");
  const { db, newId, now } = await import("../../db");
  const { mediaDir } = await import("./index");
  const mid = newId();
  const file = `${mid}.mp4`;
  const r = await renderVectorFilm(id, o, path.join(mediaDir(ws), file), ws);
  const c = copyOf(id, o);
  db()
    .prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(mid, ws, "video", file, "video/mp4", r.bytes, c.headline, `${c.headline}\n${c.service}`, JSON.stringify({ format: "vector-film", scene: id, check: r.check.faults, readable: r.check.readable }), now());
  return { id: mid, check: r.check };
}

/**
 * The parts the agents may use, what each takes, how to call it, where it stops, and how it could
 * mislead. Read by the strategist only when vector films are on.
 */
export const VECTOR_ASSETS = [
  {
    name: "impression (stamp on a surface)",
    params: "scene 'print'; paper: true for a plain sheet instead of the bag; title, service, cta",
    how: "renderVectorFilm('print', {paper, title, service, cta}, out, businessId)",
    limits: "one fixed mark (cherries); the stamp, bag and timing are fixed: fall, touch at frame 46, lift 61, reveal 91",
    misleading: "it shows ink printed by a hand stamp; it does not prove engraving, embossing or printing on any other material, and the mark is a drawn sample, not the customer's logo",
  },
  {
    name: "notebook (letter embossed on a cover)",
    params: "scene 'notebook'; letter: one Hebrew letter chosen before rendering; title, service, cta",
    how: "renderVectorFilm('notebook', {letter: 'ש', title, service, cta}, out, businessId)",
    limits: "one letter only, blind (no foil); one cloth hardcover; the letter turns with the cover; touch at frame 80",
    misleading: "it shows a blind deboss on a cloth cover; it does not prove foil, colour printing, leather, engraving or a choice of covers",
  },
  {
    name: "binding (a turning book)",
    params: "scene 'book'; title, service, cta",
    how: "renderVectorFilm('book', {...}, out, businessId)",
    limits: "a defined box with SVG faces seen in orthographic projection; no 3D models are loaded",
    misleading: "the cover art is a drawn sample, not a real design the business made",
  },
  {
    name: "cup (latte art)",
    params: "scene 'coffee'; title, service, cta",
    how: "renderVectorFilm('coffee', {...}, out, businessId)",
    limits: "one heart pattern, top view",
    misleading: "an illustration of the process; it promises no result a course participant will reach",
  },
  {
    name: "folding carton (a flat sheet folds into a branded box)",
    params: "scene 'box'; the business's own brand kit (logo, palette, fonts, rhythm) is applied by the host; title, service, cta",
    how: "makeBrandedFilm(businessId, brief, {scene: 'box', reason, evidence}) -> the host checks the verified service 'custom-folding-carton' and the kit",
    limits: "one carton shape; the walls fold and the lid locks; the logo sits on a label on the lid and the front; lyrical or snap rhythm from the kit",
    misleading: "a graphic illustration of branded packaging: it shows no tabs, glue, die line or spec, so it does not prove a structural design, a material, a print method or a size",
  },
  {
    name: "easing: spring, smooth, coast",
    params: "frame numbers (start, end), spring speed and decay",
    how: "import { spring, smooth, coast } from motionKit",
    limits: "spring overshoots its target; clamp it where an overshoot would break the picture",
    misleading: "none in itself",
  },
];

export const vectorAssetsText = () =>
  "VECTOR PARTS (drawn in code, no cost; use only where the part shows this exact service):\n" +
  VECTOR_ASSETS.map((a) => `- ${a.name}: ${a.params}. Limits: ${a.limits}. Could mislead: ${a.misleading}.`).join("\n");
