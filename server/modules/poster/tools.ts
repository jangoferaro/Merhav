/**
 * What the designer works with on a post or a story: her own hands for pictures and letters (atelier/tools.ts), a sheet
 * written as code, and eyes to look at it as it comes up on a phone. Like there, the desk is given by whoever runs the work.
 */
import { z } from "zod";
import type { ToolImpl } from "../../llm";
import { still, type Fault, type Work } from "../atelier/browser";
import { lostMarks, NO_FILES, onPage, owned } from "../atelier/page";
import { inTheirLanguage, saysFaults, workshopTools, type Desk } from "../atelier/tools";
import { judge, judgeCaption, SAFE, SIZE } from "./check";
import type { PosterFormat } from "./store";

export type PosterDesk = Desk & {
  format: PosterFormat;
  /** What the owner asked for: a number on it comes from here, or from the facts. */
  ask: string;
  setCaption: (text: string) => void;
};

const tool = <S extends z.ZodType>(name: string, description: string, schema: S, run: (i: z.infer<S>) => Promise<string>): ToolImpl =>
  ({ name, description, schema, inputSchema: z.toJSONSchema(schema) as ToolImpl["inputSchema"], run }) as unknown as ToolImpl;
const HEX = z.string().regex(/^#[0-9a-fA-F]{6}$/), FILE = z.enum(["body", "css", "js"]);

/** The sheet itself: nothing of ours stands on it, and nothing sticks out. */
const frame = (f: PosterFormat) => `html,body{margin:0;padding:0;width:${SIZE[f].width}px;height:${SIZE[f].height}px;overflow:hidden}body{position:relative}img,svg,canvas{max-width:none}`;
export const workOf = (d: Pick<PosterDesk, "files" | "facts" | "pictures" | "data" | "format">): Work => {
  const f = d.files();
  return { files: { ...NO_FILES, body: f.body, css: `${frame(d.format)}\n${f.css}`, js: f.js }, facts: d.facts, pictures: d.pictures(), data: d.data };
};
export const drawn = (d: Pick<PosterDesk, "files">) => !!d.files().body.trim();
export const photograph = async (d: PosterDesk) => (await still(workOf(d), SIZE[d.format])).png;

/** As it comes up on a phone: small, with what the app does to it; and large beside it. */
export async function passing(png: Buffer, format: PosterFormat): Promise<Buffer> {
  const sharp = (await import("sharp")).default, { width, height } = SIZE[format], safe = SAFE[format], wide = 300;
  const small = format === "post"
    ? await sharp(png).extract({ left: safe.left, top: 0, width: safe.right - safe.left, height }).png().toBuffer()
    : await sharp(png).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><g fill="#fff"><rect x="40" y="40" width="1000" height="6" rx="3" opacity=".7"/><circle cx="90" cy="120" r="44" opacity=".85"/><rect x="156" y="104" width="300" height="32" rx="16" opacity=".85"/></g><rect y="${safe.bottom + 60}" width="${width}" height="${height}" fill="#000"/><rect x="40" y="${safe.bottom + 110}" width="820" height="120" rx="60" fill="none" stroke="#fff" stroke-width="4" opacity=".7"/></svg>`), left: 0, top: 0 }]).png().toBuffer();
  const [a, b] = await Promise.all([sharp(small).resize({ width: wide }).png().toBuffer({ resolveWithObject: true }), sharp(png).resize({ width: 860 }).png().toBuffer({ resolveWithObject: true })]);
  return sharp({ create: { width: wide + 860 + 60, height: Math.max(a.info.height, b.info.height) + 40, channels: 3, background: "#ffffff" } })
    .composite([{ input: a.data, left: 20, top: 20 }, { input: b.data, left: wide + 40, top: 20 }]).jpeg({ quality: 88 }).toBuffer();
}

export async function goOver(d: PosterDesk): Promise<Fault[]> {
  if (!drawn(d)) return [{ level: "stop", what: "there is nothing on the sheet yet" }];
  const f = d.files(), code = `${f.body}\n${f.css}\n${f.js}`, lost = [...new Set(lostMarks(code, d.facts, d.pictures()))];
  const faults = judge(await still(workOf(d), SIZE[d.format], { read: true }), { format: d.format, facts: d.facts, told: d.told, ask: d.ask, code });
  return [...lost.map((m) => ({ level: "stop" as const, what: `{{${m}}} leads nowhere: there is no such picture or fact` })), ...faults];
}

/** Of the site designer's tools, those that are about pictures and letters. What they say about a page is said about a sheet. */
const SHARED = new Set(["see_letters", "look_up", "make_picture", "cut_out", "touch_up", "see_picture", "drop_picture"]);
const sheet = (s: string) => s.replace(/in the page\b/g, "on the sheet").replace(/this page/g, "this sheet").replace(/for a page/g, "for a sheet").replace(/the page's/g, "the sheet's");
const shared = (d: PosterDesk): ToolImpl[] => workshopTools(d).filter((t) => SHARED.has(t.name)).map((t) => ({ ...t, description: sheet(t.description), run: async (i: never) => sheet(await t.run(i)) }) as ToolImpl);

export function posterTools(d: PosterDesk): ToolImpl[] {
  /** Photographed at once, so that a mistake is told now, and she sees what she did without asking. */
  const shown = async (said: string) => {
    if (!drawn(d)) return `${said} There is no body yet.`;
    try {
      const s = await still(workOf(d), SIZE[d.format]), lost = [...new Set(lostMarks(Object.values(d.files()).join("\n"), d.facts, d.pictures()))];
      const bad = [...s.heard.errors, ...lost.map((m) => `{{${m}}} leads nowhere`)].slice(0, 4);
      return `${said}${bad.length ? ` WRONG: ${bad.join(" | ")}` : ""}\nAs it passes on a phone, and large:\n${d.show(await passing(s.png, d.format), "sheet")}`;
    } catch (e) {
      return `${said} It could not be photographed: ${(e as Error).message}`;
    }
  };
  return [
    tool(
      "plan",
      "Writes down the idea before anything is drawn. Write it again whenever the idea changes. The owner reads the idea while you work, so that one sentence is in their language.",
      z.object({
        idea: z.string().describe("What is seen, and what makes it click with the line, in one sentence, as you would tell it to a friend"),
        left: z.array(z.string()).min(2).describe("The ideas you had before it, one line each, and in a word why not"),
        why: z.string().describe("Why only this business could have it"),
        line: z.string().describe("The exact large words"),
        small: z.string().describe("The exact small words, or empty"),
        huge: z.string().describe("What is far larger than all the rest, and how it is cut"),
        colours: z.array(HEX).min(2).max(5).describe("The one that owns the sheet first"),
      }),
      async (p) => {
        if (!inTheirLanguage(p.idea, d.facts.locale)) return `Not written down: the owner reads the idea on their screen while you work. Write \`idea\` in ${d.facts.locale === "he" ? "Hebrew" : "Italian"}; the rest may stay as it is.`;
        d.setPlan(JSON.stringify(p, null, 1));
        const n = `${p.line} ${p.small}`.split(/\s+/).filter(Boolean).length;
        return `Written down: ${n} words.${n > 20 ? " Too many for something that passes by: cut." : ""} Read it as a stranger with a thumb. Take the words away: is something still told? Take the picture away: is one still curious? Has anybody seen this before? Change that before you go on.`;
      }
    ),
    ...shared(d),
    tool("write_file", "Writes one or more parts of the sheet, whole, and shows it to you.", z.object({ body: z.string().optional(), css: z.string().optional(), js: z.string().optional() }), async (p) => {
      const f = d.files(), set = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined));
      if (!Object.keys(set).length) return "Nothing written: give body, css or js.";
      d.write({ ...f, ...set });
      return shown("Written.");
    }),
    tool("edit_file", "Changes places in the sheet, and shows it to you. Each `find` stands in its part exactly once; all of them are done, or none.", z.object({ edits: z.array(z.object({ file: FILE, find: z.string().min(1), replace: z.string() })).min(1).max(14) }), async ({ edits }) => {
      const f = { ...d.files() };
      for (const e of edits) {
        const n = f[e.file].split(e.find).length - 1;
        if (n !== 1) return `Nothing changed: in ${e.file}, ${JSON.stringify(e.find.slice(0, 60))} ${n ? `stands ${n} times. Give more of what is around it.` : "is not there. Read it again."}`;
        f[e.file] = f[e.file].replace(e.find, () => e.replace);
      }
      d.write(f);
      return shown("Changed.");
    }),
    tool("read_file", "A part of the sheet as it is now.", z.object({ file: FILE }), async ({ file }) => d.files()[file] || "(empty)"),
    tool(
      "look",
      "Shows the sheet. Alone: small as it passes on a phone, and large. With `part`: that part of it at its true size and closer, for an edge, a letter, a hand.",
      z.object({ part: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional().describe("[left, top, width, height], each from 0 to 1") }),
      async ({ part }) => {
        if (!drawn(d)) return "There is nothing on the sheet yet.";
        if (!part) return shown("Here it is.");
        const sharp = (await import("sharp")).default, png = await photograph(d), { width, height } = SIZE[d.format], c = (v: number) => Math.min(1, Math.max(0, v)), left = Math.round(c(part[0]) * (width - 20)), top = Math.round(c(part[1]) * (height - 20));
        const cut = await sharp(png).extract({ left, top, width: Math.max(16, Math.min(width - left, Math.round(part[2] * width))), height: Math.max(16, Math.min(height - top, Math.round(part[3] * height))) }).resize({ width: 1100, height: 1100, fit: "inside" }).jpeg({ quality: 90 }).toBuffer();
        return d.show(cut, "close");
      }
    ),
    tool(
      "hand_in",
      "When you would sign it: goes over every word on the sheet and the caption, and lists what is wrong.",
      z.object({ caption: z.string().min(1).max(1800).describe("What the owner posts under it, in their language and their voice: two to five short lines that go on from the line and never repeat it, the last one what to do now; then up to five hashtags people really search by, or none. Only what is true") }),
      async ({ caption }) => {
        if (!drawn(d)) return "There is nothing on the sheet yet.";
        const wrong = judgeCaption(caption, d), idle = d.pictures().filter((p) => !owned(p) && !onPage(d.files(), [p]).length);
        if (!wrong.length) d.setCaption(caption.trim());
        try {
          const f = [...(await goOver(d)), ...wrong.map((what) => ({ level: "fix" as const, what: `in the caption (not kept yet): ${what}` }))], bad = f.filter((x) => x.level !== "note").length;
          return `${bad ? `Not yet: ${bad} thing${bad > 1 ? "s" : ""} to settle.` : "Everything works. It is handed in."}${f.length ? `\n\n${saysFaults(f)}` : ""}${idle.length ? `\n\nMade and not used: ${idle.map((p) => p.name).join(", ")}.` : ""}`;
        } catch (e) {
          return `It could not be photographed: ${(e as Error).message}`;
        }
      }
    ),
  ];
}
