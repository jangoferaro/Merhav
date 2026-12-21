import AXES from "./refs/ad/axes.json";
import { renderFrames } from "./render";

/**
 * Art direction (phase 3): after the idea is chosen and before full production, the studio looks at
 * the frame as an art director does. Sixteen single-variable experiments (framing, scale, camera,
 * lens, Hebrew type, leading, hierarchy, direction, colour, text separation, light, material, paper,
 * negative space, motion, recurring mark) give the questions; a pair of versions that differ in ONE
 * value answers one of them, and a person chooses blind. Before anyone sees a pair, it is checked:
 * the copy is the same in both, text sits in its zone inside the margins, the action stays in its
 * band, nothing outside the changed area moved, and the frame still reads at phone-thumbnail size
 * and in grey. A technical fault is fixed in both versions, never shown as a choice of taste.
 */

export type Axis = { id: string; area: string; hypothesis: string; param: string; levels: [string, string]; procedure: string; repair: string; question: string };
export const AXES_LIST = AXES as unknown as Axis[];

/** The art director's questions, for a critic looking at frames. */
export const AD_CHECKS = [
  "Before reading a word: what does the viewer see, and is the proof (the action and its result) visible?",
  "At phone-thumbnail width (about 180 px) and in grey: does the action still read before the logo or the text, and is no letter cut?",
  "Is the type in its zone, clear of the action, with room at the edges; do Hebrew final letters, punctuation and any Latin words or numbers sit right?",
  "Does one thing lead the eye (scale, place, colour), or does a secondary object compete with the hero?",
  "In motion: is it clear what caused the change, and are the result and the closing line readable together at the end?",
];

/**
 * Alon/Luca round 3 (external Italian review, D / team 2): an Italian film's critic is not asked about Hebrew final
 * letters, which an Italian film does not have; it checks the Italian type instead. Hebrew gets AD_CHECKS exactly as
 * before. Wrong language: on for everyone since the switch separation (it was behind CREATIVE_FREEDOM).
 */
export function adChecksFor(market: "he" | "it"): string[] {
  if (market !== "it") return AD_CHECKS;
  return AD_CHECKS.map((c) => (c === AD_CHECKS[2] ? "Is the type in its zone, clear of the action, with room at the edges; do accents (à è é ì ò ù), apostrophes and elisions (l’idea, dell’attività), punctuation and any numbers sit right, with no word broken at a line end?" : c));
}

/**
 * Meaning before taste: a picture can be beautiful and still say the wrong thing. For every object,
 * prop, gesture or symbol the critic asks what it tells a stranger about the service.
 */
export const MEANING_CHECKS = [
  "For each visual element (object, prop, gesture, symbol, setting): what exact service would a stranger say it shows? Name it in a few words.",
  "Is that the service this business sells, at the right scope: not a neighbouring trade, not more than it does (e.g. a new-bike shop for a repair shop, a factory for a hand-made craft)?",
  "Could any element mislead: imply a product, result, price, speed, guarantee, credential or place the brief does not support, or look like another brand's mark?",
  "If an element is ambiguous or wrong, name it and say what to show instead; when in doubt, remove it rather than keep a picture that means something else.",
];

export type Zone = { x0: number; x1: number; y0: number; y1: number };
export type Layout = { width: number; height: number; margin: number; headline: Zone; action: Zone; end: Zone };
/** The opening spec for a 9:16 test frame (900x1600): title zone, action band, closing line, side margins. */
export const LAYOUT_916: Layout = { width: 900, height: 1600, margin: 72, headline: { x0: 72, x1: 828, y0: 150, y1: 400 }, action: { x0: 0, x1: 900, y0: 450, y1: 1210 }, end: { x0: 72, x1: 828, y0: 1270, y1: 1410 } };

type Box = { role: string; text: string; x0: number; x1: number; y0: number; y1: number };

/**
 * Where the marked parts of a page are at each moment: elements with data-ad="headline", "end" or
 * "action". Run in the same headless browser as the renders, with every animation stopped at `t`.
 */
export async function layoutAt(html: string, width: number, height: number, times: number[]): Promise<Box[][]> {
  const { chromium } = await import("playwright-core");
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
  try {
    const page = await b.newPage({ viewport: { width, height } });
    await page.route("**", (r) => (/^(data|blob|about):/.test(r.request().url()) ? r.continue() : r.abort()));
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => (window as unknown as { __ready?: () => unknown }).__ready?.());
    const out: Box[][] = [];
    for (const t of times) {
      out.push(
        await page.evaluate((ms) => {
          for (const a of document.getAnimations()) {
            a.pause();
            a.currentTime = ms;
          }
          return [...document.querySelectorAll<HTMLElement>("[data-ad]")].map((el) => {
            // Text by its glyphs (a range), not its block, so the margin check sees the ink.
            const r = el.dataset.ad === "action" ? el.getBoundingClientRect() : (() => { const g = document.createRange(); g.selectNodeContents(el); return g.getBoundingClientRect(); })();
            return { role: el.dataset.ad!, text: el.textContent?.trim() ?? "", x0: r.left, x1: r.right, y0: r.top, y1: r.bottom };
          });
        }, t * 1000),
      );
    }
    return out;
  } finally {
    await b.close();
  }
}

const inside = (b: Box, z: Zone, tol = 1) => b.x0 >= z.x0 - tol && b.x1 <= z.x1 + tol && b.y0 >= z.y0 - tol && b.y1 <= z.y1 + tol;
const overlap = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Layout faults at one moment: text out of its zone or margins, text over the action, action out of its band. */
export function layoutFaults(boxes: Box[], L: Layout = LAYOUT_916) {
  const faults: string[] = [];
  for (const b of boxes) {
    if (b.role === "headline" && !inside(b, L.headline)) faults.push(`headline out of its zone or margins (${Math.round(b.x0)}-${Math.round(b.x1)} x ${Math.round(b.y0)}-${Math.round(b.y1)})`);
    if (b.role === "end" && b.x1 > b.x0 && !inside(b, L.end)) faults.push(`closing line out of its zone or margins (${Math.round(b.x0)}-${Math.round(b.x1)} x ${Math.round(b.y0)}-${Math.round(b.y1)})`);
    if (b.role === "action" && !inside(b, L.action)) faults.push(`action out of its band (${Math.round(b.y0)}-${Math.round(b.y1)})`);
  }
  for (const a of boxes.filter((x) => x.role === "action")) for (const t of boxes.filter((x) => x.role !== "action")) if (overlap(a, t)) faults.push(`${t.role} overlaps the action`);
  return faults;
}

/** The copy of two versions must be the same, word for word. */
export function sameCopy(a: Box[], b: Box[]) {
  const copy = (x: Box[]) => x.filter((y) => y.role !== "action").map((y) => `${y.role}:${y.text}`).sort().join("|");
  return copy(a) === copy(b);
}

/**
 * The share of pixels that differ between two frames outside `allowed` (where the one variable lives),
 * compared in the browser on the decoded images. 0 means nothing else moved.
 */
export async function diffOutside(a: Buffer, b: Buffer, allowed: Zone[] | "all"): Promise<number> {
  if (allowed === "all") return 0;
  const { chromium } = await import("playwright-core");
  const br = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
  try {
    const page = await br.newPage();
    // Plain source (not a compiled function): the page must run it exactly as written.
    const src = `async ({ a, b, allowed }) => {
      function load(s) { return new Promise(function (ok) { var i = new Image(); i.onload = function () { ok(i); }; i.src = s; }); }
      function px(img) { var c = document.createElement("canvas"); c.width = img.width; c.height = img.height; var x = c.getContext("2d"); x.drawImage(img, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; }
      var ia = await load(a), ib = await load(b);
      var da = px(ia), db = px(ib), w = ia.width, h = ia.height, sx = w / 900, sy = h / 1600, diff = 0, n = 0;
      for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
        var skip = false;
        for (var z of allowed) if (x >= z.x0 * sx && x < z.x1 * sx && y >= z.y0 * sy && y < z.y1 * sy) skip = true;
        if (skip) continue;
        n++;
        var i = (y * w + x) * 4;
        if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 30) diff++;
      }
      return n ? diff / n : 0;
    }`;
    return (await page.evaluate(`(${src})(${JSON.stringify({ a: `data:image/jpeg;base64,${a.toString("base64")}`, b: `data:image/jpeg;base64,${b.toString("base64")}`, allowed })})`)) as number;
  } finally {
    await br.close();
  }
}

export type PairCase = { id: string; axis: string; levels: [string, string]; allowed: Zone[] | "all"; html: (level: string) => string; holds: number[] };

/** One pair, checked before anyone sees it. Faults are returned to be fixed in both versions. */
export async function auditPair(c: PairCase, L: Layout = LAYOUT_916) {
  const pages = c.levels.map((l) => c.html(l));
  if (pages[0] === pages[1]) return { faults: ["the two versions are the same page"], frames: [] as Buffer[][] };
  const [la, lb] = await Promise.all(pages.map((p) => layoutAt(p, L.width, L.height, c.holds)));
  const faults: string[] = [];
  c.holds.forEach((t, k) => {
    for (const [v, boxes] of [[c.levels[0], la[k]], [c.levels[1], lb[k]]] as const) for (const f of layoutFaults(boxes, L)) faults.push(`${v} @${t}s: ${f}`);
    if (!sameCopy(la[k], lb[k])) faults.push(`@${t}s: the copy differs between the versions`);
  });
  const frames = [await renderFrames(pages[0], L.width, L.height, c.holds, 0.5), await renderFrames(pages[1], L.width, L.height, c.holds, 0.5)];
  for (let k = 0; k < c.holds.length; k++) {
    const d = await diffOutside(frames[0][k], frames[1][k], c.allowed);
    if (d > 0.002) faults.push(`@${c.holds[k]}s: ${(d * 100).toFixed(1)}% of the frame changed outside the variable's area`);
  }
  return { faults, frames };
}
