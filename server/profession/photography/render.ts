/**
 * Photography profession: what the model reads. The frame is English (the product's prompts stay English in code);
 * the cards and the library's usage notes are the business's market wording only. The frame never names a market,
 * a language or a reading direction (those are market markers: core.ts MARKERS), so nothing of one market reaches
 * the other.
 */
import { LOCALES, SOURCE_ID, type ShotField } from "./core";
import { MAX_CHARS, type Result, type Task, type Purpose } from "./retrieve";

const LABEL: Record<ShotField, string> = { name: "", use_when: "When it serves", from_existing: "From existing material", phone_tip: "Owner phone tip", check: "Check" };

/** The toolbox is optional, the business's reality is not. */
export const FREEDOM = "Optional toolbox: use one technique, combine several, adapt them, invent your own or use none. Nothing here is mandatory.";
export const TRUTH =
  "The examples inside the cards only illustrate a technique: never take a product, fact, size, colour or detail from them. Show only this business's real product, facts, colours, dimensions, marks and features; never fabricate a variant, a size, an inside, a before-and-after or a result; never mirror a product or its mark; mark any simulation or composite as one.";
export const VIDEO = "Video: real footage only. Plan and shot-list what the owner films, and edit only real material. Never AI-generated video, never generated frames or image sequences turned into a video.";
export const AI_GATE =
  "AI pictures: only where the product's existing image permission and budget already allow it (where a spend request and the owner's approval are needed, they still are). This knowledge grants no permission and no budget. Use the techniques as the brief's angle, light, distance and composition; the real product stays as it is.";

const TASK_HEAD: Record<Task, string> = {
  choose: "Techniques that fit this goal and material (choose by the commercial goal; plan composition, light, angle and frame from them):",
  shot_list: "Shot list material (one line per shot: technique, what it proves to the customer, existing photo or new, how to take it):",
  owner_guide: "One focused request to the owner (plain words, one photo at most; never several asks at once):",
  reuse_check: "Is the existing material enough?",
  critique: "Judge the result against the original intent with the check of each technique chosen:",
  ai_brief: "Techniques for the picture brief:",
};

export function renderResult(market: "he" | "it", task: Task, r: Result, o: { purpose?: Purpose } = {}): string {
  // Over the budget, the last card goes (never the notes, the gates or the truth line).
  for (let n = r.cards.length; n >= 0; n--) {
    const out = compose(market, task, { ...r, cards: r.cards.slice(0, n) }, o);
    if (out.length <= MAX_CHARS || n === 0) return out;
  }
  return "";
}

function compose(market: "he" | "it", task: Task, r: Result, o: { purpose?: Purpose }): string {
  const lines: string[] = [`Photography knowledge (${SOURCE_ID}). ${FREEDOM}`, TASK_HEAD[task]];
  for (const n of r.notes) lines.push(`- ${n}`);
  for (const c of r.cards) {
    const parts = (Object.keys(c.fields) as ShotField[]).filter((k) => k !== "name").map((k) => `${LABEL[k]}: ${c.fields[k]}`);
    lines.push(`- ${c.fields.name ?? c.id} [${c.id}]${parts.length ? ` | ${parts.join(" | ")}` : ""}`);
  }
  if (!r.cards.length && !r.notes.length) lines.push("- Nothing in the toolbox fits this: work from the goal and the real material with your own judgement.");
  if (task === "ai_brief") lines.push(AI_GATE);
  if (o.purpose === "video") lines.push(VIDEO);
  // The library's own note on examples and the target screen, in the market's words.
  if (r.cards.length) lines.push(LOCALES[market].usage[3]);
  lines.push(TRUTH);
  return lines.join("\n");
}
