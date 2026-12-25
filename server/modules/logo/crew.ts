/**
 * The others at the logo. Nobody draws well what nobody has said well: the copywriter says what is in the name and which
 * words stand under it, the art director says which three ways are worth going and later looks twice at what came of them,
 * and what the owner reads beside the drawings is the copywriter's again. The designer draws, with every tool there is, and
 * may object. What each of them said is kept with the logo (store.ts), so a restart does not ask again.
 */
import { z } from "zod";
import { getBrandKit, logoPicture } from "../brandkit";
import { generateStructured, isBudgetStop } from "../../llm";
import { thinking } from "../atelier/brain";
import { sheetOf } from "../atelier/browser";
import { inTheirLanguage } from "../atelier/tools";
import type { L } from "../atelier/page";
import { photosOf } from "../atelier/store";
import { getMedia, mediaPath } from "../studio";
import { PAIR } from "../taste";
import { board, together } from "./look";
import type { Direction } from "./store";

const jpeg = (b: Buffer) => ({ mime: "image/jpeg" as const, data: b.toString("base64") });
/** Somebody who is not there today stops nobody else's work; an empty purse does. */
const orNot = <T>(ws: string, who: string, p: Promise<T>) => p.catch((e) => { if (isBudgetStop(e)) throw e; console.warn(`[logo] ${who}:`, ws, (e as Error).message); return null; });

// ---- The copywriter, before anything is drawn ------------------------------------------------------------------------

export const Words = z.object({
  spelled: z.string().describe("The name exactly as it has to stand in the logo, letter by letter, with the marks it needs (״ in an abbreviation, an accent). The owner's own spelling; a mark that is missing may be added, a letter never"),
  sounds: z.string().describe("How it is said aloud, and where a stranger stumbles or reads something else"),
  means: z.string().describe("What every word or first letter in it stands for: as it is told here, or in plain language. What is only your guess is called a guess"),
  finds: z.array(z.string()).min(3).max(8).describe("What a wordsmith finds in it: a second meaning, letters that come twice, a word inside the word, a rhythm, a saying it belongs to, a letter that looks like the thing"),
  second: z.string().describe("The small line under the name, exactly as it is to stand there; empty when the name is enough"),
  because: z.string().describe("Where that line comes from: the owner's own words, or a fact of the brief. Or why there is none"),
  never: z.array(z.string()).max(6).describe("Wrong spellings and readings to watch for in the drawing"),
});
export type Words = z.infer<typeof Words>;
const WRITER = (locale: L) => `You are the copywriter of a small studio, and your ear for ${locale === "he" ? "Hebrew" : "Italian"} is the best in the house. Before a logo is drawn you read the name of the business as nobody has read it: aloud, letter by letter, backwards if need be. The designer works from what you find, so you say real things about these letters and these words, none that would do for any name.
A name that is made of first letters you know by looking at it: a ״ before the last letter, points, letters that make no word. Nobody has to tell you, and what they stand for is the first thing you find out, because it is the whole story of the name: look through everything the owner said here, their services, their story, their wishes. Where it is told, those words, in their order, are the small line under the name, unless the owner wants none: a stranger who reads only the letters is left outside. Where it is told nowhere you say what you believe and how sure you are, but only what is told is written under the name.
You invent nothing about the business. The small line under the name is there when the owner asks for one, when the name is made of first letters and it is told what they stand for, or when nobody could guess the trade from the name; then it is two to five words, from the owner's own words or the plain name of the trade, never a slogan of yours. What the owner asked to have written is written exactly so.
Notes in English, words of the logo in ${locale === "he" ? "Hebrew" : "their own language"}.`;
export const askWriter = (ws: string, locale: L, brief: string) =>
  orNot(ws, "words", thinking((model) => generateStructured({ workspaceId: ws, feature: "logo:words", model, schema: Words, system: WRITER(locale), prompt: brief, effort: "medium", task: "long", maxTokens: 6000 })));
export const saysWords = (w: Words) => `FROM THE COPYWRITER
The name, exactly: ${w.spelled}
Said aloud: ${w.sounds}
What it means: ${w.means}
What is in it:
${w.finds.map((x) => `- ${x}`).join("\n")}
The small line: ${w.second.trim() ? `"${w.second.trim()}", exactly so (${w.because})` : `none (${w.because})`}${w.never.length ? `\nWatch for: ${w.never.join("; ")}` : ""}`;

// ---- The art director, before anything is drawn ----------------------------------------------------------------------

export const Direct = z.object({
  tired: z.array(z.string()).min(3).max(8).describe("What every machine and every second studio would draw for this business. Nobody here draws that"),
  ways: z.array(z.object({
    title: z.string(), kind: z.enum(["name", "sign"]).describe("name: the drawn name is the logo. sign: a mark beside the name"),
    idea: z.string().describe("One sentence: what one sees, and what it is at the same time"), where: z.string().describe("Where exactly in the letters or in the thing it happens"),
    temper: z.string().describe("How all letters are made: their weight, corners, ends, width, the white between them"), colour: z.string().describe("The one real thing the pair of colours comes from, and the pair in words"),
    risk: z.string().describe("Where it will go wrong in the drawing: a letter that is lost, a thing that is taken for another, a joint that will look clumsy"), real: z.string().describe("A real thing whose shape has to be looked up before it is drawn, or empty"),
  })).length(3),
  first: z.number().describe("Which of the three you believe in most"),
});
export type Direct = z.infer<typeof Direct>;
const DIRECTOR = (taken: { marks: string[]; grounds: string[] }) => `You are the art director of a small studio whose logos hang in museums of design. You do not draw this one; you say which three ways are worth going, and later you look at what came of them. The designer who draws is very good and will argue with you.
How you find them: you write down what everybody would do, and go on from there. The way comes from what is true only here: the letters of this name and what the copywriter found in them, one tool or movement of this trade, one thing this owner does. It is one idea in one place, and a second reading is found a moment after the first, without a caption. At least two of the three are the drawn name itself, without anything beside it: this is what the owner of this studio loves most. The three differ in kind: another picture, another outline, another temper, another world of colour.
It must be possible to draw it out of a few flat solid shapes and to know it again at the size of a fingernail. No relief, ripple, shading or gradient, ever. The name is read at once by someone who has never heard it. What the owner asks for comes before your taste.
Colour: ${PAIR}${taken.grounds.length ? ` Taken by others here: ${taken.grounds.join(", ")}.` : ""}${taken.marks.length ? `\nMarks that belong to others here, not these again:\n${taken.marks.map((x) => `- ${x}`).join("\n")}` : ""}`;
export const askDirector = (ws: string, brief: string, words: Words | null, taken: { marks: string[]; grounds: string[] }) =>
  orNot(ws, "direction", thinking((model) => generateStructured({ workspaceId: ws, feature: "logo:direct", model, schema: Direct, system: DIRECTOR(taken), prompt: `${brief}${words ? `\n\n${saysWords(words)}` : ""}\n\nWhich three ways?`, effort: "high", task: "long", maxTokens: 10_000 })));
export const saysDirect = (d: Direct) => `FROM THE ART DIRECTOR
Tired, not to be drawn: ${d.tired.join("; ")}
${d.ways.map((w, i) => `${i + 1}. ${w.title} (${w.kind === "name" ? "the name is the logo" : "a sign beside the name"})${d.first === i + 1 ? ", the one they believe in most" : ""}
   Idea: ${w.idea}
   Where: ${w.where}
   Letters: ${w.temper}
   Colour: ${w.colour}
   Where it will go wrong: ${w.risk}${w.real.trim() ? `\n   Look up first: ${w.real}` : ""}`).join("\n")}
These are where you begin, not an order. You are the one with the pencil: where you find a stronger idea, or one of these does not come right in the drawing, take yours in its place and say so in the plan.`;

// ---- The copywriter, at the end --------------------------------------------------------------------------------------

const Told = z.object({ directions: z.array(z.object({ n: z.number(), title: z.string().describe("Two or three words"), why: z.string().describe("One sentence, at most 220 characters") })) });
/** What the owner reads beside each drawing, by somebody who writes. What does not come, or comes in another language, stays as the designer said it. */
export async function askTeller(ws: string, locale: L, name: string, made: Direction[]): Promise<Direction[]> {
  const show = [await together(made.map((m) => m.drawn)), ...(await Promise.all(made.map((m) => board(m.drawn))))].map(jpeg);
  const r = await orNot(ws, "telling", thinking((model) => generateStructured({
    workspaceId: ws, feature: "logo:words", model, schema: Told, effort: "low", task: "long", maxTokens: 4000, images: show,
    system: `You are the copywriter of a small studio. The owner of a business is about to see ${made.length > 1 ? `${made.length} directions for their logo` : "their logo"}, and beside each stands a title and one sentence of yours, in ${locale === "he" ? "Hebrew, addressed in the plural (אתם)" : "Italian, with tu"}. Say what one sees in it and why it is theirs, so that they find it with their own eyes. Plainly, as to a neighbour: no "conveys", "symbolises", "modern", "professional", "unique", no exclamation mark, nothing about the business that is not told here, and never that it is protected or that nobody has one like it.`,
    prompt: `The name: ${name}\nWhat the designer says of them (the first picture shows them side by side from the left, then each one out in the world):\n${made.map((m) => `n ${m.at}: ${m.title}. ${m.why}`).join("\n")}\nWrite each anew, with its n. What is not to be seen in the picture is not said.`,
  })));
  const by = new Map(r?.directions.map((x) => [x.n, x]));
  return made.map((m) => { const x = by.get(m.at), title = x?.title.trim() ?? "", why = x?.why.trim() ?? ""; return title && title.length <= 40 && why.length >= 20 && why.length <= 260 && inTheirLanguage(`${title} ${why}`, locale) ? { ...m, title, why } : m; });
}

// ---- What the owner already has --------------------------------------------------------------------------------------

/** The logo they use now and their photos of the place, the work and what they sell (no pictures of people), on one sheet. */
export async function ownersThings(ws: string): Promise<{ sheet: Buffer; list: string[] } | null> {
  const sharp = (await import("sharp")).default, got: { label: string; png: Buffer }[] = [], list: string[] = [];
  const add = async (what: string, b: Buffer | string) => {
    const png = await sharp(b).rotate().resize(420, 420, { fit: "inside" }).flatten({ background: "#ffffff" }).png().toBuffer().catch(() => null);
    if (png) { list.push(what); got.push({ label: `${got.length + 1}`, png }); }
  };
  const k = getBrandKit(ws), now = k.logoMediaId || k.drawn ? logoPicture(ws, k) : null;
  if (now) await add("the logo they have now", Buffer.from(now.slice(now.indexOf(",") + 1), "base64"));
  for (const p of photosOf(ws).filter((x) => x.kind !== "me").slice(0, 7)) { const m = getMedia(ws, p.id); if (m) await add(`${p.kind === "place" ? "their place" : p.kind === "work" ? "their work" : "what they sell"}${p.about ? `: ${p.about}` : ""}`, mediaPath(m)); }
  return got.length ? { sheet: await sheetOf(got, 4, 420), list } : null;
}
