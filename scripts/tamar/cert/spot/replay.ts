/**
 * Local reproduction of a recorded spot run (no key, no network, $0): a scripted model that sends the product, turn by
 * turn, the SAME tool calls the real model sent in that run (records.json of run-one.mts), through the real agent turn
 * and the real tools, so the product's own code decides again what happens to them. Used by run-one.mts --dry
 * --script=<this file> with REPLAY_PLAN=<plan.json>:
 *
 *   { "records": "<run>/records.json",
 *     "turns": { "1": { "steps": [{ "msg": 1 }, { "msg": 3, "only": ["assess_photo"] }, ...], "final": "<answer>" }, ... } }
 *
 * A step is one assistant message of the record (all its tool calls, or `only` those tools), its inputs with `replace`
 * ([from, to] text pairs, before the ids are mapped; "$LAST_PIECE" = the piece this run rendered last) and `drop`
 * (input keys left out) applied when a call is meant to differ from the record. Ids the product makes anew (pieces,
 * jobs, directions, pictures, assets) are mapped from the record to this run by lining up each recorded result with
 * the new result of the same call. choose_direction takes the index of the concept with the recorded name in the new
 * (shuffled) list. The concept team's answer (a structured call) is the recorded concepts; every other structured
 * call is the smallest valid object (installFake), except the critic when the turn names a recorded critique
 * (`critique: {subject, round}`, or `critiques: [...]` in the order the critic is called): its recorded blind reading and judgement are given back, so the gates that read the
 * verdict decide as they did in the record. The critic judges nothing new here. A replay proves the product path
 * and its code decisions (formats, prices, delivery, messages), never design quality.
 *
 * The Studio spot G1/K1 follow-ups (owner's request: "שחזר מקומית את שתי בקשות ההמשך"): replay/cases/<id> holds the
 * case (photo.jpg is not committed: copy it from the archived run, runs/<id>/pictures/01.jpg), replay/<id>.plan.json
 * the recorded steps (records from the archived run), e.g.
 *   cp <archive>/runs/G1/pictures/01.jpg scripts/tamar/cert/spot/replay/cases/G1/photo.jpg
 *   REPLAY_PLAN=scripts/tamar/cert/spot/replay/G1.plan.json npx tsx scripts/tamar/cert/run-one.mts \
 *     scripts/tamar/cert/spot/replay/cases/G1 <out>/runs/G1 --dry --script=scripts/tamar/cert/spot/replay.ts
 * then checkCase("G1", "<out>/runs/G1", business) (check.ts). K1.plan.json is the recorded turn as it was;
 * K1-trimmed.plan.json leaves out two of its wasted calls (a refused choose_method + "Nothing to revise", and a
 * second use_photo/read_layers), the room the story job needs to finish inside the 20-step cap.
 */
import fs from "node:fs";
import type Anthropic from "@anthropic-ai/sdk";
import { installFake } from "../../../studio-lab/phase7d4ad/fake";

type Block = { type: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown; text?: string };
type Msg = { role: string; content: string | Block[] };
type Step = { msg: number; only?: string[]; replace?: [string, string][]; drop?: string[] };
type Plan = { records: string; turns: Record<string, { steps: Step[]; final: string; critique?: { subject: string; round: string }; critiques?: { subject: string; round: string }[] }> };

const ID_KINDS: RegExp[] = [/\bpr_[0-9a-f-]{36}\b/g, /\baj_[0-9a-f-]{36}\b/g, /\bdd_[0-9a-f-]{36}\b/g, /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, /\b[0-9a-f]{24}\b/g];
/** All the text of a message's content, tool results included. */
const textOf = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (x && typeof x === "object" ? ("text" in x ? String((x as { text: string }).text) : "content" in x ? textOf((x as { content: unknown }).content) : "") : "")).join("\n") : "";

const map = new Map<string, string>();
let plan: Plan | null = null;
let records: { conversation: Msg[]; directions: { directions: string; source: string }[]; critiques?: { subject: string; round: string | number; blind: string | null; judgement: string | null }[] } | null = null;

/** Lines up the ids of a recorded text with those of the new text of the same event, kind by kind, in order. */
function align(real: string, now: string) {
  for (const re of ID_KINDS) {
    const a = [...new Set(real.match(re) ?? [])];
    const b = [...new Set(now.match(re) ?? [])];
    if (a.length && a.length === b.length) a.forEach((x, i) => !map.has(x) && x !== b[i] && map.set(x, b[i]));
  }
}
const subst = (s: string) => {
  let t = s;
  for (const [a, b] of map) t = t.split(a).join(b);
  return t;
};

export function installScript(client: Anthropic, turn: number, log: { step: string; usage: Record<string, number> }[] = []) {
  if (!plan) {
    plan = JSON.parse(fs.readFileSync(process.env.REPLAY_PLAN ?? "", "utf8")) as Plan;
    records = JSON.parse(fs.readFileSync(plan.records, "utf8"));
  }
  installFake(client);
  const conv = records!.conversation;
  const spec = plan.turns[String(turn)];
  // The recorded owner message of this turn (the n-th plain user message).
  const owners = conv.map((m, i) => ({ m, i })).filter(({ m }) => m.role === "user" && (typeof m.content === "string" || (Array.isArray(m.content) && m.content.some((b) => b.type === "text") && !m.content.some((b) => b.type === "tool_result"))));
  const realOwner = owners[turn - 1];
  let step = 0;
  let sent: { realId: string; newId: string }[] = [];
  const usage = { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

  // The concept team: the concepts the business's own agents wrote in the recorded run.
  const create0 = (client.messages as unknown as { create: (p: Record<string, unknown>) => Promise<{ content: { type: string; text: string }[]; usage: unknown }> }).create;
  const used = { blind: 0, judgement: 0 };
  const create = async (p: Record<string, unknown>) => {
    const r = await create0(p);
    const props = (p as { output_config?: { format?: { schema?: { properties?: Record<string, unknown> } } } }).output_config?.format?.schema?.properties;
    if (props && "concepts" in props) {
      const row = records!.directions.find((d) => /combined call|one call/.test(d.source)) ?? records!.directions[0];
      r.content = [{ type: "text", text: JSON.stringify({ concepts: (JSON.parse(row.directions) as Record<string, unknown>[]).map((c) => ({ reference: null, ...c })) }) }];
    }
    const kind = !props ? null : "businessGuess" in props ? "blind" : "verdict" in props && "dimensions" in props ? "judgement" : null;
    const seq = spec?.critiques ?? (spec?.critique ? [spec.critique] : []);
    if (kind && seq.length) {
      // The turn's recorded critiques in the order the critic was called (the last one stands for any later call).
      const at = seq[Math.min(used[kind]++, seq.length - 1)];
      const crit = records!.critiques?.find((c) => c.subject === at.subject && String(c.round) === String(at.round));
      const rec = crit?.[kind];
      if (rec && rec !== "None") {
        const base = JSON.parse(r.content[0]?.text || "{}") as Record<string, unknown>;
        const got = JSON.parse(rec) as Record<string, unknown>;
        for (const k of Object.keys(props!)) if (k in got) base[k] = got[k];
        r.content = [{ type: "text", text: JSON.stringify(base) }];
      }
    }
    log.push({ step: `structured (${props ? Object.keys(props).slice(0, 2).join(",") : "plain"})`, usage: r.usage as Record<string, number> });
    return r;
  };
  for (const t of [client.messages, client.beta.messages] as unknown as Record<string, unknown>[]) t.create = create;

  const stream = (params: { model: string; messages: Msg[] }) => {
    const last = params.messages.at(-1);
    if (step === 0 && realOwner) align(textOf(realOwner.m.content), textOf(last?.content));
    // What the product answered to the calls of the previous step, lined up with what it answered in the record.
    if (Array.isArray(last?.content))
      for (const s of sent) {
        const now = (last.content as Block[]).find((b) => b.type === "tool_result" && b.tool_use_id === s.newId);
        const real = conv.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).find((b) => b.type === "tool_result" && b.tool_use_id === s.realId);
        if (now && real) align(textOf(real.content), textOf(now.content));
      }
    sent = [];
    const spec1 = spec?.steps[step];
    let content: Block[];
    if (spec1) {
      const blocks = (conv[spec1.msg].content as Block[]).filter((b) => b.type === "tool_use" && (!spec1.only || spec1.only.includes(b.name ?? "")));
      content = blocks.map((b, k) => {
        let json = JSON.stringify(b.input ?? {});
        for (const [a, z] of spec1.replace ?? []) json = json.split(a).join(z);
        json = subst(json);
        // "$LAST_PIECE": the piece this run rendered last (a render result, or the newest piece of the job card when the
        // conversation started again for the fixing stage)
        if (json.includes("$LAST_PIECE")) json = json.split("$LAST_PIECE").join([...params.messages.map((m) => textOf(m.content)).join("\n").matchAll(/(?:\(piece |^- piece )(pr_[0-9a-f-]{36})/gm)].at(-1)?.[1] ?? "");
        const input = JSON.parse(json) as Record<string, unknown>;
        for (const k of spec1.drop ?? []) delete input[k];
        // choose_direction: the recorded concept by its name, at its index in this run's shuffled list
        if (b.name === "choose_direction" && typeof input.name === "string") {
          const listed = params.messages.map((m) => textOf(m.content)).join("\n");
          const at = [...listed.matchAll(/^(\d+)\. (.+?)(?::|\n|$)/gm)].reverse().find((m) => m[2].trim() === String(input.name).trim());
          if (at) input.index = Number(at[1]);
        }
        const newId = `toolu_replay_${turn}_${step}_${k}`;
        sent.push({ realId: b.id ?? "", newId });
        return { type: "tool_use", id: newId, name: b.name, input };
      });
      log.push({ step: `replay ${turn}.${step} ${content.map((c) => c.name).join("+")}`, usage });
    } else {
      content = [{ type: "text", text: spec?.final ?? "(replay: done)" }];
      log.push({ step: `replay ${turn} answer`, usage });
    }
    step++;
    const msg = { id: "replay", type: "message", role: "assistant", model: params.model, content, stop_reason: spec1 ? "tool_use" : "end_turn", usage };
    return { on: () => undefined, finalMessage: async () => msg, abort: () => undefined, currentMessage: msg };
  };
  for (const t of [client.messages, client.beta.messages] as unknown as Record<string, unknown>[]) t.stream = stream;
}
