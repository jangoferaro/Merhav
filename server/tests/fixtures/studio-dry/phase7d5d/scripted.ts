/**
 * 7D.5-D readiness: a scripted model that walks the professional track of a NEW ad through the product's real agent
 * turn (concept team → Tamar's choice → method → compose → technical fix → one critique → art fix → a second critique
 * that the track refuses → finish → answer), with the usage of each call taken from the updated simulation of
 * business 02 (docs/agents-audit/7d5/D/simulation.json), times HEAVY. The first call and the two stage restarts are
 * sized from the real request the loop sends (about 2.05 characters a token, 1,600 a picture), as billed.
 * No model, no key, no money. The content is a placeholder: no design judgement is made, nothing reaches a run.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { installFake } from "../phase7d4ad/fake";

type Block = { type: string; text?: string; content?: unknown; input?: unknown; source?: { data?: string } };
type Msg = { role: string; content: string | Block[] };
const flat = (x: unknown) => JSON.stringify(x);
const pick = (text: string, re: RegExp) => text.match(re)?.[1] ?? "";
const pickLast = (text: string, re: RegExp) => [...text.matchAll(new RegExp(re.source, "g"))].at(-1)?.[1] ?? "";

/** Measured characters a token (7D.5 run 01) and tokens a picture. */
const CPT = 2.05;
const PIC = 1600;
function tokensOf(params: { system?: unknown; tools?: unknown; messages: Msg[] }) {
  let pics = 0;
  const text = JSON.stringify(params.messages, (k, v) => (k === "data" && typeof v === "string" && v.length > 2000 ? (pics++, "") : v));
  const head = Math.ceil((JSON.stringify(params.system ?? "").length + JSON.stringify(params.tools ?? []).length) / CPT);
  return { head, all: head + Math.ceil(text.length / CPT) + pics * PIC };
}

/** Output and growth per designer call, from the simulation (02, professional). */
const SIM = { assess: { out: 1277, add: 3287 }, choose: { out: 777, add: 0 }, method: { out: 200, add: 300 }, compose: { out: 5406 + 288, add: 5208 + 1149 }, techFix: { out: 400, add: 5200 }, critique: { out: 560, add: 5200 }, artFix: { out: 722, add: 5200 }, again: { out: 300, add: 400 }, finish: { out: 346, add: 1200 }, answer: { out: 1029, add: 0 } };
/** Fresh structured calls: the concept team, then the critic's pair. */
const FRESH = [{ in: 4500, out: 2500 }, { in: 2654, out: 1338 }, { in: 4540, out: 1763 }];

const teamC = (name: string, idea: string, composition: string, typography: string, color: string, insight: string, promise: string, seen: string) => ({
  name, idea, composition, typography, color, materiality: "matte paper grain", imagery: "the owner's photo relit", emotion: "trust and warmth", pros: "placeholder pros", cons: "placeholder cons", cost: "free",
  concept: { insight, need: "placeholder need of the audience", promise, seen, copyRole: "one short line names the promise", execution: "the owner's photo set in code", costEstimate: "free" }, reference: null,
});
export const TEAM = [
  teamC("Alpha", "placeholder one: the object alone at dawn", "object low left, one word high right", "a heavy grotesque numeral", "red and white", "placeholder insight one about mornings", "placeholder promise one for the reader", "the object alone in cold light"),
  teamC("Beta", "placeholder two: a row of hands along the bottom", "a row of silhouettes along the bottom", "small italic serif caption", "cold blue and black", "placeholder insight two about queues", "placeholder promise two for the reader", "silhouettes in a row at the bottom"),
  teamC("Gamma", "placeholder three: texture becomes a landscape", "full bleed macro, tiny caption bottom", "handwritten marker words", "warm white and skin", "placeholder insight three about touch", "placeholder promise three for the reader", "a macro crop of the surface"),
];

export type ScriptLog = { step: string; usage: Record<string, number> }[];

export function installScriptedPro(client: Anthropic, heavy = 1, log: ScriptLog = []) {
  installFake(client); // structured answers (the team, the critic) are the smallest valid objects of their schemas
  let step = 0;
  let prev = 0;
  let pending = 0; // what the last call added (its output and its tool results), written at the next call
  let seen = "";
  let fresh = 0;
  const create0 = (client.messages as unknown as { create: (p: Record<string, unknown>) => Promise<{ usage: Record<string, number> }> }).create;
  const wrapCreate = async (p: Record<string, unknown>) => {
    const r = await create0(p);
    // The concept team's answer: three distinct placeholder concepts (the smallest valid object would fail its checks).
    const schema = (p as { output_config?: { format?: { schema?: { properties?: Record<string, unknown> } } } }).output_config?.format?.schema;
    if (schema?.properties && "concepts" in schema.properties) (r as unknown as { content: { type: string; text: string }[] }).content = [{ type: "text", text: JSON.stringify({ concepts: TEAM }) }];
    const f = FRESH[Math.min(fresh++, FRESH.length - 1)];
    r.usage = { input_tokens: Math.round(f.in * heavy), output_tokens: Math.round(f.out * heavy), cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    log.push({ step: `structured ${fresh}`, usage: r.usage });
    return r;
  };
  for (const t of [client.messages, client.beta.messages] as unknown as Record<string, unknown>[]) t.create = wrapCreate;

  const stream = (params: { model: string; system?: unknown; tools?: unknown; messages: Msg[] }) => {
    const all = flat(params.messages);
    seen += all;
    const last = flat(params.messages.at(-1));
    const tk = tokensOf(params);
    // A conversation that starts again (a stage) re-reads only the tools and the system from the cache.
    const restarted = tk.all < prev;
    const read = step === 0 ? 0 : restarted ? tk.head : prev;
    const write = step === 0 || restarted ? tk.all - read : Math.round(pending * heavy);
    const photo = pick(seen, /media:([0-9a-f-]{36})/);
    const asset = pickLast(seen, /Asset ([a-f0-9]{24})/);
    const piece = pickLast(seen, /piece (pr_[0-9a-f-]+)/);
    let calls: { name: string; input: unknown }[] = [];
    let size = SIM.answer;
    let name = "answer";
    switch (step) {
      case 0:
        calls = [{ name: "start_ad_job", input: { kind: "new", request: "dry run", media_id: photo, sells: "placeholder", audience: "placeholder", goal: "placeholder", stopper: "placeholder", desire: "placeholder", unique: "unknown" } }, { name: "use_photo", input: { media_id: photo } }];
        size = { out: 942, add: 2850 - 1118 };
        name = "start+photo";
        break;
      case 1:
        calls = [{ name: "assess_photo", input: { asset_id: asset, composition: "placeholder reading", light: "placeholder reading", color_texture: "placeholder reading", product_quality: "placeholder reading", distractions: "none", commercial_potential: "placeholder reading", improvements: "placeholder reading", brand_fit: "placeholder" } }];
        size = { out: 1127, add: 2205 - 1118 };
        name = "assess";
        break;
      case 2:
        calls = [{ name: "ask_concept_team", input: { question: "dry run: three concepts for this photo and brief" } }];
        size = SIM.assess;
        name = "ask_concept_team";
        break;
      case 3: {
        const dd = pick(last, /(dd_[0-9a-f-]+)/);
        calls = dd ? [{ name: "choose_direction", input: { directions_id: dd, index: 0, reason: "dry run: the first concept, to walk the path" } }] : [{ name: "propose_directions", input: { brief: "dry run brief", directions: [] } }];
        size = SIM.choose;
        name = dd ? "choose_direction" : "propose (team gave none)";
        break;
      }
      case 4:
        calls = [{ name: "choose_method", input: { methods: ["local_processing", "creative_typography"], reason: "dry run: free methods only, to walk the path" } }];
        size = SIM.method;
        name = "choose_method";
        break;
      case 5:
        calls = [{ name: "compose_layers", input: { format: "portrait", subject: "dry ad", request: "dry run", rationale: "dry run placeholder", doc: { background: "#1c120c", layers: [{ id: "photo", kind: "image", assetId: asset, x: 0, y: 300, w: 1080, h: 1050, fit: "cover" }, { id: "w", kind: "text", lang: "he", text: "ניסוי", family: "Heebo", size: 150, x: 500, y: 80, w: 520, h: 200, fill: "#f3d9a4" }] } } }];
        size = SIM.compose;
        name = "compose";
        break;
      case 6:
        // The simulation's technical-fix step, kept for its cost: the code fixes technical faults before measuring,
        // and a piece has one fix round, which the art fix below needs.
        calls = [{ name: "read_layers", input: { subject: "dry ad" } }];
        size = SIM.techFix;
        name = "technical fix (its cost; read_layers)";
        break;
      case 7:
      case 9:
        calls = [{ name: "critique_design", input: { media_id: pickLast(seen, /picture ([0-9a-f-]{36})/), subject: "dry ad", brief: "dry run", rationale: "dry run placeholder" } }];
        size = step === 7 ? SIM.critique : SIM.again;
        name = step === 7 ? "critique" : "critique again (the track allows one)";
        break;
      case 8:
        calls = [{ name: "revise_layers", input: { subject: "dry ad", rationale: "dry run: art fix", changes: [{ set: { id: "w", fill: "#f6e3b8" } }] } }];
        size = SIM.artFix;
        name = "art fix";
        break;
      case 10:
        calls = [{ name: "finish_ad_job", input: { piece_id: piece, summary: "dry run placeholder summary" } }];
        size = SIM.finish;
        name = "finish";
        break;
    }
    const usage = { input_tokens: 2, output_tokens: Math.round(size.out * heavy), cache_read_input_tokens: read, cache_creation_input_tokens: Math.max(0, write) };
    log.push({ step: name, usage });
    prev = read + Math.max(0, write);
    pending = size.add;
    const content = calls.length ? calls.map((c, i) => ({ type: "tool_use", id: `toolu_pro_${step}_${i}`, name: c.name, input: c.input })) : [{ type: "text", text: "(dry run: done)" }];
    step++;
    const msg = { id: "dry", type: "message", role: "assistant", model: params.model, content, stop_reason: calls.length ? "tool_use" : "end_turn", usage };
    return { on: () => undefined, finalMessage: async () => msg, abort: () => undefined };
  };
  (client.beta.messages as unknown as Record<string, unknown>).stream = stream;
  (client.messages as unknown as Record<string, unknown>).stream = stream;
}
