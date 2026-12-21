/**
 * What the director model gets besides the brief (studio phase 6B): the studio's study materials
 * (general craft, no film of ours as an example) and the engine's capabilities (what it can draw,
 * move and play, and what the gate measures). Nothing here names a business or a film.
 */

import { PARTS } from "./parts";
import { verbCatalog } from "./motions";
import { soundCatalog } from "./sound";

export const STUDY = `THE STUDIO'S STUDY MATERIALS

1. Story before style. A short ad tells one small story: a person (or animal) in a moment of trouble, the turn when the business arrives, the relief, then the name and one action. If the frames alone (sound off) do not tell it, it is not told.
2. The first second decides. Open on the moment of trouble itself, not on a logo or a greeting.
3. One idea per shot. Each shot has one thing the viewer must understand by its end (its purpose); everything in the shot serves it. Two to six shots; the whole film 10 to 16 seconds.
4. Show, then say. Pictures carry the story; words name what the picture cannot (the service, the promise, the action). Few words, big, on screen long enough to read twice (about 0.4 s per word, never under 1.2 s).
5. Motion means something. Every motion is chosen from the library by its meaning: fear trembles, relief settles, arrival rushes in, an action invitation pulses. A word may move by what it says. Never move things for decoration; a still frame is better than a meaningless wiggle.
6. Emotion has a path. The film moves through feelings (from worry to calm, from stuck to free); say the feeling of each shot and make the poses, colours, camera and motion carry it.
7. Bodies act. Use the parts' pose values and joints to act: what a character feels shows in its eyes, ears, mouth, posture, hands.
8. Composition: one focus per shot, where the eye goes first; text never over a face; keep everything that matters inside the frame and clear of the edges.
9. Transitions carry the turn: a hard cut for a jolt, a soft crossfade or dip for relief, a push for arrival.
10. The end: the business's name (role brand), one plain action (role cta, on a pill), and the promise in words the brief supports. Nothing the brief does not say: no prices, hours, guarantees or offers that are not in it.
11. Hebrew: natural spoken Hebrew, correct agreement and final letters, short full sentences where one word would not be understood. No slogans, no puns on the name, no English.
12. Sound helps the story land (a whimper, a knock, a chime at the turn); mark a sound essential only if the moment needs it. The film must still work with the sound off.`;

export function capabilities() {
  const parts = Object.values(PARTS)
    .map(
      (p) =>
        `- ${p.id} (${p.he}; ${p.tags.join(", ")}): ${p.size[0]}x${p.size[1]} px at scale 1, anchored at its ${p.anchor}; faces left (flip to face right). Joints: ${Object.keys(p.joints).join(", ") || "none"}. Pose: ${Object.entries(p.pose).map(([k, v]) => `${k}=${v.value} (${v.means})`).join("; ") || "none"}. Colours fill/shade/light/ink can be set.`,
    )
    .join("\n");
  return `THE ENGINE'S CAPABILITIES

THE FRAME: 1080x1920 px, 30 frames a second, 6 to 20 seconds in all, 2 to 8 shots. Positions are shares of the frame (x 0 left .. 1 right, y 0 top .. 1 bottom). One Hebrew typeface for all text (the font cannot be chosen). Text is set right to left, centred on its x.
SETTINGS: a flat colour, a gradient (color to color2), a floor (a wall colour and a floor colour from floorY down), or a spotlight on a colour.
CAMERA: static, push-in, pull-out, pan-left, pan-right, tilt-up, tilt-down, shake, drift; amount 0..1; focusX/focusY say where it pushes to.
TRANSITIONS: cut, crossfade, push-left, push-right, push-up, wipe-down, iris, dip; seconds 0..1.2 (overlapping the next shot).
TEXT ROLES: word (a big single word), line (a sentence), brand (the name), cta (the action; set box true for a pill), caption (small). perLetter makes each letter move on its own.

WHAT THE GATE MEASURES (a film that fails any of these is not approved):
- every essential object is on screen (at least half of it inside the frame) and visible;
- every essential text is fully visible at some point, its ink inside the safe frame (30 px from the sides, 60 px from top and bottom) and at least 36 px tall;
- the last shot has a brand and a cta;
- Hebrew rules: no final letter inside a word, no plain מ/נ/כ at the end of a word, no Latin letters except in the brand, no double spaces or doubled words;
- a blind viewer who sees only the frames (no sound, no brief) must understand the business, the service, the promise and the action, and nothing may mislead;
- the strongest motion of each shot is checked frame by frame: it must read as what it means;
- a Hebrew editor reads every line.
Nobody listens to the sound; the film must work silent.

THE PARTS LIBRARY
${parts}

THE MOTION LIBRARY (state motions hold their pose after their window; loop motions play only inside it)
${verbCatalog()}

THE SOUND LIBRARY
${soundCatalog()}`;
}
