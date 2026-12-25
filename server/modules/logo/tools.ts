/** The logo designer's hands and eyes. Like the site's and the film's, the desk is given by whoever runs the work. */
import { z } from "zod";
import { FONTS, marketFonts, type FontId } from "../../../shared/brandkit";
import { LogoColoursSchema, type Drawn, type LogoColours, type Shape } from "../../../shared/logo";
import type { ToolImpl } from "../../llm";
import type { Fault } from "../atelier/browser";
import { letterSheet } from "../atelier/letters";
import { inTheirLanguage, saysFaults } from "../atelier/tools";
import type { L } from "../atelier/page";
import { checkDrawn, checkTogether } from "./check";
import { bare, board, drawing, sizes, together } from "./look";
import { compile, Unreadable, type Compiled } from "./shapes";

/** One direction as the designer wrote it; it is compiled again whenever it is needed. */
export type Draft = { mark?: string; small?: string; name?: string; colours?: LogoColours; title?: string; why?: string };
export type LogoDesk = {
  name: string; locale: L;
  plan: () => string; setPlan: (s: string) => void;
  drafts: () => Draft[]; setDraft: (n: number, d: Draft) => void;
  /** Grounds of other businesses. */
  others: string[];
  /** How many directions are handed in. */
  want: [number, number];
  show: (image: Buffer, name: string) => string;
  /** Someone who is told nothing says what they see; null when they have been asked often enough. Not there: nobody to ask. */
  stranger?: (image: Buffer) => Promise<string | null>;
  handIn: (pick: number) => void;
};
const tool = <S extends z.ZodType>(name: string, description: string, schema: S, run: (i: z.infer<S>) => Promise<string>): ToolImpl =>
  ({ name, description, schema, inputSchema: z.toJSONSchema(schema) as ToolImpl["inputSchema"], run }) as unknown as ToolImpl;

const BLACK: LogoColours = { ground: "#111111", main: "#ffffff", accent: "#ffffff", paper: "#ffffff", onPaper: "#111111", accentOnPaper: "#111111", ink: "#111111" };
export type Built = { drawn: Drawn; mark: Compiled; small: Compiled | null; name: Compiled | null };
export async function build(d: Draft, id: string): Promise<Built | null> {
  if (!d.mark) return null;
  const mark = await compile(d.mark), small = d.small ? await compile(d.small) : null, name = d.name ? await compile(d.name, mark.shape) : null;
  return { mark, small, name, drawn: { id, mark: mark.shape, ...(small ? { small: small.shape } : {}), name: name?.shape ?? mark.shape, colours: d.colours ?? BLACK } };
}
export const faultsOf = (b: Built, d: Draft, name: string) =>
  checkDrawn(b.drawn, { name, letters: b.name?.letters ?? null, inks: new Set([...b.mark.inks, ...(b.name?.inks ?? [])]), small: !!d.small, coloured: !!d.colours });

const N = z.number().int().min(1).max(3).describe("Which direction: 1, 2 or 3"), SVG = z.string().min(20).max(24_000), PART = z.enum(["mark", "small", "name"]);
export function logoTools(d: LogoDesk): ToolImpl[] {
  const faces = marketFonts(d.locale), at = (n: number): Draft => d.drafts()[n - 1] ?? {};
  /** Tries what was written; what cannot be read is said, and nothing is kept. */
  const keep = async (n: number, next: Draft, part: z.infer<typeof PART>) => {
    let b: Built | null;
    try { b = await build(next, `d${n}`); }
    catch (e) { if (e instanceof Unreadable || /<letters>|has no letters/.test((e as Error).message)) return `Not kept. ${(e as Error).message}`; throw e; }
    if (!b) return "Not kept: draw the mark first (draw_mark).";
    d.setDraft(n, next);
    const f = (await faultsOf(b, next, d.name)).filter((x) => part === "name" || !/^the name/.test(x.what));
    const c = b[part]!, places = part === "name" ? c.letters.map((l) => `"${l.text}": ${[...l.text].filter((x) => x !== " ").map((ch, i) => `${ch} ${l.box[i]?.map((v) => Math.round(v)).join(",") ?? ""}`).join(" | ")}`).join("\n") : "";
    return `${d.show(await drawing(c.shape, c.view), `${n}-${part}`)}\n${part === "mark" ? `${d.show(await sizes(b.drawn), `${n}-sizes`)}\n` : ""}It reaches from ${c.shape.box.slice(0, 2).map(Math.round).join(",")} to ${Math.round(c.shape.box[0] + c.shape.box[2])},${Math.round(c.shape.box[1] + c.shape.box[3])}.${places ? `\nWhere each letter stands (left, top, right, bottom):\n${places}` : ""}${f.length ? `\n\n${saysFaults(f)}` : ""}`;
  };
  const all = async () => (await Promise.all(d.drafts().map((x, i) => (x ? build(x, `d${i + 1}`) : null)))).map((b, i) => (b ? { b, i } : null)).filter((x) => !!x);
  return [
    tool("plan", "Write down what you found and what you chose, before you draw. Again whenever you change your mind.",
      z.object({
        material: z.string().min(40).max(1500).describe("What there is to work with: the name, its words and letters, the things and movements of this trade, what is true only of this business"),
        ideas: z.array(z.string().min(15).max(240)).min(10).max(16).describe("One sentence each: what one sees, and what it is at the same time"),
        chosen: z.array(z.object({ idea: z.number().int().min(1).describe("Its number in the list"), because: z.string().max(240).describe("Why it would not do for the business next door"), silhouette: z.string().max(160).describe("Its outline in a few words, as a blot") })).min(1).max(3),
      }),
      async (p) => { d.setPlan(JSON.stringify(p, null, 1)); return `Written down. Read the three once more: does each show something else, in another outline? Which of them would a machine have proposed for any business of this trade? Change that one now.`; }),
    tool("see_letters", "Shows the name (or a part of it) in the typefaces there are. Without faces: all of them, each once.",
      z.object({ text: z.string().min(1).max(40), faces: z.array(z.string()).max(8).optional().describe("Only these (up to 8), larger, in their lightest and heaviest weight") }),
      async ({ text, faces: only }) => {
        const by = new Map<string, FontId>(faces.flatMap((id) => [[FONTS[id].name.toLowerCase(), id], [id, id]] as [string, FontId][])), wanted = only?.map((n) => by.get(n.trim().toLowerCase())).filter((x): x is FontId => !!x);
        if (only?.length && !wanted?.length) return `None of these is here. There are: ${faces.map((id) => FONTS[id].name).join(", ")}`;
        return (await letterSheet(text, wanted?.length ? wanted : [...faces], d.locale, !!wanted?.length)).map((s, i) => d.show(s, `letters-${i + 1}`)).join("\n");
      }),
    tool("draw_mark", "Draws the mark of a direction from the beginning, and shows it large on a grid and at every size.",
      z.object({ n: N, svg: SVG, small: z.boolean().optional().describe("This is the simpler one for a browser's tab and other places under 40 pixels; only when the mark itself is too fine there") }),
      async ({ n, svg, small }) => keep(n, { ...at(n), [small ? "small" : "mark"]: svg }, small ? "small" : "mark")),
    tool("draw_name", "Draws the name of the business with the mark: the logo as it stands over a door.", z.object({ n: N, svg: SVG }), async ({ n, svg }) => keep(n, { ...at(n), name: svg }, "name")),
    tool("edit_drawing", "Changes a drawing without writing it again: each `find` stands in it exactly once and is replaced.",
      z.object({ n: N, part: PART, edits: z.array(z.object({ find: z.string().min(1), replace: z.string() })).min(1).max(20) }),
      async ({ n, part, edits }) => {
        let s = at(n)[part];
        if (!s) return "There is no such drawing yet.";
        for (const e of edits) { const c = s.split(e.find).length - 1; if (c !== 1) return `Nothing was changed: "${e.find.slice(0, 80)}" stands there ${c ? `${c} times` : "nowhere"}. The drawing:\n${at(n)[part]}`; s = s.replace(e.find, () => e.replace); }
        return keep(n, { ...at(n), [part]: s }, part);
      }),
    tool("set_colours", "Gives a direction its colours, and shows it in them.", z.object({ n: N, colours: LogoColoursSchema, from: z.string().max(200).describe("The one real thing they come from") }),
      async ({ n, colours }) => {
        const next = { ...at(n), colours }, b = await build(next, `d${n}`);
        if (!b) return "Draw the mark first.";
        d.setDraft(n, next);
        const f = await faultsOf(b, next, d.name);
        return `${d.show(await board(b.drawn), `${n}-board`)}${f.length ? `\n\n${saysFaults(f)}` : ""}`;
      }),
    tool("look", "Looks again: one direction at every size or out in the world, or all of them side by side.", z.object({ n: N.optional(), as: z.enum(["sizes", "world", "together"]) }),
      async ({ n, as }) => {
        if (as === "together" || !n) {
          const x = await all();
          return x.length ? `${d.show(await together(x.map((y) => y.b.drawn)), "together")}\n${saysFaults(await checkTogether(x.map((y) => y.b.drawn), d.others))}` : "Nothing is drawn yet.";
        }
        const b = await build(at(n), `d${n}`);
        return b ? d.show(await (as === "sizes" ? sizes : board)(b.drawn), `${n}-${as}`) : "Nothing is drawn there yet.";
      }),
    ...(d.stranger ? [tool("ask_a_stranger", "Someone who knows neither the business nor its name sees the bare mark, in black, and says what it is.", z.object({ n: N }),
      async ({ n }) => {
        const b = await build(at(n), `d${n}`);
        return b ? (await d.stranger!(await bare(b.drawn))) ?? "They have been asked often enough: trust your own eyes now." : "Nothing is drawn there yet.";
      })] : []),
    tool("hand_in", "Hands the directions in, with what the owner reads. It is looked over first; what is broken comes back.",
      z.object({ directions: z.array(z.object({ n: N, title: z.string().min(2).max(40), why: z.string().min(20).max(260) })).min(d.want[0]).max(d.want[1]), recommend: N }),
      async ({ directions, recommend }) => {
        const f: Fault[] = [], built: Drawn[] = [];
        for (const x of directions) {
          const draft = { ...at(x.n), title: x.title, why: x.why }, b = await build(draft, `d${x.n}`), say = (w: string) => void f.push({ level: "stop", what: `direction ${x.n}: ${w}` });
          if (!b) { say("nothing is drawn"); continue; }
          if (!draft.name) say("the name is not drawn");
          if (!draft.colours) say("it has no colours");
          if (!inTheirLanguage(`${x.title} ${x.why}`, d.locale)) say(`the owner reads title and why: write them in ${d.locale === "he" ? "Hebrew" : "Italian"}`);
          f.push(...(await faultsOf(b, draft, d.name)).map((y) => ({ ...y, what: `direction ${x.n}: ${y.what}` })));
          d.setDraft(x.n, draft);
          built.push(b.drawn);
        }
        if (new Set(directions.map((x) => x.n)).size < directions.length) f.push({ level: "stop", what: "the same direction twice" });
        if (!directions.some((x) => x.n === recommend)) f.push({ level: "stop", what: "the one you recommend is not among them" });
        f.push(...(await checkTogether(built, d.others)));
        const bad = f.filter((x) => x.level !== "note").length;
        if (!bad) d.handIn(recommend);
        return `${bad ? `Not yet: ${bad} thing${bad > 1 ? "s" : ""} to settle.` : "Handed in."}${f.length ? `\n\n${saysFaults(f)}` : ""}`;
      }),
  ];
}
export type { Shape };
