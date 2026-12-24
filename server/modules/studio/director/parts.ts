/**
 * The vector parts library (studio phase 6): drawn, reusable objects that a director's scene puts
 * on the stage. A part is drawn by code from a few numbers (its pose and its colours), never from
 * an image, so it moves smoothly, takes the brand's colours and never carries stray text.
 *
 * A part has joints (an ear, a tail, a head, the fingers): a motion can move one joint alone (the
 * tail wags, the ears droop). Parts are built from parts: the dog uses the ear and the tail, the
 * child in the pool uses the goggles, so a fix to one shows everywhere.
 *
 * Coordinates: each part is drawn around its own origin (`anchor` says where: the ground under it
 * or its centre), at its natural size (`size`); the scene places, scales and turns it.
 */

import type { Pose } from "./motions";

export type Colors = { fill: string; shade: string; light: string; ink: string };
export type PoseValues = Record<string, number>;
/** Wraps a joint's drawing in its motion (around the joint's pivot). */
export type JointFn = (name: string, svg: string) => string;
export type Part = {
  id: string;
  he: string;
  tags: string[];
  size: [number, number];
  anchor: "bottom" | "center" | "left";
  colors: Colors;
  joints: Record<string, [number, number]>;
  /** Pose values with their defaults (each 0..1 unless said otherwise). */
  pose: Record<string, { value: number; means: string }>;
  /** t: seconds in the shot (for parts that live on their own: water moves, bubbles rise). */
  draw: (c: Colors, pose: PoseValues, joint: JointFn, t: number) => string;
};

const n = (x: number) => +x.toFixed(2);
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const el = (x: number, y: number, rx: number, ry: number, c: string, extra = "") => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}" fill="${c}"${extra}/>`;
const circle = (x: number, y: number, r: number, c: string, extra = "") => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${c}"${extra}/>`;
const rr = (x: number, y: number, w: number, h: number, r: number, c: string, extra = "") => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(r)}" fill="${c}"${extra}/>`;
const fillPath = (d: string, c: string, extra = "") => `<path d="${d}" fill="${c}"${extra}/>`;
const line = (d: string, c: string, w: number, extra = "") => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${n(w)}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
const g = (t: string, s: string) => `<g transform="${t}">${s}</g>`;

/** A pose as an SVG transform around a pivot. */
export function poseTransform(p: Pose, pivot: [number, number] = [0, 0]) {
  const [x, y] = pivot;
  return `translate(${n(p.dx + x)} ${n(p.dy + y)}) rotate(${n(p.rot)}) scale(${n(p.sx)} ${n(p.sy)}) translate(${n(-x)} ${n(-y)})`;
}

// ── Animals ────────────────────────────────────────────────────────────────────────────────────

/** A floppy ear hanging from (0,0); `droop` 0 perked, 1 flat back; `perk` lifts it. */
function earShape(c: Colors, droop: number) {
  // Fear pins the ear back and flat against the head, not just lower.
  const a = -18 + 78 * droop;
  return g(`rotate(${n(a)}) scale(1 ${n(1 - 0.3 * droop)})`, fillPath("M -6 -8 C 52 -22 78 34 64 104 C 58 140 22 140 14 104 C 6 62 -22 26 -6 -8 Z", c.shade) + fillPath("M 8 12 C 40 10 52 50 46 92 C 42 112 28 112 24 92 C 20 64 4 36 8 12 Z", c.light, ' opacity="0.25"'));
}
/** A tail from its base (0,0), curling up; `tuck` 0 up and proud, 1 tucked under. */
function tailShape(c: Colors, tuck: number) {
  const a = -10 + 135 * tuck;
  return g(`rotate(${n(a)})`, line("M 0 0 C 50 -12 82 -64 70 -128", c.fill, 30) + line("M 66 -110 C 72 -118 72 -124 70 -132", c.light, 22));
}

const DOG: Colors = { fill: "#d89a5c", shade: "#a8693a", light: "#f6e2c6", ink: "#2b1d14" };
const dog: Part = {
  id: "dog",
  he: "כלב (יושב, פונה שמאלה)",
  tags: ["dog", "כלב", "pet", "חיית מחמד", "animal"],
  size: [470, 520],
  anchor: "bottom",
  colors: DOG,
  joints: { head: [-30, -320], ear: [-10, -432], tail: [168, -80], body: [0, 0] },
  pose: {
    earDroop: { value: 0.3, means: "0 ears up and alert, 1 ears flat back (fear)" },
    tailTuck: { value: 0.1, means: "0 tail up, 1 tail tucked under (fear)" },
    crouch: { value: 0, means: "0 sits tall, 1 makes itself small" },
    eyes: { value: 1, means: "0 closed (calm), 1 open, 1.5 wide (fear)" },
    mouth: { value: 0, means: "0 closed, 1 open and relaxed (happy)" },
  },
  draw: (c, p, joint) => {
    const crouch = clamp(p.crouch ?? 0);
    const eyes = clamp(p.eyes ?? 1, 0, 1.5);
    const tail = joint("tail", g("translate(168 -80)", tailShape(c, clamp(p.tailTuck ?? 0))));
    const body =
      el(70, -112, 118, 104, c.fill) +
      g("rotate(-14 6 -196)", el(6, -196, 96, 150, c.fill)) +
      el(-46, -206, 46, 96, c.light) +
      rr(-24, -180, 40, 172, 20, c.shade) +
      el(-8, -8, 34, 14, c.shade) +
      rr(-74, -180, 42, 178, 21, c.fill) +
      el(-58, -8, 40, 16, c.light) +
      el(96, -14, 62, 20, c.fill);
    // Wide with fear: the white shows around the eye, which looks back, under a raised, worried brow.
    const fear = clamp((eyes - 1) / 0.5);
    const eye =
      eyes < 0.15
        ? line("M -96 -392 Q -82 -382 -68 -392", c.ink, 6)
        : (fear > 0 ? el(-82, -392, 13 + 8 * fear, 14 + 9 * fear, "#fff") + line(`M -104 ${n(-416 - 10 * fear)} Q -84 ${n(-428 - 14 * fear)} -62 ${n(-414 - 4 * fear)}`, c.ink, 6) : "") +
          el(-82 + 6 * fear, -392, 11, 12 * Math.min(1, eyes), c.ink) +
          circle(-78 + 6 * fear, -396, 3.5, "#fff");
    const mouth = (p.mouth ?? 0) > 0.3 ? fillPath("M -150 -328 Q -120 -300 -92 -322 Q -112 -314 -150 -328 Z", "#c24d4d") + line("M -150 -330 Q -122 -306 -92 -324", c.ink, 4) : eyes > 1 ? line("M -154 -324 Q -136 -334 -116 -322", c.ink, 4) : line("M -152 -330 Q -134 -318 -116 -326", c.ink, 4);
    const head = joint(
      "head",
      circle(-40, -372, 86, c.fill) +
        el(-122, -346, 62, 44, c.light) +
        el(-174, -360, 19, 15, c.ink) +
        mouth +
        eye +
        joint("ear", g("translate(-10 -432)", earShape(c, clamp(p.earDroop ?? 0)))),
    );
    return joint("body", g(`translate(0 0) scale(1 ${n(1 - 0.16 * crouch)})`, tail + body + g(`translate(${n(10 * crouch)} ${n(60 * crouch)}) rotate(${n(14 * crouch)} -30 -320)`, head)));
  },
};

const ears: Part = {
  id: "ears",
  he: "ראש ואוזניים מציצים (כלב)",
  tags: ["dog", "ears", "אוזניים", "peek", "מציץ"],
  size: [300, 220],
  anchor: "bottom",
  colors: DOG,
  joints: { left: [-80, -170], right: [80, -170], head: [0, 0] },
  pose: { earDroop: { value: 0.6, means: "0 alert, 1 flat (fear)" }, eyes: { value: 1, means: "0 closed, 1 open, 1.5 wide" } },
  draw: (c, p, joint) => {
    const d = clamp(p.earDroop ?? 0.6);
    const eyes = clamp(p.eyes ?? 1, 0, 1.5);
    const eye = (x: number) => (eyes < 0.15 ? line(`M ${x - 14} -96 Q ${x} -86 ${x + 14} -96`, c.ink, 6) : el(x, -98, 12 + (eyes > 1 ? 3 : 0), 13 * Math.min(1, eyes) + (eyes > 1 ? 4 : 0), c.ink) + circle(x + 4, -102, 4, "#fff"));
    return joint(
      "head",
      fillPath("M -130 0 C -136 -120 -80 -176 0 -176 C 80 -176 136 -120 130 0 Z", c.fill) +
        eye(-48) +
        eye(48) +
        joint("left", g("translate(-86 -160) scale(-1 1)", earShape(c, d))) +
        joint("right", g("translate(86 -160)", earShape(c, d))),
    );
  },
};

const tail: Part = {
  id: "tail",
  he: "זנב",
  tags: ["tail", "זנב", "dog"],
  size: [110, 150],
  anchor: "left",
  colors: DOG,
  joints: { tail: [0, 0] },
  pose: { tailTuck: { value: 0, means: "0 up, 1 tucked" } },
  draw: (c, p, joint) => joint("tail", tailShape(c, clamp(p.tailTuck ?? 0))),
};

const paw: Part = {
  id: "paw",
  he: "טביעת כף רגל",
  tags: ["paw", "כף רגל", "pet", "dog", "cat", "trace"],
  size: [180, 180],
  anchor: "center",
  colors: { fill: "#2b1d14", shade: "#2b1d14", light: "#2b1d14", ink: "#2b1d14" },
  joints: {},
  pose: {},
  draw: (c) => fillPath("M -52 52 C -64 6 -30 -16 0 -16 C 30 -16 64 6 52 52 C 44 78 -44 78 -52 52 Z", c.fill) + el(-62, -40, 20, 27, c.fill, ' transform="rotate(-20 -62 -40)"') + el(-22, -70, 21, 28, c.fill) + el(22, -70, 21, 28, c.fill) + el(62, -40, 20, 27, c.fill, ' transform="rotate(20 62 -40)"'),
};

const leash: Part = {
  id: "leash",
  he: "רצועה",
  tags: ["leash", "רצועה", "walk", "dog"],
  size: [420, 120],
  anchor: "left",
  colors: { fill: "#c8452f", shade: "#8f2c1d", light: "#f2b8a6", ink: "#3b1a12" },
  joints: { handle: [420, 0] },
  pose: { slack: { value: 0.5, means: "0 taut, 1 hanging loose" } },
  draw: (c, p, joint) => {
    const s = 20 + 140 * clamp(p.slack ?? 0.5);
    return line(`M 0 0 C 140 ${n(s)} 280 ${n(s)} 420 0`, c.fill, 14) + circle(0, 0, 16, "none", ` stroke="${c.shade}" stroke-width="8"`) + joint("handle", el(448, -6, 40, 26, "none", ` stroke="${c.fill}" stroke-width="14"`));
  },
};

const carrier: Part = {
  id: "carrier",
  he: "כלוב נשיאה לחיית מחמד",
  tags: ["carrier", "כלוב", "כלוב נשיאה", "vet", "pet", "travel"],
  size: [520, 380],
  anchor: "bottom",
  colors: { fill: "#8fb3c9", shade: "#5f8aa4", light: "#e8f1f6", ink: "#25394a" },
  joints: { door: [-230, -170], handle: [0, -360] },
  pose: { open: { value: 0, means: "0 door closed, 1 door open" } },
  draw: (c, p, joint) => {
    const open = clamp(p.open ?? 0);
    const bars = Array.from({ length: 7 }, (_, i) => line(`M ${-246 + i * 20} -300 L ${-246 + i * 20} -48`, c.ink, 7)).join("");
    const door = joint("door", g(`translate(-230 -170) scale(${n(1 - 0.85 * open)} 1) translate(230 170)`, rr(-262, -312, 144, 276, 18, "none", ` stroke="${c.ink}" stroke-width="10"`) + bars));
    return (
      el(0, 6, 270, 18, "#000", ' opacity="0.12"') +
      rr(-260, -330, 520, 330, 44, c.fill) +
      rr(-260, -200, 520, 26, 0, c.shade) +
      rr(-236, -312, 140, 276, 18, "#1c2a35", ` opacity="${n(0.75 - 0.35 * open)}"`) +
      Array.from({ length: 4 }, (_, i) => rr(-40 + i * 66, -290, 36, 70, 18, c.light, ' opacity="0.7"')).join("") +
      joint("handle", line("M -90 -330 C -90 -400 90 -400 90 -330", c.shade, 26)) +
      door
    );
  },
};

const blanket: Part = {
  id: "blanket",
  he: "שמיכה",
  tags: ["blanket", "שמיכה", "hide", "home", "bed", "comfort"],
  size: [640, 300],
  anchor: "bottom",
  colors: { fill: "#e9b949", shade: "#c99528", light: "#fbe6a8", ink: "#6b4b10" },
  joints: { lump: [0, -160] },
  pose: { lump: { value: 0.5, means: "how much is hidden under it: 0 flat, 1 a big lump" } },
  draw: (c, p, joint) => {
    const h = 70 + 190 * clamp(p.lump ?? 0.5);
    const top = `M -320 0 C -300 -60 -220 ${n(-h * 0.55)} -110 ${n(-h * 0.92)} C -40 ${n(-h * 1.05)} 60 ${n(-h * 1.05)} 130 ${n(-h * 0.86)} C 230 ${n(-h * 0.5)} 300 -60 320 0 Z`;
    const stripes = [-200, -70, 60, 190].map((x) => line(`M ${x} -6 C ${x + 6} ${n(-h * 0.4)} ${x + 14} ${n(-h * 0.7)} ${x + 20} ${n(-h * 0.85)}`, c.shade, 10, ' opacity="0.55"')).join("");
    return el(0, 4, 330, 16, "#000", ' opacity="0.12"') + joint("lump", fillPath(top, c.fill) + stripes + fillPath(`M -320 0 L 320 0 L 314 -24 C 120 -12 -120 -12 -314 -24 Z`, c.shade));
  },
};

// ── People ─────────────────────────────────────────────────────────────────────────────────────

const SKIN: Colors = { fill: "#e9b796", shade: "#c98f6c", light: "#f7d6bf", ink: "#3a2418" };
/** A hand from the wrist (0,0) pointing up; `grip` curls the fingers; `open` spreads them. */
const hand: Part = {
  id: "hand",
  he: "יד (פתוחה או אוחזת)",
  tags: ["hand", "יד", "hold", "touch", "help", "אחיזה"],
  size: [220, 330],
  anchor: "bottom",
  colors: { ...SKIN, ink: "#5f7fa8" },
  joints: { fingers: [0, -150], thumb: [-60, -80], wrist: [0, 0] },
  pose: { grip: { value: 0, means: "0 open, 1 fist (holding tight)" }, spread: { value: 0.3, means: "0 fingers together, 1 spread" }, sleeve: { value: 1, means: "1 shows a sleeve at the wrist (its colour is the ink colour), 0 none" } },
  draw: (c, p, joint) => {
    const grip = clamp(p.grip ?? 0);
    const spread = clamp(p.spread ?? 0.3);
    const fingers = [-1.5, -0.5, 0.5, 1.5]
      .map((k, i) => {
        const len = [86, 104, 98, 78][i] * (1 - 0.62 * grip);
        const x = k * 30;
        return g(`rotate(${n(k * 4 * spread)} ${x} -146)`, rr(x - 14, -146 - len, 28, len + 20, 14, i % 2 ? c.fill : c.light) + (grip > 0.5 ? rr(x - 14, -140, 28, 26, 13, c.shade) : ""));
      })
      .join("");
    const thumb = joint("thumb", g(`rotate(${n(-38 + 46 * grip)} -58 -70)`, rr(-92, -132, 30, 86, 15, c.fill)));
    const sleeve = (p.sleeve ?? 1) > 0.5 ? rr(-74, -6, 148, 70, 12, c.ink) + rr(-74, -6, 148, 14, 7, "#000", ' opacity="0.18"') : "";
    return joint("wrist", rr(-50, -40, 100, 60, 20, c.fill) + rr(-66, -160, 132, 140, 46, c.fill) + joint("fingers", fingers) + thumb + sleeve);
  },
};

const goggles: Part = {
  id: "goggles",
  he: "משקפת שחייה",
  tags: ["goggles", "משקפת", "משקפת שחייה", "swim", "שחייה", "pool"],
  size: [260, 110],
  anchor: "center",
  colors: { fill: "#ff6f61", shade: "#d0453a", light: "#bfe9ff", ink: "#1f3b4d" },
  joints: {},
  pose: { strap: { value: 1, means: "1 shows the strap around the head" } },
  draw: (c, p) =>
    ((p.strap ?? 1) > 0.5 ? line("M -126 0 C -150 0 -150 0 -170 -6 M 126 0 C 150 0 150 0 170 -6", c.shade, 14) : "") +
    el(-62, 0, 60, 44, c.fill) +
    el(62, 0, 60, 44, c.fill) +
    el(-62, 0, 44, 30, c.light) +
    el(62, 0, 44, 30, c.light) +
    fillPath("M -46 -14 Q -36 -22 -26 -18", "none", ` stroke="#fff" stroke-width="6" stroke-linecap="round"`) +
    fillPath("M 78 -14 Q 88 -22 98 -18", "none", ` stroke="#fff" stroke-width="6" stroke-linecap="round"`) +
    rr(-14, -10, 28, 16, 8, c.shade),
};

/** A child's head and shoulders (in the water: the scene puts the water in front). */
const kid: Part = {
  id: "kid",
  he: "ילד (ראש וכתפיים)",
  tags: ["kid", "child", "ילד", "ילדה", "swim", "learner"],
  size: [300, 380],
  anchor: "bottom",
  colors: { ...SKIN, ink: "#2c1c14" },
  joints: { head: [0, -150] },
  pose: {
    mood: { value: 0, means: "-1 scared, 0 neutral, 1 happy" },
    goggles: { value: 0, means: "1 wears swim goggles on the eyes, 0.5 on the forehead, 0 none" },
    hair: { value: 0.5, means: "hair colour: 0 light, 1 dark" },
  },
  draw: (c, p, joint) => {
    const mood = clamp(p.mood ?? 0, -1, 1);
    const hair = (p.hair ?? 0.5) > 0.5 ? "#3a2618" : "#c58b3c";
    const gog = p.goggles ?? 0;
    // Scared: wide eyes with white around them, brows raised in the middle (never slanted down: that reads as anger).
    const eyes = mood < -0.3 ? el(-40, -234, 17, 20, "#fff") + el(40, -234, 17, 20, "#fff") + el(-40, -232, 10, 13, c.ink) + el(40, -232, 10, 13, c.ink) + line("M -64 -262 Q -46 -276 -24 -272 M 64 -262 Q 46 -276 24 -272", c.ink, 6) : el(-40, -236, 11, 13, c.ink) + el(40, -236, 11, 13, c.ink);
    const mouth = mood > 0.3 ? fillPath("M -40 -188 Q 0 -146 40 -188 Z", "#b9473d") : mood < -0.3 ? el(0, -178, 16, 12, "#7a2e2a") : line("M -24 -184 Q 0 -174 24 -184", c.ink, 7);
    const glass = gog >= 0.75 ? g("translate(0 -236) scale(0.72)", goggles.draw(goggles.colors, { strap: 1 }, (_n, s) => s, 0)) : gog >= 0.25 ? g("translate(0 -300) scale(0.6)", goggles.draw(goggles.colors, { strap: 1 }, (_n, s) => s, 0)) : "";
    return (
      fillPath("M -150 0 C -150 -90 -96 -120 0 -120 C 96 -120 150 -90 150 0 Z", "#ff9f43") +
      joint(
        "head",
        circle(0, -230, 112, c.fill) +
          el(-112, -228, 20, 28, c.shade) +
          el(112, -228, 20, 28, c.shade) +
          fillPath("M -114 -250 C -120 -330 -60 -356 0 -356 C 70 -356 122 -320 112 -246 C 80 -300 -40 -300 -114 -250 Z", hair) +
          (gog >= 0.75 ? "" : eyes) +
          el(-64, -196, 18, 10, "#f08b7a", ' opacity="0.5"') +
          el(64, -196, 18, 10, "#f08b7a", ' opacity="0.5"') +
          mouth +
          glass,
      )
    );
  },
};

// ── Water and the pool ─────────────────────────────────────────────────────────────────────────

const WATER: Colors = { fill: "#3fb4e0", shade: "#1e86b8", light: "#bdeeff", ink: "#0d4d6e" };
/** A wavy surface from x0 to x1 at height y (amplitude a, wavelength l), moving with time. */
function wave(x0: number, x1: number, y: number, a: number, l: number, t: number, phase = 0) {
  const pts: string[] = [];
  for (let x = x0; x <= x1; x += 20) pts.push(`${n(x)} ${n(y + a * Math.sin(((x + t * 90 + phase) / l) * Math.PI * 2))}`);
  return pts;
}
const water: Part = {
  id: "water",
  he: "מים (משטח עם גלים זזים)",
  tags: ["water", "מים", "pool", "sea", "swim", "wet"],
  size: [1200, 700],
  anchor: "center",
  colors: WATER,
  joints: { surface: [0, -350] },
  pose: { calm: { value: 0.5, means: "0 rough, 1 still" }, front: { value: 0, means: "1: only the front layer (drawn over what is in the water)" } },
  draw: (c, p, joint, t) => {
    const a = 6 + 26 * (1 - clamp(p.calm ?? 0.5));
    const top = wave(-600, 600, -350, a, 260, t);
    const body = `M ${top.join(" L ")} L 600 350 L -600 350 Z`;
    const glints = [0, 1, 2]
      .map((i) => line(`M ${wave(-560 + i * 380, -360 + i * 380, -300 + i * 120, a * 0.5, 200, t * 0.7, i * 90).join(" L ")}`, c.light, 8, ' opacity="0.55"'))
      .join("");
    return joint("surface", fillPath(body, c.fill, (p.front ?? 0) > 0.5 ? ' opacity="0.86"' : "") + line(`M ${top.join(" L ")}`, c.light, 10) + glints);
  },
};

const waves: Part = {
  id: "waves",
  he: "גלים (שלושה קווים)",
  tags: ["waves", "גלים", "water", "swim", "sea"],
  size: [420, 160],
  anchor: "center",
  colors: WATER,
  joints: {},
  pose: {},
  draw: (c, _p, _j, t) => [0, 1, 2].map((i) => line(`M ${wave(-210, 210, -50 + i * 50, 14, 140, t, i * 50).join(" L ")}`, i === 1 ? c.shade : c.fill, 16)).join(""),
};

const bubbles: Part = {
  id: "bubbles",
  he: "בועות עולות",
  tags: ["bubbles", "בועות", "water", "breath", "underwater"],
  size: [260, 520],
  anchor: "bottom",
  colors: { fill: "#ffffff", shade: "#bdeeff", light: "#ffffff", ink: "#ffffff" },
  joints: {},
  pose: { amount: { value: 0.6, means: "0 a few, 1 many" } },
  draw: (c, p, _j, t) => {
    const count = 4 + Math.round(10 * clamp(p.amount ?? 0.6));
    let s = "";
    for (let i = 0; i < count; i++) {
      const speed = 120 + ((i * 53) % 90);
      const y = -((t * speed + i * 97) % 520);
      const x = Math.sin(i * 2.1) * 90 + Math.sin((t + i) * 2.4) * 14;
      const r = 8 + ((i * 7) % 18);
      const fade = clamp(1 - -y / 520);
      s += circle(x, y, r, "none", ` stroke="${c.fill}" stroke-width="5" opacity="${n(0.85 * fade)}"`) + circle(x - r * 0.35, y - r * 0.35, r * 0.22, c.fill, ` opacity="${n(0.8 * fade)}"`);
    }
    return s;
  },
};

const TILE: Colors = { fill: "#e9f6fb", shade: "#b9dbe8", light: "#ffffff", ink: "#7fb2c6" };
const poolEdge: Part = {
  id: "pool-edge",
  he: "דופן הבריכה (שפה ואריחים)",
  tags: ["pool edge", "דופן", "דופן הבריכה", "pool", "בריכה", "edge"],
  size: [1200, 260],
  anchor: "center",
  colors: TILE,
  joints: {},
  pose: { ladder: { value: 0, means: "1 shows a ladder rail" } },
  draw: (c, p) => {
    const tiles = Array.from({ length: 12 }, (_, i) => rr(-576 + i * 96, 10, 90, 90, 6, i % 2 ? c.fill : c.shade)).join("") + Array.from({ length: 12 }, (_, i) => rr(-552 + i * 96, 106, 90, 90, 6, i % 2 ? c.shade : c.fill)).join("");
    const ladder = (p.ladder ?? 0) > 0.5 ? line("M 300 30 L 300 -120 C 300 -170 360 -170 360 -120", "#c8d3da", 22) + line("M 420 30 L 420 -120 C 420 -170 480 -170 480 -120", "#c8d3da", 22) : "";
    return rr(-600, -40, 1200, 50, 18, "#f7f2e8") + rr(-600, 4, 1200, 10, 0, "#d9cfbf") + tiles + ladder;
  },
};

const pool: Part = {
  id: "pool",
  he: "בריכה (חתך: קיר אריחים, מים ומצופי מסלול)",
  tags: ["pool", "בריכה", "swim", "שחייה", "indoor pool", "בריכה מקורה"],
  size: [1200, 1100],
  anchor: "center",
  colors: WATER,
  joints: {},
  pose: { level: { value: 0.45, means: "where the water's surface is: 0 top, 1 bottom" }, lanes: { value: 1, means: "1 shows a lane rope floating on the surface" } },
  draw: (c, p, j, t) => {
    const y = -550 + 1100 * clamp(p.level ?? 0.45);
    const grid = Array.from({ length: 13 }, (_, i) => line(`M ${-600 + i * 100} -550 L ${-600 + i * 100} 550`, TILE.shade, 4)).join("") + Array.from({ length: 12 }, (_, i) => line(`M -600 ${-550 + i * 100} L 600 ${-550 + i * 100}`, TILE.shade, 4)).join("");
    const rope = (p.lanes ?? 1) > 0.5 ? Array.from({ length: 13 }, (_, i) => el(-600 + i * 100 + 50, y + 8 * Math.sin((i * 100 + t * 90) / 41), 40, 18, i % 2 ? "#ffffff" : "#e5484d")).join("") : "";
    return rr(-600, -550, 1200, 1100, 0, TILE.fill) + grid + rr(-600, y - 560, 1200, 30, 0, "#f7f2e8") + g(`translate(0 ${n(y + 350)})`, water.draw(c, { calm: 0.6, front: 1 }, j, t)) + rope;
  },
};

// ── Generic objects a film often needs ─────────────────────────────────────────────────────────

const heart: Part = {
  id: "heart",
  he: "לב",
  tags: ["heart", "לב", "love", "care", "אכפתיות"],
  size: [220, 200],
  anchor: "center",
  colors: { fill: "#e5484d", shade: "#b4323a", light: "#ff9aa0", ink: "#5a1018" },
  joints: {},
  pose: {},
  draw: (c) => fillPath("M 0 90 C -120 10 -120 -90 -50 -90 C -20 -90 0 -64 0 -44 C 0 -64 20 -90 50 -90 C 120 -90 120 10 0 90 Z", c.fill) + el(-50, -52, 22, 14, c.light, ' opacity="0.7" transform="rotate(-30 -50 -52)"'),
};

const clock: Part = {
  id: "clock",
  he: "שעון",
  tags: ["clock", "שעון", "time", "זמן", "wait", "המתנה", "rush"],
  size: [260, 260],
  anchor: "center",
  colors: { fill: "#ffffff", shade: "#2f3b45", light: "#f1f4f6", ink: "#1b242b" },
  joints: { hand: [0, 0] },
  pose: { minutes: { value: 0, means: "where the long hand points (0-60); add time to make it run" }, speed: { value: 0, means: "how many minutes pass per second (0 still)" } },
  draw: (c, p, joint, t) => {
    const m = (p.minutes ?? 0) + (p.speed ?? 0) * t;
    const ticks = Array.from({ length: 12 }, (_, i) => line(`M 0 -104 L 0 ${i % 3 ? -94 : -86}`, c.shade, i % 3 ? 5 : 8, ` transform="rotate(${i * 30})"`)).join("");
    return circle(0, 0, 124, c.shade) + circle(0, 0, 112, c.fill) + ticks + line(`M 0 0 L 0 -56`, c.ink, 10, ` transform="rotate(${n((m / 60) * 30)})"`) + joint("hand", line("M 0 14 L 0 -88", c.ink, 7, ` transform="rotate(${n(m * 6)})"`)) + circle(0, 0, 10, c.ink);
  },
};

const phone: Part = {
  id: "phone",
  he: "טלפון נייד",
  tags: ["phone", "טלפון", "call", "whatsapp", "message", "תור"],
  size: [240, 460],
  anchor: "center",
  colors: { fill: "#1d232a", shade: "#0f1418", light: "#eaf4ef", ink: "#25d366" },
  joints: { screen: [0, 0] },
  pose: { lit: { value: 1, means: "1 screen on" }, ring: { value: 0, means: "1 shows ring waves" } },
  draw: (c, p, joint, t) => {
    const ring = (p.ring ?? 0) > 0.5 ? [0, 1].map((i) => fillPath(`M 140 -120 A ${60 + i * 40} ${60 + i * 40} 0 0 1 140 0`, "none", ` stroke="${c.ink}" stroke-width="10" stroke-linecap="round" opacity="${n(0.4 + 0.5 * Math.abs(Math.sin(t * 6 + i)))}"`)).join("") : "";
    return rr(-120, -230, 240, 460, 40, c.fill) + joint("screen", rr(-104, -200, 208, 400, 24, (p.lit ?? 1) > 0.5 ? c.light : c.shade) + rr(-80, -150, 150, 56, 22, c.ink, ' opacity="0.85"') + rr(-60, -70, 130, 56, 22, "#ffffff")) + rr(-30, -218, 60, 10, 5, c.shade) + ring;
  },
};

const door: Part = {
  id: "door",
  he: "דלת",
  tags: ["door", "דלת", "home", "בית", "enter", "locked", "נעול"],
  size: [360, 640],
  anchor: "bottom",
  colors: { fill: "#8a5a3c", shade: "#5f3c27", light: "#c58f68", ink: "#e3c26a" },
  joints: { leaf: [-160, -300] },
  pose: { open: { value: 0, means: "0 closed, 1 open (warm light inside)" } },
  draw: (c, p, joint) => {
    const o = clamp(p.open ?? 0);
    // Behind the leaf: the warm light of home, seen as the door opens.
    return rr(-180, -640, 360, 640, 8, "#2a1d15") + rr(-160, -620, 320, 620, 4, "#ffd98a", ` opacity="${n(0.9 * o)}"`) + joint("leaf", g(`translate(-160 0) scale(${n(1 - 0.8 * o)} 1) translate(160 0)`, rr(-160, -620, 320, 620, 6, c.fill) + rr(-124, -580, 248, 230, 10, c.shade) + rr(-124, -300, 248, 250, 10, c.shade) + circle(118, -320, 18, c.ink)));
  },
};

const key: Part = {
  id: "key",
  he: "מפתח",
  tags: ["key", "מפתח", "lock", "מנעול", "open", "access"],
  size: [300, 120],
  anchor: "center",
  colors: { fill: "#e3b23c", shade: "#b5861f", light: "#f7dd8a", ink: "#6b4b0b" },
  joints: {},
  pose: {},
  draw: (c) => circle(-90, 0, 44, "none", ` stroke="${c.fill}" stroke-width="30"`) + rr(-40, -16, 190, 32, 10, c.fill) + rr(96, 10, 22, 40, 4, c.fill) + rr(130, 10, 18, 30, 4, c.fill) + el(-118, -26, 12, 7, c.light, ' opacity="0.8"'),
};

export const PARTS: Record<string, Part> = Object.fromEntries([dog, ears, tail, paw, leash, carrier, blanket, hand, goggles, kid, water, waves, bubbles, poolEdge, pool, heart, clock, phone, door, key].map((p) => [p.id, p]));

/** The catalogue the director reads: each part, its joints and its pose values. */
export function partCatalog() {
  return Object.values(PARTS)
    .map((p) => `- ${p.id}: ${p.he}. Joints: ${Object.keys(p.joints).join(", ") || "none"}. Pose: ${Object.entries(p.pose).map(([k, v]) => `${k} (${v.means})`).join("; ") || "none"}.`)
    .join("\n");
}
