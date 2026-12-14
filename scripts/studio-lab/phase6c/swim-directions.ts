/**
 * Three directions for one moment of the swim brief: the child lets go of the wall.
 * Same brief, three different mechanisms. Costs are upper bounds from creative/costs.ts.
 */
import type { Direction } from "../../../server/modules/studio/creative/directions.js";

export const SWIM_SECONDS = 15;

export const SWIM_DIRECTIONS: Direction[] = [
  {
    id: "photoreal",
    title: "At water level",
    logline: "The camera sits half in, half out of the pool. A child's fingers hold the tiled wall, then open, and the light under the water carries the hand away.",
    mechanism: "A split frame at the waterline: above is the noise of the hall, below is quiet refracted light. The release happens below the line, where only the viewer can see it.",
    keyFrame: "Extreme close at the waterline: small wet fingers on a blue tile edge, caustic light crawling over the knuckles, droplets on the lens above.",
    technique: ["ai-photo", "2.5d", "procedural"],
    whyTechnique: "The release of the fingers on the wall must feel physically true: wet skin, tile, refracted light. Photoreal stills give the skin and tile; our engine adds the waterline, caustics and the slow push, so the light moves while the hand stays real.",
    camera: "Locked at the waterline, one slow push toward the fingers, a tilt down after the release.",
    light: "Overhead hall light broken by the surface into moving caustics on skin and tile.",
    motion: "Water surface, caustics, droplets and the push are engine motion. The fingers change between two stills on a cut hidden by a splash; nothing is morphed.",
    sound: "Muffled hall above, close underwater hum below; the release is a soft bubble, then silence.",
    type: "One quiet line after the release, set on the dry part of the frame.",
    risk: { artistic: "Two stills of one hand must match exactly, or the cut reads as a jump; anatomy of small fingers fails often.", mitigation: "Generate the open hand as an edit of the gripping still with a mask, check anatomy at 2x, keep the cut inside a splash." },
    steps: [
      { tool: "gpt-image-2", kind: "still", count: 4 },
      { tool: "gpt-image-2", kind: "edit", count: 3 },
      { tool: "gpt-image-2 (draft)", kind: "still", count: 8 },
      { tool: "elevenlabs-sfx", kind: "audio", count: 1 },
    ],
    cost: [
      { price: "img2-tall-low", qty: 8, why: "drafts to find the frame" },
      { price: "img2-tall-high", qty: 4, why: "plates: wall grip, hall, mom's hand, instructor's hand" },
      { price: "img2-tall-med", qty: 3, why: "masked edits: open hand and matches" },
      { price: "el-sfx", qty: 0.5, why: "water and bubble sounds" },
    ],
    references: ["lupina-immersion-pool-anxiety-split-screen"],
  },
  {
    id: "illustration",
    title: "Painted courage",
    logline: "A painted child holds three things in turn: mom's hand, the instructor's hand, the wall. Each grip is a painting; between them the paint itself ripples like water.",
    mechanism: "Three painted panels that share one surface of water. Each letting go sends a ripple across the paint into the next panel, so courage travels as a wave.",
    keyFrame: "A gouache child, chin above the water, fingers on a painted tile edge; brush strokes of light on the water around the hand.",
    technique: ["ai-illustration", "2.5d", "procedural"],
    whyTechnique: "Fear in a small child is softer when painted: the illustration keeps the child's face kind and the hands readable, and the painted water lets each ripple of letting go travel between panels, which photographs cannot do.",
    camera: "Lateral track across the three panels, slowing at each grip.",
    light: "Warm painted light from the hall, cool light inside the water.",
    motion: "Ripples, paint shimmer and the track are engine motion over painted layers; the child's pose changes only on cuts.",
    sound: "Brush-like water textures, a hum that lifts with each release.",
    type: "Hand-lettered single line at the end, in the paint's texture.",
    risk: { artistic: "Style drift between panels and soft, wrong anatomy in hands.", mitigation: "A style sheet first, every panel an edit with the sheet as reference, anatomy checked per panel before motion." },
    steps: [
      { tool: "gpt-image-2", kind: "still", count: 5 },
      { tool: "gpt-image-2 (style sheet)", kind: "still", count: 6 },
      { tool: "elevenlabs-sfx", kind: "audio", count: 1 },
    ],
    cost: [
      { price: "img2-tall-low", qty: 4, why: "style exploration" },
      { price: "img2-tall-med", qty: 2, why: "style sheet" },
      { price: "img2-tall-high", qty: 5, why: "panels: mom, instructor, wall, release, swimming" },
      { price: "el-sfx", qty: 0.5, why: "water textures" },
    ],
    references: ["futuredeluxe-shy-garden-stillness"],
  },
  {
    id: "type",
    title: "The sentence is the grip",
    logline: "The words 'I am holding' hang from the pool's edge by their tops. One by one the letters let go, sink, burst into bubbles and rise again as 'I am swimming'.",
    mechanism: "Language is the body: letters fold over the coping like fingers, the grip is literal, and the release turns the same letters into a new sentence under water.",
    keyFrame: "Hebrew letters folded over a stone pool edge, their bottoms under the waterline, refracted and lit by caustics, one letter already sinking in a trail of bubbles.",
    technique: ["kinetic-type", "procedural", "2.5d"],
    whyTechnique: "The brief is about the moment of letting go; when the letters themselves hold the pool edge, the viewer feels the grip loosen without a face, and the refracting water makes the letters' release physical.",
    camera: "A tilt from the air into the water as the line slides under, then locked.",
    light: "Dark warm hall above, glowing water below, caustics on tiles and letters.",
    motion: "Letters fold, tremble, release, sink, burst into bubbles and rebuild; the waterline rises with the story.",
    sound: "Pool ambience, a heartbeat at the grip, a bubble at each release, a chime on the name.",
    type: "Fredoka; amber for land and mom, aqua for water and the instructor.",
    risk: { artistic: "It may read as a clever type trick rather than a child's courage.", mitigation: "Keep the trembling slow and human, end on the child's own words, test with a blind viewer." },
    steps: [{ tool: "elevenlabs-sfx", kind: "audio", count: 1 }],
    cost: [{ price: "el-sfx", qty: 0.5, why: "replace synth stand-ins with real water sounds (optional)" }],
    references: ["dumbar-dandad-imagine-variable-font"],
  },
];
