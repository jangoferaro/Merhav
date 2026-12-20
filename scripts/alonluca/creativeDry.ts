/**
 * Alon/Luca acceptance, route A (owner -> the creative agent), DRY only: a scripted model for run-one.mts
 * `--dry --agent=creative --script=scripts/alonluca/creativeDry.ts`. No key, no network, $0. It proves the wiring and
 * the provenance extractor, never an idea: every creative field is a labelled placeholder.
 *
 * Its decisions read the request itself (stateless), so a colleague's nested turn (ask_teammate) gets a plain answer:
 *   turn 1 (a new piece): [consult first, when ALONLUCA_DRY_CONSULT=1: search_knowledge, then ask_teammate]
 *                         -> plan_production -> produce_piece (the same brief) -> answer;
 *   turn 2 (a follow-up): revise_piece on the newest piece (the owner's words as notes) -> produce_piece of the turn-1
 *                         brief as a story -> answer.
 * ALONLUCA_DRY_FORMAT: the piece's format (default post); `ad` walks the video engine (crackBrief), to test its trace.
 * ALONLUCA_SEED_IDEA=<json file>: the idea fields of a control's approved post ({concept, insight, promise, message}),
 * used only by the seed maker (seeds.mts), never in a test run. Round 3: with {headline, infoLine} in it, the seed's copy
 * call is answered with the approved post's own headline and info line (the price), so the restored post carries them.
 * Round 3, turn 2: when revise_piece offers `price` (CREATIVE_FREEDOM), the owner's new price goes there (the first
 * price in their words), and when it offers `format`, the story is that same piece in the story format; otherwise as before.
 * Structured calls (the copy, the video brief, the critic) are the smallest valid objects (installFake).
 */
import fs from "node:fs";
import type Anthropic from "@anthropic-ai/sdk";
import { installFake } from "../studio-lab/phase7d4ad/fake";

type Block = { type: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown; text?: string };
type Msg = { role: string; content: string | Block[] };
const textOf = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (x && typeof x === "object" ? ("text" in x ? String((x as { text: string }).text) : "content" in x ? textOf((x as { content: unknown }).content) : "") : "")).join("\n") : "";
const isOwner = (m: Msg) => m.role === "user" && (typeof m.content === "string" || (m.content.some((b) => b.type === "text") && !m.content.some((b) => b.type === "tool_result")));

export function installScript(client: Anthropic, turn: number, log: { step: string; usage: Record<string, number> }[] = []) {
  installFake(client);
  // The smallest valid object has one item where an engine's own check wants more (a chat film's messages): such
  // lists are repeated to four placeholder items. Placeholder content only.
  const fakeCreate = (client.messages as unknown as { create: (p: unknown) => Promise<{ content: { type: string; text: string }[] }> }).create;
  const LISTS = ["messages", "lines", "words", "beats", "scenes"];
  const grow = (v: unknown): unknown => (Array.isArray(v) ? v.map(grow) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, LISTS.includes(k) && Array.isArray(x) && x.length === 1 ? Array.from({ length: 4 }, () => grow(x[0])) : grow(x)])) : v);
  const seedCopy = process.env.ALONLUCA_SEED_IDEA ? (JSON.parse(fs.readFileSync(process.env.ALONLUCA_SEED_IDEA, "utf8")) as { headline?: string; infoLine?: string }) : null;
  const create = async (p: unknown) => {
    const r = await fakeCreate(p);
    r.content = r.content.map((b) => (b.type === "text" && b.text.startsWith("{") ? { ...b, text: JSON.stringify(grow(JSON.parse(b.text))) } : b));
    const props = (p as { output_config?: { format?: { schema?: { properties?: Record<string, unknown> } } } }).output_config?.format?.schema?.properties ?? {};
    if (seedCopy?.headline && "headline" in props && "imagePrompt" in props)
      r.content = r.content.map((b) => (b.type === "text" && b.text.startsWith("{") ? { ...b, text: JSON.stringify({ ...JSON.parse(b.text), setup: "", headline: seedCopy.headline, sub: seedCopy.infoLine ?? "", caption: seedCopy.infoLine ?? "" }) } : b));
    return r;
  };
  for (const t of [client.messages, client.beta.messages] as unknown as Record<string, unknown>[]) t.create = create;
  const seed = process.env.ALONLUCA_SEED_IDEA ? (JSON.parse(fs.readFileSync(process.env.ALONLUCA_SEED_IDEA, "utf8")) as Record<string, string>) : null;
  const format = process.env.ALONLUCA_DRY_FORMAT || "post";
  const consult = process.env.ALONLUCA_DRY_CONSULT === "1";
  const usage = { input_tokens: 1200, output_tokens: 400, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  let n = 0;
  const stream = (params: { model: string; tools?: { name: string }[]; messages: Msg[] }) => {
    const tools = (params.tools ?? []).map((t) => t.name);
    const reply = (content: Block[], step: string) => {
      log.push({ step, usage });
      const msg = { id: "dry", type: "message", role: "assistant", model: params.model, content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", usage };
      return { on: () => undefined, finalMessage: async () => msg, abort: () => undefined, currentMessage: msg };
    };
    const call = (name: string, input: Record<string, unknown>) => reply([{ type: "tool_use", id: `toolu_al_${turn}_${n++}`, name, input }], `${turn}: ${name}`);
    // Not the creative's own turn (a colleague asked through ask_teammate): a plain placeholder answer.
    if (!tools.includes("plan_production")) return reply([{ type: "text", text: "(dry run: a colleague's placeholder answer, no judgement)" }], `${turn}: colleague answer`);
    const all = params.messages.map((m) => textOf(m.content)).join("\n");
    const ownerAt = params.messages.map((m, i) => (isOwner(m) ? i : -1)).filter((i) => i >= 0).at(-1) ?? 0;
    const owner = textOf(params.messages[ownerAt]?.content).trim();
    const done = params.messages.slice(ownerAt + 1).flatMap((m) => (m.role === "assistant" && Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "tool_use").map((b) => b.name);
    const photo = all.match(/media:([0-9a-f-]{36})/)?.[1];
    const fields = seed
      ? { concept: seed.concept, insight: seed.insight, promise: seed.promise, message: seed.message }
      : { concept: "DRY PLACEHOLDER concept (no idea was made)", insight: "DRY PLACEHOLDER insight", promise: "DRY PLACEHOLDER promise", message: "DRY PLACEHOLDER message" };
    const brief = { request: owner.slice(0, 1900) || "dry run", format, goal: "DRY PLACEHOLDER goal", audience: "DRY PLACEHOLDER audience", ...fields, ...(photo ? { existingAssets: [photo] } : {}) };
    if (turn <= 1) {
      if (consult && !done.includes("search_knowledge") && tools.includes("search_knowledge")) return call("search_knowledge", { query: "prices services" });
      if (consult && !done.includes("ask_teammate") && tools.includes("ask_teammate")) {
        const enumOf = (params.tools as unknown as { name: string; input_schema?: { properties?: { teammate?: { enum?: string[] } } } }[]).find((t) => t.name === "ask_teammate")?.input_schema?.properties?.teammate?.enum ?? [];
        if (enumOf[0]) return call("ask_teammate", { teammate: enumOf[0], request: "dry run: a placeholder question before the idea" });
      }
      if (!done.includes("plan_production")) return call("plan_production", brief);
      if (!done.includes("produce_piece")) return call("produce_piece", brief);
      return reply([{ type: "text", text: "(dry run: done; a placeholder answer, no judgement)" }], `${turn}: answer`);
    }
    // A follow-up: the newest piece is revised with the owner's words, then the same brief is made as a story.
    const piece = [...all.matchAll(/\b(pr_[0-9a-f-]{36})\b/g)].at(-1)?.[1];
    const revise = (params.tools as unknown as { name: string; input_schema?: { properties?: Record<string, unknown> } }[]).find((t) => t.name === "revise_piece")?.input_schema?.properties ?? {};
    const price = /₪\s?\d+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?\s?(?:€|₪)/.exec(owner)?.[0];
    if (piece && !done.includes("revise_piece")) return call("revise_piece", { id: piece, notes: owner.slice(0, 590) || "dry run", ...("price" in revise && price ? { price: { new: price } } : {}) });
    if ("format" in revise && piece && done.filter((x) => x === "revise_piece").length === 1) return call("revise_piece", { id: piece, notes: owner.slice(0, 590) || "dry run", format: "story" });
    if (!("format" in revise) && !done.includes("produce_piece")) {
      const earlier = params.messages.flatMap((m) => (m.role === "assistant" && Array.isArray(m.content) ? m.content : [])).find((b) => b.type === "tool_use" && b.name === "plan_production")?.input;
      return call("produce_piece", { ...(earlier ?? brief), request: owner.slice(0, 1900) || "dry run", format: "story" });
    }
    return reply([{ type: "text", text: "(dry run: done; a placeholder answer, no judgement)" }], `${turn}: answer`);
  };
  for (const t of [client.messages, client.beta.messages] as unknown as Record<string, unknown>[]) t.stream = stream;
}
