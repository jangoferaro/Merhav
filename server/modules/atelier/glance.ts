/**
 * A link arrives on WhatsApp, and the phone's first screen gets one moment. Whoever made the page reads its letters
 * because they know what stands there: a page built in rehearsal had the name in letters of concrete and planks, its
 * maker was proud of it, and nobody else could read it. So each time a page is handed in a stranger looks at that one
 * screen, small, for about a cent, and says what they read.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { NO_WISH, type Wish } from "../../../shared/siteLook";
import { generateStructured } from "../../llm";
import { thinking } from "./brain";
import { film, type Fault, type Work } from "./browser";
import { GLANCE, STRANGER } from "./method";

const Moment = z.object({
  name: z.string().describe("whose page it is: the name exactly as you read it, or empty"),
  does: z.string().describe("what they do, in a few words, or empty"),
  where: z.string().describe("where they are or work, or empty"),
  write: z.string().describe("what you would press to write to them, or empty"),
  hard: z.array(z.string()).describe("words that were hard to make out"),
});
export type Moment = z.infer<typeof Moment>;

const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f\u0591-\u05c7]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** More than half of the name's words were read, wherever the stranger put them ("Marta", and "idraulica" as the trade). */
export function nameRead(name: string, m: Moment) {
  const words = plain(name).split(" ").filter((w) => w.length > 1), read = plain(`${m.name} ${m.does} ${m.where}`).replace(/ /g, "");
  return !words.length || words.filter((w) => read.includes(w)).length > words.length / 2;
}

const WHO = "someone who was shown the phone's first screen for a moment, small,";
export function saysMoment(m: Moment, f: { name: string; area: string; address: string }): Fault[] {
  const out: Fault[] = [];
  if (!nameRead(f.name, m)) out.push({ level: "fix", what: `${WHO} ${m.name.trim() ? `read the name as "${m.name.trim()}"` : "could not say whose page it is"}. It is "${f.name}": it has to be read at once by people who do not know what it says` });
  if (!m.does.trim()) out.push({ level: "fix", what: `${WHO} could not say what this business does` });
  if (!m.where.trim() && (f.area || f.address)) out.push({ level: "note", what: `${WHO} could not say where this is` });
  if (!m.write.trim()) out.push({ level: "note", what: `${WHO} did not see how to write to them` });
  if (m.hard.length) out.push({ level: "note", what: `${WHO} found these hard to read: ${m.hard.slice(0, 6).map((x) => `"${x}"`).join(", ")}` });
  return out;
}

const photograph = async (work: Work) => {
  const [first] = (await film(work, { screen: "phone", at: [0], close: true })).sheets;
  const small = await (await import("sharp")).default(first).resize({ width: 260 }).jpeg({ quality: 82 }).toBuffer();
  return { first, small };
};
const shown = (b: Buffer) => ({ mime: "image/jpeg" as const, data: b.toString("base64") });

const Talk = Moment.extend({
  idea: z.string().describe("what this screen is made of, in one sentence, as you see it; empty when you see no idea, or it could stand on another business's page"),
  on: z.number().describe("1 to 10: how much you want to see what comes next (5 is a decent site of this kind, 8 is one you send to people)"),
  stops: z.array(z.string()).describe("what looks like an accident, is hard to believe, or feels made by a machine: at most three, the worst first"),
  braver: z.string().describe("the one change that would lift this screen most, as the kind of site it is meant to be, concrete enough to do"),
});
/** How often one page may be shown while it is being made. */
export const ASKS = 4;
/** The designer asks: what does someone who knows nothing see on the first screen as it is now? */
export async function askStranger(ws: string, work: Work, wish: Wish = NO_WISH): Promise<string> {
  const { first, small } = await photograph(work);
  const t = await thinking((model) =>
    generateStructured({ workspaceId: ws, feature: "site:glance", model, schema: Talk, system: STRANGER(wish), prompt: "Small, in passing, and then as large as it is.", images: [shown(small), shown(first)], effort: "medium", maxTokens: 8000, minTokens: 3000 })
  );
  const or = (s: string) => (s.trim() ? `"${s.trim()}"` : "they could not say");
  return `In passing they read:
- whose page it is: ${or(t.name)}${nameRead(work.facts.name, t) ? "" : ` (it is "${work.facts.name}")`}
- what they do: ${or(t.does)}
- where: ${or(t.where)}
- how to write: ${or(t.write)}${t.hard.length ? `\n- hard to read: ${t.hard.slice(0, 6).map((x) => `"${x}"`).join(", ")}` : ""}
The idea, as they see it: ${t.idea.trim() || "none"}
How much they want to see what comes next: ${t.on} of 10${t.stops.length ? `\nWhat stops them:\n${t.stops.slice(0, 3).map((x) => `- ${x}`).join("\n")}` : ""}
What would lift it most: ${t.braver}`;
}

/** What the stranger said last about each page: a screen that did not change is not paid for again. */
const before = new Map<string, { of: string; said: Fault[] }>();
export async function glance(ws: string, page: string, work: Work): Promise<Fault[]> {
  const of = createHash("sha1").update(JSON.stringify([work.files, work.facts.name, work.pictures.map((p) => p.name)])).digest("hex");
  const last = before.get(page);
  if (last?.of === of) return last.said;
  try {
    const { small } = await photograph(work);
    const m = await thinking((model) =>
      generateStructured({ workspaceId: ws, feature: "site:glance", model, schema: Moment, system: GLANCE, prompt: "Here it is.", images: [shown(small)], effort: "low", maxTokens: 4000, minTokens: 1000 })
    );
    const said = saysMoment(m, work.facts);
    before.set(page, { of, said });
    if (before.size > 200) before.delete(before.keys().next().value!);
    return said;
  } catch (e) {
    // Nobody looked: the page is judged by all the rest.
    console.warn("[atelier] glance:", ws, (e as Error).message);
    return [];
  }
}
