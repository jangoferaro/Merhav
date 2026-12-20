/**
 * Alon/Luca acceptance, route D (owner -> the designer -> the concept team -> design), DRY only: the cert runner's
 * scripted professional walk (phase7d5d/scripted.ts), with two harness-only changes. No key, no network, $0.
 *   - A follow-up turn (turn 2, the adaptation control) walks the product's adaptation path instead (adaptStep below):
 *     start_ad_job kind adapt with the owner's words, compose in the delivery format the product fixed, critique,
 *     finish; then the same for the feed post. Placeholder words; no concept tool is ever called by the script.
 *   - ALONLUCA_SEED_CONCEPT=<json file> (the seed maker only, seeds.mts; never a test run): the concept team's answer
 *     is the control's ONE approved concept (CREATIVE_FREEDOM allows one), and the piece's words are its headline and
 *     info line, so the restored post carries the approved idea.
 * A dry run proves the path, never an idea or a design.
 */
import fs from "node:fs";
import type Anthropic from "@anthropic-ai/sdk";
import { installScriptedPro } from "../studio-lab/phase7d5d/scripted";

type Block = { type: string; id?: string; name?: string; input?: Record<string, unknown>; text?: string; content?: unknown };
type Msg = { role: string; content: string | Block[] };
const textOf = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (x && typeof x === "object" ? ("text" in x ? String((x as { text: string }).text) : "content" in x ? textOf((x as { content: unknown }).content) : "") : "")).join("\n") : "";
const isOwner = (m: Msg) => m.role === "user" && (typeof m.content === "string" || (m.content.some((b) => b.type === "text") && !m.content.some((b) => (b as { type: string }).type === "tool_result")));

export function installScript(client: Anthropic, turn: number, log: { step: string; usage: Record<string, number> }[] = []) {
  installScriptedPro(client, 1, log);
  const seed = process.env.ALONLUCA_SEED_CONCEPT ? (JSON.parse(fs.readFileSync(process.env.ALONLUCA_SEED_CONCEPT, "utf8")) as { concept: Record<string, unknown>; headline: string; infoLine: string; lang: string }) : null;
  const t = client.messages as unknown as Record<string, (...a: unknown[]) => unknown>;
  const create0 = t.create;
  const stream0 = t.stream;
  const create = async (p: { output_config?: { format?: { schema?: { properties?: Record<string, unknown> } } } }) => {
    const r = (await create0(p)) as { content: { type: string; text: string }[] };
    if (seed && p.output_config?.format?.schema?.properties && "concepts" in p.output_config.format.schema.properties) r.content = [{ type: "text", text: JSON.stringify({ concepts: [seed.concept] }) }];
    return r;
  };
  // The adaptation turn (turn 2): a short walk of the product's own adaptation path, read from the request each time
  // (start_ad_job kind adapt -> compose in the job's delivery format -> critique -> finish; then the same for the feed
  // post), with placeholder words only. The concept tools are never called: whether the product keeps the approved
  // idea is what the control checks, from the records.
  let k = 0;
  // A small state machine kept for the turn (the product restarts the conversation from a job card at each stage, so
  // the request alone does not say where the walk is): start -> compose -> critique -> finish, for the story, then for
  // the feed post.
  let state: "start" | "compose" | "critique" | "finish" | "answer" = "start";
  let jobs = 0;
  let tries = 0;
  const adaptStep = (params: { model: string; messages: Msg[] }) => {
    const all = params.messages.map((m) => textOf(m.content)).join("\n");
    const last = textOf(params.messages.at(-1)?.content);
    const call = (name: string, input: Record<string, unknown>) => ({ type: "tool_use", id: `toolu_aldd_${turn}_${k++}`, name, input });
    const pieceNow = () => [...all.matchAll(/(?:\(piece |^- piece )(pr_[0-9a-f-]{36})(?:, picture | · picture )([0-9a-f-]{36})/gm)].at(-1);
    let content: Block[];
    if (++tries > 18) state = "answer";
    if (state === "finish" && /delivered as/i.test(last)) state = jobs < 2 ? "start" : "answer";
    if (state === "start") {
      const photo = all.match(/media:([0-9a-f-]{36})/)?.[1];
      const owner = textOf([...params.messages].reverse().find(isOwner)?.content).split("\nJOB CARD")[0].trim().slice(0, 1990) || "dry run";
      content = [call("start_ad_job", { kind: "adapt", request: owner, ...(photo ? { media_id: photo } : {}), ...(jobs ? { platform: "instagram_feed" } : {}), sells: "placeholder", audience: "placeholder", goal: "placeholder", stopper: "placeholder", desire: "placeholder", unique: "unknown" })];
      jobs++;
      state = "compose";
    } else if (state === "compose") {
      const fmt = [...all.matchAll(/Delivery: [^\n·]+· (\w+) (\d+)x(\d+)/g)].at(-1);
      const format = fmt?.[1] ?? "portrait";
      const [w, h] = [Number(fmt?.[2] ?? 1080), Number(fmt?.[3] ?? 1350)];
      const asset = [...all.matchAll(/Asset ([a-f0-9]{24})/g)].at(-1)?.[1];
      const lang = /[\u0590-\u05FF]/.test(all) ? "he" : "it";
      content = [call("compose_layers", { format, subject: `dry adapt ${format} ${jobs}`, request: "dry run adaptation", rationale: "dry run placeholder", doc: { background: "#1c120c", layers: [...(asset ? [{ id: "photo", kind: "image", assetId: asset, x: 0, y: Math.round(h * 0.2), w, h: Math.round(h * 0.8), fit: "cover" }] : []), { id: "w", kind: "text", lang, text: "DRY PLACEHOLDER", family: "Heebo", size: 72, x: 60, y: 60, w: w - 120, h: 200, fill: "#f3d9a4" }] } })];
      state = "critique";
    } else if (state === "critique") {
      const p = pieceNow();
      if (!p) {
        state = "compose";
        return adaptStep(params);
      }
      content = [call("critique_design", { media_id: p[2], subject: "dry adapt", brief: "dry run", rationale: "dry run placeholder" })];
      state = "finish";
    } else if (state === "finish") {
      content = [call("finish_ad_job", { piece_id: pieceNow()?.[1] ?? "", summary: "dry run placeholder summary", left: "dry run: the placeholder critic did not approve" })];
    } else content = [{ type: "text", text: "(dry run: done; a placeholder answer, no judgement)" }];
    const usage = { input_tokens: 2, output_tokens: 400, cache_read_input_tokens: 0, cache_creation_input_tokens: 2000 };
    log.push({ step: `adapt ${turn}: ${content.map((b) => b.name ?? "answer").join("+")}`, usage });
    const msg = { id: "dry", type: "message", role: "assistant", model: params.model, content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", usage };
    return { on: () => undefined, finalMessage: async () => msg, abort: () => undefined, currentMessage: msg };
  };
  // ALONLUCA_DRY_REJECT=1 (a harness self-test of round 2, outside the 16 runs): the walk's first choose_direction is
  // replaced by reject_concepts (ask the team again), then ask_concept_team, then the held choice on the new record.
  const reject = process.env.ALONLUCA_DRY_REJECT === "1" && turn <= 1 && !seed;
  let held: Block | null = null;
  let inject: "reject" | "ask" | "choose" | null = null;
  const one = (model: string, b: Block) => {
    const usage = { input_tokens: 2, output_tokens: 400, cache_read_input_tokens: 0, cache_creation_input_tokens: 2000 };
    log.push({ step: `round-2 self-test: ${b.name}`, usage });
    const msg = { id: "dry", type: "message", role: "assistant", model, content: [b], stop_reason: "tool_use", usage };
    return { on: () => undefined, finalMessage: async () => msg, abort: () => undefined, currentMessage: msg };
  };
  const stream = (params: { model: string; messages: Msg[] }) => {
    if (turn >= 2 && !seed) return adaptStep(params);
    if (inject === "ask") {
      inject = "choose";
      return one(params.model, { type: "tool_use", id: `toolu_alrj_${k++}`, name: "ask_concept_team", input: { question: "dry run: round 2 after a rejection" } });
    }
    if (inject === "choose" && held) {
      inject = null;
      const dd = [...textOf(params.messages.at(-1)?.content).matchAll(/(dd_[0-9a-f-]{36})/g)].at(-1)?.[1];
      return one(params.model, { ...held, id: `toolu_alrj_${k++}`, input: { ...held.input, ...(dd ? { directions_id: dd } : {}) } });
    }
    const s = stream0(params) as { finalMessage: () => Promise<{ content: Block[] }> };
    const fm = s.finalMessage;
    // finalMessage may be awaited more than once for one request: the answer is made once and kept.
    let made: Promise<{ content: Block[] }> | null = null;
    s.finalMessage = () => (made ??= make());
    const make = async () => {
      let msg = await fm();
      // A case with no owner photo: the stock walk's photo steps are skipped (the next step of the walk is taken).
      const photoless = (m: { content: Block[] }) => m.content.every((b) => b.type === "tool_use" && (b.name === "use_photo" || b.name === "assess_photo") && !String(b.input?.media_id ?? b.input?.asset_id ?? ""));
      for (let i = 0; i < 3 && msg.content.length && photoless(msg); i++) msg = await (stream0(params) as { finalMessage: () => Promise<{ content: Block[] }> }).finalMessage();
      if (reject && !held) {
        const ch = msg.content.find((b) => b.type === "tool_use" && b.name === "choose_direction");
        if (ch) {
          held = { ...ch };
          inject = "ask";
          msg.content = [{ type: "tool_use", id: `toolu_alrj_${k++}`, name: "reject_concepts", input: { directions_id: ch.input?.directions_id, reason: "dry run self-test: none of these fits the brief (placeholder reason, no judgement)", next: "ask_team_again" } }];
          return msg;
        }
      }
      // A case with no owner photo (by its brief): the stock walk always names one, so the photo is left out (as the
      // tool asks: "leave it out when the owner gave no photo") and the photo steps are dropped.
      msg.content = msg.content
        .filter((b) => !(b.type === "tool_use" && (b.name === "use_photo" || b.name === "assess_photo") && !String(b.input?.media_id ?? b.input?.asset_id ?? "")))
        .map((b) => {
          if (b.type === "tool_use" && b.name === "start_ad_job" && b.input && !b.input.media_id) {
            const { media_id: _drop, ...rest } = b.input;
            return { ...b, input: rest };
          }
          // No owner photo: local processing of a photo is refused by the product, so the walk takes type only.
          if (b.type === "tool_use" && b.name === "choose_method" && b.input && params.messages.some((m) => /There is no owner photo for this job/.test(textOf(m.content))))
            return { ...b, input: { ...b.input, methods: ["creative_typography"], reason: "dry run: no owner photo, type only, to walk the path" } };
          const doc = (b.input as { doc?: { layers?: { kind: string; assetId?: string }[] } } | undefined)?.doc;
          if (b.type === "tool_use" && doc?.layers) doc.layers = doc.layers.filter((l) => !(l.kind === "image" && !l.assetId));
          return b;
        });
      for (const b of msg.content) {
        if (b.type !== "tool_use" || !b.input) continue;
        // As run-one does for its own scripted walk: the placeholder critic never approves, so the finish delivers the
        // piece as a draft that is not ready (the product's own path), naming what is left.
        if (b.name === "finish_ad_job") b.input = { ...b.input, left: "dry run: the placeholder critic did not approve" };
        if (seed && (b.name === "compose_layers" || b.name === "revise_layers")) {
          const doc = (b.input as { doc?: { layers?: Record<string, unknown>[] } }).doc;
          if (doc?.layers) {
            doc.layers = doc.layers.filter((l) => l.kind !== "text");
            doc.layers.push({ id: "w", kind: "text", lang: seed.lang, text: seed.headline, family: "Heebo", size: 64, x: 60, y: 60, w: 960, h: 220, fill: "#f3d9a4" });
            doc.layers.push({ id: "info", kind: "text", lang: seed.lang, text: seed.infoLine, family: "Heebo", size: 36, x: 60, y: 1180, w: 960, h: 120, fill: "#ffffff" });
          }
        }
      }
      return msg;
    };
    return s;
  };
  for (const x of [client.messages, client.beta.messages] as unknown as Record<string, unknown>[]) {
    x.create = create;
    x.stream = stream;
  }
}
