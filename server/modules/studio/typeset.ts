import type { Layout, SceneId, TypeSet } from "./motionKit";

/**
 * Setting the agent's copy in a drawn scene: each line of words is measured in the business's own
 * font (in the studio's browser, the same SVG text the film draws), broken into balanced lines at
 * spaces only, and set as large as its slot allows; the headline leads, the service line follows
 * at most 62% of its size, the button's words at most the service line's. Hebrew: a line never ends
 * on a short joining word (של, על, עם...), punctuation stays with its word, words joined by a
 * maqaf stay together. Copy that cannot fit at its smallest size is returned as too long, so the
 * writer shortens it; nothing is cut or squeezed.
 */

export type Slot = { width: number; height: number; maxSize: number; minSize: number; maxLines: number; weight: number };
export type Slots = Record<keyof Layout, Slot>;
export type SceneCopy = { headline: string; service: string; cta: string };

export const LINE = 1.12;

const reference = (max: number, height = 214): Slots => ({
  headline: { width: 900, height, maxSize: max, minSize: 56, maxLines: 2, weight: 700 },
  service: { width: 900, height: 88, maxSize: 60, minSize: 32, maxLines: 1, weight: 700 },
  cta: { width: 400, height: 60, maxSize: 42, minSize: 28, maxLines: 1, weight: 700 },
});
export const SLOTS: Record<SceneId, Slots> = {
  coffee: reference(135, 170),
  print: reference(135),
  book: reference(113),
  notebook: {
    headline: { width: 880, height: 300, maxSize: 118, minSize: 64, maxLines: 3, weight: 800 },
    service: { width: 880, height: 100, maxSize: 58, minSize: 34, maxLines: 2, weight: 700 },
    cta: { width: 370, height: 70, maxSize: 54, minSize: 28, maxLines: 1, weight: 800 },
  },
  box: {
    headline: { width: 920, height: 200, maxSize: 112, minSize: 60, maxLines: 2, weight: 800 },
    service: { width: 920, height: 104, maxSize: 62, minSize: 34, maxLines: 2, weight: 700 },
    cta: { width: 430, height: 64, maxSize: 45, minSize: 28, maxLines: 1, weight: 800 },
  },
};

/** Short Hebrew words that join what follows: a line may not end on one. */
const JOINERS = new Set(["של", "על", "עם", "את", "אל", "גם", "כי", "אם", "או", "לא", "רק", "כל", "עד", "בין", "מול", "אחרי", "לפני", "בלי", "כמו", "זה", "זו", "the", "a", "of", "to", "and"]);

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);

/** All ways to cut `n` words into `k` consecutive lines. */
function* cuts(n: number, k: number, from = 0): Generator<number[]> {
  if (k === 1) {
    yield [n];
    return;
  }
  for (let end = from + 1; end <= n - k + 1; end++) for (const rest of cuts(n, k - 1, end)) yield [end, ...rest];
}

/**
 * The largest size at which `text` fits its slot, and its lines. `w100` gives each word's width at
 * 100 px and `space` the space's. Null when it does not fit at the slot's smallest size.
 */
export function fitText(text: string, w100: Map<string, number>, space: number, slot: Slot, cap = slot.maxSize, box = LINE): TypeSet | null {
  const ws = words(text);
  if (!ws.length) return null;
  let best: (TypeSet & { score: number }) | null = null;
  for (let k = 1; k <= Math.min(slot.maxLines, ws.length); k++) {
    for (const ends of cuts(ws.length, k)) {
      const lines: string[][] = [];
      let start = 0;
      for (const e of ends) lines.push(ws.slice(start, (start = e)));
      if (lines.length > 1 && lines.slice(0, -1).some((l) => JOINERS.has(l[l.length - 1]))) continue;
      const widest = Math.max(...lines.map((l) => l.reduce((a, w) => a + (w100.get(w) ?? NaN), 0) + space * (l.length - 1)));
      if (!Number.isFinite(widest) || widest <= 0) return null;
      // Height: the measured line box of the first line, then a line gap per further line.
      const size = Math.floor(Math.min(cap, (slot.width / widest) * 100, slot.height / ((k - 1) * LINE + box)));
      if (size < slot.minSize) continue;
      // Larger type first; among near-equal sizes, fewer and more even lines.
      const lens = lines.map((l) => l.join(" ").length);
      const score = size - 3 * (k - 1) - (Math.max(...lens) - Math.min(...lens)) * 0.2;
      if (!best || score > best.score) best = { lines: lines.map((l) => l.join(" ")), size, score };
    }
  }
  return best ? { lines: best.lines, size: best.size } : null;
}

export type SetResult = { ok: true; layout: Layout; fonts: boolean } | { ok: false; slot: keyof Layout; reason: "too-long" | "empty" };

/** Sets the three slots of a scene in its font (`head` holds the @font-face of "Display"). */
export async function setCopy(scene: SceneId, copy: SceneCopy, head: string, shrink = 1): Promise<SetResult> {
  const { measureWords } = await import("./render");
  const slots = SLOTS[scene];
  const out: Partial<Layout> = {};
  let fonts = true;
  let cap = Infinity;
  for (const key of ["headline", "service", "cta"] as const) {
    const text = copy[key]?.trim();
    if (!text) return { ok: false, slot: key, reason: "empty" };
    const slot = slots[key];
    const list = [...new Set(words(text))];
    const m = await measureWords(head, "Display", slot.weight, [...list, "א", "א א"]);
    const two = m.widths.pop()!,
      alef = m.widths.pop()!;
    fonts &&= m.loaded;
    const w100 = new Map(list.map((w, i) => [w, m.widths[i]]));
    const space = Math.max(10, two - 2 * alef);
    const fit = fitText(text, w100, space, slot, Math.floor(Math.min(slot.maxSize * shrink, cap)), m.box / 100);
    if (!fit) return { ok: false, slot: key, reason: "too-long" };
    out[key] = { ...fit, asc: +(m.asc / 100).toFixed(4), box: +(m.box / 100).toFixed(4) };
    // The hierarchy: the service line at most 62% of the headline, the button at most the service line.
    cap = key === "headline" ? Math.max(slots.service.minSize, fit.size * 0.62) : Math.max(slots.cta.minSize, fit.size);
  }
  return { ok: true, layout: out as Layout, fonts };
}
