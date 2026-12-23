/**
 * What the designer works with. Every tool acts on a desk: the page's files, its pictures and the facts of one
 * business. The desk is given by whoever runs the work (the product keeps it in the database; a rehearsal keeps it in a
 * folder), and so is the picture model, so the same tools and the same rules hold in both.
 */
import { z } from "zod";
import { FONTS, marketFonts, type FontId } from "../../../shared/brandkit";
import type { ToolImpl } from "../../llm";
import type { Told } from "../facts";
import { film, screenOf, SCREENS, tryPage, type Fault, type Work } from "./browser";
import { letterSheet } from "./letters";
import { readPage } from "./check";
import { cutOut } from "./cutOut";
import { onPage, type Facts, type Files, type Picture } from "./page";

export type Shape = "wide" | "tall" | "square" | "panorama";
/** The picture model's sizes, sharp on a large screen too; a provider may draw smaller and keep the proportions. */
export const SHAPES: Record<Shape, [number, number]> = { wide: [2048, 1360], tall: [1360, 2048], square: [1280, 1280], panorama: [2560, 1440] };
export type Drawing = { prompt: string; shape: Shape; from: Buffer[] };
export type Drawn = { ok: true; png: Buffer } | { ok: false; why: string };

export type Desk = {
  facts: Facts;
  told: Told | null;
  /** null: this business has no picture model (the owner said no, or there is no budget). */
  draw: ((d: Drawing) => Promise<Drawn>) | null;
  /** The owner agreed that new pictures are made from their own photos. */
  mayUseOwner: boolean;
  files: () => Files;
  write: (f: Files) => void;
  pictures: () => Picture[];
  data: (name: string) => Buffer | null;
  keep: (p: Picture, data: Buffer) => void;
  drop: (name: string) => void;
  plan: () => string;
  setPlan: (s: string) => void;
  /** Puts a picture before the designer's eyes; what it returns stands in the tool's answer. */
  show: (image: Buffer, name: string) => string;
  /** What someone who never saw the page reads on a phone's first screen in one moment. Not there: nobody to ask. */
  glance?: () => Promise<Fault[]>;
  /** The same someone, asked by the designer while the page is being made. */
  stranger?: () => Promise<string>;
  /** How much of this round's work is still to be had, from 0 to 1. */
  left?: () => number;
};

const tool = <S extends z.ZodType>(name: string, description: string, schema: S, run: (i: z.infer<S>) => Promise<string>): ToolImpl =>
  ({ name, description, schema, inputSchema: z.toJSONSchema(schema) as ToolImpl["inputSchema"], run }) as unknown as ToolImpl;
const list = (a: string[]) => a.map((x) => `- ${x}`).join("\n");
/** Is this sentence in the page's language, and not in English? */
const inTheirLanguage = (t: string, l: "he" | "it") => (l === "he" ? (t.match(/[א-ת]/g)?.length ?? 0) > (t.match(/[a-z]/gi)?.length ?? 0) : (t.match(/\b(the|and|of|is|are|with|that|its|a|on|you|your)\b/gi)?.length ?? 0) <= (t.match(/\b(il|lo|la|i|gli|le|un|una|di|che|e|è|si|con|per|del|della|dal|nel|al|non|a)\b|\bl'/gi)?.length ?? 0));
const jpg = async (b: Buffer, long = 1400) => (await import("sharp")).default(b).rotate().resize(long, long, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#8a8f98" }).jpeg({ quality: 88 }).toBuffer();
export const saysFaults = (f: Fault[]) => (["stop", "fix", "note"] as const).filter((l) => f.some((x) => x.level === l)).map((l) => `${{ stop: "BROKEN (a visitor is lost or misled)", fix: "TO FIX", note: "WORTH A LOOK" }[l]}\n${list(f.filter((x) => x.level === l).map((x) => x.what))}`).join("\n\n");

/** What a machine reads in a picture made with AI (the IPTC term search engines and platforms look for). */
export const madeWithAi = (origin: Picture["origin"]) =>
  `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"><Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/${origin === "from-owner" ? "compositeWithTrainedAlgorithmicMedia" : "trainedAlgorithmicMedia"}</Iptc4xmpExt:DigitalSourceType></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

const NAME = z.string().regex(/^[a-z][a-z0-9-]{0,30}$/, "lower-case Latin letters, digits and dashes");

export function workshopTools(d: Desk): ToolImpl[] {
  const work = (): Work => ({ files: d.files(), facts: d.facts, pictures: d.pictures(), data: d.data });
  const faces = marketFonts(d.facts.locale);
  const tools: ToolImpl[] = [
    tool(
      "plan",
      "Writes down the idea and the screens, before any code. Write it again whenever the idea changes. The owner reads the idea while you work, so that one sentence is in the page's language.",
      z.object({
        idea: z.string().describe("The idea in one sentence, as you would tell it to a friend"),
        left: z.array(z.string()).describe("The other ideas you had, one line each, and in a word why not"),
        screens: z.array(z.object({ seen: z.string().describe("The composition: what is huge, what is cut by the edge, what stands in front of what, which ground colour"), words: z.string().describe("The exact words on it"), moves: z.string().describe("What the scroll or the hand does, and what it says about the work"), carries: z.string().describe("The fact or the reason this screen is there") })).min(4).max(9),
      }),
      async (p) => {
        if (!inTheirLanguage(p.idea, d.facts.locale)) return `Not written down: the owner reads the idea on their screen while you work. Write \`idea\` in ${d.facts.locale === "he" ? "Hebrew" : "Italian"}; the rest may stay as it is.`;
        d.setPlan(JSON.stringify(p, null, 1));
        const n = p.screens.reduce((s, x) => s + x.words.split(/\s+/).filter(Boolean).length, 0);
        return `Written down: ${p.screens.length} screens, ${n} words${n > 220 ? " (too many: cut)" : ""}. Now read it as a stranger who has seen a hundred websites. Is the idea there in the first second, on a phone, before scrolling? Which screen could stand on another business's page? Which two screens look alike? Change those before you go on.`;
      }
    ),
    tool(
      "see_letters",
      "Shows your own words in the typefaces this page can use. Without faces: all of them, each once.",
      z.object({ text: z.string().min(1).max(60).describe("The real headline"), faces: z.array(z.string()).max(8).optional().describe("Only these (up to 8), larger, in all their weights") }),
      async ({ text, faces: only }) => {
        const by = new Map<string, FontId>(faces.map((id) => [FONTS[id].name.toLowerCase(), id]));
        const wanted = only?.map((n) => by.get(n.trim().toLowerCase())).filter((x): x is FontId => !!x);
        if (only?.length && !wanted?.length) return `None of these is here. There are: ${faces.map((id) => FONTS[id].name).join(", ")}`;
        return (await letterSheet(text, wanted?.length ? wanted : [...faces], d.facts.locale, !!wanted?.length)).map((s, i) => d.show(s, `letters-${i + 1}`)).join("\n");
      }
    ),
    ...(d.draw
      ? [
          tool(
            "make_picture",
            "Has a photograph made after your brief, and shows it to you. With `from`: made out of pictures you already have (the same thing at another moment, or the owner's photo in a better light): say what stays and what changes. The photographer knows them by the names you gave them, so the brief can speak of \"the room of place-1\". With `cut_out`: the subject alone, without its background, standing on the backdrop colour you name.",
            z.object({
              name: NAME.describe("A short name for it; the same name replaces the picture"),
              brief: z.string().min(40).max(1800).describe("In English, one paragraph, as to a photographer"),
              shape: z.enum(["wide", "tall", "square", "panorama"]),
              from: z.array(z.string()).max(3).optional().describe("Names of pictures to work from"),
              nobody: z.boolean().optional().describe("true when `from` has a photo of the owner, and the new picture shows only something else in it: the wall, the table, the tool"),
              cut_out: z.boolean().optional(),
              backdrop: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe("For a cut-out: the colour it will stand on in the page, clear and saturated, and not in the subject itself"),
            }),
            async (p) => {
              const from = p.from ?? [];
              for (const n of from) {
                const x = d.pictures().find((q) => q.name === n);
                if (!x) return `There is no picture called "${n}". There are: ${d.pictures().map((q) => q.name).join(", ") || "none"}`;
                if (x.origin !== "drawn" && !d.mayUseOwner) return "The owner did not agree to new pictures made from their photos. Use the photo as it is, or draw something else.";
              }
              if (p.cut_out && !p.backdrop) return "A cut-out needs `backdrop`: the colour it will stand on in the page.";
              if (d.pictures().find((q) => q.name === p.name)?.origin === "owner") return "That is the owner's own photo. Give the new picture another name.";
              // The owner in a new picture is this very person: every photo of theirs goes along, whichever was named.
              const names = new Set(from), face = !p.nobody && d.pictures().some((q) => names.has(q.name) && q.face);
              if (face) for (const q of d.pictures()) if (q.face && q.origin === "owner" && names.size < 4) names.add(q.name);
              // Each picture by its number and what it is there for, then the wish, then what must stay as it is: the order OpenAI's own guide gives.
              const real = (q: Picture) => q.origin === "owner" || q.origin === "trimmed";
              const given = [...names].map((n) => d.pictures().find((q) => q.name === n)!).filter((q) => d.data(q.name));
              const who = given.map((q, i) => `Image ${i + 1} ("${q.name}"): ${!q.face || p.nobody ? q.about.replace(/\s+/g, " ").slice(0, 200) || "a photograph to work from" : real(q) ? "a real photograph of the owner of this business" : "the same person in a picture made earlier; their true face is in the real photographs"}.`).join("\n");
              const same = face ? `\n\nThe person is the real person in the photographs, and people who know them will see this picture. Do not change their face, facial features, skin, wrinkles, age, hair, hairline, glasses or build in any way: preserve their exact likeness and proportions. Nothing about them is made younger, slimmer, smoother or prettier. Change only what is asked for above.` : p.nobody ? "\n\nThere are no people in the new picture, nor any part of a person." : "";
              const wish = `${who ? `${who}\n\n` : ""}${p.brief.trim()}${same}`;
              const brief = p.cut_out ? `${wish}${same ? "\n\n" : " "}The subject stands alone and whole in the middle of the frame with empty space on the left and on the right, on a seamless, perfectly flat ${p.backdrop} coloured studio backdrop that fills the entire frame in one even colour, no floor line, no props, no writing, no logos.` : `${wish}${same ? "\n\n" : " "}No writing, no labels, no logos.`;
              const got = await d.draw!({ prompt: brief, shape: p.shape, from: given.map((q) => d.data(q.name)!) });
              if (!got.ok) return `No picture: ${got.why}`;
              const sharp = (await import("sharp")).default;
              const origin: Picture["origin"] = d.pictures().some((q) => from.includes(q.name) && q.origin !== "drawn") ? "from-owner" : "drawn";
              let says = "";
              /** The new face beside the real one: whoever only looks at the new one finds it fine. */
              const beside = async (made: Buffer) => {
                const real = d.pictures().filter((q) => q.face && q.origin === "owner").slice(0, 3).map((q) => d.data(q.name)!).filter(Boolean);
                if (!face || !real.length) return "";
                const all = await Promise.all([...real, made].map((b) => sharp(b).rotate().flatten({ background: "#8a8f98" }).resize({ height: 760 }).jpeg().toBuffer({ resolveWithObject: true })));
                let x = 0;
                const row = all.map((a) => ({ input: a.data, left: (x += a.info.width + 12) - a.info.width - 12, top: 0 }));
                const sheet = await sharp({ create: { width: x - 12, height: 760, channels: 3, background: "#ffffff" } }).composite(row).jpeg({ quality: 88 }).toBuffer();
                return `\nThe owner's own ${real.length > 1 ? `photos, and last (on the right) the new picture` : "photo, and on the right the new picture"}. Would the owner's mother say it is them? Compare eyes, nose, mouth, hairline, glasses, age. If you have to think about it, it is not them: make it again closer to a photo, or use the photo itself. Customers will meet this person.\n${d.show(sheet, `${p.name}-beside`)}`;
              };
              if (p.cut_out) {
                const c = await cutOut(got.png, 1400, madeWithAi(origin));
                if (c.ok) {
                  d.keep({ name: p.name, w: c.w, h: c.h, mime: "image/webp", origin, cut: true, face, about: p.brief, from }, c.webp);
                  const on = await sharp({ create: { width: c.w + 80, height: c.h + 80, channels: 3, background: p.backdrop! } }).composite([{ input: c.webp, left: 40, top: 40 }]).jpeg({ quality: 88 }).toBuffer();
                  return `"${p.name}" is ready, cut out, ${c.w}x${c.h}: {{img:${p.name}}}.${c.notes.length ? `\n${list(c.notes)}` : ""}\nHere it is on ${p.backdrop}. Look closely, as someone of this trade: is everything on it possible and whole?\n${d.show(await jpg(on), p.name)}${await beside(c.webp)}`;
                }
                says = `The background could not be taken out: ${c.why}. The picture was kept with its background.\n`;
              }
              const w = await sharp(got.png).withXmp(madeWithAi(origin)).webp({ quality: 84, effort: 5 }).toBuffer({ resolveWithObject: true });
              d.keep({ name: p.name, w: w.info.width, h: w.info.height, mime: "image/webp", origin, face, about: p.brief, from }, w.data);
              return `${says}"${p.name}" is ready, ${w.info.width}x${w.info.height}: {{img:${p.name}}}. Look closely, as someone of this trade: is everything on it possible and whole? Does its light agree with the others?\n${d.show(await jpg(w.data), p.name)}${await beside(w.data)}`;
            }
          ),
        ]
      : []),
    tool(
      "cut_out",
      "Takes the background out of a picture you already have. Works only when it stands on one flat, clear colour.",
      z.object({ name: NAME, as: NAME.describe("The name of the new picture") }),
      async ({ name, as }) => {
        const from = d.pictures().find((p) => p.name === name), data = from && d.data(name);
        if (!from || !data) return `There is no picture called "${name}".`;
        if (d.pictures().find((q) => q.name === as)?.origin === "owner") return "That is the owner's own photo. Give the new picture another name.";
        const c = await cutOut(data, 1400, from.origin === "owner" ? "" : madeWithAi(from.origin));
        if (!c.ok) return `Not possible: ${c.why}`;
        d.keep({ ...from, name: as, w: c.w, h: c.h, mime: "image/webp", cut: true, origin: from.origin === "owner" ? "trimmed" : from.origin, from: [name] }, c.webp);
        return `"${as}" is ready, ${c.w}x${c.h}.${c.notes.length ? `\n${list(c.notes)}` : ""}\n${d.show(await jpg(c.webp), as)}`;
      }
    ),
    tool(
      "see_picture",
      "Shows a picture, or a part of it up close (fingers, a tool, an edge).",
      z.object({ name: z.string(), part: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional().describe("[left, top, width, height], each from 0 to 1") }),
      async ({ name, part }) => {
        const data = d.data(name);
        if (!data) return `There is no picture called "${name}". There are: ${d.pictures().map((q) => `${q.name} (${q.w}x${q.h}${q.origin === "owner" ? ", the owner's photo" : ""})`).join(", ") || "none"}`;
        const sharp = (await import("sharp")).default;
        if (!part) return d.show(await jpg(data), name);
        const m = await sharp(data).metadata(), c = (v: number) => Math.min(1, Math.max(0, v)), left = Math.round(c(part[0]) * (m.width! - 2)), top = Math.round(c(part[1]) * (m.height! - 2));
        const cut = await sharp(data).extract({ left, top, width: Math.max(2, Math.min(m.width! - left, Math.round(part[2] * m.width!))), height: Math.max(2, Math.min(m.height! - top, Math.round(part[3] * m.height!))) }).resize({ width: 1100, height: 1100, fit: "inside" }).png().toBuffer();
        return d.show(await jpg(cut), `${name}-close`);
      }
    ),
    tool("drop_picture", "Throws away a picture you will not use.", z.object({ name: z.string() }), async ({ name }) => {
      const p = d.pictures().find((q) => q.name === name);
      if (!p) return `There is no picture called "${name}".`;
      if (p.origin === "owner") return "The owner's own photos stay.";
      d.drop(name);
      return "Gone.";
    }),
    tool(
      "write_file",
      "Writes one of the page's files, whole. `head` is JSON: {\"title\": …, \"description\": …, \"color\": \"#…\"}.",
      z.object({ file: z.enum(["body", "css", "js", "head"]), content: z.string() }),
      async ({ file, content }) => {
        const f = d.files();
        if (file === "head") {
          const h = z.object({ title: z.string(), description: z.string(), color: z.string() }).partial().safeParse(JSON.parse(content));
          if (!h.success) return `Not written: ${z.prettifyError(h.error)}`;
          d.write({ ...f, ...h.data });
        } else d.write({ ...f, [file]: content });
        return says(readPage(d.files(), d.facts, d.pictures(), d.told).faults);
      }
    ),
    tool(
      "edit_file",
      "Changes one place in a file. `find` stands in it exactly once.",
      z.object({ file: z.enum(["body", "css", "js"]), find: z.string().min(1), replace: z.string() }),
      async ({ file, find, replace }) => {
        const f = d.files(), n = f[file].split(find).length - 1;
        if (n !== 1) return n ? `Not changed: it stands there ${n} times. Give more of what is around it.` : "Not changed: it is not there. Read the file again.";
        d.write({ ...f, [file]: f[file].replace(find, () => replace) });
        return says(readPage(d.files(), d.facts, d.pictures(), d.told).faults);
      }
    ),
    tool("read_file", "One of the page's files as it is now.", z.object({ file: z.enum(["body", "css", "js"]) }), async ({ file }) => d.files()[file] || "(empty)"),
    tool(
      "look",
      `Photographs the page as a visitor sees it. Alone: from top to bottom, ten places on a phone and eight on a computer. With \`at\`: exactly there (0 to 1 of the way down, or a selector). With \`act\`: what is seen after each action, one after the other. With \`close\`: one photograph at full size, for details. Screens: ${Object.keys(SCREENS).join(", ")}, or a size such as 430x932.`,
      z.object({
        screen: z.string(),
        at: z.array(z.union([z.number(), z.string()])).max(12).optional(),
        act: z
          .array(z.object({ press: z.string().optional().describe("A selector"), hover: z.string().optional(), drag: z.array(z.tuple([z.number(), z.number()])).optional().describe("Points from 0 to 1 inside `on`, or inside the screen"), on: z.string().optional(), type: z.string().optional(), wait: z.number().optional().describe("Alone: how long to wait, in ms. With a press, a drag or a hover: how long after it the photograph is taken (80 catches a quick movement in its middle; without it, 450)") }))
          .max(10)
          .optional()
          .describe("They start from the first place in `at`, or from the top"),
        close: z.boolean().optional(),
        calm: z.boolean().optional().describe("As someone who asked for less movement"),
      }),
      async (q) => {
        if (!screenOf(q.screen)) return `There is no screen "${q.screen}".`;
        if (!d.files().body.trim()) return "There is no page yet.";
        const r = await film(work(), q);
        return `${r.notes.join("\n")}${saysLeft(d)}\n${r.sheets.map((s, i) => d.show(s, `look-${q.screen.replace(/\W+/g, "-")}-${i + 1}`)).join("\n")}`;
      }
    ),
    ...(d.stranger
      ? [
          tool("show_a_stranger", "Shows the phone's first screen, as it is now, to someone who knows nothing about this business, and tells you what they could read, what they took it for, and whether they want to see more. As soon as the first screen stands, and again when it changed a lot; a few times in all.", z.object({}), async () =>
            d.files().body.trim() ? `${await d.stranger!()}${saysLeft(d)}` : "There is no page yet."
          ),
        ]
      : []),
    tool("hand_in", "When you think it is ready: reads every line, then opens the page on eight screens, scrolls it, presses every button, follows every link, shows a stranger the phone's first screen for a moment, and lists what is wrong. Takes about a minute.", z.object({}), async () => {
      const mine = d.pictures(), used = new Set(onPage(d.files(), mine)), unused = mine.filter((p) => p.origin !== "owner" && !used.has(p));
      const f = [...readPage(d.files(), d.facts, d.pictures(), d.told).faults];
      if (!f.some((x) => x.level === "stop")) f.push(...(await tryPage(work())), ...((await d.glance?.()) ?? []));
      if (unused.length) f.push({ level: "note", what: `pictures you made and did not use: ${unused.map((p) => p.name).join(", ")} (drop_picture)` });
      const bad = f.filter((x) => x.level !== "note").length;
      return `${bad ? `Not yet: ${bad} thing${bad > 1 ? "s" : ""} to settle.` : "Everything works. The page is handed in."}${saysLeft(d)}${f.length ? `\n\n${saysFaults(f)}` : ""}`;
    }),
  ];
  return tools;
}
const saysLeft = (d: Desk) => {
  const left = d.left?.();
  return left === undefined ? "" : `\n(About ${Math.max(0, Math.round(left * 20) * 5)}% of this round's work is left.)`;
};
/** After a change: only what is certainly wrong, so the designer is not nagged about a page half made. */
const says = (f: Fault[]) => {
  // While the page is still being written, what is not there yet is no news.
  const now = f.filter((x) => x.level === "stop" && !/no \{\{wa|there is no page yet/.test(x.what));
  return now.length ? `Written.\n${saysFaults(now)}` : "Written.";
};
