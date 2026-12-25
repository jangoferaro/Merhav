/**
 * What is wrong with a post or a story, found by code: words that are too small on a phone, that cannot be told from what
 * is behind them, that are cut, covered or lie under the app's own things; pictures pulled out of shape; a number nobody
 * gave us. Taste is not judged here.
 */
import { lintCopy, styleFor } from "../../../shared/style";
import type { Fault, Still } from "../atelier/browser";
import type { Facts } from "../atelier/page";
import { beyondTold, type Told } from "../facts";
import type { PosterFormat } from "./store";

export const SIZE: Record<PosterFormat, { width: number; height: number }> = { post: { width: 1080, height: 1350 }, story: { width: 1080, height: 1920 } };
/** Where words may stand: a post is cropped to 3:4 on the owner's page; over a story the app lays its own things. */
export const SAFE: Record<PosterFormat, { left: number; right: number; top: number; bottom: number }> = { post: { left: 34, right: 1046, top: 24, bottom: 1326 }, story: { left: 40, right: 1040, top: 250, bottom: 1580 } };
const SMALL = 28, MOST: Record<PosterFormat, number> = { post: 32, story: 24 };

export function judge(s: Still, o: { format: PosterFormat; facts: Facts; told: Told | null; /** What the owner asked for: a number may come from there. */ ask: string; code: string }): Fault[] {
  const out: Fault[] = [], add = (level: Fault["level"], what: string) => void out.push({ level, what }), safe = SAFE[o.format];
  if (s.heard.errors.length) add("fix", `errors in your code: ${[...new Set(s.heard.errors)].slice(0, 4).join(" | ")}`);
  if (s.heard.missing.length) add("stop", `not found: ${[...new Set(s.heard.missing)].join(", ")}`);
  if (s.heard.outside.length) add("stop", `outside addresses are blocked: ${[...new Set(s.heard.outside)].slice(0, 3).join(", ")}`);
  const lines = s.lines.filter((l) => !l.decor);
  if (!lines.length) add("stop", "there is no word on it that can be read: a stranger does not know what this is");
  for (const l of lines) {
    const q = `"${l.text}"`, least = l.size >= 60 ? 2.5 : 3.7;
    if (l.short) add("fix", `${q}: its letters are filled by a background (background-clip: text) that ends before they do. Make the box as wide and as high as the letters`);
    else if (l.whole < 0.97) add(l.whole < 0.6 ? "stop" : "fix", `${q} is cut: ${Math.round((1 - l.whole) * 100)}% of it is outside the sheet or its box. If it is a shape and not to be read, give it aria-hidden="true" and say the word elsewhere`);
    if (l.covered) add("stop", `${q} has something lying over it, and nothing of it is seen`);
    else if (l.contrast !== null && !l.hidden && l.contrast < least) add(l.contrast < 1.6 ? "stop" : "fix", `${q} is hard to tell from what is behind it (contrast ${l.contrast.toFixed(1)}, from ${least} on)`);
    else if (l.lost.length) add("fix", `"${l.lost.join(" ")}" drowns in what is behind it, while the rest of ${q} stands`);
    if (l.size < SMALL) add("fix", `${q} is ${Math.round(l.size)}px high: on a phone that is ${(l.size / 2.77).toFixed(0)}px, and nobody reads it (from ${SMALL} on, better 34)`);
    if (l.alone) add("fix", `${q} stands alone on a line of its own`);
    if (l.torn) add("fix", `"${l.torn}" is broken over two lines`);
    if (l.glued) add("fix", `"${l.glued}" is two words without a space`);
    const [x0, x1, y0, y1] = [l.x, l.x + l.w, l.y + l.h * 0.14, l.y + l.h * 0.86];
    if (l.whole >= 0.97) {
      if (y0 < safe.top || y1 > safe.bottom) add("fix", o.format === "story" ? `${q} stands where the app lays its own things: keep words between ${safe.top} and ${safe.bottom} from the top` : `${q} touches the ${y0 < safe.top ? "upper" : "lower"} edge`);
      if (x0 < safe.left || x1 > safe.right) add("fix", o.format === "post" ? `${q} is cut on the owner's page, where the picture is shown 3:4: keep words between ${safe.left} and ${safe.right} from the left` : `${q} nearly touches the side`);
    }
  }
  for (const [a, b] of s.crossed) add("fix", `"${a}" and "${b}" lie over each other`);
  for (const i of s.images) {
    const name = decodeURIComponent(i.src.split("/").at(-1) ?? "");
    if (i.pulled > 1.03) add("fix", `the picture ${name} is pulled out of shape: object-fit: cover, or its own proportions`);
    if (i.blown > 2) add("fix", `the picture ${name} is shown ${i.blown.toFixed(1)} times its size and looks soft: use less of it, or another`);
  }
  if (/\b(?:fillText|strokeText)\s*\(/.test(o.code)) add("note", "words drawn by your own code are measured by nobody: look yourself");
  if (/<(?:button|input)\b/i.test(o.code)) add("fix", "a button in a picture cannot be pressed: take it out");

  const words = lines.map((l) => l.text).join(" ").split(/\s+/).filter(Boolean).length;
  if (words > MOST[o.format]) add(words > MOST[o.format] * 1.5 ? "fix" : "note", `${words} words on it: nobody reads that many in passing. What can go into the caption?`);
  if (o.told) for (const l of lines) for (const b of beyondTold({ ...o.told, more: `${o.told.more ?? ""}\n${o.ask}` })(l.text)) add("stop", `"${b.what}" in "${l.text}": the owner never told us that`);
  for (const p of lintCopy(lines.map((l) => l.text).join("\n"), styleFor(o.facts.locale), { maxEmoji: 0 })) add("fix", p);
  const rank = { stop: 0, fix: 1, note: 2 };
  return out.filter((f, i) => out.findIndex((x) => x.what === f.what) === i).sort((a, b) => rank[a.level] - rank[b.level]);
}
/** The words under it, held to the same truth. */
export function judgeCaption(caption: string, o: { facts: Facts; told: Told | null; ask: string }): string[] {
  const text = caption.replace(/#\S+/g, " "), out = lintCopy(text, styleFor(o.facts.locale), { maxEmoji: 1 });
  if (o.told) for (const line of text.split("\n")) for (const b of beyondTold({ ...o.told, more: `${o.told.more ?? ""}\n${o.ask}` })(line)) out.push(`"${b.what}": the owner never told us that`);
  return [...new Set(out)];
}
