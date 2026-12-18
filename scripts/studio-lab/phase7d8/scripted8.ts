/**
 * 7D.8: the scripted model of the dry runs (pipeline-sim, harsit-fix): valid placeholder answers by schema (no
 * design judgement) and usage sized from measurements, times HEAVY. No key, no network, no money.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { installFake } from "../phase7d4ad/fake";
import { TEAM } from "../phase7d5d/scripted";

/**
 * Usage per call. measured: run 02 (economics.json) and the 7D.4 critic pair. calculated: from what the call reads.
 *  plan      calculated: designer system and the brief (~3,000 tokens), the photo at 768 px (~630); output like
 *            run 02's assess step plus thinking at medium effort.
 *  concepts  measured run 02 (in 3,558, out 5,043) plus the photo the team now sees (7D.7, ~630).
 *  produce   calculated: system, layer help, tool help, the reading and the three concepts (~8,000) and the photo;
 *            output measured: run 02's compose (5,084) plus its choice (777) and method (200) steps.
 *  blind     measured 7D.4 (2,654 / 1,338). judge measured 7D.4 (4,540 / 1,763) plus forOwner (~90 tokens).
 *  fix       calculated: system, layer help, the critique as the tool returns it (~3,600) and the layer list.
 */
export const SIZE: Record<string, { in: number; out: number; basis: string }> = {
  plan: { in: 3630, out: 2200, basis: "calculated" },
  concepts: { in: 4190, out: 5043, basis: "measured (run 02) + photo" },
  produce: { in: 8700, out: 6061, basis: "output measured, input calculated" },
  blind: { in: 2654, out: 1338, basis: "measured (7D.4)" },
  judge: { in: 4540, out: 1853, basis: "measured (7D.4) + forOwner" },
  fix: { in: 7000, out: 1500, basis: "calculated" },
};

type Sch = { properties?: Record<string, unknown> };
export function installScripted8(client: Anthropic, HEAVY: number, PRICE: { input: number; output: number }, opts: { outcome?: string; produce?: (a: Record<string, unknown>) => Record<string, unknown>; plan?: (a: Record<string, unknown>) => Record<string, unknown>; publishable?: boolean } = {}) {
const calls: { kind: string; usage: Record<string, number>; usd: number; images: number }[] = [];
let judged = 0;
installFake(client);
const base = (client.messages as unknown as { create: (p: Record<string, unknown>) => Promise<{ content: { type: string; text: string }[]; usage: Record<string, number> }> }).create;
const create = async (p: Record<string, unknown>) => {
  const r = await base(p);
  const schema = (p as { output_config?: { format?: { schema?: Sch } } }).output_config?.format?.schema;
  const props = schema?.properties ?? {};
  let kind = "other";
  let answer: unknown = JSON.parse(r.content[0].text);
  if ("team_question" in props) {
    kind = "plan";
    const t = "placeholder (dry run)";
    answer = { kind: "new", brief: { sells: t, audience: t, goal: t, stopper: t, desire: t, unique: "unknown" }, photo: { composition: t, light: t, color_texture: t, product_quality: t, distractions: "none", commercial_potential: t, improvements: t, brand_fit: t }, team_question: "dry run: three concepts for this photo and brief", refs: { principle: "", emotion: "", composition: "", execution: "" } };
    // 7D.12: a run may script the planner's reading (an AI picture asked for, no photo).
    if (opts.plan) answer = opts.plan(answer as Record<string, unknown>);
  } else if ("concepts" in props) {
    kind = "concepts";
    answer = { concepts: TEAM };
  } else if ("doc_json" in props && "decision" in props) {
    kind = "produce";
    const doc = { background: "#1c120c", layers: [{ id: "photo", kind: "image", assetId: "$p1", x: 0, y: 300, w: 1080, h: 1050, fit: "cover", protected: true }, { id: "w", kind: "text", lang: "he", text: "ניסוי", family: "Heebo", size: 150, x: 500, y: 80, w: 520, h: 200, fill: "#f3d9a4" }] };
    answer = { decision: "choose", index: 0, name: TEAM[0].name, reason: "dry run: the first concept, to walk the path", methods: ["local_processing", "creative_typography"], method_reason: "dry run: free methods only, to walk the path", prep: [{ id: "p1", tool: "process_image", from: "$photo", args_json: JSON.stringify({ steps: [{ op: "exposure", params: { ev: 0.15 } }] }) }], subject: "dry ad", rationale: "dry run placeholder", doc_json: JSON.stringify(doc) };
    // 7D.11: a run may script another choice of method (a paid one, to walk that path).
    if (opts.produce) answer = opts.produce(answer as Record<string, unknown>);
  } else if ("changes_json" in props) {
    kind = "fix";
    // The first text layer of the piece, as the layer list in the prompt names it (a placeholder change only).
    const msg = (p as { messages?: { content: unknown }[] }).messages?.[0]?.content;
    const text = typeof msg === "string" ? msg : JSON.stringify(msg ?? "");
    const id = /- (\S+) text \[/.exec(text)?.[1] ?? "w";
    // 7D.10: a move too, so the measured check after the fix has something to measure.
    answer = { fix_type: "composition", rationale: "dry run: art fix\nthe headline 20 px higher", changes_json: JSON.stringify([{ set: { id, fill: "#f6e3b8", box: [500, 60, 520, 200] } }]), doc_json: "" };
  } else if ("verdict" in props) {
    kind = "judge";
    const a = answer as Record<string, unknown>;
    const no = { answer: "no", why: "placeholder" };
    const yes = { answer: "yes", why: "placeholder" };
    a.verdict = judged++ === 0 ? "fix_first" : "ready_for_owner";
    // T20: a coherent scripted critic: a "ready" verdict comes with "publishable as it is: yes" (the product now
    // refuses ready + not publishable, which the old placeholder answer contradicted).
    if (a.ad && typeof a.ad === "object") (a.ad as Record<string, unknown>).publishable = a.verdict === "ready_for_owner";
    a.topFixes = ["placeholder fix"];
    a.forOwner = "(ניסוי יבש) משפט לבעלים מהמבקר.";
    a.commercial = { stopsScroll: yes, emotionOrDesire: yes, ideaOwnedByBusiness: yes, wantsToContact: yes, studioWorthy: yes, restatesBrief: no };
    // 7D.10: the critique of a fix is a comparison of two versions (placeholder values; which wins is set by opts).
    const prompt = JSON.stringify((p as { messages?: unknown[] }).messages ?? "");
    if ("comparison" in props && /two versions of the same ad/.test(prompt)) {
      const fixLabel = /Your blind description was of version (A|B)/.exec(prompt)?.[1] ?? "B";
      const origLabel = fixLabel === "A" ? "B" : "A";
      const outcome = opts.outcome ?? "keep_original";
      const fixBetter = outcome === "take_fix";
      a.comparison = {
        versions: [
          { label: origLabel, score: fixBetter ? 5 : 6, meetsRequirements: true, publishable: false, strengths: "placeholder", problems: "placeholder", material: [] },
          { label: fixLabel, score: fixBetter ? 6 : 5, meetsRequirements: true, publishable: !!opts.publishable && fixBetter, strengths: "placeholder", problems: "placeholder", material: [] },
        ],
        goals: [{ goal: "the headline 20 px higher", met: "yes", evidence: "placeholder" }],
        newProblems: [],
        outcome,
        next: "composition",
        why: "dry run placeholder",
      };
    } else delete a.comparison;
    answer = a;
  } else if ("firstImpression" in props) kind = "blind";
  const s = SIZE[kind] ?? { in: 1000, out: 200 };
  r.content = [{ type: "text", text: JSON.stringify(answer) }];
  r.usage = { input_tokens: Math.round(s.in * HEAVY), output_tokens: Math.round(s.out * HEAVY), cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  // An answer longer than the call allowed is cut, as the API cuts it: the structured answer is then unusable.
  const max = Number((p as { max_tokens?: number }).max_tokens ?? 1e9);
  if (r.usage.output_tokens > max) {
    r.usage.output_tokens = max;
    r.content = [{ type: "text", text: JSON.stringify(answer).slice(0, 40) }];
    (r as unknown as { stop_reason: string }).stop_reason = "max_tokens";
    kind += " (cut)";
  }
  const images = JSON.stringify((p as { messages?: unknown[] }).messages ?? "").split('"type":"image"').length - 1;
  calls.push({ kind, usage: r.usage, usd: (r.usage.input_tokens * PRICE.input + r.usage.output_tokens * PRICE.output) / 1e6, images });
  return r;
};
for (const t of [client.messages, client.beta.messages] as unknown as Record<string, unknown>[]) t.create = create;
return calls;
}
