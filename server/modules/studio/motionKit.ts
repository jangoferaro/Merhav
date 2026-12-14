/**
 * The vector motion kit (studio phase 4): drawn objects that move by frame number, never by the
 * wall clock, so every frame can be drawn on its own, checked and redrawn. A frame is one SVG
 * (1080x1920, 30 fps, 180 frames = 6 s); the same frame number drives the picture and the sound
 * (`cues`), so an impact is heard on the frame it is seen.
 *
 * Ported from the Studio-04 reference package (CommonJS) and kept identical to it for its three
 * scenes (coffee, print, book: a parity test compares every frame); the fourth scene, the personal
 * notebook (`notebook`), is the studio's own: an embossing die presses one chosen Hebrew letter into
 * the cover, and the letter turns with the cover because it is drawn in the cover's own plane.
 *
 * Parts that move (`data-ad` marks) are measured by the frame check: headline, service line, the
 * action object and the call-to-action button. Off by default in production (`vectorReady`).
 */

import { mix, onColor } from "../../../shared/brandkit";

export const FPS = 30;
export const FRAMES = 180;
export const W = 1080;
export const H = 1920;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const phase = (f: number, a: number, b: number) => clamp((f - a) / (b - a));
/** Ease in and out between frames a and b (0..1). */
export const smooth = (f: number, a: number, b: number) => {
  const p = phase(f, a, b);
  return p * p * (3 - 2 * p);
};
/** A damped spring from `start`: overshoots 1 and settles. Clamp it where an overshoot would break the picture. */
export const spring = (f: number, start: number, speed = 15, decay = 8) => {
  const t = Math.max(0, f - start) / FPS;
  return 1 - Math.exp(-decay * t) * (Math.cos(speed * t) + (decay / speed) * Math.sin(speed * t));
};
/** Fast start, long glide to rest. */
export const coast = (f: number, a: number, b: number) => 1 - (1 - phase(f, a, b)) ** 4;

const n = (x: number) => +x.toFixed(4);
const list = (count: number, fn: (i: number) => string) => Array.from({ length: count }, (_, i) => fn(i)).join("");
const esc = (s: string) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const group = (t: string, s: string, alpha = 1, mark?: string) => `<g${mark ? ` data-ad="${mark}"` : ""} transform="${t}" opacity="${n(clamp(alpha))}">${s}</g>`;
export const move = (x: number, y: number, s: string, k = 1, r = 0, a = 1, mark?: string) => group(`translate(${n(x)} ${n(y)}) rotate(${n(r)}) scale(${n(k)})`, s, a, mark);
const paint = (c: string) => (c.startsWith("@") ? `url(#s4${c.slice(1)})` : c);
const oval = (x: number, y: number, rx: number, ry: number, c: string, a: number | string = 1) => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}" fill="${paint(c)}" opacity="${a}"/>`;
const dot = (x: number, y: number, r: number, c: string, a?: number) => oval(x, y, r, r, c, a);
const rect = (x: number, y: number, w: number, h: number, r: number, c: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${paint(c)}"/>`;
const path = (d: string, c = "none", line = "none", w = 1) => `<path d="${d}" fill="${paint(c)}" stroke="${paint(line)}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const stroke = (d: string, c: string, w: number) => path(d, "none", c, w);
export const ring = (r: number, c: string, w: number) => `<circle r="${r}" fill="none" stroke="${paint(c)}" stroke-width="${w}"/>`;

export function grad(id: string, colors: string[], kind: "x" | "y" | "r" = "x") {
  const g = kind === "r" ? "radialGradient" : "linearGradient";
  return `<${g} id="s4${id}" ${kind === "y" ? 'x2="0" y2="100%"' : ""}>${colors.map((c, i) => `<stop offset="${i / (colors.length - 1)}" stop-color="${c.slice(0, 7)}" stop-opacity="${c.length > 7 ? parseInt(c.slice(7), 16) / 255 : 1}"/>`).join("")}</${g}>`;
}

/** Fonts for the labels. The reference used system faces; the engine passes its embedded ones. */
export type Fonts = { he: string; latin: string };
export const REFERENCE_FONTS: Fonts = { he: "Noto Sans Hebrew, Heebo, Arial, sans-serif", latin: "Noto Sans, Arial, sans-serif" };
export const ENGINE_FONTS: Fonts = { he: "Display, Heebo, sans-serif", latin: "Display, sans-serif" };
let fonts = REFERENCE_FONTS;

export function label(s: string, y: number, size: number, c: string, latin = false, weight = 700, anchor: "middle" | "start" | "end" = "middle") {
  return `<text x="0" y="${y}" fill="${c}" font-family="${latin ? fonts.latin : fonts.he}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" ${latin ? 'letter-spacing="5"' : 'direction="rtl" unicode-bidi="embed"'}>${esc(s)}</text>`;
}

type Events = Record<string, number>;
export type Job = { brand: string; title: string; service: string; cta: string; bg: string; ink: string; accent: string; events: Events };
export const JOBS: Record<"coffee" | "print" | "book" | "notebook" | "box", Job> = {
  coffee: { brand: "MELT", title: "לב ראשון", service: "סדנת לאטה ארט", cta: "הצטרפו לסדנה", bg: "#043d38", ink: "#fff2d5", accent: "#ffc26f", events: { pour: 21, tip: 93, finish: 123 } },
  print: { brand: "TUTTI", title: "חותם משלך", service: "חותמות לוגו לעסקים", cta: "שלחו לנו לוגו", bg: "#ffb2c9", ink: "#7b0b28", accent: "#a90e31", events: { touch: 46, lift: 61, reveal: 91, finish: 123 } },
  book: { brand: "FOLIO", title: "סיפור בכריכה", service: "כריכת ספרים אישית", cta: "בחרו כריכה", bg: "#e1e5fb", ink: "#191838", accent: "#34359a", events: { turn: 13, spine: 54, front: 99, finish: 123 } },
  // The studio's own scene (a made-up brief): side view, turn to the front, press the letter, reveal.
  notebook: { brand: "דַּף", title: "האות שלך על הכריכה", service: "כריכת מחברות אישיות", cta: "בחרו אות", bg: "#efe6d6", ink: "#20302a", accent: "#b5562c", events: { turn: 8, front: 52, touch: 80, lift: 94, reveal: 106, finish: 126 } },
  // Phase 5: a flat sheet folds into a branded carton. Its colours, logo, type and rhythm come from the business's brand kit.
  box: { brand: "", title: "מהדף לקופסה", service: "אריזות במיתוג אישי", cta: "שלחו לנו לוגו", bg: "#f7edda", ink: "#0e453d", accent: "#ce7448", events: { right: 35, left: 52, front: 71, back: 83, seal: 119, offer: 132 } },
};
export type SceneId = keyof typeof JOBS;

export function defs() {
  return (
    "<defs>" +
    grad("shadow", ["#14082191", "#14082155", "#14082100"], "r") +
    grad("cup", ["#a19780", "#fffcef", "#ede4ce", "#b9ab95", "#f7f5ed"], "r") +
    grad("crema", ["#9c4c1c", "#be6722", "#dc8b36", "#8c370c", "#4f1d08"], "r") +
    grad("milk", ["#fdffef", "#fff4d6", "#f8d99e"], "r") +
    grad("porcelain", ["#b4a085", "#fff9ea", "#d2c4b4"], "y") +
    grad("bag", ["#bf7535", "#faca83", "#edb56f", "#d89b58"]) +
    grad("grip", ["#5c061b", "#c00e31", "#ff5560", "#d50b2e", "#910622", "#5a061b"]) +
    grad("base", ["#a54a24", "#fec286", "#e48c48", "#c26630"]) +
    grad("gold", ["#a66118", "#f7d387", "#fffab7", "#cd8130", "#ffde93"]) +
    grad("pages", ["#bba8a2", "#fff8de", "#e2d3c3"], "y") +
    grad("cover", ["#0a0f45", "#323489", "#252466", "#101347"]) +
    grad("shade", ["#121635", "#302f80", "#13153d"]) +
    "</defs>"
  );
}

// The notebook's own materials (kept out of defs() so the reference frames stay byte-identical).
/** The cloth's shades: the studio's green, or the brand's main colour. */
function clothOf(kit?: Kit) {
  const c = kit?.primary ?? "#245744";
  return kit
    ? { base: c, dark: mix(c, "#000000", 0.35), mid: mix(c, "#ffffff", 0.12), deep: mix(c, "#000000", 0.5), light: mix(c, "#ffffff", 0.3), band: kit.accent }
    : { base: "#245744", dark: "#173d31", mid: "#2c6450", deep: "#0c2219", light: "#5d9a80", band: "#b5562c" };
}

function notebookDefs(kit?: Kit) {
  const k = clothOf(kit);
  return (
    "<defs>" +
    grad("nbshadow", ["#2a1d1280", "#2a1d1240", "#2a1d1200"], "r") +
    (kit ? grad("cloth", [mix(k.base, "#000000", 0.18), k.mid, k.base, k.dark]) : grad("cloth", ["#1d4a3c", "#2c6450", "#245744", "#173d31"])) +
    (kit ? grad("clothside", [k.deep, k.base, k.deep]) : grad("clothside", ["#122f26", "#235442", "#10291f"])) +
    grad("nbpages", ["#cdbfa6", "#fbf4e3", "#e6d9c0"], "y") +
    grad("brass", ["#7a4f18", "#e0b25e", "#fff0c0", "#c48a35", "#8d5c1c"]) +
    grad("brassside", ["#5b3a10", "#a87530", "#5b3a10"], "y") +
    grad("sheen", ["#ffffff00", "#ffffff55", "#ffffff00"]) +
    "</defs>"
  );
}

const heart = path("M0 127 C-28 96 -160 26 -134 -63 C-117 -125 -38 -118 0 -63 C40 -119 120 -124 135 -62 C161 23 41 88 0 127Z", "@milk");

export function cup(f: number, e: Events) {
  const p = smooth(f, e.pour, e.tip),
    end = smooth(f, e.tip, e.tip + 15);
  const crema =
    dot(0, 0, 281, "@crema") +
    list(127, (i) => {
      const a = i * 2.4 + p * 0.26,
        r = 249 + 19 * Math.sin(33 * i);
      return dot(Math.cos(a) * r, Math.sin(a) * r, 1 + (i % 5), i % 4 ? "#fff2d2" : "#602209", 0.32);
    }) +
    list(4, (i) => move(0, 0, stroke("M-212 -77 C-168 -284 145 -255 211 -68", "#ffc267", 3), 1 - i * 0.051, i * 88 + p * 42, 0.46));
  const milk =
    list(7, (i) => {
      const z = smooth(f, e.pour + i * 8, e.pour + 24 + i * 8);
      return move(0, 32 - 13 * i, heart + move(0, -6, heart.replace("url(#s4milk)", "#c67b38"), 0.87), z * (1.49 - 0.139 * i), 0, z);
    }) + move(0, -45, heart, 0.59 * smooth(f, 70, e.tip));
  const spout = move(0, -84 + 242 * end, path("M-22 0 Q0 -45 21 0 Q0 43 -22 0Z", "#fff9ea"), 1 - end, 0, p * 4);
  const draw = path("M-6 -144 Q-23 -78 -5 157 Q14 16 6 -144Z", "#fff6da");
  const body =
    oval(22, 49, 430, 410, "@shadow") +
    dot(0, 0, 361, "@cup") +
    ring(350, "#fff8ea", 7) +
    dot(0, 0, 331, "#ded2bd") +
    move(318, 0, rect(-44, -59, 157, 123, 53, "@porcelain") + rect(3, -30, 80, 60, 29, "#928572") + rect(5, -24, 80, 53, 29, "#d6c8b5")) +
    dot(0, 12, 311, "#978675") +
    dot(0, 0, 312, "@cup") +
    ring(302, "#ffffed", 10) +
    crema +
    milk +
    move(0, 0, draw, 1, 0, end) +
    spout;
  return move(529, 942, body, 1.04 - 0.095 * smooth(f, 0, 128), -44 + 26 * coast(f, 0, 116), 1, "action");
}

export function cherries(c: string) {
  return stroke("M-70 43 Q14 -61 5 -128 Q13 -61 80 26", c, 13) + path("M6 -108 Q79 -168 145 -113 Q78 -64 6 -108Z", c) + dot(-68, 55, 71, c) + dot(82, 35, 69, c) + stroke("M-109 46 Q-106 28 -89 23 M46 23 Q51 7 67 4", "#ffcf8c", 12);
}

export function bag(paper?: boolean) {
  const art = rect(-298, -300, 596, 639, 6, paper ? "#fff6dd" : "@bag");
  if (paper) return art;
  return (
    stroke("M-120 -230 C-133 -488 126 -488 120 -230", "#8b4a29", 26) +
    stroke("M-120 -230 C-133 -488 126 -488 120 -230", "#f4cc91", 14) +
    path("M-298 -300 L-350 -253 V317 L-298 339Z", "#ae5b2c") +
    path("M-298 200 L-350 317 L-298 339Z", "#8a421d") +
    art +
    stroke("M-298 -267H298 M-298 280H298", "#bc7740", 3) +
    dot(-120, -242, 12, "#83421e") +
    dot(120, -242, 12, "#83421e") +
    list(23, (i) => rect(-281 + i * 25, 291, 12, 36, 0, "#c58149"))
  );
}

export function stamp() {
  return (
    rect(-205, -31, 410, 39, 7, "#460a23") +
    rect(-226, -114, 452, 94, 19, "@base") +
    rect(-225, -107, 450, 9, 3, "#ffc88a") +
    rect(-134, -145, 268, 36, 12, "@grip") +
    path("M-116 -144 C-16 -213 -77 -248 -114 -289 C-205 -432 204 -432 115 -289 C83 -245 18 -220 116 -144Z", "@grip") +
    rect(-100, -179, 200, 19, 7, "@gold") +
    stroke("M-98 -329 Q-89 -356 -48 -361", "#ffabb2", 13) +
    list(4, (i) => rect(-173, -83 + i * 12, 73 + i * 19, 2, 1, "#c97c41"))
  );
}

/**
 * A business's identity for a scene, read from its brand kit by the host (never from the brief):
 * colours, its approved logo (a raster data: URL from its own media, or none), its name, and the
 * rhythm its films move in. Fonts arrive as CSS under the names "Display" and "Body".
 */
export type Kit = { name: string; logo: string | null; paper: string; primary: string; secondary: string; accent: string; ink: string; rhythm: Rhythm };
export type Rhythm = "lyrical" | "snap";
/** Only a raster image from the business's own media may be drawn; anything else is dropped. */
export const safeLogo = (s: string | null | undefined) => (s && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : null);

export type Options = {
  paper?: boolean;
  title?: string;
  service?: string;
  cta?: string;
  /** notebook: the one letter pressed into the cover. */
  letter?: string;
  /** Reference scenes: pixels the headline is raised to clear the object (0 = as in the reference). */
  headroom?: number;
  /** notebook and box: the business's identity. */
  kit?: Kit;
  /** box: the motion's timing (defaults to the kit's). Only timing changes with it. */
  rhythm?: Rhythm;
  /** The copy set to fit (typeset.ts): lines and sizes per slot. Without it, one line at the scene's own size. */
  layout?: Layout;
};

/** A slot's words, set: its lines and its size. */
export type TypeSet = { lines: string[]; size: number; /** measured in its font, per 1 px of size: ascent and line-box height */ asc?: number; box?: number };
export type Layout = { headline: TypeSet; service: TypeSet; cta: TypeSet };

/**
 * A business's film (a kit is given) is built only from its own words and identity: no scene's
 * sample words or sample brand. Missing copy is an error, never filled in.
 */
function copyFor(id: SceneId, o: Options) {
  const j = JOBS[id];
  if (!o.kit) return { title: o.title ?? j.title, service: o.service ?? j.service, cta: o.cta ?? j.cta };
  if (![o.title, o.service, o.cta].every((x) => typeof x === "string" && x.trim())) throw new Error("a business's film needs its own headline, service line and call to action");
  return { title: o.title!, service: o.service!, cta: o.cta! };
}

/**
 * A slot's words as set lines around the centre `cy` (the block's middle), or one line of `text` at
 * `size` when nothing was set. Each line is its own text run, right to left.
 */
function typeBlock(set: TypeSet | undefined, text: string, size: number, cy: number, c: string, weight: number, anchor: "middle" | "start" | "end" = "middle") {
  const t: TypeSet = set ?? { lines: [text], size };
  const lh = t.size * LINE_GAP;
  if (t.asc && t.box) {
    // The block's measured box (first line's top to the last line's bottom) centred on cy.
    const top = cy - ((t.lines.length - 1) * lh + t.box * t.size) / 2;
    return t.lines.map((l, i) => label(l, n(top + t.asc! * t.size + i * lh), t.size, c, false, weight, anchor)).join("");
  }
  const top = cy - (t.lines.length * lh) / 2;
  return t.lines.map((l, i) => label(l, n(top + i * lh + lh / 2 + 0.34 * t.size), t.size, c, false, weight, anchor)).join("");
}
const LINE_GAP = 1.12;

/** Fall, contact, lift, reveal: the stamp's print appears only once it is lifted. */
export function impression(f: number, e: Events, o: Options) {
  const fall = phase(f, 15, e.touch) ** 2,
    up = smooth(f, e.lift, e.reveal),
    hit = spring(f, e.touch, 26, 10);
  const y = -174 + 250 * fall - 360 * up;
  const blast = list(14, (i) => move(0, 66, stroke("M0 -246V-297", "#fff8e7", 10), 0.92 + phase(f, e.touch, e.touch + 16) * 0.3, (i * 360) / 14));
  const body =
    oval(10, 97, 447, 450, "@shadow") +
    bag(o.paper) +
    move(0, 64, cherries("#9d1029"), 1.15, -9, f >= e.lift ? 1 : 0) +
    move(0, 0, blast, 1, 0, f >= e.touch ? 1 - phase(f, e.touch, e.touch + 16) : 0) +
    move(0, 81, oval(0, 0, 264, 71, "@shadow"), 1, 0, (0.34 + 0.53 * fall) * (1 - up)) +
    move(390 * up, y, stamp(), 0.96 + 0.04 * hit - 0.2 * up, up * 19, 1 - smooth(f, e.lift + 7, e.reveal));
  return move(540, 972 + 9 * (hit - smooth(f, e.touch, e.touch + 10)), body, 0.87 + 0.1 * smooth(f, 63, 115), -6 + 6 * smooth(f, 35, 83), 1, "action");
}

/** Orthographic view of a box (a book) turned by `angle` about its vertical axis, tilted back by `tilt`. */
function solid(angle: number, tilt: number) {
  const c = Math.cos(angle),
    s = Math.sin(angle),
    ca = Math.cos(tilt),
    sa = Math.sin(tilt);
  const project = (x: number, y: number, z: number) => [c * x + s * z, ca * y - sa * (s * x - c * z)];
  const face = (origin: [number, number, number], u: [number, number, number], v: [number, number, number], art: string) => {
    const [x, y] = project(...origin),
      [i, j] = project(...u),
      [k, l] = project(...v);
    return group(`matrix(${[i, j, k, l, x, y].map(n).join(" ")})`, art);
  };
  return { c, s, face };
}

export function binding(f: number, e: Events, name?: string) {
  const angle = f <= e.spine ? Math.PI * (1 - 0.5 * smooth(f, e.turn - 16, e.spine)) : Math.PI * 0.5 * (1 - smooth(f, e.spine, e.front + 10));
  const { c, s, face } = solid(angle, 0.22 - 0.13 * smooth(f, 60, 132));
  const w = 260,
    h = 344,
    d = 57;
  const cover =
    rect(-w, -h, 2 * w, 2 * h, 7, "@cover") +
    rect(-237, -340, 9, 680, 3, "#0d1136") +
    rect(-226, -340, 3, 680, 1, "#676097") +
    move(
      13,
      0,
      dot(0, -67, 145, "@gold") +
        list(16, (i) => stroke(`M-196 ${4 + 12 * i} Q-99 ${127 + 8 * i} 0 ${5 + 12 * i} T196 ${5 + 12 * i}`, i < 5 ? "#111742" : "#97acf5", 8)) +
        (name === undefined ? label("F O L I O", 278, 22, "#ffe6a3", true) : label(name, 278, 26, "#ffe6a3", !/[\u0590-\u05ff]/.test(name))) +
        list(9, (i) => move(0, -67, stroke("M0 -163V-185", "#fac575", 5), 1, 20 * i - 80)),
    );
  const back = rect(-w, -h, 2 * w, 2 * h, 6, "@cover") + dot(0, 0, 45, "@gold") + ring(60, "#fed794", 2);
  const spine = rect(-d, -h, d * 2, h * 2, 5, "@shade") + list(4, (i) => rect(-d, [-294, -276, 276, 294][i], 114, 6, 0, "@gold")) + move(0, 0, name === undefined ? label("FOLIO", 10, 34, "#ffdd8e", true) : label(name, 10, 30, "#ffdd8e", !/[\u0590-\u05ff]/.test(name)), 1, -90);
  const top = rect(-w, -d, 2 * w, 114, 1, "#121637") + rect(-251, -49, 503, 98, 1, "@pages") + list(11, (i) => rect(-250, -45 + i * 9, 500, 1, 0, "#c2b39b"));
  const body =
    face([0, -h, 0], [1, 0, 0], [0, 0, -1], top) +
    (s > 0.001 ? face([-w, 0, 0], [0, 0, 1], [0, 1, 0], spine) : "") +
    (Math.abs(c) > 0.001 ? face([0, 0, c > 0 ? d : -d], [c > 0 ? 1 : -1, 0, 0], [0, 1, 0], c > 0 ? cover : back) : "");
  return move(540, 1331, oval(0, 0, 370 - s * 190, 64, "@shadow")) + move(540, 933 - 47 * Math.sin(f / 43), body, 1.04, -12 + 16 * spring(f, 73, 3.9, 2.3), 1, "action");
}

/** A soft light that crosses the cover once, kept inside the cover's edges. */
function sheenBar(x: number, w: number, h: number, a: number) {
  const x0 = Math.max(-w, x - 60),
    x1 = Math.min(w, x + 60);
  return x1 > x0 && a > 0 ? group("translate(0 0)", rect(n(x0), -h, n(x1 - x0), 2 * h, 0, "@sheen"), a) : "";
}

/**
 * The personal notebook: a cloth hardcover seen from its spine turns to face us; a brass die comes
 * toward the cover, presses, lifts away, and the letter is left blind-debossed in the cloth. The
 * letter lives in the cover's own plane (drawn inside the cover face), so it turns with the cover.
 */
export function notebook(f: number, e: Events, o: Options) {
  const letter = [...(o.letter ?? "ש")][0] ?? "ש";
  // Side (spine to us) to front, then a small settle past the front that dies away (never far enough to show the back).
  const turned = smooth(f, e.turn, e.front);
  const settle = f > e.front ? 0.07 * Math.exp(-(f - e.front) / 7) * Math.sin((f - e.front) / 2.2) : 0;
  const angle = (Math.PI / 2) * (1 - turned) - settle;
  const { c, s, face } = solid(angle, 0.12);
  const w = 215,
    h = 300,
    d = 34;
  const pressed = f >= e.touch; // the mark exists from the moment of contact
  const lifted = smooth(f, e.lift, e.reveal); // and is seen once the die is gone
  const sheen = smooth(f, e.reveal, e.reveal + 26);
  const glyph = (dx: number, dy: number, fill: string, a: number) =>
    `<text x="${dx}" y="${dy + 70}" fill="${fill}" opacity="${n(a)}" font-family="${fonts.he}" font-size="250" font-weight="800" text-anchor="middle" direction="rtl" unicode-bidi="embed">${esc(letter)}</text>`;
  const cl = clothOf(o.kit);
  const deboss = pressed ? glyph(-3, -3, cl.deep, 0.85) + glyph(3, 3, cl.light, 0.55) + glyph(0, 0, o.kit ? mix(cl.base, "#000000", 0.22) : "#1a4436", 1) : "";
  const cover =
    rect(-w, -h, 2 * w, 2 * h, 10, "@cloth") +
    rect(-w + 20, -h, 7, 2 * h, 2, o.kit ? cl.deep : "#123528") +
    rect(-w + 27, -h, 2 * w - 27, 4, 2, o.kit ? cl.light : "#3d7a62") +
    rect(-w, h - 5, 2 * w, 5, 2, o.kit ? cl.deep : "#10291f") +
    move(0, -20, deboss) +
    sheenBar(-w - 60 + (2 * w + 120) * sheen, w, h, pressed ? 0.8 * (1 - sheen) * lifted : 0);
  const spine = rect(-d, -h, 2 * d, 2 * h, 8, "@clothside") + rect(-d, -h + 34, 2 * d, 6, 0, cl.band) + rect(-d, h - 40, 2 * d, 6, 0, cl.band);
  const top = rect(-w, -d, 2 * w, 2 * d, 3, cl.dark) + rect(-w + 6, -d + 6, 2 * w - 12, 2 * d - 12, 2, "@nbpages") + list(6, (i) => rect(-w + 8, -d + 10 + i * 9, 2 * w - 16, 1, 0, "#cbbb9d"));
  const book =
    face([0, -h, 0], [1, 0, 0], [0, 0, -1], top) +
    (s > 0.001 ? face([-w, 0, 0], [0, 0, 1], [0, 1, 0], spine) : "") +
    (c > 0.001 ? face([0, 0, d], [1, 0, 0], [0, 1, 0], cover) : "");
  // The die: seen from behind as it comes toward the cover (scale stands for distance).
  const near = 1 - phase(f, e.front + 4, e.touch) ** 2; // 1 far (near the camera) -> 0 on the cover
  const away = smooth(f, e.lift, e.reveal);
  const k = 1 + 0.9 * near + 0.9 * away;
  const hit = f >= e.touch ? spring(f, e.touch, 30, 12) : 0;
  const dieA = f < e.front + 4 ? 0 : smooth(f, e.front + 4, e.front + 12) * (1 - away);
  const die = rect(-150, -150, 300, 300, 22, "@brass") + rect(-150, 120, 300, 30, 10, "@brassside") + ring(66, "#7a4f18", 10) + dot(0, 0, 54, "@brass");
  const contact = f >= e.touch && f < e.lift ? 1 : 0;
  return (
    move(540, 1335, oval(0, 0, 300 + 60 * c - 30 * s, 46, "@nbshadow")) +
    move(540, 1010 + 6 * (contact ? 1 - Math.min(1, hit) : 0), book, 1.08, -4 * (1 - turned), 1, "action") +
    move(540, 990, oval(0, 0, 170 * k, 170 * k, "@nbshadow"), 1, 0, f >= e.front + 4 ? 0.6 * (1 - near) * (1 - away) : 0) +
    move(540, 990 - 40 * away, die, k, 0, dieA, "die")
  );
}

/** One frame of a scene as a complete SVG. Frame numbers 0..179. */
export function frame(id: SceneId, f: number, o: Options = {}, useFonts: Fonts = REFERENCE_FONTS) {
  if (!Object.hasOwn(JOBS, id) || !Number.isInteger(f) || f < 0 || f >= FRAMES) throw new RangeError("invalid shot or frame");
  fonts = useFonts;
  try {
    return id === "notebook" ? notebookFrame(f, o) : id === "box" ? boxFrame(f, o) : referenceFrame(id, f, o);
  } finally {
    fonts = REFERENCE_FONTS;
  }
}

function referenceFrame(id: Exclude<SceneId, "notebook" | "box">, f: number, o: Options) {
  const j = JOBS[id],
    e = j.events,
    kit = o.kit,
    ink = kit?.ink ?? j.ink,
    fin = smooth(f, e.finish - 14, e.finish);
  const words = copyFor(id, o);
  if (!kit && !o.layout) {
    // The reference itself, byte for byte (the package's frames).
    const field = rect(0, 0, W, H, 0, j.bg) + list(2, (i) => move(540, 931, ring(456 + i * 51, j.accent, 2), 1, 0, 0.24));
    const header = move(540, 176, label(j.brand, 0, 37, j.accent, true) + rect(-40, 29, 80, 5, 2, j.accent)) + move(540, 391 - (o.headroom ?? 0) + 48 * (1 - coast(f, 0, 27)), label(words.title, 0, id === "book" ? 113 : 135, ink), 1, 0, 1, "headline");
    const object = id === "coffee" ? cup(f, e) : id === "print" ? impression(f, e, o) : binding(f, e);
    const footer = move(540, 1508, label(words.service, 0, 67, ink), 1, 0, 1, "service") + move(540, 1633 + 35 * (1 - fin), rect(-238, -55, 476, 110, 55, ink) + label(words.cta, 17, 42, j.bg), 1, 0, fin, "button");
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">${defs()}${field}${object}${header}${footer}</svg>`;
  }
  // A business's film: its ground, its ink, its mark (logo or name) and its words, set to fit.
  const bg = kit?.paper ?? j.bg,
    accent = kit?.primary ?? j.accent,
    L = o.layout;
  const field = rect(0, 0, W, H, 0, bg) + list(2, (i) => move(540, 931, ring(456 + i * 51, accent, 2), 1, 0, 0.24));
  const logo = safeLogo(kit?.logo);
  const mark = logo
    ? move(540, 170, `<image href="${logo}" x="-200" y="-50" width="400" height="100" preserveAspectRatio="xMidYMid meet"/>`, 1, 0, 1, "logo")
    : move(540, 176, label(kit?.name ?? j.brand, 0, 37, accent, !kit) + rect(-40, 29, 80, 5, 2, accent));
  // The headline's measured block sits between the mark (to y 220) and the object's highest point (y 461); it settles from 16 px below as it fades in.
  // The cup enters large (its top at y 411 on the first frame), so the coffee headline sits higher.
  const head = move(540, (id === "coffee" ? 321 : 342) + 16 * (1 - coast(f, 0, 27)), typeBlock(L?.headline, words.title, id === "book" ? 113 : 135, 0, ink, 700), 1, 0, smooth(f, 0, 10), "headline");
  const object = id === "coffee" ? cup(f, e) : id === "print" ? impression(f, e, o) : binding(f, e, kit?.name);
  const btn = kit ? accent : ink;
  const footer =
    move(540, 1530, typeBlock(L?.service, words.service, 67, 0, ink, 700), 1, 0, 1, "service") +
    move(540, 1633 + 35 * (1 - fin), rect(-238, -55, 476, 110, 55, btn) + typeBlock(L?.cta, words.cta, 42, 0, kit ? onColor(btn, ink, bg) : j.bg, 700), 1, 0, fin, "button");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">${defs()}${field}${object}${mark}${head}${footer}</svg>`;
}

/**
 * The notebook's own layout (not the reference grid): an editorial page, the type set to the right
 * edge (Hebrew reads from there) inside the 9:16 margins, the headline in two lines above the action,
 * the service and the action at the foot as a ruled line and a square-cornered button.
 */
function notebookFrame(f: number, o: Options) {
  const j = JOBS.notebook,
    e = j.events,
    kit = o.kit;
  const bg = kit?.paper ?? j.bg,
    ink = kit?.ink ?? j.ink,
    accent = kit?.primary ?? j.accent;
  const R = 994; // right margin (1080 - 86)
  const fin = smooth(f, e.finish - 14, e.finish);
  const copy = copyFor("notebook", o);
  const words = copy.title.split(" ");
  const cut = Math.ceil(words.length / 2);
  const lines = [words.slice(0, cut).join(" "), words.slice(cut).join(" ")].filter(Boolean);
  const field = rect(0, 0, W, H, 0, bg) + list(14, (i) => rect(86, 560 + i * 62, 908, 1, 0, kit ? mix(bg, ink, 0.08) : "#e2d6c1"));
  // The business's mark: its approved logo, or its name in its own type. The ordered letter stays on the cover only.
  const logo = safeLogo(kit?.logo);
  const brand = logo ? move(R, 140, `<image href="${logo}" x="-300" y="-40" width="300" height="80" preserveAspectRatio="xMaxYMid meet"/>`, 1, 0, 1, "logo") : move(R, 170, label(kit ? kit.name : j.brand, 0, 44, accent, false, 800, "start"));
  const head = move(
    R - 30 * (1 - coast(f, 0, 24)), // enters from inside the margin, settles on it
    o.layout ? 330 : 300,
    o.layout ? typeBlock(o.layout.headline, copy.title, 118, 0, ink, 800, "start") : lines.map((l, i) => label(l, i * 132, 118, ink, false, 800, "start")).join(""),
    1,
    0,
    smooth(f, 0, 14),
    "headline",
  );
  const foot =
    move(R, o.layout ? 1540 : 1560, o.layout ? typeBlock(o.layout.service, copy.service, 58, 0, ink, 700, "start") : label(copy.service, 0, 58, ink, false, 700, "start"), 1, 0, 1, "service") +
    move(R, 1600, rect(-908, 0, 908, 3, 0, ink)) +
    move(R, 1700 + 30 * (1 - fin), rect(-420, -62, 420, 124, 6, accent) + move(-210, 0, o.layout ? typeBlock(o.layout.cta, copy.cta, 54, 0, kit ? onColor(accent, ink, kit.paper) : "#fff8ee", 800) : label(copy.cta, 20, 54, kit ? onColor(accent, ink, kit.paper) : "#fff8ee", false, 800)), 1, 0, fin, "button");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">${notebookDefs(kit)}${field}${notebook(f, e, o)}${brand}${head}${foot}</svg>`;
}

// ---- The folding carton (phase 5) ----------------------------------------------------------------

/** When each part folds, the lid locks and the offer appears, per rhythm (frame numbers). */
export const TRACKS: Record<Rhythm, { right: number; left: number; front: number; back: number; seal: number; offer: number }> = {
  lyrical: { right: 35, left: 52, front: 71, back: 83, seal: 119, offer: 132 },
  snap: { right: 22, left: 33, front: 44, back: 55, seal: 86, offer: 109 },
};

/**
 * The carton's pose at frame f: each wall turns about its edge on the base, and the lid continues
 * from the back wall's moving edge, so nothing that is joined floats while it moves.
 */
export function pose(f: number, rhythm: Rhythm) {
  const t = TRACKS[rhythm],
    fast = rhythm === "snap";
  if (!t || !Number.isInteger(f) || f < 0 || f >= FRAMES) throw new RangeError("Invalid frame or rhythm");
  const ease = (x: number) => {
    x = Math.min(1, Math.max(0, x));
    return x * x * (3 - 2 * x);
  };
  const fold = (end: number, width: number) => {
    const x = Math.min(1, Math.max(0, 1 + (f - end) / width));
    return (fast ? x * x * (2 - x) : ease(x)) * (Math.PI / 2);
  };
  const orbit = ease((f - 6) / (t.seal + 13)),
    push = ease((f - t.back + 14) / (t.seal - t.back + 27));
  const recoil = Math.min(1, Math.max(0, (f - t.seal) / 12));
  return {
    right: fold(t.right, fast ? 13 : 30),
    left: fold(t.left, fast ? 13 : 30),
    front: fold(t.front, fast ? 13 : 31),
    back: fold(t.back, fast ? 14 : 34),
    lid: fold(t.seal, fast ? 23 : 36),
    yaw: 0.085 - 0.22 * (1 - Math.min(1, Math.max(0, f / 30))) ** 2 + 0.58 * orbit + 0.12 * Math.sin(orbit * Math.PI) - 0.094 * ease((f - t.seal) / 47),
    tilt: 1.34 - 0.65 * orbit,
    scale: 0.735 + 0.32 * push,
    dy: 64 * (1 - ease((f - 16) / (t.back + 19))) + Math.sin(recoil * 2 * Math.PI) * (1 - recoil) * (fast ? 16 : 5),
    offer: ease((f - t.offer + 13) / 13),
  };
}

/** The business's logo on a paper label (so any logo reads on the carton's colour), or its name. */
function boxMark(kit: Kit, w: number, h: number, ink: string) {
  const logo = safeLogo(kit.logo);
  return (
    rect(-w / 2, -h / 2, w, h, Math.min(w, h) * 0.12, kit.paper) +
    (logo ? `<image href="${logo}" x="${n(-w * 0.42)}" y="${n(-h * 0.38)}" width="${n(w * 0.84)}" height="${n(h * 0.76)}" preserveAspectRatio="xMidYMid meet"/>` : label(kit.name, h * 0.15, h * 0.42, ink, false, 800))
  );
}

function cartonArt(kit: Kit) {
  const deep = kit.primary,
    edge = mix(kit.primary, "#000000", 0.25),
    stripe = mix(kit.primary, kit.accent, 0.55);
  // A pattern made from the brand's colours only: diagonal bands, the accent along the edges.
  const bands = list(9, (i) => rect(-300 + i * 75, -200, 22, 400, 0, stripe));
  const lid = rect(-300, -200, 600, 400, 0, deep) + '<g clip-path="url(#lidEdge)">' + move(0, 0, bands, 1, 0, 0.35) + "</g>" + rect(-300, -200, 600, 14, 0, kit.accent) + rect(-300, 186, 600, 14, 0, kit.accent) + move(0, 0, boxMark(kit, 330, 170, kit.ink));
  const front = rect(-300, -100, 600, 200, 0, deep) + rect(-300, 86, 600, 14, 0, kit.accent) + move(0, -6, boxMark(kit, 230, 110, kit.ink));
  const side = rect(-200, -100, 400, 200, 0, edge) + move(0, 0, list(5, (i) => rect(-170 + i * 70, -100, 16, 200, 0, stripe)), 1, 0, 0.4);
  return { lid, front, side };
}

export function carton(f: number, kit: Kit, rhythm: Rhythm) {
  const p = pose(f, rhythm),
    art = cartonArt(kit);
  const C = Math.cos,
    S = Math.sin;
  const proj = ([x, h, z]: number[]) => [x * C(p.yaw) - z * S(p.yaw), (x * S(p.yaw) + z * C(p.yaw)) * S(p.tilt) - h * C(p.tilt)];
  const face = (o: number[], u: number[], v: number[], w: number, h: number, inside: string, outside: string, invert = false) => {
    const [x, y] = proj(o),
      [a, b] = proj(u),
      [c, d] = proj(v);
    const det = a * d - b * c;
    if (Math.abs(det) < 0.0001) return "";
    const fill = det > 0 !== invert ? inside : outside;
    return group(`matrix(${[a, b, c, d, x, y].map(n).join(" ")})`, fill + `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" stroke="#201533" stroke-opacity=".23" fill="none" stroke-width="2"/>`);
  };
  const X = [1, 0, 0],
    Z = [0, 0, 1],
    w = 300,
    d = 200,
    H = 200;
  const insideC = mix(kit.paper, "#000000", 0.12);
  const inner = rect(-300, -100, 600, 200, 0, insideC);
  const side = (sg: number, a: number) => face([sg * (w + (H / 2) * C(a)), (H / 2) * S(a), 0], [0, 0, -1], [-sg * C(a), -S(a), 0], 400, 200, rect(-200, -100, 400, 200, 0, insideC), art.side, sg > 0);
  const bottom = face([0, 0, 0], X, Z, 600, 400, rect(-300, -200, 600, 400, 0, insideC), "");
  const back = face([0, 100 * S(p.back), -d - 100 * C(p.back)], X, [0, -S(p.back), C(p.back)], 600, H, inner, art.front);
  const front = face([0, 100 * S(p.front), d + 100 * C(p.front)], X, [0, -S(p.front), -C(p.front)], 600, H, art.front, inner);
  const l = p.back + p.lid;
  const lid = face([0, H * S(p.back) + d * S(l), -d - H * C(p.back) - d * C(l)], X, [0, -S(l), C(l)], 600, 400, rect(-300, -200, 600, 400, 0, insideC), group("scale(1 -1)", art.lid));
  const shade = oval(25, 165, 467, 216, "url(#floor-shadow)");
  const folded = back + side(-1, p.left) + bottom + front + side(1, p.right);
  return move(540, 1035 + p.dy, shade + (l < Math.PI / 2 ? lid + folded : folded + lid), p.scale, 0, 1, "action");
}

/** The studio's default identity for the carton, when no kit is given (tests and previews only). */
export const DEMO_KIT: Kit = { name: "דף", logo: null, paper: "#f7edda", primary: "#0e453d", secondary: "#2c6450", accent: "#ce7448", ink: "#14241f", rhythm: "lyrical" };

function boxFrame(f: number, o: Options) {
  const kit = o.kit ?? DEMO_KIT,
    rhythm = o.rhythm ?? kit.rhythm,
    j = JOBS.box,
    p = pose(f, rhythm);
  const ink = kit.ink;
  const logo = safeLogo(kit.logo);
  const mast = logo ? move(540, 170, `<image href="${logo}" x="-200" y="-55" width="400" height="110" preserveAspectRatio="xMidYMid meet"/>`, 1, 0, 1, "logo") : move(540, 190, label(kit.name, 0, 56, kit.primary, false, 800));
  const copy = o.kit ? copyFor("box", o) : { title: o.title ?? j.title, service: o.service ?? j.service, cta: o.cta ?? j.cta };
  const head = o.layout ? move(540, 335, typeBlock(o.layout.headline, copy.title, 112, 0, ink, 800), 1, 0, 1, "headline") : move(540, 370, label(copy.title, 0, 112, ink, false, 800), 1, 0, 1, "headline");
  const foot =
    (o.layout ? move(540, 1471, typeBlock(o.layout.service, copy.service, 62, 0, ink, 700), 1, 0, 1, "service") : move(540, 1493, label(copy.service, 0, 62, ink, false, 700), 1, 0, 1, "service")) +
    move(540, 1619 + 37 * (1 - p.offer), rect(-250, -58, 500, 116, 58, kit.primary) + (o.layout ? typeBlock(o.layout.cta, copy.cta, 45, 0, onColor(kit.primary, ink, kit.paper), 800) : label(copy.cta, 16, 45, onColor(kit.primary, ink, kit.paper), false, 800)), 1, 0, p.offer, "button");
  const defsBox = `<defs><clipPath id="lidEdge"><rect x="-300" y="-200" width="600" height="400"/></clipPath><radialGradient id="floor-shadow"><stop stop-color="#15092c" stop-opacity=".32"/><stop offset="1" stop-color="#15092c" stop-opacity="0"/></radialGradient></defs>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">${defsBox}${rect(0, 0, W, H, 0, kit.paper)}${mast}${head}${carton(f, kit, rhythm)}${foot}</svg>`;
}

/** The scene's events on the frame clock: the frame, its second, and its sample at 48 kHz. */
export function cues(id: SceneId, rhythm?: Rhythm) {
  const events = id === "box" ? TRACKS[rhythm ?? "lyrical"] : JOBS[id].events;
  return Object.entries(events).map(([name, frame]) => ({ name, frame, seconds: frame / FPS, sample: (frame * 48000) / FPS }));
}
