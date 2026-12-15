/**
 * 7D.4 part 6 --dry --scripted: a fake model that walks the designer's photo-to-ad tools in order, inside the
 * product's real agent turn, to prove the wiring end to end without a model or money: the owner's photo id
 * reaches the turn, every tool answers, the job record fills, the render is measured, the critic is reached,
 * the job finishes with its cost by phase. The content is a placeholder (no design judgement is made here):
 * it is never used with the real briefs.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { installFake } from "./fake";

type Msg = { role: string; content: string | { type: string; text?: string; content?: unknown; input?: unknown }[] };
const flat = (ms: Msg[]) => JSON.stringify(ms);
const pick = (text: string, re: RegExp) => text.match(re)?.[1] ?? "";
const usage = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const dir = (name: string, idea: string, composition: string, typography: string, color: string, materiality: string, imagery: string) => ({ name, idea, composition, typography, color, materiality, imagery, emotion: "placeholder feeling", pros: "placeholder pros", cons: "placeholder cons", cost: "free" });

/** Each step sees everything said so far and returns the next tool call (or null for the final answer). */
const STEPS: ((all: string, last: string) => { name: string; input: unknown } | null)[] = [
  (all) => ({ name: "start_ad_job", input: { request: "dry run", media_id: pick(all, /media:([0-9a-f-]{36})/), sells: "placeholder", audience: "placeholder", goal: "placeholder", stopper: "placeholder", desire: "placeholder", unique: "unknown" } }),
  (all) => ({ name: "use_photo", input: { media_id: pick(all, /media:([0-9a-f-]{36})/) } }),
  (_a, last) => ({ name: "assess_photo", input: { asset_id: pick(last, /Asset ([a-f0-9]{24})/), composition: "placeholder reading", light: "placeholder reading", color_texture: "placeholder reading", product_quality: "placeholder reading", distractions: "none", commercial_potential: "placeholder reading", improvements: "placeholder reading", brand_fit: "placeholder" } }),
  () => ({
    name: "propose_directions",
    input: {
      brief: "dry run brief",
      directions: [
        dir("Alpha", "first placeholder idea about mornings", "object low left with one word high right", "large condensed serif headline", "dark brown with amber", "matte paper grain", "the owner's photo relit"),
        dir("Beta", "second placeholder concept of a handwritten ledger", "grid of numbered rows like a notebook page", "handwritten script with small mono numbers", "cream paper graphite red tick", "ruled notebook texture", "cut-out slices pinned into rows"),
        dir("Gamma", "third placeholder where texture becomes landscape", "full bleed macro tiny caption bottom", "tiny sans caption only", "golden yellows and deep shadow", "photographic surface texture", "macro crop of the surface"),
      ],
    },
  }),
  (_a, last) => ({ name: "choose_direction", input: { directions_id: pick(last, /\((dd_[^)]+)\)/), index: 0, reason: "dry run: the first placeholder direction" } }),
  () => ({ name: "choose_method", input: { methods: ["local_processing", "creative_typography"], reason: "dry run: free methods only, to prove the wiring" } }),
  (all) => ({
    name: "compose_layers",
    input: {
      format: "portrait",
      subject: "dry ad",
      request: "dry run",
      rationale: "dry run placeholder",
      doc: { background: "#1c120c", layers: [{ id: "photo", kind: "image", assetId: [...all.matchAll(/Asset ([a-f0-9]{24})/g)].at(-1)?.[1] ?? "", x: 0, y: 300, w: 1080, h: 1050, fit: "cover" }, { id: "w", kind: "text", lang: "he", text: "ניסוי", family: "Heebo", size: 150, x: 500, y: 80, w: 520, h: 200, fill: "#f3d9a4" }] },
    },
  }),
  (_a, last) => ({ name: "critique_design", input: { media_id: pick(last, /picture ([0-9a-f-]{36})/), subject: "dry ad", brief: "dry run", rationale: "dry run placeholder" } }),
  (all) => ({ name: "finish_ad_job", input: { piece_id: [...all.matchAll(/piece (pr_[0-9a-f-]+)/g)].at(-1)?.[1] ?? "", summary: "dry run placeholder summary" } }),
  () => null,
];

export function installScripted(client: Anthropic) {
  installFake(client); // structured answers (the critic) stay the smallest valid objects
  const stream = (params: { model: string; messages: Msg[] }) => {
    const results = params.messages.filter((m) => m.role === "user" && Array.isArray(m.content) && m.content.some((b) => b.type === "tool_result"));
    const step = STEPS[Math.min(results.length, STEPS.length - 1)];
    const lastMsg = params.messages.at(-1);
    const call = step(flat(params.messages), lastMsg ? flat([lastMsg]) : "");
    const content = call ? [{ type: "tool_use", id: `toolu_dry_${results.length}`, name: call.name, input: call.input }] : [{ type: "text", text: "(dry run: done)" }];
    const msg = { id: "dry", type: "message", role: "assistant", model: params.model, content, stop_reason: call ? "tool_use" : "end_turn", usage };
    return { on: () => undefined, finalMessage: async () => msg, abort: () => undefined };
  };
  (client.beta.messages as unknown as Record<string, unknown>).stream = stream;
  (client.messages as unknown as Record<string, unknown>).stream = stream;
}
