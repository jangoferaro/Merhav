/**
 * A link arrives on WhatsApp, and the phone's first screen gets one moment. Whoever made the page reads its letters
 * because they know what stands there: a page built in rehearsal had the name in letters of concrete and planks, its
 * maker was proud of it, and nobody else could read it. So each time a page is handed in a stranger looks at that one
 * screen, small, for about a cent, and says what they read.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { generateStructured } from "../../llm";
import { thinking } from "./brain";
import { film, type Fault, type Work } from "./browser";
import { GLANCE } from "./method";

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

/** What the stranger said last about each page: a screen that did not change is not paid for again. */
const before = new Map<string, { of: string; said: Fault[] }>();
export async function glance(ws: string, page: string, work: Work): Promise<Fault[]> {
  const of = createHash("sha1").update(JSON.stringify([work.files, work.facts.name, work.pictures.map((p) => p.name)])).digest("hex");
  const last = before.get(page);
  if (last?.of === of) return last.said;
  try {
    const [first] = (await film(work, { screen: "phone", at: [0], close: true })).sheets;
    const small = await (await import("sharp")).default(first).resize({ width: 260 }).jpeg({ quality: 82 }).toBuffer();
    const m = await thinking((model) =>
      generateStructured({ workspaceId: ws, feature: "site:glance", model, schema: Moment, system: GLANCE, prompt: "Here it is.", images: [{ mime: "image/jpeg", data: small.toString("base64") }], effort: "low", maxTokens: 1500 })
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
