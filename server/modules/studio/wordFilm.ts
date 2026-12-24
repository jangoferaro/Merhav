import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { z } from "zod";
import { db, logActivity, newId, now } from "../../db";
import { assertAi, assertMedia, countAiReply } from "../../plans";
import { workspaceLocale, wsText } from "../../locale";
import { languageName } from "../../../shared/locale";
import { parseProfile } from "../../../shared/profile";
import { kitSet, paletteOf, family, socialSet, contrast, luminance, mix, logoHtml, type Palette } from "../../../shared/brandkit";
import { writeContent } from "../../writing";
import { brandFontCss, getBrandKit, logoImg } from "../brandkit";
import { mediaDir, withMusic } from "./index";
import { renderAnimation } from "./render";
import { mixSfx, type SfxEvent } from "./sfx";
import { ffmpegPath } from "./video";
import type { Brief } from "./brief";
import { adChecksFor, MEANING_CHECKS } from "./artDirection";

/**
 * The word film: a few fast scenes, each one word and one object from the business's own world on a
 * solid brand colour, the word huge and the object over it, cut on the beat; then the brand. The idea
 * (which words, which objects) is chosen per business from what it really does, so no two businesses
 * get the same film; the frame (colours, fonts, rhythm, sound) is the brand's, so every film is theirs.
 */

const W = 1080;
/**
 * 9:16, for Reels, TikTok and WhatsApp status, with everything that matters inside the middle 4:5
 * (1080x1350), so the same film also reads where the feed crops it to 4:5. Grounds fill the frame.
 */
const H = 1920;
const SAFE = 1350;
const OFF = (H - SAFE) / 2;
/** Rows of the pattern grid: square cells over the whole frame. */
const ROWS = Math.round((8 * H) / W);
/**
 * The film is cut to its music (asked for at 120 BPM, the most common tempo in measured launch films):
 * a beat is half a second, every scene is one bar (2 s) and cuts on the downbeat, and what happens
 * inside a scene (a strike, a dive, letters closing) lands on a beat. Scenes change on hard cuts, as
 * 87% of shot changes in real films do; the one transition opens the end card. The end card holds
 * long and quiet (the faster the film, the longer the last hold has to be).
 */
export const BPM = 120;
const BEAT = 60 / BPM;
const SCENE = 4 * BEAT;
const END = 6;
/** How long the end card takes to open over the last scene. */
const OPEN = 0.3;
/** How long a word speeds up before the cut takes it. */
const LEAVE = 0.3;
/** How far into its arrival the first word is when the film begins: the first frame is what a feed shows before anyone presses play. */
const LEAD = 0.3;
/** The quiet between the closing line and the mark. */
const HUSH = 0.35;

const Script = z.object({
  idea: z.string().describe("one line: the idea that ties the scenes together (for us; not shown)"),
  scenes: z
    .array(
      z.object({
        word: z.string().describe("ONE word (two at most), in the rhythm of the idea"),
        move: z
          .enum(["strike", "stack", "spaced", "through", "stretch", "pattern", "orbit", "converge", "marquee", "stamp", "made", "over", "on", "plain"])
          .describe(
            "how the scene shows its word, chosen because it serves the idea: " +
              "strike - the word appears and a line strikes it out (what the customer no longer has to do or suffer); " +
              "stack - the word repeated in rows that slide in, the outer rows only outlined (something that repeats, piles up, never ends); " +
              "spaced - the letters fly in far apart and close into the word (things falling into place, calm, order); " +
              "through - the word lands, then the camera dives into it and comes out in the next scene (one thing leading to the next, going deeper); " +
              "stretch - the word squashes and springs back on every beat of the music (energy, rhythm, something alive and busy); " +
              "pattern - a grid of brand shapes turns over in a wave behind the word (order, many small things becoming one, a system working); " +
              "orbit - fine lines draw circles that cross around one glowing point and breathe, small marks travel along them (focus, everything turning around one thing, precision); " +
              "converge - many fine lines sweep in and meet at one glowing point, and the word grows out of it (many things becoming one, arriving, the answer); " +
              "marquee - the word in rows that run across the frame in opposite directions, a brand shape passing through (something always going on, abundance, a celebration); " +
              "stamp - the word hops up and down the frame and leaves its print in every place it stood, then the prints go and it stays (many attempts and one that is right, being everywhere, work done by hand again and again); " +
              "made - the letters are made of a material (a quality you can touch); " +
              "over - a real object stands in front of the word (a thing from this business's world); " +
              "on - the material fills the frame, the word over it (a place, an atmosphere); " +
              "plain - the word alone on a brand colour (the turn, the answer)",
          ),
        object: z
          .string()
          .describe(
            "only for 'over' (else empty), in English: ONE physical object from this business's world that embodies the word, described for a studio photograph: what it is, material, colour, state " +
              "(e.g. 'a single glossy lock of chestnut hair tied with a silk ribbon'). Never a person, a face, a screen, a logo or anything with writing on it.",
          ),
        material: z
          .string()
          .describe(
            "only for 'made' and 'on' (else empty), in English: the material of this business's world the word could be MADE of, for a macro photograph that fills the whole frame " +
              "(e.g. 'glossy chestnut hair strands flowing in one direction', 'whipped cream with soft peaks', 'freshly cut green grass'). Rich texture, a strong colour, true to the word.",
          ),
      }),
    )
    .min(3)
    .max(5),
  close: z.object({
    line: z.string().describe("the closing line, 2-5 words, in the brand voice: what all the words add up to"),
    cta: z.string().describe("the action, 2-3 words (book, order, come by...)"),
  }),
  caption: z.string().describe("the post caption: 2-3 short lines and 3-5 hashtags"),
  music: z.string().describe("in English, a few words: punchy background music with a clear beat for fast cuts (mood, instruments, tempo). Instrumental; never name an artist or song."),
});
export type WordScript = z.infer<typeof Script>;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The scenes' grounds, all from the brand: its accent, its main colour, its paper, and a tint between. */
export function grounds(p: Palette) {
  const out = [p.accent, p.primary, p.paper];
  const fourth = contrast(p.secondary, p.primary) > 1.5 && contrast(p.secondary, p.paper) > 1.5 ? p.secondary : mix(p.accent, p.paper, 0.6);
  out.push(fourth);
  return out;
}

/** The colour of a word on a ground: the brand's own colours first, only ones that read (contrast 3+). */
export function wordColor(bg: string, p: Palette) {
  const light = contrast(bg, "#000000") > contrast(bg, "#FFFFFF");
  const order = light ? [p.primary, p.ink, p.accent, "#111111"] : [p.accent, p.paper, "#FFFFFF"];
  return order.find((c) => c.toLowerCase() !== bg.toLowerCase() && contrast(c, bg) >= 3) ?? (light ? "#111111" : "#FFFFFF");
}

/**
 * How a scene shows its word, after Misfits Market's film: `made`, the letters are made of the
 * material (its photo seen through them); `over`, the object stands in front of the word; `on`, the
 * material fills the frame and the word sits on it. After Pepsi Black's kinetic type: `strike`, the
 * word appears and a line in the accent strikes it out; `stack`, the word repeated in sliding rows,
 * outlined but for one; `spaced`, the letters close in from far apart. `plain`: the word alone.
 * The idea picks them.
 */
export type SceneMode = "made" | "over" | "on" | "strike" | "stack" | "spaced" | "through" | "stretch" | "pattern" | "orbit" | "converge" | "marquee" | "stamp" | "plain";

/**
 * How the brand moves, after the motion identities of Etsy (Vucko) and Pinterest (DIA): one direction,
 * the same in every film of the brand, chosen from its voice. Calm voices rise; clean ones pass sideways,
 * the way the page is read; strong ones come from big and go on shrinking; playful ones grow towards you.
 *
 * What leaves and what comes are one movement (after HeyGen's "cut the curve"): a word creeps on in the
 * brand's direction while it is read, speeds up into the cut, and the next one is already under way in
 * the same direction and slows down. `creep` is how far it gets while it stands, `leave` where it is when
 * the cut comes. A film whose words each arrive and stop is a row of slides.
 */
export function motionOf(voice: string, market: "he" | "it" = "he") {
  if (["classic", "elegant", "luxury", "literary", "heritage"].includes(voice))
    return { name: "calm", enter: ".7s cubic-bezier(.22,1,.36,1)", creep: "translateY(-18px)", leave: "translateY(-190px)", keyframes: "@keyframes wIn{from{opacity:.3;transform:translateY(190px)}35%{opacity:1}to{opacity:1;transform:none}}" };
  if (["strong", "poster"].includes(voice))
    return { name: "punch", enter: ".34s cubic-bezier(.165,.84,.44,1)", creep: "scale(.965)", leave: "scale(.62)", keyframes: "@keyframes wIn{from{opacity:.4;transform:scale(1.7)}30%{opacity:1}to{opacity:1;transform:none}}" };
  if (["soft", "playful", "handmade"].includes(voice))
    return { name: "spring", enter: ".55s cubic-bezier(.34,1.56,.64,1)", creep: "scale(1.035)", leave: "scale(1.4)", keyframes: "@keyframes wIn{from{opacity:.4;transform:scale(.55)}30%{opacity:1}to{opacity:1;transform:none}}" };
  // Hebrew goes on to the left, so what was read passes to the right; Italian the other way round.
  const on = market === "he" ? 1 : -1;
  return { name: "snap", enter: ".42s cubic-bezier(.165,.84,.44,1)", creep: `translateX(${on * 16}px)`, leave: `translateX(${on * 260}px)`, keyframes: `@keyframes wIn{from{opacity:.4;transform:translateX(${-on * 260}px)}25%{opacity:1}to{opacity:1;transform:none}}` };
}
/** The moves made of type alone: no picture to make, nothing to pay for. */
export const TYPE_MOVES: SceneMode[] = ["strike", "stack", "spaced", "through", "stretch", "pattern", "orbit", "converge", "marquee", "stamp", "plain"];
/** Moves drawn in fine lines: a film with one of them closes with the lines meeting at the mark. */
export const LINE_MOVES: SceneMode[] = ["orbit", "converge"];
export const MODES: SceneMode[] = ["made", "over", "on"];
export type Scene = { word: string; img?: string; cutOut?: boolean; mode?: SceneMode; /** Why its picture is missing (it became plain type). */ lost?: string };

/**
 * Fine lines that sweep in from the reading side and meet at the middle of the frame, with a glowing
 * trail behind them and dots running along them; a square point lights up where they meet at `at`.
 * Ids and classes are scoped by `id`; `.mt` holds the lines, `.pt` the point.
 */
function meet(id: string, t0: number, at: number, col: string, glow: string, market: "he" | "it") {
  const cx = W / 2, cy = H / 2;
  const sx = market === "he" ? W + 20 : -20;
  const mx = market === "he" ? cx + 320 : cx - 320;
  const n = 13;
  const paths = Array.from({ length: n }, (_, j) => {
    const f = j / (n - 1) - 0.5;
    const y = cy + Math.sign(f) * Math.pow(Math.abs(f) * 2, 1.4) * (SAFE / 2 - 40);
    return `M${sx} ${y.toFixed(1)} C${mx} ${y.toFixed(1)} ${mx} ${cy} ${cx} ${cy}`;
  });
  const span = at - t0;
  const lines = paths
    .map((d, j) => `<path d="${d}" pathLength="1" style="animation:draw ${(span - 0.05 * Math.abs(j - 6)).toFixed(2)}s cubic-bezier(.65,0,.35,1) ${(t0 + 0.05 * Math.abs(j - 6)).toFixed(2)}s both"/>`)
    .join("");
  const dots = [1, 4, 6, 8, 11]
    .map((j, k) => `<i class="dot" style="background:${col};offset-path:path('${paths[j]}');animation:along ${(span * 0.7).toFixed(2)}s cubic-bezier(.5,0,.8,.6) ${(t0 + span * 0.3 + 0.04 * k).toFixed(2)}s both"></i>`)
    .join("");
  const side = market === "he" ? "right" : "left";
  const cone = market === "he" ? "polygon(100% 0,100% 100%,0 50%)" : "polygon(0 0,0 100%,100% 50%)";
  const soft = glow.toLowerCase() === col.toLowerCase() ? ";opacity:.22" : "";
  return `<div class="mt"><div class="trail" style="${side}:0${soft};width:${W / 2}px;top:${cy - 260}px;height:520px"><div style="height:100%;clip-path:${cone};background:linear-gradient(to ${side},transparent,${glow});transform-origin:${side} center;animation:trail ${span.toFixed(2)}s cubic-bezier(.65,0,.35,1) ${t0.toFixed(2)}s both"></div></div><svg class="ln" viewBox="0 0 ${W} ${H}" style="stroke:${col}">${lines}</svg>${dots}</div><div class="pt sq" style="left:${cx - 15}px;top:${cy - 15}px;background:${glow};box-shadow:0 0 40px 8px ${glow};animation:pt .45s cubic-bezier(.34,1.56,.64,1) ${at.toFixed(2)}s both, ptOut .3s ease ${(at + 0.35).toFixed(2)}s forwards"></div>`;
}

/** The film as one page of timed CSS animations, its length, and where its sounds go. */
export function wordFilmHtml(ws: string, scenes: Scene[], close: WordScript["close"]): { html: string; seconds: number; events: SfxEvent[] } {
  const k = getBrandKit(ws);
  const market = workspaceLocale(ws) === "it" ? "it" : "he";
  const mo = motionOf(k.voice, market);
  const p = paletteOf(k);
  const set = socialSet(kitSet(k, market));
  const upload = logoImg(ws, k);
  // An uploaded logo is usually drawn for a light page: then the brand's paper, so it shows.
  const endBg = upload ? p.paper : p.primary;
  const disp = `font-family:'${family(set.display)}',sans-serif;font-weight:${set.weight}`;
  const body = `font-family:'${family(set.body)}',sans-serif`;
  const g = grounds(p);
  const css: string[] = [];
  const events: SfxEvent[] = [];
  const parts: string[] = [];

  scenes.forEach((s, i) => {
    const t0 = i * SCENE;
    const t1 = t0 + SCENE;
    const bg = g[i % g.length];
    const next = i === scenes.length - 1 ? endBg : g[(i + 1) % g.length];
    // `through`: the word is set in the next scene's colour (when it reads), so diving into it lands there.
    const dive = s.mode === "through" && contrast(next, bg) >= 3;
    const col = dive ? next : wordColor(bg, p);
    const up = i % 2 === 1; // the word low and the object high, every other scene
    // A hard cut on the downbeat; each scene lies over the last, which leaves once covered.
    css.push(`#s${i}{background:${bg};z-index:${i + 1};opacity:${i === 0 ? 1 : 0};animation:on .01s linear ${t0.toFixed(2)}s forwards, off .01s linear ${(t1 + OPEN).toFixed(2)}s forwards}`);
    // After a dive the camera is still going in, so what it comes out at grows, whatever the brand's own way.
    const enter = scenes[i - 1]?.mode === "through" ? ".5s cubic-bezier(.16,1,.3,1)" : mo.enter;
    const comes = scenes[i - 1]?.mode === "through" ? "push" : "wIn";
    const tIn = i === 0 ? -LEAD : t0;
    css.push(`#s${i} .wi{opacity:0;animation:${comes} ${enter} ${tIn.toFixed(2)}s forwards}`);
    if (s.mode !== "through") css.push(`#s${i} .wo,#s${i} .oo{animation:creep ${(SCENE - LEAVE).toFixed(2)}s linear ${t0.toFixed(2)}s both, leave ${LEAVE}s cubic-bezier(.895,.03,.685,.22) ${(t1 - LEAVE).toFixed(2)}s forwards}`);
    const mode: SceneMode = s.mode && TYPE_MOVES.includes(s.mode) ? s.mode : s.img ? (s.mode ?? "over") : "plain";
    if (mode === "through") {
      // The word lands, then the camera dives into it until its colour, the next ground, fills the frame.
      const at = t0 + 2 * BEAT; // on the third beat, filling the frame by the next downbeat
      events.push({ t: at, kind: "cut" });
      css.push(`#s${i} .wi{opacity:0;animation:${comes} ${enter} ${tIn.toFixed(2)}s forwards, dive ${(t1 - at - 0.1).toFixed(2)}s cubic-bezier(.7,0,.95,.5) ${at.toFixed(2)}s forwards}`);
      css.push(`#s${i} .fill{opacity:0;animation:on .01s linear ${(t1 - 0.12).toFixed(2)}s forwards}`);
      parts.push(`<section class="sc" id="s${i}"><div class="wo wmid"><div class="wi w dv" style="color:${col};${disp}">${esc(s.word)}</div></div>${dive ? `<div class="fill" style="background:${col}"></div>` : ""}</section>`);
      return;
    }
    if (mode === "orbit") {
      // After vector brand films: fine circles draw themselves on, crossing around one glowing point,
      // open and carry small marks along their paths; the word stands under them.
      const glow = contrast(p.accent, bg) >= 1.6 ? p.accent : col;
      const cx = W / 2, cy = OFF + 430;
      const ring = [0, 1, 2, 3, 4, 5].map((k) => [cx + 170 * Math.cos((k * Math.PI) / 3), cy + 170 * Math.sin((k * Math.PI) / 3)]);
      const shapes = [
        ...ring.map(([x, y]) => `<circle class="pe" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="170"/>`),
        `<circle cx="${cx - 250}" cy="${cy}" r="400"/>`,
        `<circle cx="${cx + 250}" cy="${cy}" r="400"/>`,
        `<circle cx="${cx}" cy="${cy}" r="340"/>`,
      ];
      const draw = shapes.map((sh, j) => sh.replace("<circle", `<circle pathLength="1" style="animation:draw .9s cubic-bezier(.65,0,.35,1) ${(t0 + 0.04 * j).toFixed(2)}s both"`));
      // Marks travelling on the outer circles, each its own speed.
      const runs = shapes.slice(6).map((sh, j) => sh.replace("<circle", `<circle class="run" pathLength="1" style="opacity:0;animation:on .01s linear ${(t0 + 0.9).toFixed(2)}s forwards, run ${(2.4 + j * 0.7).toFixed(1)}s linear ${(t0 + 0.9 + 0.2 * j).toFixed(2)}s infinite both"`));
      events.push({ t: t0 + 0.9, kind: "pop" });
      css.push(`#s${i} .fl{transform-box:view-box;transform-origin:${cx}px ${cy}px;animation:settle 1.1s cubic-bezier(.16,1,.3,1) ${t0.toFixed(2)}s both}`);
      css.push(`#s${i} .pr{transform-box:view-box;transform-origin:${cx}px ${cy}px;animation:turn ${SCENE + OPEN}s linear ${t0.toFixed(2)}s both}`);
      css.push(`#s${i} .pt{transform-box:fill-box;transform-origin:center;animation:pt .5s cubic-bezier(.34,1.56,.64,1) ${(t0 + 0.9).toFixed(2)}s both}`);
      css.push(`#s${i} .wi{opacity:0;animation:${comes} ${enter} ${(i === 0 ? tIn : t0 + BEAT).toFixed(2)}s forwards}`);
      const svg = `<svg class="ln" viewBox="0 0 ${W} ${H}" style="stroke:${col}"><g class="fl"><g class="pr">${draw.slice(0, 6).join("")}</g>${draw.slice(6).join("")}${runs.join("")}<circle cx="${cx}" cy="${cy}" r="110" fill="url(#halo${i})" stroke="none" class="pt"/><rect x="${cx - 13}" y="${cy - 13}" width="26" height="26" fill="${glow}" stroke="none" class="pt"/></g><defs><radialGradient id="halo${i}"><stop offset="0" stop-color="${glow}" stop-opacity=".55"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs></svg>`;
      parts.push(`<section class="sc" id="s${i}">${svg}<div class="wo wlo"><div class="wi w" style="color:${col};${disp};max-height:600px">${esc(s.word)}</div></div></section>`);
      return;
    }
    if (mode === "converge") {
      // Many fine lines sweep in from the side the eye starts on and meet at one glowing point,
      // which snaps into a square; the word grows out of it.
      const at = t0 + 2 * BEAT;
      const glow = contrast(p.accent, bg) >= 1.6 ? p.accent : col;
      events.push({ t: at, kind: "pop" });
      parts.push(`<section class="sc" id="s${i}">${meet(`s${i}`, t0, at, col, glow, market)}<div class="wo wmid"><div class="wg w" style="color:${col};${disp}">${esc(s.word)}</div></div></section>`);
      css.push(`#s${i} .wg{opacity:0;animation:grow .6s cubic-bezier(.16,1,.3,1) ${(at + 0.12).toFixed(2)}s forwards}`);
      css.push(`#s${i} .mt{animation:dimTo .5s ease ${(at + 0.1).toFixed(2)}s forwards}`);
      return;
    }
    if (mode === "marquee") {
      // Rows of the word run across the frame in opposite directions, while a large brand shape
      // passes slowly behind them: a celebration that never stops.
      const glow = contrast(p.accent, bg) >= 1.3 ? p.accent : p.secondary;
      const rows = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((r) => {
        css.push(`#s${i} .q${r}{animation:${r % 2 ? "runR" : "runL"} ${(SCENE + OPEN + 1).toFixed(2)}s linear ${(t0 - 1).toFixed(2)}s both}`);
        return `<div class="qr q${r}" style="color:${col};${disp}">${Array(8).fill(`<span>${esc(s.word)}</span>`).join("")}</div>`;
      });
      css.push(`#s${i} .blob{animation:pass ${(SCENE + OPEN).toFixed(2)}s cubic-bezier(.45,0,.55,1) ${t0.toFixed(2)}s both}`);
      // The shape passes over the type and tints what it covers, as a silhouette would.
      const blend = luminance(bg) > 0.4 ? "multiply" : "screen";
      parts.push(`<section class="sc" id="s${i}"><div class="rows">${rows.join("")}</div><div class="blob" style="background:${glow};mix-blend-mode:${blend}"></div></section>`);
      return;
    }
    if (mode === "stamp") {
      // The word hops along one axis, never eased, and prints itself where it stood, as a hand stamp does;
      // the prints go one by one, all at once each, never faded. It lands in the middle on the beat.
      const print = [p.accent, p.secondary, p.paper, p.primary].find((c) => c.toLowerCase() !== col.toLowerCase() && contrast(c, bg) >= 1.35) ?? mix(col, bg, 0.6);
      const stops = [-200, 200, -100, 100];
      const hop = BEAT / stops.length;
      const from = i === 0 ? t0 - hop : t0;
      css.push(`#s${i} .hp{animation:hop${i} ${BEAT}s linear ${from.toFixed(3)}s both}`);
      css.push(`@keyframes hop${i}{${stops.map((y, j) => `${j * 25}%,${j * 25 + 13}%{transform:translateY(${y}%)}`).join("")}to{transform:none}}`);
      const prints = stops.map((y, j) => {
        css.push(`#s${i} .p${j}{opacity:0;animation:on .001s linear ${(from + (j + 0.6) * hop).toFixed(3)}s forwards, off .001s linear ${(t0 + 2 * BEAT + (j * BEAT) / 4).toFixed(3)}s forwards}`);
        return `<div class="pn p${j} w" style="color:${print};translate:0 ${y}%;${disp}">${esc(s.word)}</div>`;
      });
      events.push({ t: from + BEAT, kind: "land" });
      parts.push(`<section class="sc" id="s${i}"><div class="wo wmid"><div class="sm">${prints.join("")}<div class="hp w" style="color:${col};${disp}">${esc(s.word)}</div></div></div></section>`);
      return;
    }
    if (mode === "pattern") {
      // After The Queen's Gambit's titles (patterns written in code): a grid of brand shapes turns over
      // in a wave from the middle, on the beat, and the word sits on a band of the ground across it.
      const other = [p.accent, p.paper, p.primary, p.secondary].find((c) => c.toLowerCase() !== col.toLowerCase() && contrast(c, bg) >= 1.6) ?? col;
      const cells: string[] = [];
      for (let r = 0; r < ROWS; r++)
        for (let c = 0; c < 8; c++) {
          const d = (Math.hypot(r - (ROWS - 1) / 2, c - 3.5) * 0.06 + t0).toFixed(2);
          const round = (r + c) % 2 === 0;
          cells.push(`<i style="background:${round ? other : col};border-radius:${round ? "50%" : "0"};animation:cell ${(2 * BEAT).toFixed(2)}s cubic-bezier(.65,0,.35,1) ${d}s 2 alternate both"></i>`);
        }
      parts.push(`<section class="sc" id="s${i}"><div class="grid">${cells.join("")}</div><div class="wo wmid"><div class="band" style="background:${bg}"><div class="wi w" style="color:${col};${disp}">${esc(s.word)}</div></div></div></section>`);
      return;
    }
    if (mode === "stretch") {
      // The word lands, then squashes and springs back on each beat, like type that plays the music.
      css.push(`#s${i} .sb{animation:beat ${BEAT.toFixed(2)}s cubic-bezier(.2,.9,.3,1) ${(t0 + BEAT).toFixed(2)}s 3}`);
      parts.push(`<section class="sc" id="s${i}"><div class="wo wmid"><div class="sb"><div class="wi w" style="color:${col};${disp}">${esc(s.word)}</div></div></div></section>`);
      return;
    }
    if (mode === "stack") {
      // Five rows of the word slide in from alternate sides; only the middle one is solid.
      const rows = [0, 1, 2, 3, 4].map((r) => {
        const at = tIn + 0.06 * Math.abs(r - 2);
        css.push(`#s${i} .r${r}{opacity:0;animation:${r % 2 ? "rowL" : "rowR"} .5s cubic-bezier(.16,1,.3,1) ${at.toFixed(2)}s forwards}`);
        // The outline is drawn around the solid letters (not the font's own contours, which overlap).
        const look = r === 2 ? `color:${col}` : `color:${col};filter:url(#outline)`;
        return `<div class="row r${r} ws" style="${look};${disp}">${esc(s.word)}</div>`;
      });
      parts.push(`<section class="sc" id="s${i}"><div class="wo wmid"><div class="stack">${rows.join("")}</div></div></section>`);
      return;
    }
    if (mode === "spaced") {
      // The letters arrive far apart and close up into the word; it settles with a small hit.
      events.push({ t: t0 + BEAT, kind: "pop" });
      css.push(`#s${i} .sp{opacity:0;animation:spIn ${BEAT.toFixed(2)}s cubic-bezier(.65,0,.2,1) ${(i === 0 ? t0 - 0.2 : t0).toFixed(2)}s forwards}`);
      parts.push(`<section class="sc" id="s${i}"><div class="wo wmid"><div class="sp w" style="color:${col};${disp}">${esc(s.word)}</div></div></section>`);
      return;
    }
    if (mode === "strike" || mode === "plain") {
      if (mode === "strike") {
        // The word lands, then a bar in the accent cuts through it and the word steps back.
        const at = t0 + BEAT;
        events.push({ t: at, kind: "sent" });
        css.push(`#s${i} .bar{transform:scaleX(0);animation:strike .28s cubic-bezier(.7,0,.2,1) ${at.toFixed(2)}s forwards}`);
        css.push(`#s${i} .wi{opacity:0;animation:${comes} ${enter} ${tIn.toFixed(2)}s forwards, dim .3s ease ${(at + 0.1).toFixed(2)}s forwards}`);
      }
      const barCol = contrast(p.accent, bg) >= 2 ? p.accent : col;
      const bar = mode === "strike" ? `<div class="bar" style="background:${barCol}"></div>` : "";
      parts.push(`<section class="sc" id="s${i}"><div class="wo wmid"><div class="sw"><div class="wi w" style="color:${col};${disp}">${esc(s.word)}</div>${bar}</div></div></section>`);
      return;
    }
    if (mode === "made") {
      // The letters are the material: its photo through the type, slowly moving, with real depth.
      css.push(`#s${i} .wi{background:url(${s.img}) center/150% auto;-webkit-background-clip:text;background-clip:text;color:transparent;animation:${comes} ${enter} ${tIn.toFixed(2)}s forwards, tex ${SCENE}s linear ${t0.toFixed(2)}s both}`);
      parts.push(`<section class="sc" id="s${i}"><div class="wo wmid made"><div class="wi w" style="${disp}">${esc(s.word)}</div></div></section>`);
      return;
    }
    if (mode === "on") {
      // The material fills the frame (pushing in), the word in light over it.
      css.push(`#s${i} .bgi{animation:kb ${SCENE + 0.2}s cubic-bezier(.2,.7,.3,1) ${t0.toFixed(2)}s both}`);
      parts.push(`<section class="sc" id="s${i}"><div class="bgi" style="background-image:url(${s.img})"></div><div class="veil"></div><div class="wo wmid"><div class="wi w on" style="color:${p.paper};${disp}">${esc(s.word)}</div></div></section>`);
      return;
    }
    let obj = "";
    if (s.img) {
      const land = t0 + 0.1;
      events.push({ t: land + 0.32, kind: "land" });
      css.push(`#s${i} .oi{opacity:0;animation:${up ? "oDown" : "oUp"} .62s cubic-bezier(.34,1.45,.64,1) ${land.toFixed(2)}s forwards}`);
      const cls = s.cutOut ? "cut" : "photo";
      obj = `<div class="oo ${up ? "hi" : "lo"} ${cls}"><img class="oi" src="${s.img}"></div>`;
    }
    // A cut-out object stands in front of its word; a photo with a backdrop sits behind it.
    const word = `<div class="wo ${up ? "wlo" : "whi"}" style="z-index:${s.cutOut ? 1 : 3}"><div class="wi w" style="color:${col};${disp}">${esc(s.word)}</div></div>`;
    parts.push(`<section class="sc" id="s${i}">${word}${obj}</section>`);
  });

  const tEnd = scenes.length * SCENE;
  // The close in two bars, as measured logo reveals do it: first the line that lands the idea, then
  // the mark alone, large and clean, with the action under it, held to the end (the mark waits).
  const tMark = tEnd + SCENE;
  events.push({ t: tEnd + 0.05, kind: "hit" }, { t: tMark, kind: "sig", seed: ws });
  css.push(`#end{z-index:${scenes.length + 1};opacity:0;animation:on .01s linear ${tEnd.toFixed(2)}s forwards, iris ${OPEN}s cubic-bezier(.7,0,.2,1) ${tEnd.toFixed(2)}s both}`);
  css.push(`#end .l{opacity:0;animation:up .6s cubic-bezier(.16,1,.3,1) ${(tEnd + 0.05).toFixed(2)}s forwards, lOut .3s cubic-bezier(.7,0,.84,0) ${(tMark - HUSH - 0.3).toFixed(2)}s forwards}`);
  // A film drawn in lines closes the same way: the lines meet, and the mark grows out of their point.
  const lined = scenes.some((s) => s.mode && LINE_MOVES.includes(s.mode));
  if (lined) css.push(`#end .mk{opacity:0;animation:grow .7s cubic-bezier(.16,1,.3,1) ${(tMark + 0.1).toFixed(2)}s forwards}`, `#end .mt{animation:dimTo .5s ease ${(tMark + 0.1).toFixed(2)}s forwards}`);
  else css.push(`#end .mk{opacity:0;animation:${mo.name === "calm" ? "up .9s cubic-bezier(.22,1,.36,1)" : "mIn .6s cubic-bezier(.34,1.3,.64,1)"} ${tMark.toFixed(2)}s forwards}`);
  css.push(`#end .c{opacity:0;animation:up .6s cubic-bezier(.16,1,.3,1) ${(tMark + 2 * BEAT).toFixed(2)}s forwards}`);
  const endInk = contrast(endBg, p.paper) >= 3 ? p.paper : wordColor(endBg, p);
  const ctaBg = contrast(p.accent, endBg) >= 1.8 ? p.accent : endInk;
  const mark = upload
    ? `<img src="${upload}" style="height:280px;max-width:840px;object-fit:contain">`
    : logoHtml(k, market, { tone: contrast(endBg, "#FFFFFF") > 3 ? "light" : "dark", size: 150 });
  const seconds = Math.round((tEnd + END) * 10) / 10;
  // A fine grain over everything: the frames read as film, not as a slide.
  const grain = `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 1 0"/></filter><rect width="300" height="300" filter="url(#n)"/></svg>`).toString("base64")}`;

  const html = `<!doctype html><html dir="${market === "he" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>
${brandFontCss(set, true)}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden;background:${g[0]};${body};-webkit-font-smoothing:antialiased}
.sc,#end{position:absolute;inset:0;overflow:hidden}
.wo{position:absolute;inset-inline:60px;display:flex;justify-content:center}
.whi{top:${150 + OFF}px}.wlo{bottom:${150 + OFF}px}
.wmid{top:0;bottom:0;align-items:center}
.made{filter:drop-shadow(0 26px 30px rgba(0,0,0,.3))}
.bgi{position:absolute;inset:0;background-size:cover;background-position:center}
.veil{position:absolute;inset:0;background:radial-gradient(closest-side,rgba(0,0,0,.28),rgba(0,0,0,.08))}
.sw{position:relative}
.bar{position:absolute;inset-inline:-4%;top:52%;height:60px;margin-top:-30px;transform-origin:${market === "he" ? "right" : "left"} center;rotate:-4deg;border-radius:4px}
.on{text-shadow:0 12px 50px rgba(0,0,0,.35)}
.grid{position:absolute;inset:-20px;display:grid;grid-template-columns:repeat(8,1fr);grid-template-rows:repeat(${ROWS},1fr);gap:18px;padding:18px;opacity:.9}
.grid i{display:block}
.ln{position:absolute;inset:0;width:100%;height:100%;fill:none;stroke-width:2.2;stroke-opacity:.6;overflow:visible}
.ln .run{stroke-width:9;stroke-linecap:round;stroke-opacity:.9;stroke-dasharray:.03 .97}
.mt{position:absolute;inset:0}
.trail{position:absolute;filter:blur(36px);opacity:.5}
.dot{position:absolute;left:0;top:0;width:14px;height:14px;border-radius:50%;offset-rotate:0deg;offset-anchor:center}
.sq{position:absolute;width:30px;height:30px}
.rows{position:absolute;inset:0;overflow:hidden;display:flex;flex-direction:column;justify-content:center;direction:ltr}
.qr{display:flex;width:max-content;white-space:nowrap;font-size:${Math.round(SAFE / 4 / 0.92)}px;line-height:.92;letter-spacing:-.01em}
.qr span{padding:0 .25em}
.blob{position:absolute;width:1000px;height:1000px;border-radius:50%;top:${H / 2 - 500}px}
.band{padding:10px 40px}
.sm{position:relative}
.sm .pn{position:absolute;inset:0}
.sm .hp{position:relative}
.stack{display:flex;flex-direction:column;align-items:center}
.ws{font-size:250px;line-height:.92;letter-spacing:-.02em;white-space:nowrap;text-align:center}
.w{font-size:760px;line-height:.86;letter-spacing:-.02em;white-space:nowrap;text-align:center}
.oo{position:absolute;inset-inline:0;display:flex;justify-content:center;z-index:2}
.lo{top:${380 + OFF}px}.hi{top:${OFF - 10}px}
.oo img{width:880px;height:880px;object-fit:contain}
.cut img{filter:drop-shadow(0 40px 40px rgba(0,0,0,.28))}
.photo img{width:960px;height:960px;object-fit:cover;-webkit-mask-image:radial-gradient(closest-side,#000 70%,transparent);mask-image:radial-gradient(closest-side,#000 70%,transparent)}
#end{background:${endBg};color:${endInk};display:flex;flex-direction:column;justify-content:center;padding:0 96px;gap:56px}
#end .l{${disp};font-size:200px;line-height:.95;letter-spacing:-.02em;text-wrap:balance}
#end .c{background:${ctaBg};color:${contrast(ctaBg, p.ink) >= contrast(ctaBg, "#FFFFFF") ? p.ink : "#FFFFFF"};${body};font-weight:600;font-size:46px;padding:22px 48px;border-radius:999px}
#end .m{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:64px;padding:0 96px}
.lined .m .c{position:absolute;top:calc(50% + 210px)}
#grain{position:absolute;inset:0;background:url(${grain});opacity:.09;mix-blend-mode:overlay;pointer-events:none;z-index:10}
${css.join("\n")}
@keyframes on{to{opacity:1}}
@keyframes off{to{opacity:0;visibility:hidden}}
@keyframes iris{from{clip-path:circle(0% at 50% 50%)}to{clip-path:circle(75% at 50% 50%)}}
${mo.keyframes}
@keyframes beat{0%{transform:none}18%{transform:scale(1.16,.8)}100%{transform:none}}
@keyframes creep{from{transform:none}to{transform:${mo.creep}}}
@keyframes leave{from{transform:${mo.creep}}to{transform:${mo.leave}}}
@keyframes push{from{opacity:.4;transform:scale(.6)}30%{opacity:1}to{opacity:1;transform:none}}
@keyframes oUp{from{opacity:0;transform:translateY(55%) rotate(-9deg) scale(.82)}to{opacity:1;transform:none}}
@keyframes oDown{from{opacity:0;transform:translateY(-55%) rotate(8deg) scale(.82)}to{opacity:1;transform:none}}
@keyframes strike{to{transform:scaleX(1)}}
@keyframes dim{to{opacity:.38}}
@keyframes dive{from{transform:scale(1)}to{transform:scale(28)}}
.fill{position:absolute;inset:0}
@keyframes draw{from{stroke-dasharray:1;stroke-dashoffset:1}to{stroke-dasharray:1;stroke-dashoffset:0}}
@keyframes run{from{stroke-dashoffset:0}to{stroke-dashoffset:-1}}
@keyframes settle{from{transform:scale(.86)}to{transform:none}}
@keyframes turn{to{transform:rotate(30deg)}}
@keyframes pt{from{opacity:0;transform:scale(0)}to{opacity:1;transform:none}}
@keyframes ptOut{to{opacity:0;transform:scale(2.2)}}
@keyframes along{from{offset-distance:0%;opacity:1}90%{opacity:1}to{offset-distance:100%;opacity:0}}
@keyframes trail{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes grow{from{opacity:0;transform:scale(.04)}30%{opacity:1}to{opacity:1;transform:none}}
@keyframes dimTo{to{opacity:.28}}
@keyframes runL{from{transform:translateX(0)}to{transform:translateX(-30%)}}
@keyframes runR{from{transform:translateX(-30%)}to{transform:translateX(0)}}
@keyframes pass{from{left:-700px}to{left:${W - 300}px}}
@keyframes cell{from{transform:scale(.15) rotate(0)}to{transform:scale(1) rotate(90deg)}}
@keyframes rowL{from{opacity:0;transform:translateX(-60%)}to{opacity:1;transform:none}}
@keyframes rowR{from{opacity:0;transform:translateX(60%)}to{opacity:1;transform:none}}
@keyframes spIn{0%{opacity:0;letter-spacing:.9em;padding-inline-start:.9em;filter:blur(6px)}25%{opacity:1}100%{opacity:1;letter-spacing:-.02em;padding-inline-start:0;filter:none}}
@keyframes tex{from{background-position:35% 30%}to{background-position:65% 70%}}
@keyframes kb{from{transform:scale(1.18)}to{transform:scale(1.02)}}
@keyframes lOut{to{opacity:0;transform:translateY(-60px)}}
@keyframes mIn{from{opacity:0;transform:scale(.8)}to{opacity:1;transform:none}}
@keyframes up{from{opacity:0;transform:translateY(50px)}to{opacity:1;transform:none}}
</style></head><body>
${parts.join("\n")}
<section id="end"${lined ? ' class="lined"' : ""}>${lined ? meet("end", tMark - 1.2, tMark, endInk, ctaBg, market) : ""}<div class="l">${esc(close.line)}</div><div class="m"><div class="mk">${mark}</div><div class="c">${esc(close.cta)}</div></div></section>
<div id="grain"></div>
<svg width="0" height="0" style="position:absolute"><filter id="outline"><feMorphology in="SourceGraphic" operator="dilate" radius="3" result="d"/><feMorphology in="SourceGraphic" operator="erode" radius="0" result="s"/><feComposite in="d" in2="s" operator="out"/></filter></svg>
<script>
// Each word as big as its frame allows: one or two words always fill the width, never overflow it.
window.__ready = () => {
  for (const el of document.querySelectorAll(".w")) {
    let size = 760;
    while (size > 90 && el.scrollWidth > ${W - 110}) { size -= 6; el.style.fontSize = size + "px"; }
    // A phrase that came out small breaks into balanced lines instead, as big as the frame allows
    // (not where a strike bar or a dive needs it on one line).
    if (size < 420 && /\s/.test(el.textContent.trim()) && !el.classList.contains("dv") && !el.parentElement.querySelector(".bar")) {
      const tall = el.closest(".wmid") ? ${SAFE - 260} : 440;
      el.style.whiteSpace = "normal"; el.style.textWrap = "balance"; el.style.maxWidth = "${W - 110}px";
      size = 760; el.style.fontSize = size + "px";
      while (size > 90 && (el.scrollWidth > ${W - 110} || el.offsetHeight > tall)) { size -= 6; el.style.fontSize = size + "px"; }
    }
    const bar = el.parentElement.querySelector(".bar");
    if (bar) { bar.style.height = Math.round(size * 0.11) + "px"; bar.style.marginTop = -Math.round(size * 0.055) + "px"; }
  }
  // A stack's rows share one size: the word as wide as the frame, five rows as tall as it.
  for (const st of document.querySelectorAll(".stack")) {
    const rows = st.querySelectorAll(".ws");
    let size = 250;
    while (size > 60 && (rows[0].scrollWidth > ${W - 110} || st.offsetHeight > ${SAFE - 120})) { size -= 4; for (const r of rows) r.style.fontSize = size + "px"; }
  }
  // Stamped prints are the size of their word, and five of them stand in the frame without touching.
  for (const sm of document.querySelectorAll(".sm")) {
    const all = [...sm.querySelectorAll(".w")], hp = sm.querySelector(".hp");
    let size = parseFloat(hp.style.fontSize) || 760;
    hp.style.whiteSpace = "nowrap";
    const set = () => { for (const e of all) { e.style.whiteSpace = "nowrap"; e.style.maxWidth = "none"; e.style.fontSize = size + "px"; } };
    set();
    while (size > 80 && (hp.offsetHeight * 5 > ${H - 60} || hp.scrollWidth > ${W - 110})) { size -= 6; set(); }
  }
  // A dive aims at the thick of a stroke near the middle of the word, so it goes into ink, not a gap.
  for (const el of document.querySelectorAll(".dv")) {
    const cs = getComputedStyle(el);
    const w = el.offsetWidth, h = el.offsetHeight;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const x = c.getContext("2d");
    x.font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
    x.direction = cs.direction; x.textAlign = "center";
    const m = x.measureText(el.textContent);
    const base = (h - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent;
    x.fillText(el.textContent, w / 2, base);
    const d = x.getImageData(0, 0, w, h).data;
    const ink = (px, py) => px >= 0 && py >= 0 && px < w && py < h && d[(py * w + px) * 4 + 3] > 200;
    const r = Math.max(4, Math.round(parseFloat(cs.fontSize) * 0.04));
    let best = null, bd = 1e12;
    for (let py = r; py < h - r; py += 4) for (let px = r; px < w - r; px += 4) {
      if (!ink(px, py) || !ink(px - r, py) || !ink(px + r, py) || !ink(px, py - r) || !ink(px, py + r)) continue;
      const dd = (px - w / 2) ** 2 + (py - h / 2) ** 2;
      if (dd < bd) { bd = dd; best = [px, py]; }
    }
    if (best) el.style.transformOrigin = best[0] + "px " + best[1] + "px";
  }
  // Marquee rows: the word most of the frame wide, so a row always shows more than one.
  for (const q of document.querySelectorAll(".rows")) {
    const first = q.querySelector("span");
    const size = Math.min(${Math.round(SAFE / 4 / 0.92)}, Math.floor(parseFloat(getComputedStyle(first).fontSize) * ${Math.round(W * 0.8)} / first.offsetWidth));
    for (const r of q.querySelectorAll(".qr")) r.style.fontSize = size + "px";
  }
  // The mark is as long as the business's name: a long one is drawn smaller, never past the frame.
  const mark = document.querySelector("#end .mk > div");
  // A short one is drawn larger: the name is what the film is for, and it has to read on a phone held at arm's length.
  if (mark) mark.style.zoom = String(Math.min(${W - 192} / mark.offsetWidth, Math.max(1, Math.min(720 / mark.offsetWidth, 300 / mark.offsetHeight))));
  const l = document.querySelector("#end .l");
  let s = 200;
  while (s > 70 && (l.scrollWidth > ${W - 192} || l.offsetHeight > 620)) { s -= 4; l.style.fontSize = s + "px"; }
};
</script>
</body></html>`;
  return { html, seconds, events };
}

/** Whether an image came back cut out (its edges transparent), read with ffmpeg. */
export function isCutOut(png: Buffer): Promise<boolean> {
  return new Promise((resolve) => {
    const tmp = path.join(os.tmpdir(), `cut-${newId()}.png`);
    fs.writeFileSync(tmp, png);
    const p = spawn(ffmpegPath(), ["-v", "error", "-i", tmp, "-vf", "scale=32:32,alphaextract", "-f", "rawvideo", "-pix_fmt", "gray", "-"], { stdio: ["ignore", "pipe", "ignore"] });
    const chunks: Buffer[] = [];
    p.stdout.on("data", (d) => chunks.push(d));
    const done = (v: boolean) => {
      fs.rmSync(tmp, { force: true });
      resolve(v);
    };
    p.on("error", () => done(false));
    p.on("close", (code) => {
      const a = Buffer.concat(chunks);
      if (code !== 0 || a.length < 1024) return done(false);
      // The border of the frame: mostly see-through when the object was cut out.
      let clear = 0, n = 0;
      for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (x === 0 || y === 0 || x === 31 || y === 31) { n++; if (a[y * 32 + x] < 24) clear++; }
      done(clear / n > 0.6);
    });
  });
}

/** The words, the moves and the pictures that carry the idea of the brief. */
export async function wordFilmText(ws: string, topic: string, brief?: string) {
  const locale = workspaceLocale(ws);
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string; profile: string };
  const p = parseProfile(w.profile);
  return writeContent({
    workspaceId: ws,
    feature: "word-film",
    schema: Script,
    maxEmoji: 2,
    textOf: (x) => [...x.scenes.map((s) => s.word), x.close.line, x.close.cta, x.caption].join("\n"),
    system:
      `You are the art director of a top studio, making a 10-second video ad in ${languageName(locale)} for this business. ` +
      "The format: 3-5 fast scenes, each ONE word set huge, shown by a move; then the brand with a closing line. " +
      (brief
        ? "You execute the idea of the brief below and nothing else: every word and every move must make THAT idea felt. Pick the moves the idea needs (a film of things that disappear is strikes, then a plain turn; a film about a quality is materials and objects); do not use a move only for variety. "
        : "First think of three different ideas from this business's world; choose the most surprising one that is still true and fits this business only; return only it. ") +
      "Type moves (strike, stack, spaced, through, stretch, pattern, orbit, converge, marquee, stamp, plain) often hit harder than pictures: use a picture (made, over, on) only where a real object or material makes the idea land, at most two in a film. " +
      "The words make a rhythm, like 'Crispy. Crunchy. Sweet. Salty.': the same form, short, natural everyday language, never a slogan. " +
      "Objects and materials, where used, are tangible and photogenic, the customer's real evidence of the idea (not generic props like desk lamps, notebooks or ring lights); no quotation marks around words; never a pun on the business's name, logo or mascot, never a holiday's symbols unless the film is about that holiday. " +
      "Use only facts from the business information: never invent prices, hours, services or offers.",
    prompt: `Business: ${w.name}\n${w.business_description}\nServices: ${p.services.map((s) => s.name).join("; ") || "(none listed)"}\nWhat the film is about: ${topic}${brief ? `\n\nTHE BRIEF\n${brief}` : ""}`,
  });
}

/** Makes the film (with the business's objects when image generation is set up) and keeps it in the studio. */
/** One scene's picture: made for its move (high quality), or none when the move needs no picture. */
async function scenePicture(ws: string, s: WordScript["scenes"][number], i: number, quality: "medium" | "high"): Promise<Scene> {
  const { imageGenReady, generateImage: draw } = await import("./imagegen");
  // 7D.14 T1B: each picture is metered for this business, also when the film is made outside an agent turn.
  const { withMeter } = await import("../economy/metering");
  const generateImage = (...a: Parameters<typeof draw>) => withMeter({ workspaceId: ws }, () => draw(...a));
  const mode: SceneMode = s.move ?? MODES[i % MODES.length];
  if (TYPE_MOVES.includes(mode)) return { word: s.word, mode };
  if (!imageGenReady()) return { word: s.word, mode: "plain", lost: "no image model connected" };
  try {
    if (mode !== "over") {
      const tex = await generateImage(s.material, "square", "texture", false, quality);
      return { word: s.word, img: `data:image/png;base64,${tex.toString("base64")}`, mode };
    }
    // Shot on the scene's own colour, so the photo melts into its ground when it can't be cut out.
    const ground = grounds(paletteOf(getBrandKit(ws)))[i % 4];
    const png = await generateImage(`${s.object}. The backdrop is one flat colour, exactly ${ground}.`, "square", "object", undefined, quality);
    return { word: s.word, img: `data:image/png;base64,${png.toString("base64")}`, cutOut: await isCutOut(png), mode };
  } catch (e) {
    console.warn("word film picture:", (e as Error).message);
    return { word: s.word, mode: "plain", lost: (e as Error).message.slice(0, 120) };
  }
}

/** The creative director's notes on a cut: a score, and what to change, scene by scene. */
const Review = z.object({
  score: z.number().int().min(1).max(10).describe("how good the film is against the world's best ads, 1-10; 8+ means it can go out"),
  verdict: z.string().describe("one or two sentences: what works and what doesn't"),
  scenes: z
    .array(
      z.object({
        index: z.number().int().min(0),
        keep: z.boolean(),
        word: z.string().describe("the new word, or the same one"),
        move: z.enum(["strike", "stack", "spaced", "through", "stretch", "pattern", "orbit", "converge", "marquee", "stamp", "made", "over", "on", "plain"]),
        object: z.string().describe("for 'over': a new object prompt in English (else empty)"),
        material: z.string().describe("for 'made'/'on': a new material prompt in English (else empty)"),
        why: z.string(),
      }),
    )
    .describe("one entry per scene to change (keep=false); scenes that stay may be left out"),
  close: z.object({ line: z.string(), cta: z.string() }).describe("the closing line and action, rewritten or the same"),
});

const STRICT =
  "You are the executive creative director of the best studio in the world (BUCK, Wieden+Kennedy level). You look at the frames of a 10-second ad before it goes out and you are hard to please. " +
  "Judge: does the idea land in one second with the sound off; does every scene serve the one idea; are the words natural, sharp and in rhythm; is the type big, legible and well set; " +
  "are the pictures real, premium and clearly the customer's world (reject checkerboards, fake transparency, stray text, warped objects, stock-photo blandness, generic props); " +
  "does the ending land the promise with the brand. Ask what a busy viewer would think is offered; if a competitor's logo could close it unchanged, demand an action only this business owns. " +
  "Reject claims the brief does not support, any picture that could make a viewer believe something untrue about the service, and any text that cannot be read. Be specific in what to change; change only what makes it better.";

/** Makes the film, has it reviewed on its frames and reworked (at most twice), then renders and scores it. */
export async function makeWordFilm(ws: string, topic: string, given?: Brief | null, notes?: string, opts?: { concept?: string }) {
  assertAi(ws);
  assertMedia(ws);
  // The idea first: the brief is cracked (unless it already was), then the film carries its chosen idea.
  const { crackBrief, briefText } = await import("./brief");
  // F06/F07: whatever the film had to do without is kept, returned and said; never only logged.
  const gaps: string[] = [];
  const brief =
    given ??
    (await (opts ? crackBrief(ws, topic, opts) : crackBrief(ws, topic)).catch((e) => {
      console.warn("brief:", (e as Error).message);
      gaps.push(`no cracked brief or judged ideas (${(e as Error).message.slice(0, 100)})`);
      return null;
    }));
  // `notes`: a reviewer's notes on an earlier cut of this film (the studio's correction round), if any.
  const given2 = [brief ? briefText(brief) : "", notes ? `NOTES ON THE LAST CUT (fix these)\n${notes}` : ""].filter(Boolean).join("\n\n");
  const f = await wordFilmText(ws, topic, given2 || undefined);
  countAiReply(ws, "word-film");
  const quality = "high" as const;
  let scenes: Scene[] = await Promise.all(f.scenes.map((s, i) => scenePicture(ws, s, i, quality)));

  // The director's rounds: look at the frames, change what is weak, look again.
  const reviews: { score: number; verdict: string }[] = [];
  const { generateStructured } = await import("../../llm");
  const { renderFrames } = await import("./render");
  for (let round = 0; round < 2; round++) {
    try {
      const { html } = wordFilmHtml(ws, scenes, f.close);
      const times = [...scenes.map((_, i) => i * SCENE + 0.8), scenes.length * SCENE + 1.4, scenes.length * SCENE + SCENE + 2];
      const frames = await renderFrames(html, W, H, times);
      // The art director's check: the first scene and the mark at phone-thumbnail width, in grey.
      const thumbs = await renderFrames(html.replace("</style>", "html{filter:grayscale(1)}</style>"), W, H, [times[0], times[times.length - 1]], 180 / W);
      const r = await generateStructured({
        workspaceId: ws,
        feature: "film-review",
        schema: Review,
        system: STRICT,
        images: [...frames, ...thumbs].map((b) => ({ mime: "image/jpeg" as const, data: b.toString("base64") })),
        prompt:
          `The frames above are scenes 0-${scenes.length - 1} of the film, then the closing line, then the brand mark with the action; the last two are the first scene and the mark again, at phone-thumbnail width in grey.\n` +
          `Look as an art director too:\n- ${adChecksFor(workspaceLocale(ws) === "it" ? "it" : "he").join("\n- ")}\n` +
          `Check the meaning of every visual element:\n- ${MEANING_CHECKS.join("\n- ")}\n` +
          `Scenes: ${JSON.stringify(f.scenes.map((x, i) => ({ index: i, word: x.word, move: scenes[i].mode, object: x.object, material: x.material })))}\n` +
          `Closing: ${JSON.stringify(f.close)}\n` +
          (brief ? `\nTHE BRIEF\n${briefText(brief)}` : `\nThe idea: ${f.idea}`),
      });
      reviews.push({ score: r.score, verdict: r.verdict });
      if (r.score >= 8) break;
      f.close = r.close;
      const redo = r.scenes.filter((c) => !c.keep && c.index >= 0 && c.index < f.scenes.length);
      if (!redo.length && round > 0) break;
      for (const c of redo) f.scenes[c.index] = { word: c.word, move: c.move, object: c.object, material: c.material };
      const again = await Promise.all(redo.map((c) => scenePicture(ws, f.scenes[c.index], c.index, quality)));
      redo.forEach((c, k) => (scenes[c.index] = again[k]));
    } catch (e) {
      console.warn("film review:", (e as Error).message);
      gaps.push(`the director's review did not run (${(e as Error).message.slice(0, 100)})`);
      break;
    }
  }
  scenes = scenes.slice(0, f.scenes.length);
  const last = reviews.at(-1)?.score;
  if (last !== undefined && last < 8) gaps.push(`the director's last score was ${last}/10, below the 8 needed to go out`);
  const wanted = f.scenes.filter((x, i) => !TYPE_MOVES.includes(x.move ?? MODES[i % MODES.length]));
  const lost = scenes.filter((x) => x.lost);
  if (lost.length) gaps.push(`${lost.length} of ${wanted.length} picture scenes became plain type (${lost[0].lost})`);

  const { html, seconds, events } = wordFilmHtml(ws, scenes, f.close);
  const id = newId();
  const dir = mediaDir(ws);
  const file = `${id}.mp4`;
  const silent = path.join(dir, `${id}.silent.mp4`);
  await renderAnimation(html, W, H, seconds, silent);
  const scored = path.join(dir, `${id}.music.mp4`);
  // The music keeps the film's grid: its tempo, a downbeat from the first second, its lift on the brand.
  const lift = (scenes.length * SCENE).toFixed(0);
  const music = await withMusic(ws, silent, scored, seconds, `${f.music}. Exactly ${BPM} BPM in 4/4, the beat from the very first second with no intro, one clear lift at ${lift} seconds`);
  if (!music) gaps.push("no background music");
  try {
    await mixSfx(music ? scored : silent, events, path.join(dir, file), seconds, !!music);
  } catch (e) {
    console.warn("film sound:", (e as Error).message);
    gaps.push("no sound effects");
    fs.renameSync(music ? scored : silent, path.join(dir, file));
  }
  for (const x of [silent, scored]) fs.rmSync(x, { force: true });
  const size = fs.statSync(path.join(dir, file)).size;
  const title = f.scenes.map((s) => s.word).join(" · ").slice(0, 120);
  if (reviews.length) console.info(`word film ${id}: review ${reviews.map((r) => r.score).join(" -> ")}`);
  db()
    .prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(id, ws, "video", file, "video/mp4", size, title, f.caption.slice(0, 2200), JSON.stringify({ format: "word-film", idea: f.idea.slice(0, 300), words: f.scenes.map((s) => s.word), ...(brief ? { brief } : {}), ...(reviews.length ? { reviews } : {}), ...(music ? { music, musicBrief: f.music.slice(0, 400) } : {}), ...(gaps.length ? { gaps } : {}) }), now());
  logActivity(ws, "studio", wsText(ws, "activity.videoCreated", { title: title.slice(0, 60) }), { id });
  const idea = brief ? (brief.concepts[brief.chosen] ?? brief.concepts[0]).idea : f.idea;
  return { id, caption: f.caption, title, idea, ...(brief?.ideaBy ? { ideaBy: brief.ideaBy } : {}), score: reviews.at(-1)?.score, gaps };
}
