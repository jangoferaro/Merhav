/**
 * What the director works with: the site designer's own hands for pictures and letters (atelier/tools.ts), and beside them
 * a composer, the film as code, and eyes to look at it. Like there, the desk is given by whoever runs the work.
 */
import { z } from "zod";
import { FONTS, marketFonts, type FontId } from "../../../shared/brandkit";
import type { ToolImpl } from "../../llm";
import type { Picture } from "../atelier/page";
import { liftOut } from "../atelier/lift";
import { saysFaults, workshopTools, type Desk } from "../atelier/tools";
import { judge } from "./check";
import { sheet, watch, type Beats, type Reel, type Shot } from "./screen";
import { wrongIn, type Ask, type Written } from "./compose";
import { against, effects, lay, sayTrack, type Music, type Score } from "./sound";

export type Scored = { score: Score; beats: Beats; lands: number | null };
export type FilmDesk = Desk & {
  film: () => string;
  setFilm: (code: string) => void;
  scored: () => Scored | null;
  setScore: (s: Scored) => void;
  /** Has a piece of music written for this film; null when there is no composer. */
  compose: ((a: Ask) => Promise<Written>) | null;
  /** How many more may be written. */
  pieces: () => number;
  /** What was written for it so far. */
  music: () => Music[];
  /** Everything of a picture the stage needs: itself, how far everything in it is, who stands in front. */
  shots: () => Promise<Shot[]>;
  /** The words that go under the film where it is posted. */
  setCaption?: (text: string) => void;
  /** Who stands in front, as a grey picture of the size of the whole one. */
  setFront: (name: string, grey: Buffer) => void;
  /** What the owner wrote or asked for: a number in the film comes from here, or from the facts. */
  given: string;
  /** How long a film may be. */
  seconds: [number, number];
};

const tool = <S extends z.ZodType>(name: string, description: string, schema: S, run: (i: z.infer<S>) => Promise<string>): ToolImpl =>
  ({ name, description, schema, inputSchema: z.toJSONSchema(schema) as ToolImpl["inputSchema"], run }) as unknown as ToolImpl;
const T = z.number().min(0).max(60);
const PLACE = z.tuple([z.number(), z.number(), z.number(), z.number()]), POINT = z.tuple([z.number(), z.number()]);
const HEX = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const NOTHING = z.object({}), CAPTION = z.object({ caption: z.string().min(1).max(1500).describe("What the owner posts under the film, in their language and their voice: two to five short lines that go on from where the film ends, then up to five hashtags. Only what is true.") });
/** The typefaces named in a film; the browser is given no others. */
export function facesOf(film: string, locale: "he" | "it"): FontId[] {
  const all = marketFonts(locale), used = all.filter((id) => new RegExp(`(["'\`])${FONTS[id].name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\1`).test(film));
  return used.length ? used : [all[0]];
}
/** How long the film says it is, read without running it. */
export const secondsOf = (film: string) => Number(/\bseconds\s*:\s*([\d.]+)/.exec(film)?.[1] ?? 0);
export async function reelOf(d: Pick<FilmDesk, "film" | "shots" | "scored" | "facts">): Promise<Reel> {
  const film = d.film(), all = await d.shots(), used = new Set(all.filter((s) => film.includes(s.name)).map((s) => s.name));
  return { film, locale: d.facts.locale, faces: facesOf(film, d.facts.locale), beats: d.scored()?.beats ?? { first: 0, step: 0.5, drop: null }, pictures: all.filter((s) => used.has(s.name.replace(/^\.(depth|front) /, ""))) };
}
export const musicOf = (d: Pick<FilmDesk, "music">, score: Score | null) => (score && d.music().find((m) => m.track.id === score.track)) || null;
export async function goOver(d: FilmDesk) {
  const seen = await watch(await reelOf(d)), score = d.scored()?.score ?? null;
  // No composer, or none who answered: a film without music is then no fault of the director's.
  const mute = !d.music().length && (!d.compose || !d.pieces());
  return judge({ ...seen, sounds: await against(seen.told.seconds, score, seen.told.sounds, musicOf(d, score)).catch(() => []) }, { facts: d.facts, given: d.given, scored: !!d.scored() || mute });
}

/** Of the site designer's tools, those that are about pictures and letters. What they say about a page is said about a film. */
const SHARED = new Set(["see_letters", "look_up", "make_picture", "cut_out", "touch_up", "see_picture", "drop_picture"]);
const film = (s: string) => s.replace(/: \{\{img:[a-z0-9-]+\}\}/g, "").replace(/it will stand on in the page/g, "it will stand on in the film").replace(/this page/g, "this film").replace(/for a page/g, "for a film");
const shared = (d: FilmDesk): ToolImpl[] => workshopTools(d).filter((t) => SHARED.has(t.name)).map((t) => ({ ...t, description: film(t.description), run: async (i: never) => film(await t.run(i)) }) as ToolImpl);

export function filmTools(d: FilmDesk): ToolImpl[] {
  const wrong = (e: unknown) => `It does not run: ${(e as Error).message}`;
  /** Three frames, so that a mistake is told at once and not when it is looked at. */
  const tried = async () => {
    try {
      await sheet(await reelOf(d), (s) => [0, s / 2, s - 0.1], { wide: 120 });
      return "Written, and it runs. Now look at it.";
    } catch (e) {
      return `Written. ${wrong(e)}`;
    }
  };
  return [
    tool(
      "plan",
      "Writes down the idea and the scenes, before any picture or code. Write it again whenever the idea changes. The owner reads the idea while you work, so that one sentence is in the film's language.",
      z.object({
        idea: z.string().describe("What is seen happening, in one sentence, as you would tell it to a friend"),
        left: z.array(z.string()).describe("The ideas you had before it, one line each, and in a word why not"),
        why: z.string().describe("Why only this business could have this film"),
        last: z.string().describe("The last picture, and how it pays for the first"),
        colours: z.array(HEX).min(3).max(6).describe("The film's colours, the one that owns it first"),
        scenes: z.array(z.object({ seen: z.string().describe("What fills the frame, how near, what stands in front of what"), words: z.string().describe("The exact words on it, or empty"), moves: z.string().describe("Where the camera goes, and how it hands over to the next"), joined: z.enum(["first", "but", "so"]).describe("What ties it to the scene before"), long: z.number().describe("Seconds") })).min(3).max(9),
      }),
      async (p) => {
        if (d.facts.locale === "he" && !/[א-ת]/.test(p.idea)) return "Not written down: the owner reads the idea on their screen while you work. Write `idea` in Hebrew; the rest may stay as it is.";
        d.setPlan(JSON.stringify(p, null, 1));
        const n = [...new Set(p.scenes.map((x) => x.words.trim()))].join(" ").split(/\s+/).filter(Boolean).length, long = p.scenes.reduce((s, x) => s + x.long, 0), same = p.scenes.every((x) => Math.abs(x.long - long / p.scenes.length) < 0.35);
        return `Written down: ${p.scenes.length} scenes, ${long.toFixed(1)} seconds, ${n} words.${n > 28 ? " Too many words: cut." : ""}${long > d.seconds[1] || long < d.seconds[0] ? ` It should take ${d.seconds[0]} to ${d.seconds[1]} seconds.` : ""}${same ? " All scenes are equally long: that is a slide show." : ""} Now read it as a stranger with a thumb. Is something seen happening, or is it said? Would the first frame stop you? Which scene would nobody miss? Change that before you go on.`;
      }
    ),
    tool(
      "listen",
      "The shelf of sounds, and what was composed for this film. Alone: which kinds of sounds there are, and every piece with its tempo, its shape over time and the second at which it breaks out. With `sounds`: the sounds of these kinds, each described.",
      z.object({ sounds: z.array(z.string()).max(8).optional() }),
      async ({ sounds }) => {
        const all = effects(), kinds = [...new Set(all.map((e) => e.kind))];
        if (sounds?.length) return all.filter((e) => sounds.includes(e.kind) || sounds.includes(e.id)).map((e) => `${e.id} (${e.kind}, ${e.seconds.toFixed(1)} s): ${e.says}`).join("\n") || `There are these kinds: ${kinds.join(", ")}`;
        const music = d.music();
        return `${music.length ? `MUSIC WRITTEN FOR THIS FILM (each step of its shape is one bar)\n${music.map((m) => sayTrack(m.track)).join("\n")}\n\n` : ""}KINDS OF SOUNDS\n${kinds.map((k) => `${k} (${all.filter((e) => e.kind === k).length})`).join(", ")}`;
      }
    ),
    ...(d.compose
      ? [
          tool(
            "compose",
            `Has the film's music written, for this film alone, by a composer who takes your words and your bars exactly. You get back what was measured in it: tempo, shape, the second at which it breaks out. Decide the film's length and its great moment first: the parts before the one that opens last until that moment, and all of them together last as long as the film and a bar or two more. Up to ${d.pieces()} pieces in all; the first is usually the one.`,
            z.object({
              name: z.string().min(1).max(40),
              bpm: z.number().min(60).max(180),
              sound: z.array(z.string().max(120)).min(5).max(12).describe("What it is, in English, the genre first: genre and its scene today, the lead sound, the low end, the drums, the harmony or key, the room, how it is mixed. Things that are heard, not feelings. Never the name of an artist, a song, a label"),
              never: z.array(z.string().max(60)).max(10).describe("What must not be heard in it: what the lazy version of this genre does"),
              parts: z.array(z.object({ name: z.string().max(40).describe("Hook, Tension, Drop, Break, Outro..."), bars: z.number().int().min(1).max(16), plays: z.array(z.string().max(120)).min(1).max(8).describe("What is heard in this part: what enters, what drops out, how it ends"), never: z.array(z.string().max(60)).max(6).optional(), opens: z.boolean().optional().describe("The one part in which the music breaks out: your great moment. None when the film flows evenly") })).min(1).max(6),
            }),
            async (a) => {
              if (!d.pieces()) return "Not written: this film has had its pieces. Work with what you have (listen).";
              const wrong = wrongIn(a);
              if (wrong) return `Not written: ${wrong}`;
              const r = await d.compose!(a);
              if (!r.ok) return `Not written: ${r.why}`;
              const t = r.track, late = r.asked !== null && t.drop !== null ? t.drop - r.asked : 0;
              return `Written: ${sayTrack(t)}${r.asked !== null && t.drop === null ? ` You asked for it to open at ${r.asked.toFixed(1)} s, and it hardly gets louder there: say more plainly what drops out before and what comes in, or lay it with \`from\`.` : ""}${Math.abs(late) > 0.25 ? ` It opens ${Math.abs(late).toFixed(1)} s ${late > 0 ? "later" : "earlier"} than you asked: score puts it where your film needs it.` : ""} Now lay it (score, track: "${t.id}").`;
            }
          ),
          tool(
      "score",
      "Lays a piece written for the film under it and tells you when its beats and bars fall. Lay it again whenever your great moment moves: beat(), bar() and drop() in the film move with it.",
      z.object({
        track: z.string().describe("Its id, as compose or listen gave it"),
        seconds: z.number().min(d.seconds[0]).max(d.seconds[1]).describe("How long the film is"),
        lands: T.optional().describe("The second of the film in which the music breaks out: your great moment"),
        from: T.optional().describe("Instead: from which second of the track it begins"),
        hush: z.array(z.tuple([T, T])).max(3).optional().describe("Stretches of the film in which the music holds its breath, [from, to]: .2 to .6 s, ending on the great moment"),
        muffle: z.array(z.tuple([T, T])).max(3).optional().describe("Stretches in which it is heard as if through a wall or under water, [from, to]: only the lows. It opens at once at the end of each: for a door, a dive, headphones, a shop from the street"),
      }),
      async ({ track, seconds, lands, from, hush, muffle }) => {
        const m = d.music().find((x) => x.track.id === track);
        if (!m) return `Not laid: there is no "${track}". ${d.music().length ? `There are: ${d.music().map((x) => x.track.id).join(", ")}` : "Nothing was written yet (compose)."}`;
        const r = lay(m.track, seconds, { lands, from, hush, muffle });
        if ("why" in r) return `Not laid: ${r.why}`;
        d.setScore({ score: r.score, beats: r.beats, lands: lands ?? null });
        return r.told;
      }
    ),
        ]
      : []),
    ...shared(d),
    ...(d.lift
      ? [
          tool(
            "mark_front",
            "Marks who or what stands in front in a photograph, exactly, so that behind: () => {…} puts words between it and the background. You see the result: what stays bright is in front.",
            z.object({ name: z.string(), box: PLACE.describe("Close around it: [left, top, width, height], each from 0 to 1 of the picture"), keep: z.array(POINT).max(14).optional().describe("Points on it, each part of another colour"), leave: z.array(POINT).max(14).optional().describe("Points on what is not it") }),
            async ({ name, box, keep, leave }) => {
              const p = d.pictures().find((x) => x.name === name), data = p && d.data(name);
              if (!p || !data) return `There is no picture called "${name}".`;
              if (p.cut) return "A cut-out stands alone already: draw your words, then show it.";
              const sharp = (await import("sharp")).default, c = await liftOut(data, `${name}:${data.length}`, { box, keep, leave }, 4000);
              if (!c.ok || !c.at) return `Not possible: ${c.ok ? "its place was lost" : c.why}`;
              const [l, t, w, h] = [Math.round(c.at[0] * p.w), Math.round(c.at[1] * p.h), Math.max(1, Math.round(c.at[2] * p.w)), Math.max(1, Math.round(c.at[3] * p.h))];
              const alpha = await sharp(c.webp).extractChannel(3).resize(Math.min(w, p.w - l), Math.min(h, p.h - t), { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
              const grey = await sharp({ create: { width: p.w, height: p.h, channels: 3, background: "#000000" } }).composite([{ input: await sharp(alpha.data, { raw: { width: alpha.info.width, height: alpha.info.height, channels: 1 } }).png().toBuffer(), left: l, top: t }]).greyscale().png().toBuffer();
              d.setFront(name, grey);
              const view = await sharp(data).rotate().toBuffer().then(async (whole) => sharp(whole).composite([{ input: await sharp(grey).negate().linear(0.8, 0).toColourspace("b-w").png().toBuffer().then((m) => sharp({ create: { width: p.w, height: p.h, channels: 3, background: "#0b1a4a" } }).joinChannel(m).png().toBuffer()), left: 0, top: 0 }]).png().toBuffer()).then((b) => sharp(b).resize(1000, 1000, { fit: "inside" }).jpeg({ quality: 85 }).toBuffer());
              return `Marked.${c.notes.length ? ` ${c.notes.join(" ")}` : ""} Is it whole, and is it alone?\n${d.show(view, `${name}-front`)}`;
            }
          ),
        ]
      : []),
    tool("write_film", "Writes the film, whole.", z.object({ code: z.string().min(80) }), async ({ code }) => {
      d.setFilm(code);
      return tried();
    }),
    tool("edit_film", "Changes places in the film. Each `find` stands in it exactly once; all of them are done, or none.", z.object({ edits: z.array(z.object({ find: z.string().min(1), replace: z.string() })).min(1).max(12) }), async ({ edits }) => {
      let f = d.film();
      for (const e of edits) {
        const n = f.split(e.find).length - 1;
        if (n !== 1) return `Not changed: ${JSON.stringify(e.find.slice(0, 60))} ${n ? `stands there ${n} times. Give more of what is around it.` : "is not there. Read the film again."}`;
        f = f.replace(e.find, () => e.replace);
      }
      d.setFilm(f);
      return tried();
    }),
    tool("read_film", "The film as it is now.", z.object({}), async () => d.film() || "(nothing written yet)"),
    tool(
      "look",
      "Shows the film. Alone: twelve moments from its beginning to its end. With `at`: exactly these seconds (up to 16; up to three are shown large). With `around`: twelve frames close together around one second, to see a cut or an arrival as the eye goes through it.",
      z.object({ at: z.array(T).min(1).max(16).optional(), around: T.optional(), span: z.number().min(0.2).max(4).optional().describe("How long a stretch `around` shows; without it .8") }),
      async ({ at, around, span = 0.8 }) => {
        if (!d.film().trim()) return "There is no film yet.";
        try {
          const r = await sheet(await reelOf(d), at ?? ((s) => Array.from({ length: 12 }, (_, i) => (around === undefined ? (i * (s - 0.3)) / 11 : around - span / 2 + (i * span) / 11))));
          return `${around === undefined ? "" : "A cut or a movement, frame by frame: does the eye know where to go?\n"}${d.show(r.jpg, "film")}`;
        } catch (e) {
          return wrong(e);
        }
      }
    ),
    tool("hand_in", "When you would sign it: goes over the whole film ten times a second, reads every line, measures every word against what is behind it, and lists what a viewer would stumble on.", (d.setCaption ? CAPTION : NOTHING) as z.ZodType<{ caption?: string }>, async (i) => {
      if (!d.film().trim()) return "There is no film yet.";
      if (i.caption) d.setCaption?.(i.caption.trim());
      try {
        const f = await goOver(d), bad = f.filter((x) => x.level !== "note").length, idle = d.pictures().filter((p: Picture) => p.origin !== "owner" && !d.film().includes(p.name));
        return `${bad ? `Not yet: ${bad} thing${bad > 1 ? "s" : ""} to settle.` : "Everything works. The film is handed in."}${f.length ? `\n\n${saysFaults(f)}` : ""}${idle.length ? `\n\nMade and not used: ${idle.map((p) => p.name).join(", ")}.` : ""}`;
      } catch (e) {
        return wrong(e);
      }
    }),
  ];
}
