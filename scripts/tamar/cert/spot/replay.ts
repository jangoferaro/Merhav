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
import { jobsStartedBy } from "./restoreCheck";

type Block = { type: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown; text?: string };
type Msg = { role: string; content: string | Block[] };
type Step = { msg: number; only?: string[]; replace?: [string, string][]; drop?: string[] } | { finish: string; usageOf?: number };
type CritAt = { subject: string; round: string } | { scripted: string };
type Plan = { records: string; zeroUsage?: boolean; ledger?: string; ledgerTurn?: number; turns: Record<string, { steps?: Step[]; policy?: boolean; recordedUsage?: number; finalUsageOf?: number; final: string; critique?: { subject: string; round: string }; critiques?: CritAt[] }> };
type Call = { msg: number; block: Block };

const ID_KINDS: RegExp[] = [/\bpr_[0-9a-f-]{36}\b/g, /\baj_[0-9a-f-]{36}\b/g, /\bdd_[0-9a-f-]{36}\b/g, /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, /\b[0-9a-f]{24}\b/g];
/** All the text of a message's content, tool results included. */
const textOf = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (x && typeof x === "object" ? ("text" in x ? String((x as { text: string }).text) : "content" in x ? textOf((x as { content: unknown }).content) : "") : "")).join("\n") : "";

const map = new Map<string, string>();
let plan: Plan | null = null;
let records: { conversation: Msg[]; directions: { directions: string; source: string }[]; critiques?: { subject: string; round: string | number; blind: string | null; judgement: string | null; created_at?: number; media_id?: string }[]; jobs?: { created_at: number }[]; media?: { meta: string }[] } | null = null;
/** This run's id for a recorded one (undefined: never lined up). */
export const replayIdOf = (recordedId: string) => map.get(recordedId);


/** Lines up the ids of a recorded text with those of the new text of the same event, kind by kind, in order. */
function align(real: string, now: string) {
  // A render names its piece, picture and layered asset; the asset id is the hash of the picture's bytes, so the same
  // asset in both runs is the same piece: its ids are lined up by content first, never by position.
  const RENDER = /\(piece (pr_[0-9a-f-]{36}), picture ([0-9a-f-]{36}), layered asset ([0-9a-f]{24})\)/g;
  const nowByAsset = new Map([...now.matchAll(RENDER)].map((m) => [m[3], m]));
  for (const m of real.matchAll(RENDER)) {
    const n = nowByAsset.get(m[3]);
    if (n) for (const k of [1, 2]) if (!map.has(m[k]) && m[k] !== n[k]) map.set(m[k], n[k]);
  }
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

/** The recorded critiques made during one owner turn: those between the turn's first new job and the next turn's. */
function restoreCritiques(turn: number, kind: "blind" | "judgement" | null): CritAt[] {
  const conv = records!.conversation;
  const jobs = [...(records!.jobs ?? [])].sort((a, b) => a.created_at - b.created_at);
  const before = jobsStartedBy(conv as never, turn - 1);
  const upto = jobsStartedBy(conv as never, turn);
  const from = before === 0 ? -Infinity : (jobs[before]?.created_at ?? Infinity);
  const until = jobs[upto]?.created_at ?? Infinity;
  return (records!.critiques ?? [])
    .filter((c) => (c.created_at ?? 0) >= from && (c.created_at ?? 0) < until)
    // only the critic calls that happened: a row without this kind's answer is a technical check alone
    .filter((c) => !kind || (c[kind] != null && c[kind] !== "None"))
    .sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0))
    .map((c) => ({ subject: c.subject, round: String(c.round) }));
}

export function installScript(client: Anthropic, turn: number, log: { step: string; usage: Record<string, number> }[] = []) {
  if (!plan) {
    plan = JSON.parse(fs.readFileSync(process.env.REPLAY_PLAN ?? "", "utf8")) as Plan;
    records = JSON.parse(fs.readFileSync(plan.records, "utf8"));
  }
  installFake(client);
  const conv = records!.conversation;
  const spec = plan.turns[String(turn)];
  // A restore (run-one --restore, zeroUsage) sends the recorded calls exactly as they were: no replacement, no key left
  // out, no "$LAST_PIECE"; a recorded id this run cannot line up stops the restore instead of being guessed.
  const restoring = !!plan.zeroUsage;
  // A turn replayed with its measured usage after the restore (recordedUsage) is the turn under test, not a restore:
  // its steps may differ from the record (a refused call followed by the step the product asked for), said in its plan.
  const exact = restoring && !spec?.recordedUsage;
  if (exact && (spec?.policy || (spec?.steps ?? []).some((x) => "finish" in x || x.replace?.length || x.drop?.length)))
    throw new Error(`restore turn ${turn}: a restore plan may not change the recorded calls (replace / drop / policy)`);
  // The recorded owner message of this turn (the n-th plain user message).
  const owners = conv.map((m, i) => ({ m, i })).filter(({ m }) => m.role === "user" && (typeof m.content === "string" || (Array.isArray(m.content) && m.content.some((b) => b.type === "text") && !m.content.some((b) => b.type === "tool_result"))));
  const realOwner = owners[turn - 1];
  let step = 0;
  let sent: { realId: string; newId: string }[] = [];
  // recordedUsage (a policy turn, with plan.ledger = the recorded run's ledger.jsonl): each step reports the measured
  // usage of the recorded step it sends (assistant message n of the record = stream row n of its ledger), times the
  // factor; the critic's calls the recorded critic calls' mean. So the run's spend guard and the product's ledger see
  // the money the real turn would spend, and a cap can be rehearsed for free.
  const measured = (() => {
    if (!spec?.recordedUsage || !plan!.ledger) return null;
    const rows = fs.readFileSync(plan!.ledger, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { kind: string; in: number; out: number; cacheRead: number; cacheWrite: number; allowed: number });
    const f = spec.recordedUsage;
    const u = (r: { in: number; out: number; cacheRead: number; cacheWrite: number }) => ({ input_tokens: Math.ceil(r.in * f), output_tokens: Math.ceil(r.out * f), cache_read_input_tokens: Math.ceil(r.cacheRead * f), cache_creation_input_tokens: Math.ceil(r.cacheWrite * f) });
    const streams = rows.filter((r) => r.kind === "stream");
    // plan.ledgerTurn: the ledger starts at that owner turn (the turns before it were restored outside the guard, so
    // they have no rows): stream row n is the n-th assistant message from that turn's owner message on.
    const from = plan!.ledgerTurn && plan!.ledgerTurn > 1 ? (owners[plan!.ledgerTurn - 1]?.i ?? 0) : 0;
    const assistant = conv.map((m, i) => (m.role === "assistant" && i >= from ? i : -1)).filter((i) => i >= 0);
    const mean = (rs: typeof rows) => (rs.length ? u({ in: rs.reduce((a, r) => a + r.in, 0) / rs.length, out: rs.reduce((a, r) => a + r.out, 0) / rs.length, cacheRead: 0, cacheWrite: 0 }) : null);
    return {
      ofMsg: (msg: number) => (assistant.indexOf(msg) >= 0 && streams[assistant.indexOf(msg)] ? u(streams[assistant.indexOf(msg)]) : null),
      blind: mean(rows.filter((r) => r.kind === "create" && r.allowed === 4000)),
      judgement: mean(rows.filter((r) => r.kind === "create" && r.allowed === 6000)),
    };
  })();
  // A restore (run-one --restore) counts nothing: zero usage on every scripted answer.
  // With a measured-usage rehearsal (plan.ledger), the turns without recordedUsage are restored, so they count nothing either.
  // A turn with recordedUsage (a measured-usage replay of a later turn after a restore) reports the measured usage even
  // when the plan restores its earlier turns with zero usage.
  const zero = !spec?.recordedUsage && !!(plan.zeroUsage || plan.ledger);
  const usage = zero ? { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } : { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

  // The concept team: the concepts the business's own agents wrote in the recorded run.
  const create0 = (client.messages as unknown as { create: (p: Record<string, unknown>) => Promise<{ content: { type: string; text: string }[]; usage: unknown }> }).create;
  const used = { blind: 0, judgement: 0 };
  let usedCopy = 0;
  const create = async (p: Record<string, unknown>) => {
    const r = await create0(p);
    const props = (p as { output_config?: { format?: { schema?: { properties?: Record<string, unknown> } } } }).output_config?.format?.schema?.properties;
    // Alon/Luca round 3: a restore gives the studio's copy call (writeCopy) the words the recorded piece was made with
    // (its media meta `kept.copy`, recorded with CREATIVE_FREEDOM on), in the order the pieces were made, so the
    // restored approved post carries its real words; a record without them keeps the smallest valid object, as before.
    if (restoring && props && "headline" in props && "imagePrompt" in props) {
      const kept = (records!.media ?? []).map((m) => { try { return (JSON.parse(m.meta || "{}") as { kept?: { copy?: Record<string, unknown> } }).kept?.copy; } catch { return undefined; } }).filter(Boolean);
      const copy = kept[Math.min(usedCopy++, kept.length - 1)];
      if (copy) r.content = [{ type: "text", text: JSON.stringify({ ...JSON.parse(r.content[0]?.text || "{}"), ...copy }) }];
    }
    if (props && "concepts" in props) {
      const row = records!.directions.find((d) => /combined call|one call/.test(d.source)) ?? records!.directions[0];
      r.content = [{ type: "text", text: JSON.stringify({ concepts: (JSON.parse(row.directions) as Record<string, unknown>[]).map((c) => ({ reference: null, ...c })) }) }];
    }
    const kind = !props ? null : "businessGuess" in props ? "blind" : "verdict" in props && "dimensions" in props ? "judgement" : null;
    // A restore gives every critic call the recorded critique made at the same point of the record (the critiques of
  // this turn's jobs, in the order they were made), never a hand-picked one: so each re-rendered picture gets back
  // the reading and judgement its recorded twin got, and the restore check (restoreCheck.ts) compares them.
  const seq: CritAt[] = exact || (restoring && !spec?.critiques) ? restoreCritiques(turn, kind) : (spec?.critiques ?? (spec?.critique ? [spec.critique] : []));
    // What the critic was really sent: the size and hash of each picture of the call (the proof of what it judged).
    const pics = kind ? await picturesOf(p.messages) : [];
    if (kind) log.push({ step: `critic ${kind} called on ${pics.map((x) => `${x.w}x${x.h} ${x.sha}`).join(" + ") || "no picture"}`, usage: { input_tokens: 0, output_tokens: 0 } });
    if (kind && seq.length && "scripted" in seq[Math.min(used[kind], seq.length - 1)]) {
      // A scripted critique, made for THIS call (never a copy of another picture's critique): its own words name the
      // picture it was sent, and it judges nothing (a replay proves the path, not the design).
      const at = seq[Math.min(used[kind]++, seq.length - 1)] as { scripted: string };
      const base = JSON.parse(r.content[0]?.text || "{}") as Record<string, unknown>;
      const tag = `scripted replay critic (${at.scripted}) on the picture it was sent, ${pics.map((x) => `${x.w}x${x.h} sha256 ${x.sha}`).join(" + ")}: no real judgement`;
      if (kind === "blind") Object.assign(base, { firstImpression: tag, textRead: [], problemsSeen: [] });
      else {
        const { ART_DIMENSIONS } = await import("../../../../server/modules/design/blindCritic");
        Object.assign(base, { dimensions: ART_DIMENSIONS.map((d) => ({ dimension: d, score: 4, evidence: tag, fix: "" })), intentGap: tag, topFixes: [], verdict: "ready_for_owner" });
        if (base.ad && typeof base.ad === "object") base.ad = { ...(base.ad as object), publishable: true };
        if (base.commercial && typeof base.commercial === "object") base.commercial = Object.fromEntries(Object.keys(base.commercial as object).map((k) => [k, { answer: k === "restatesBrief" ? "no" : "yes", why: tag }]));
      }
      r.content = [{ type: "text", text: JSON.stringify(base) }];
    } else if (kind && seq.length) {
      // The turn's recorded critiques in the order the critic was called (the last one stands for any later call).
      const at = seq[Math.min(used[kind]++, seq.length - 1)] as { subject: string; round: string };
      const crit = records!.critiques?.find((c) => c.subject === at.subject && String(c.round) === String(at.round));
      const rec = crit?.[kind];
      if (rec && rec !== "None") {
        const base = JSON.parse(r.content[0]?.text || "{}") as Record<string, unknown>;
        const got = JSON.parse(rec) as Record<string, unknown>;
        for (const k of Object.keys(props!)) if (k in got) base[k] = got[k];
        r.content = [{ type: "text", text: JSON.stringify(base) }];
      }
      // A restore: the product shows a comparison's two versions in a random order (blindCritic: flip), decided right
      // after this blind reading. The recorded judgement names its versions by that order, so the order is set to the
      // recorded one (resolved.originalLabel), once, for the next draw only; restoreCheck.ts verifies the outcome.
      if (restoring && kind === "blind") {
        const label = (() => {
          try {
            return (JSON.parse(crit?.judgement ?? "{}") as { resolved?: { originalLabel?: string } }).resolved?.originalLabel;
          } catch {
            return undefined;
          }
        })();
        if (label === "A" || label === "B") {
          const random = Math.random;
          Math.random = () => {
            Math.random = random;
            return label === "B" ? 0.25 : 0.75;
          };
        }
      }
    }
    if (zero) r.usage = usage;
    else if (measured && kind && measured[kind]) r.usage = measured[kind];
    log.push({ step: `structured (${props ? Object.keys(props).slice(0, 2).join(",") : "plain"})`, usage: r.usage as Record<string, number> });
    return r;
  };
  for (const t of [client.messages, client.beta.messages] as unknown as Record<string, unknown>[]) t.create = create;

  const stream = (params: { model: string; messages: Msg[] }) => {
    const last = params.messages.at(-1);
    if (step === 0 && realOwner) align(textOf(realOwner.m.content), textOf(last?.content));
    // What the product answered to the calls of the previous step, lined up with what it answered in the record.
    // (searched in the whole conversation: the product may add a message after the tool results)
    {
      const results = params.messages.flatMap((m) => (Array.isArray(m.content) ? (m.content as Block[]) : []));
      for (const s of sent) {
        const now = results.find((b) => b.type === "tool_result" && b.tool_use_id === s.newId);
        const real = conv.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).find((b) => b.type === "tool_result" && b.tool_use_id === s.realId);
        if (now && real) align(textOf(real.content), textOf(now.content));
      }
    }
    sent = [];
    // The fixing stage starts the conversation again from a job card ("- piece X · picture M · subject "S" round N"),
    // so a render's result can be out of sight: its piece and picture are lined up by subject and round with the
    // recorded render of the same subject and round (the record's critiques name its picture, its render result the piece).
    for (const m of JSON.parse(JSON.stringify(params.messages.map((x) => textOf(x.content)).join("\n"))).matchAll(/^- piece (pr_[0-9a-f-]{36}) · picture ([0-9a-f-]{36}) · subject "(.+?)" round (\d+)/gm)) {
      const rec = records!.critiques?.find((c) => c.subject === m[3] && String(c.round) === m[4]) as { media_id?: string } | undefined;
      const pic = rec?.media_id;
      const piece = pic ? new RegExp(`\\(piece (pr_[0-9a-f-]{36}), picture ${pic}`).exec(JSON.stringify(conv))?.[1] : undefined;
      if (piece && pic) for (const [a, b] of [[piece, m[1]], [pic, m[2]]] as const) if (!map.has(a) && a !== b) map.set(a, b);
    }
    if (spec?.policy) {
      // The policy reads the product's state before it answers: a stream whose message is made when it is awaited.
      const made = policyStep(params);
      return { on: () => undefined, finalMessage: async () => (await made).finalMessage(), abort: () => undefined, currentMessage: undefined };
    }
    const spec0 = spec?.steps?.[step];
    if (spec0 && "finish" in spec0) {
      // A finish the record does not have (the recorded turn stopped before it): finish_ad_job on the piece this run
      // rendered last, its summary the rationale of the turn's last recorded production call, and "left" when given (the
      // product decides ready or not). Its usage: the recorded message usageOf (a finish of the same turn).
      const turnFrom = realOwner?.i ?? 0;
      const turnTo = owners[turn]?.i ?? conv.length;
      const prod = conv
        .slice(turnFrom, turnTo)
        .flatMap((m) => (m.role === "assistant" && Array.isArray(m.content) ? m.content : []))
        .filter((b) => b.type === "tool_use" && (b.name === "compose_layers" || b.name === "revise_layers"))
        .at(-1);
      const all = params.messages.map((m) => textOf(m.content)).join("\n");
      const piece = [...all.matchAll(/(?:\(piece |^- piece )(pr_[0-9a-f-]{36})/gm)].at(-1)?.[1] ?? "";
      const input: Record<string, unknown> = { piece_id: piece, summary: String((prod?.input as { rationale?: string } | undefined)?.rationale ?? "the adaptation").slice(0, 600), ...(spec0.finish ? { left: spec0.finish } : {}) };
      const u = (measured && spec0.usageOf != null && measured.ofMsg(spec0.usageOf)) || usage;
      log.push({ step: `replay ${turn}.${step} finish_ad_job (not in the record: the scripted finish of the job)`, usage: u });
      step++;
      return reply(params.model, [{ type: "tool_use", id: `toolu_replay_${turn}_${step}_f`, name: "finish_ad_job", input }], u);
    }
    const spec1 = spec0 as Exclude<Step, { finish: string }> | undefined;
    let content: Block[];
    if (spec1) {
      const blocks = (conv[spec1.msg].content as Block[]).filter((b) => b.type === "tool_use" && (!spec1.only || spec1.only.includes(b.name ?? "")));
      content = blocks.map((b, k) => {
        let json = JSON.stringify(b.input ?? {});
        for (const [a, z] of spec1.replace ?? []) json = json.split(a).join(z);
        json = subst(json);
        if (exact) {
          if (json.includes("$LAST_PIECE")) throw new Error(`restore turn ${turn}: "$LAST_PIECE" is not allowed in a restore`);
          const recorded = JSON.stringify(conv);
          const seen = JSON.stringify(params.messages);
          const left = ID_KINDS.flatMap((re) => json.match(re) ?? []).filter((id) => recorded.includes(id) && !map.has(id) && !seen.includes(id));
          if (left.length) throw new Error(`restore turn ${turn}: recorded id(s) ${left.join(", ")} not lined up with this run`);
        }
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
      // recordedUsage: the step reports the measured usage of the recorded message it sends.
      const u = (measured && measured.ofMsg(spec1.msg)) || usage;
      log.push({ step: `replay ${turn}.${step} ${content.map((c) => c.name).join("+")}`, usage: u });
      step++;
      return reply(params.model, content, u);
    } else {
      content = [{ type: "text", text: spec?.final ?? "(replay: done)" }];
      // finalUsageOf: the answer reports the measured usage of that recorded message (a recorded turn that never answered).
      const u = (measured && spec?.finalUsageOf != null && measured.ofMsg(spec.finalUsageOf)) || usage;
      log.push({ step: `replay ${turn} answer`, usage: u });
      step++;
      return reply(params.model, content, u);
    }
    step++;
    return reply(params.model, content);
  };
  const reply = (model: string, content: Block[], u = usage) => {
    const msg = { id: "replay", type: "message", role: "assistant", model, content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", usage: u };
    return { on: () => undefined, finalMessage: async () => msg, abort: () => undefined, currentMessage: msg };
  };
  /** One recorded call, as the model would send it in this run: replacements, ids of this run, choose_direction by name. */
  const prepare = (b: Block, params: { messages: Msg[] }, k: number, rep: [string, string][] = []): Block => {
    let json = JSON.stringify(b.input ?? {});
    for (const [a, z] of rep) json = json.split(a).join(z);
    json = subst(json);
    const all = params.messages.map((m) => textOf(m.content)).join("\n");
    if (json.includes("$LAST_PIECE")) json = json.split("$LAST_PIECE").join([...all.matchAll(/(?:\(piece |^- piece )(pr_[0-9a-f-]{36})/gm)].at(-1)?.[1] ?? "");
    const input = JSON.parse(json) as Record<string, unknown>;
    // A directions id this run never made (the recorded one came from a call the product no longer needs): the model
    // uses the one its job card names.
    if (typeof input.directions_id === "string" && /^dd_/.test(input.directions_id) && !all.includes(input.directions_id)) {
      const named = /Chosen concept \(directions (dd_[0-9a-f-]{36})/.exec(all)?.[1];
      if (named) input.directions_id = named;
      else delete input.directions_id;
    }
    const newId = `toolu_replay_${turn}_${step}_${k}`;
    sent.push({ realId: b.id ?? "", newId });
    return { type: "tool_use", id: newId, name: b.name, input };
  };

  /*
   * Policy mode (a turn with "policy": true): the scripted model does what the PRODUCT now offers, with the creative
   * content the real model wrote in the record. It walks the recorded turn job by job (a job = from one start_ad_job to
   * the next) and, at each step:
   *   P1  never sends a call the product does not run at this point (the stage's tools, read from the product itself:
   *       adStages.stageOf + STAGE_TOOLS);
   *   P2  never asks for what the product already put in front of it in this conversation: use_photo of a photo the job
   *       card shows, read_layers (the list) when the card lists the source piece's layers;
   *   P3  follows the product's own next step: after a render the system critiqued, ready_for_owner -> finish_ad_job
   *       (the job's recorded finish, else one made of its last production call's rationale); a refusal -> the job's next
   *       recorded production call (a recorded fix_of draft included); no job open -> the next job's start_ad_job, or the
   *       final answer.
   * Every recorded call it does not send is logged with the rule that dropped it. The recorded calls are never edited
   * by hand: the only changes are the ids of this run, the piece made last, and a directions id the product never made.
   */
  const jobs: Call[][] = [];
  if (spec?.policy) {
    const at = conv.indexOf(realOwner.m);
    const next = owners[turn]?.i ?? conv.length;
    for (let i = at + 1; i < next; i++) {
      const m = conv[i];
      if (m.role !== "assistant" || !Array.isArray(m.content)) continue;
      for (const b of m.content.filter((x) => x.type === "tool_use")) {
        if (b.name === "start_ad_job") jobs.push([]);
        if (jobs.length) jobs.at(-1)!.push({ msg: i, block: b });
      }
    }
  }
  let job = -1;
  let pos = 0;
  const policyStep = async (params: { model: string; messages: Msg[] }) => {
    const P = await product();
    const lastText = textOf(params.messages.at(-1)?.content);
    const all = params.messages.map((m) => textOf(m.content)).join("\n");
    const open = P.openJob();
    const say = (what: string) => log.push({ step: `policy ${turn}: ${what}`, usage: { input_tokens: 0, output_tokens: 0 } });
    // The measured usage of a step: its recorded message's; a finish made here, the turn's recorded finish; the answer,
    // the recorded turn's last message.
    const turnMsgs = jobs.flat().map((c) => c.msg);
    const usageOf = (msg: number, name?: string) => {
      if (!measured) return usage;
      const finish = jobs.flat().find((c) => c.block.name === "finish_ad_job")?.msg ?? -1;
      // The answer: the recorded turn's closing text message; a recorded turn that never answered (stopped at the step
      // limit), a finish's size.
      const lastMsg = conv.findLastIndex((m, i) => i > Math.max(...turnMsgs) && i < (owners[turn]?.i ?? conv.length) && m.role === "assistant");
      const answer = lastMsg >= 0 && Array.isArray(conv[lastMsg].content) && !(conv[lastMsg].content as Block[]).some((b) => b.type === "tool_use") ? lastMsg : finish;
      const rec = msg >= 0 ? msg : name === "finish_ad_job" ? finish : answer;
      return measured.ofMsg(rec) ?? measured.ofMsg(Math.max(...turnMsgs)) ?? usage;
    };
    const go = (calls: Call[], why: string, rep: [string, string][] = []) => {
      const content = calls.map((c, k) => prepare(c.block, params, k, rep));
      const u = usageOf(calls[0]?.msg ?? -1, calls[0]?.block.name);
      log.push({ step: `replay ${turn}.${step} ${content.map((c) => c.name).join("+")} (${why}; context ${all.length} chars)`, usage: u });
      step++;
      return reply(params.model, content, u);
    };
    // No job open: the next recorded job starts, or the turn is answered.
    if (!open) {
      if (job + 1 < jobs.length) {
        job++;
        pos = 1;
        return go([jobs[job][0]], "next job of the turn");
      }
      const u = usageOf(-1);
      log.push({ step: `replay ${turn} answer (context ${all.length} chars)`, usage: u });
      step++;
      return reply(params.model, [{ type: "text", text: spec?.final ?? "(replay: done)" }], u);
    }
    const calls = jobs[job] ?? [];
    // The finish: the job's recorded finish_ad_job, else one made of its last production call's rationale. When the
    // product refused it as ready (or the critic did not approve and nothing is left to send), with what is left.
    const finishOf = (why: string, left?: string) => {
      const rec = calls.find((c) => c.block.name === "finish_ad_job");
      const made = [...calls].reverse().find((c) => c.block.name === "compose_layers" || c.block.name === "revise_layers");
      const block: Block = rec?.block ?? { type: "tool_use", id: "", name: "finish_ad_job", input: { piece_id: "$LAST_PIECE", summary: String((made?.block.input as { rationale?: string })?.rationale ?? "the adaptation").slice(0, 600) } };
      const withLeft: Block = left ? { ...block, input: { ...(block.input ?? {}), left } } : block;
      return go([{ msg: rec?.msg ?? -1, block: withLeft }], `P3: ${why}${rec ? "" : " (no recorded finish for this job: its last production call's rationale is the summary)"}`, [[String((block.input as { piece_id?: string })?.piece_id ?? "\u0000"), "$LAST_PIECE"]]);
    };
    const LEFT = "the fixes the critic named for this picture were not made in this turn";
    if (/^Not finished as ready/m.test(lastText)) return finishOf("the product refused it as ready: delivered as not ready, with what is left", LEFT);
    // P3: the render the system critiqued, and its verdict.
    // (In the tool's answer, or in the job card when the conversation started again for the fixing stage.)
    const verdict = /^Rendered [\s\S]*\nVerdict: (\w+)/m.exec(lastText)?.[1] ?? /^Last critique \(picture [^)]*\): verdict (\w+)/m.exec(lastText)?.[1];
    if (verdict === "ready_for_owner") return finishOf("the system's critique says ready_for_owner");
    // The next recorded call(s) of this job that the product runs now and that it has not already answered.
    const stage = P.stage();
    const runs = P.toolsAt(stage);
    while (pos < calls.length) {
      const msg = calls[pos].msg;
      const group: Call[] = [];
      while (pos < calls.length && calls[pos].msg === msg) group.push(calls[pos++]);
      const keep = group.filter((c) => {
        const n = c.block.name ?? "";
        if (n === "finish_ad_job") return false; // P3 decides the finish
        if (runs && !runs.includes(n)) return say(`skip ${n} (msg ${msg}): P1, not run by the product at stage ${stage}`), false;
        const inp = (c.block.input ?? {}) as Record<string, unknown>;
        if (n === "use_photo" && all.includes(`the owner's photo (media ${subst(String(inp.media_id ?? ""))}`)) return say(`skip use_photo (msg ${msg}): P2, the job card shows that photo`), false;
        if (n === "read_layers" && !(inp.ids as unknown[] | undefined)?.length && /Its layer document, subject "/.test(all)) return say(`skip read_layers (msg ${msg}): P2, the job card lists the source piece's layers`), false;
        return true;
      });
      if (keep.length) return go(keep, `recorded msg ${msg}${verdict ? ` after verdict ${verdict}` : ""}`);
    }
    // Nothing recorded is left for this job: deliver what was made (the product's finish decides ready or not).
    say(`no recorded call left for job ${job + 1}${verdict ? ` (last verdict ${verdict})` : ""}`);
    if (/\(piece pr_|^- piece pr_/m.test(all)) return finishOf(`nothing recorded is left${verdict ? ` after verdict ${verdict}` : ""}`, verdict === "ready_for_owner" ? undefined : LEFT);
    log.push({ step: `replay ${turn} answer (job ${job + 1} has nothing left to send)`, usage });
    step++;
    return reply(params.model, [{ type: "text", text: spec?.final ?? "(replay: done)" }]);
  };
  for (const t of [client.messages, client.beta.messages] as unknown as Record<string, unknown>[]) t.stream = stream;
}

/** The product as the policy reads it (the same process and database as the run): the stage and its tools, the open job. */
async function product() {
  const { db } = await import("../../../../server/db");
  const S = await import("../../../../server/modules/design/adStages");
  const J = await import("../../../../server/modules/design/adJob");
  const ws = (db().prepare("SELECT id FROM workspaces WHERE id LIKE 'cert-%' ORDER BY created_at DESC LIMIT 1").get() as { id: string } | undefined)?.id ?? "";
  return {
    openJob: () => J.openJob(ws),
    stage: () => S.stageOf(ws),
    toolsAt: (st: string): string[] | null => (st === "make" || st === "fix" ? S.STAGE_TOOLS[st] : null),
  };
}

/** The pictures of a model call: size and the first 12 hex of the sha256 of their bytes, as sent. */
async function picturesOf(messages: unknown): Promise<{ w: number; h: number; sha: string }[]> {
  const out: { w: number; h: number; sha: string }[] = [];
  const crypto = await import("node:crypto");
  const sharp = (await import("sharp")).default;
  const walk = async (v: unknown): Promise<void> => {
    if (Array.isArray(v)) for (const x of v) await walk(x);
    else if (v && typeof v === "object") {
      const o = v as { type?: string; source?: { type?: string; data?: string } };
      if (o.type === "image" && o.source?.type === "base64" && typeof o.source.data === "string") {
        const b = Buffer.from(o.source.data, "base64");
        const m = await sharp(b).metadata().catch(() => null);
        out.push({ w: m?.width ?? 0, h: m?.height ?? 0, sha: crypto.createHash("sha256").update(b).digest("hex").slice(0, 12) });
      } else for (const x of Object.values(o)) await walk(x);
    }
  };
  await walk(messages);
  return out;
}
