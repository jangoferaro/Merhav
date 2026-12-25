import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { db, logActivity, newId, now } from "../../db";
import { assertAi, assertMedia, countAiReply } from "../../plans";
import { workspaceLocale, wsText } from "../../locale";
import { languageName } from "../../../shared/locale";
import { parseProfile } from "../../../shared/profile";
import { kitSet, paletteOf, family, socialSet } from "../../../shared/brandkit";
import { writeContent } from "../../writing";
import { brandFontCss, getBrandKit, logoPicture } from "../brandkit";
import { mediaDir, withMusic } from "./index";
import { renderAnimation } from "./render";
import { mixSfx, type SfxEvent } from "./sfx";
import { briefText, type Brief } from "./brief";
import { givenLine } from "../given";

/**
 * The conversation film: a customer writes at an hour no one could answer, the business answers at
 * once (with the "typing…" dots), and the frame closes on two lines in the brand. 4:5 for the feed,
 * about ten seconds. The product itself is the picture: what the customer would really see.
 */

const W = 1080;
/** 9:16 (Reels, TikTok, status), the film itself inside the middle 4:5, so a feed's 4:5 crop keeps it all. */
const H = 1920;
const SAFE = 1350;

const Film = z.object({
  time: z.string().describe("HH:MM (24h) when the customer writes: a moment the owner could not answer - late evening, early morning, or busy with a client"),
  messages: z
    .array(z.object({ from: z.enum(["customer", "business"]), text: z.string().describe("at most 14 words, as people really text") }))
    .min(3)
    .max(5)
    .describe("starts with the customer, alternates, ends with the business doing something useful (booked, sent, confirmed)"),
  close: z.object({
    heavy: z.string().describe("2-3 words, the situation, e.g. 'The shop is closed.'"),
    light: z.string().describe("2-3 words, the turn: who still answers, e.g. 'We aren't.' or 'The answer isn't.'"),
  }),
  caption: z.string().describe("the post caption: 2-3 short lines and 3-5 hashtags"),
  music: z.string().describe("in English, a few words: light background music for it (mood, instruments, tempo). Instrumental; never name an artist or song."),
});
export type FilmText = z.infer<typeof Film>;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** One minute later, for the replies that come after the first exchange. */
function later(t: string, min: number) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!m) return t;
  const total = (Number(m[1]) * 60 + Number(m[2]) + min) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** The film as one page of timed CSS animations, and its length in seconds. */
export function filmHtml(ws: string, f: FilmText): { html: string; seconds: number; events: SfxEvent[] } {
  const k = getBrandKit(ws);
  const market = workspaceLocale(ws) === "it" ? "it" : "he";
  const p = paletteOf(k);
  const set = socialSet(kitSet(k, market));
  const logo = logoPicture(ws, k);
  const disp = `font-family:'${family(set.display)}',sans-serif;font-weight:${set.weight}`;
  const body = `font-family:'${family(set.body)}',sans-serif`;
  const M = 88;
  const css: string[] = [];
  const bubbles: string[] = [];
  const events: SfxEvent[] = [];
  let t = 0.5;
  f.messages.forEach((msg, i) => {
    const stamp = later(f.time, i >= 2 ? 1 : 0);
    if (msg.from === "business") {
      // Someone is typing first: the answer is written, not pasted.
      css.push(`.y${i}{opacity:0;animation:in .3s ease ${t.toFixed(2)}s forwards, gone .2s ease ${(t + 1.3).toFixed(2)}s forwards}`);
      events.push({ t, kind: "type" });
      bubbles.push(`<div class="bub out typing y${i}"><i></i><i style="animation-delay:.15s"></i><i style="animation-delay:.3s"></i></div>`);
      t += 1.4;
    }
    events.push({ t: t + 0.05, kind: msg.from === "business" ? "sent" : "pop" });
    css.push(`.m${i}{opacity:0;transform:translateY(24px);animation:in .45s cubic-bezier(.2,.8,.2,1) ${t.toFixed(2)}s forwards}`);
    const ticks = msg.from === "business" ? ` <span style="color:#53bdeb">✓✓</span>` : "";
    bubbles.push(`<div class="bub ${msg.from === "business" ? "out" : "in"} m${i}">${esc(msg.text)}<div class="t">${esc(stamp)}${ticks}</div></div>`);
    t += 0.9 + Math.min(1.2, msg.text.length * 0.02);
  });
  t += 0.6;
  css.push(`#chat{animation:shrink .8s cubic-bezier(.6,0,.2,1) ${t.toFixed(2)}s forwards}`);
  css.push(`#end>div{opacity:0;transform:translateY(40px)}#end>div:first-child{animation:in .7s cubic-bezier(.2,.8,.2,1) ${(t + 0.4).toFixed(2)}s forwards}#end>div:last-child{animation:in .7s cubic-bezier(.2,.8,.2,1) ${(t + 0.75).toFixed(2)}s forwards}`);
  // Then, as measured logo reveals do it, the mark alone: large, clean, held to the end.
  const tMark = t + 3.2;
  css.push(`#stage{animation:out .4s ease ${(tMark - 0.4).toFixed(2)}s forwards}`);
  css.push(`#fin{opacity:0;animation:fin .7s cubic-bezier(.22,1,.36,1) ${tMark.toFixed(2)}s forwards}`);
  events.push({ t: t + 0.4, kind: "hit" }, { t: tMark, kind: "sig", seed: ws });
  const seconds = Math.ceil((tMark + 3.4) * 10) / 10;
  const mark = logo
    ? `<img src="${logo}" style="position:absolute;top:${M}px;inset-inline-end:${M}px;height:48px;max-width:300px;object-fit:contain">`
    : `<div style="position:absolute;top:${M}px;inset-inline-end:${M}px;${disp};font-size:38px;color:${p.primary}">${esc(k.name)}</div>`;
  const html = `<!doctype html><html dir="${market === "he" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>
${brandFontCss(set, true)}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden;background:${p.paper};color:${p.ink};${body};-webkit-font-smoothing:antialiased}
.bub{font-size:52px;line-height:1.3;padding:26px 36px 18px;border-radius:34px;max-width:860px;color:#111b21;font-family:system-ui,'${family(set.body)}',sans-serif;${body}}
.in{background:#fff;border-start-start-radius:6px;align-self:flex-start;box-shadow:0 2px 0 rgba(0,0,0,.05)}
.out{background:#D9FDD3;border-start-end-radius:6px;align-self:flex-end;box-shadow:0 2px 0 rgba(0,0,0,.05)}
.t{font-size:30px;color:#7d8a85;text-align:end;margin-top:6px}
.typing{display:flex;gap:12px;align-items:center;width:150px;padding:32px 36px}
.typing i{width:18px;height:18px;border-radius:50%;background:#7d8a85;animation:dot .9s ease-in-out infinite}
${css.join("\n")}
@keyframes in{to{opacity:1;transform:none}}
@keyframes gone{to{opacity:0;height:0;padding:0;margin:-18px 0 0}}
@keyframes fade{to{opacity:1}}
@keyframes out{to{opacity:0}}
@keyframes fin{from{opacity:0;transform:scale(.9)}to{opacity:1;transform:none}}
@keyframes dot{0%,100%{transform:translateY(0);opacity:.4}50%{transform:translateY(-8px);opacity:1}}
@keyframes shrink{to{transform:translateY(-120px) scale(.7);opacity:.16}}
</style></head><body><div id="stage" style="position:absolute;inset-inline:0;top:${(H - SAFE) / 2}px;height:${SAFE}px">
<div style="position:absolute;top:${M}px;${market === "he" ? "right" : "left"}:${M}px;font-size:44px;font-weight:300"><bdi>${esc(f.time)}</bdi></div>
${mark}
<div id="chat" style="position:absolute;top:200px;inset-inline:${M}px;display:flex;flex-direction:column;gap:18px;transform-origin:top center">${bubbles.join("")}</div>
<div id="end" style="position:absolute;bottom:${M + 110}px;inset-inline:${M}px">
  <div style="${disp};font-size:140px;line-height:.95;color:${p.primary}">${esc(f.close.heavy)}</div>
  <div style="${body};font-weight:300;font-size:140px;line-height:1;color:${p.primary};margin-top:8px">${esc(f.close.light)}</div>
</div>
</div>
<div id="fin" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:0 ${M}px">${logo ? `<img src="${logo}" style="height:170px;max-width:820px;object-fit:contain">` : `<div style="${disp};font-size:150px;line-height:1;color:${p.primary};text-align:center">${esc(k.name)}</div>`}</div>
</body></html>`;
  return { html, seconds, events };
}

/** The words: a real-sounding exchange in the business's world, true to what it offers. */
export async function filmText(ws: string, topic: string, brief?: string, notes?: string) {
  const locale = workspaceLocale(ws);
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string; profile: string };
  const p = parseProfile(w.profile);
  return writeContent({
    workspaceId: ws,
    feature: "chat-film",
    schema: Film,
    maxEmoji: 2,
    textOf: (x) => [...x.messages.map((m) => m.text), x.close.heavy, x.close.light, x.caption].join("\n"),
    system:
      `You write a short WhatsApp exchange in ${languageName(locale)} between a customer and this business, for a video ad that shows the business answers at once, even when no one could. ` +
      "The customer writes like a real person (short, casual). The business answers warmly and concretely and does something useful: books, confirms, sends what was asked. " +
      "Use only facts from the business information: never invent prices, hours, services or offers that are not there; without a fact, keep the answer general and useful. " +
      "Then two closing lines in the brand voice: the situation, then the turn.",
    prompt: `Business: ${w.name}\n${w.business_description}${givenLine(ws)}\nServices: ${p.services.map((s) => `${s.name}${s.price ? ` ${s.price}` : ""}`).join("; ") || "(none listed)"}\nHours: ${p.hours || "(not listed)"}\nWhat the film is about: ${topic}${brief ? `\n\nTHE BRIEF (the conversation and the closing lines carry its idea)\n${brief}` : ""}${notes ? `\n\n${notes}` : ""}`,
  });
}

/** The creative director's read of a script: a score and concrete notes. */
const ScriptReview = z.object({
  score: z.number().int().min(1).max(10).describe("against the world's best ads, 1-10; 8+ means it can go out"),
  verdict: z.string().describe("one or two sentences: what works and what doesn't"),
  notes: z.string().describe("what to change, concretely, line by line (empty when it can go out)"),
});

const DIRECTOR =
  "You are the executive creative director of the best studio in the world, reading the script of a 10-second WhatsApp-conversation ad before it is filmed, and you are hard to please. " +
  "Judge: does the customer sound like a real person at that hour (short, casual, a real need, not a brochure question); does the business's answer do something concrete and useful (no 'we're here for you', no hype); " +
  "is the hour a moment the owner truly could not answer; do the two closing lines land the idea with a turn, in natural language, no slogan, no pun; does it carry the brief's idea and only it; are all facts the business's own. " +
  "Be specific; ask only for changes that make it better.";

/** Makes the film and keeps it in the content studio, with its caption. */
export async function makeChatFilm(ws: string, topic: string, brief?: Brief | null, notes?: string) {
  assertAi(ws);
  assertMedia(ws);
  const given = brief ? briefText(brief) : undefined;
  // `notes`: a reviewer's notes on an earlier cut of this film (the studio's correction round), if any.
  let f = await filmText(ws, topic, given, notes);
  countAiReply(ws, "chat-film");
  // The director reads the script and sends it back until it is good (at most twice): words are the film here.
  const reviews: { score: number; verdict: string }[] = [];
  // F07: what the film had to do without is kept, returned and said; never only logged.
  const gaps: string[] = [];
  const { generateStructured } = await import("../../llm");
  for (let round = 0; round < 2; round++) {
    try {
      const r = await generateStructured({
        workspaceId: ws,
        feature: "film-review",
        schema: ScriptReview,
        system: DIRECTOR,
        prompt: `THE SCRIPT\n${JSON.stringify({ time: f.time, messages: f.messages, close: f.close })}\n\n${given ? `THE BRIEF\n${given}` : `What the film is about: ${topic}`}`,
      });
      reviews.push({ score: r.score, verdict: r.verdict });
      if (r.score >= 8 || !r.notes.trim()) break;
      f = await filmText(ws, topic, given, `YOUR LAST DRAFT\n${JSON.stringify({ time: f.time, messages: f.messages, close: f.close })}\n\nTHE CREATIVE DIRECTOR'S NOTES (rewrite it with them)\n${r.notes}`);
    } catch (e) {
      console.warn("script review:", (e as Error).message);
      gaps.push(`the director's review did not run (${(e as Error).message.slice(0, 100)})`);
      break;
    }
  }
  if (reviews.length) console.info(`chat film: review ${reviews.map((r) => r.score).join(" -> ")}`);
  const last = reviews.at(-1)?.score;
  if (last !== undefined && last < 8) gaps.push(`the director's last score was ${last}/10, below the 8 needed to go out`);
  const { html, seconds, events } = filmHtml(ws, f);
  const id = newId();
  const dir = mediaDir(ws);
  const file = `${id}.mp4`;
  const silent = path.join(dir, `${id}.silent.mp4`);
  await renderAnimation(html, W, H, seconds, silent);
  const scored = path.join(dir, `${id}.music.mp4`);
  const music = await withMusic(ws, silent, scored, seconds, f.music);
  if (!music) gaps.push("no background music");
  // The sound design goes over the music (or alone): a film without sound feels dead in the feed.
  try {
    await mixSfx(music ? scored : silent, events, path.join(dir, file), seconds, !!music);
  } catch (e) {
    console.warn("film sound:", (e as Error).message);
    gaps.push("no sound effects");
    fs.renameSync(music ? scored : silent, path.join(dir, file));
  }
  for (const f2 of [silent, scored]) fs.rmSync(f2, { force: true });
  const size = fs.statSync(path.join(dir, file)).size;
  const title = `${f.close.heavy} ${f.close.light}`.slice(0, 120);
  db()
    .prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(id, ws, "video", file, "video/mp4", size, title, f.caption.slice(0, 2200), JSON.stringify({ format: "chat-film", script: { messages: f.messages, close: f.close }, ...(brief ? { brief } : {}), ...(reviews.length ? { reviews } : {}), ...(music ? { music, musicBrief: f.music.slice(0, 400) } : {}), ...(gaps.length ? { gaps } : {}) }), now());
  logActivity(ws, "studio", wsText(ws, "activity.videoCreated", { title: title.slice(0, 60) }), { id });
  return { id, caption: f.caption, title, score: reviews.at(-1)?.score, gaps };
}
