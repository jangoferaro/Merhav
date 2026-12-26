/**
 * The colours of a film. A business with colours of its own gets a film in them, each style taking from them what it
 * needs: a dark and a light ground, a bright one to jump, a second hue that goes with the first. A business without
 * gets one of the pairs chosen here for that style. Worked out in OKLCH, where the same lightness looks the same.
 */
import { contrast, type Palette } from "../../../shared/brandkit";
import type { StyleKey } from "../../../shared/styles";

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), gam = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
export function lch(hex: string): [l: number, c: number, h: number] {
  const [r, g, b] = rgb(hex).map(lin), l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, B), ((Math.atan2(B, a) * 180) / Math.PI + 360) % 360];
}
/** As strong as a screen can show it, never more. */
export function ok(L: number, C: number, H: number): string {
  for (let c = C; ; c -= 0.004) {
    const a = Math.max(0, c) * Math.cos((H * Math.PI) / 180), b = Math.max(0, c) * Math.sin((H * Math.PI) / 180), l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const v = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    if (c <= 0 || v.every((x) => x > -0.0005 && x < 1.0005)) return "#" + v.map((x) => Math.round(gam(Math.min(1, Math.max(0, x))) * 255).toString(16).padStart(2, "0")).join("");
  }
}
/** The same colour, lighter or darker until it can be read on that ground. */
export function readable(ink: string, ground: string, least = 4.5): string {
  if (contrast(ink, ground) >= least) return ink;
  const [L, C, H] = lch(ink), g = lch(ground)[0];
  for (const way of g > 0.62 ? [-1, 1] : [1, -1]) for (let l = L; l >= 0 && l <= 1; l += way * 0.02) { const c = ok(l, C, H); if (contrast(c, ground) >= least) return c; }
  return g > 0.62 ? "#111111" : "#ffffff";
}

/** Without colours of their own: chosen by hand for each style. */
const OWN: Record<StyleKey, string[][]> = {
  circle: [["#0f261f", "#f7f4ee", "#ff693b"], ["#1b1440", "#f4f0ff", "#ffc531"], ["#10202e", "#eef4f5", "#ff8fb0"]],
  behind: [["#ff4a26", "#ffd9e6", "#ffc928", "#d92a17", "#1c34d8", "#f6ead6"], ["#0e6b4f", "#d9f56b", "#ffb8d2", "#a3123f", "#f4eadb", "#e2461f"], ["#5a2bd6", "#ffd84a", "#bfe3ff", "#1a2f8a", "#ff6a3c", "#fff1dc"]],
  collage: [["#f2e6cf", "#e8432a", "#ffce3a", "#1b2a6b", "#3f7fe0", "#d92a17"], ["#1f4fd8", "#ffb800", "#ff5a36", "#ffffff", "#f7d9e3", "#1b2a6b"], ["#0f7a5a", "#ffb3cb", "#ffd23c", "#12352a", "#f6ead6", "#c8261b"]],
  crayon: [["#fbf3e2", "#ffcf33", "#ff5a36", "#1f55d6", "#1f9d6b", "#1d1b2a"], ["#f3f0fb", "#ffd9ea", "#f0476f", "#5a35cf", "#ff9f1c", "#1d1b2a"], ["#eef7f1", "#bfe85a", "#ff6a3c", "#0b7a5c", "#3d8be8", "#14231d"]],
  cinema: [["#f7e7c8", "#ff9e4a"], ["#eef0ea", "#ffd27a"]],
  type: [["#e9ff3d", "#0b0b0b", "#ff3d2e"], ["#ffb3cf", "#3a0a22", "#e0311f"], ["#bfe3ff", "#0c1a4a", "#ff5a2b"], ["#ff6a3c", "#1d0f2b", "#5a2bd6"]],
  magazine: [["#cf2430", "#ffd9df", "#2f5d50", "#ffd9a8", "#f0b9c4", "#2a2348"], ["#f4c430", "#23180a", "#a9c7f2", "#14285c", "#e8502f", "#ffe9d2"], ["#d8c7f0", "#3a1657", "#ff7a4d", "#2b0f1e", "#dfeec0", "#1f4a35"]],
  orbit: [["#f6c667", "#e98a3c", "#a63d2f", "#4a1530", "#fff4dc"], ["#ffd9e2", "#f28aa8", "#a8386d", "#3f1140", "#fff6f1"], ["#d9f0c0", "#7fbf8a", "#2a7a66", "#0c3638", "#fbfff0"]],
  wash: [["#8b8272", "#c9c0ae", "#19b5e8", "#ffffff", "#ff4f2e", "#e23a20", "#ffffff"], ["#7d7a80", "#bdbac2", "#ffd23f", "#2a1c05", "#2a6df0", "#1a4fc4", "#2a1c05"]],
  chat: [["#ffe45c", "#5b2ad8", "#fff3b0"], ["#ffb7d2", "#7a0f3b", "#ffe3ee"], ["#c8f169", "#0c4a3a", "#ecffc4"], ["#ffc7a1", "#8a1c2e", "#ffeadb"]],
  list: [["#ffd9b8", "#e4572e", "#1f5c6b", "#ffd9b8", "#e4572e", "#ffffff", "#1f2a33"], ["#ffe08a", "#0b6e63", "#0b6e63", "#ffe08a", "#ff8a5c", "#2a130a", "#1b2320"], ["#cfe3ff", "#2a3fc0", "#2a3fc0", "#cfe3ff", "#ffb84a", "#2a1a4a", "#171a3a"]],
  riso: [["#f4efe2", "#0a4fd6", "#ff5a4f", "#00764f", "#ff6fa8"], ["#f4efe2", "#5a2a9c", "#ffb400", "#0a4fd6", "#ff5a4f"], ["#f1efe6", "#00764f", "#ff7ab0", "#7a1f3d", "#ffb400"]],
  fold: [["#2b0f3f", "#8b1e58", "#ee5a45", "#ffb26b", "#ffe3c2", "#c9a7ff"], ["#06283a", "#0b6a78", "#4fb7a2", "#d5e8a8", "#fff0c9", "#8fb8e8"], ["#3a0d1c", "#a11f3a", "#f0607e", "#ffc2b0", "#ffe9d6", "#e79bd0"]],
};

/** Dark orange is brown and dark yellow is mud: in the dark a warm hue goes on to wine, a yellow one to deep green. */
const deepHue = (h: number) => (h > 38 && h < 82 ? 14 : h >= 82 && h < 128 ? 165 : h);
/** Out of the business's own colours. `A`: theirs, the first that is a colour; `h2`: the hue that goes with it. */
function mine(key: StyleKey, p: Palette): string[] | null {
  const all = [p.primary, p.accent, p.secondary].map((c) => ({ c, v: lch(c) })), strong = all[0].v[1] >= 0.06 ? all[0] : [...all].sort((a, b) => b.v[1] - a.v[1])[0];
  // Greys and near blacks alone carry no film.
  if (strong.v[1] < 0.06) return null;
  const [L1, C1, h] = strong.v, apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180), other = all.find((x) => x !== strong && x.v[1] > 0.06 && apart(x.v[2], h) > 28);
  // No second colour of theirs: a warm one gets a neighbour from the cool side and the other way round, never the exact opposite, which only screams.
  const h2 = other?.v[2] ?? (h + (h > 20 && h < 120 ? 215 : 145)) % 360, C = Math.max(0.13, C1), b1 = Math.min(0.8, Math.max(0.66, L1)), d = deepHue(h);
  const A = L1 > 0.42 && L1 < 0.8 ? strong.c.toLowerCase() : ok(0.6, C, h), deep = ok(0.27, 0.07, d), night = ok(0.2, 0.045, d), pale = ok(0.965, 0.014, h), light = ok(0.88, 0.08, h2), bright = ok(0.84, 0.16, h2), hot = ok(0.63, 0.2, h2), white = "#ffffff";
  const on = (g: string, a = pale, b = night) => (contrast(a, g) > contrast(b, g) ? a : b);
  const sets: Record<StyleKey, () => string[]> = {
    circle: () => [ok(0.25, 0.05, d), pale, ok(b1, C, h)],
    behind: () => [A, readable(on(A, ok(0.95, 0.05, h2), deep), A, 3), light, readable(A, light, 3), deep, readable(bright, deep, 4.5)],
    collage: () => [ok(0.93, 0.035, h2), A, bright, readable(deep, bright, 6), ok(0.62, Math.min(C, 0.15), h2), readable(A, white, 4.5)],
    crayon: () => [ok(0.965, 0.018, 90), ok(0.88, 0.14, h2), readable(hot, white, 3), readable(A, white, 4.5), ok(0.65, 0.15, (h2 + 60) % 360), night],
    cinema: () => [ok(0.93, 0.045, 85), ok(0.78, 0.14, apart(h, 60) < 60 ? h : 65)],
    type: () => [bright, readable(night, bright, 8), readable(A, white, 3.2)],
    magazine: () => [A, readable(on(A, ok(0.94, 0.05, h2), deep), A, 4.5), light, readable(deep, light, 7), deep, readable(bright, deep, 7)],
    orbit: () => [ok(0.86, 0.09, h2), ok(0.7, 0.14, (h2 + h) / 2 + (apart(h, h2) < Math.abs(h - h2) ? 180 : 0)), ok(0.47, 0.14, d), ok(0.24, 0.07, d), ok(0.975, 0.02, h2)],
    wash: () => [ok(0.6, 0.02, 80), ok(0.82, 0.02, 80), A, readable(on(A, white, night), A, 3), hot, ok(0.52, 0.18, h2 > 60 && h2 < 128 ? 45 : h2), readable(on(A, white, night), A, 4.5)],
    chat: () => [ok(0.89, 0.13, h2), readable(ok(0.38, Math.min(C, 0.17), d), ok(0.89, 0.13, h2), 6), ok(0.96, 0.05, h2)],
    list: () => [light, readable(A, light, 4), ok(0.42, 0.09, d), readable(light, ok(0.42, 0.09, d), 5), hot, readable(on(hot, white, night), hot, 4.5), night],
    riso: () => [ok(0.95, 0.018, 90), readable(ok(0.42, 0.16, d), "#f4efe2", 6), ok(0.72, 0.18, h2), readable(ok(0.44, 0.13, deepHue((h + 60) % 360)), "#f4efe2", 6), ok(0.72, 0.18, (h2 + 40) % 360)],
    fold: () => [ok(0.24, 0.09, d), ok(0.42, 0.14, d), ok(0.62, 0.17, (h + 25) % 360), ok(0.8, 0.12, h2), ok(0.92, 0.05, h2), ok(0.74, 0.1, (h + 330) % 360)],
  };
  return sets[key]();
}

/** `look`: which of them, when they asked for another. Those out of their own colours come first. */
export function coloursOf(key: StyleKey, brand: Palette | null, look = 0): string[] {
  const own = brand && mine(key, brand), all = [...(own ? [own] : []), ...OWN[key]];
  return all[look % all.length];
}
export const looksOf = (key: StyleKey, brand: Palette | null) => OWN[key].length + (brand && mine(key, brand) ? 1 : 0);
