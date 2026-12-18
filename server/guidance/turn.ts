/**
 * 7D.15 K1: the professional-guidance layer in an agent turn (agents.ts runTurn). One entry for every path: a
 * customer channel, the owner on the web or WhatsApp, a routine, a task delegated by the CEO or a head, a colleague's
 * ask. Off (the default) returns null before reading anything, and the turn is byte-identical to the baseline.
 *
 * Where the advice goes, and why (cache):
 *  - turn advice goes at the END of the system prompt. With CACHE_SPLIT=1 that is the tail after the cached stable
 *    block (systemParam): tools + the stable system stay byte-identical, so the prefix every conversation of this agent
 *    shares is still read from cache. Without CACHE_SPLIT the system is one string, the advice its last paragraph.
 *    In both cases it is stable for the turns of a conversation while its state does not change, so the conversation's
 *    own cache (the loop's automatic breakpoint) keeps working; a change of state (e.g. a hand-off) rewrites the
 *    conversation's cache once, like the date line does every day.
 *  - a tool-result note (booking, stay, payment, hand-off tools) is appended to the result the tool already
 *    computed, i.e. after everything cached; it is never in front of a cached block and is kept in the history as
 *    the model saw it, so later turns read it from cache too. It changes the wording of the answer only: the tool ran,
 *    and its result (price, permission, payment state, availability, the action's outcome) is exactly as without it.
 */
import type { ToolImpl } from "../llm";
import { newId } from "../db";
import { workspaceLocale } from "../locale";
import { currentScope, withBudgetScope } from "../modules/economy/budget";
import { disabledRules, effectiveMode, guidanceOff, logGuidance, logTime } from "./control";
import { selectGuidance, type Mode } from "./select";
import { NO_GATES, STAGES_VERSION, stageGuide } from "./stages";
import { CUSTOMER_CHANNELS, SITUATIONS, TOOL_SITUATION, customerState, preloadState, teamState, type TurnState } from "./situations";

export type TurnGuidance = {
  mode: Mode;
  situation: string | null;
  state: string;
  /** Rules selected in code. */
  ids: string[];
  /** 7D.17 N6: rules whose text is actually in the request ([] in shadow or when nothing fits). */
  sent: string[];
  /** The stage line sent (7D.17: one, chosen in code; ids, never content); empty without a stage guide. */
  stages: string[];
  /** The advice to add to the system prompt ('' in shadow, or when nothing fits). */
  text: string;
  /** Wraps the booking / payment / hand-off tools so their result carries a wording note (apply only). */
  wrapTools: (tools: ToolImpl[]) => void;
  /** Runs the turn in a budget scope (the record joins the measured cost) and records its time. */
  run: <T>(fn: () => Promise<T>) => Promise<T>;
};

export async function turnGuidance(o: {
  agent: { id: string; workspace_id: string; catalog_key?: string | null };
  channel: string;
  depth: number;
  conversationId?: string;
  verifiedContact?: string;
  personal: boolean;
}): Promise<TurnGuidance | null> {
  if (guidanceOff()) return null;
  // A personal assistant account is not a business: no business doctrine.
  if (o.personal) return null;
  const ws = o.agent.workspace_id;
  const role = o.agent.catalog_key ?? "";
  await preloadState();
  let st: TurnState;
  try {
    st = CUSTOMER_CHANNELS.has(o.channel) ? customerState(ws, o.conversationId, o.verifiedContact) : teamState(role);
  } catch (e) {
    // A state we could not read is an unknown state: no rules.
    console.error("guidance state:", (e as Error).message);
    return null;
  }
  const mode = effectiveMode(ws, o.agent, st.situation);
  if (mode === "off") return null;
  const locale = workspaceLocale(ws);
  const disabled = disabledRules(ws);
  const guards = { policyChecked: st.policyChecked, blocked: st.blocked, salesSuppressed: st.salesSuppressed, contactPermitted: st.contactPermitted, followupDue: st.followupDue, usefulUpdate: st.usefulUpdate };
  const sel = selectGuidance({ mode, locale, situation: st.situation ? SITUATIONS[st.situation] ?? null : null, role, disabled, ...guards });
  // 7D.17 N6: where the situation has stage lines (stages.ts), ONE line is chosen in code from trusted state (the
  // neutral first line unless a trusted stage says otherwise); the guards above still decide whether anything is given.
  const stage = sel.ids.length ? stageGuide({ situation: st.situation, locale, mode, gates: st.gates ?? NO_GATES, disabled }) : null;
  const ids = stage ? stage.ids : sel.ids;
  const text = stage ? stage.text : sel.text;
  const sent = mode === "apply" && text ? ids : [];
  const scopeTask = currentScope().task || `t_${newId()}`;
  const logId = logGuidance({ ws, agentKey: role, channel: o.channel, depth: o.depth, via: "turn", situation: st.situation ?? "", state: st.state, version: stage ? `${sel.version}+${STAGES_VERSION}` : sel.version, mode, reason: stage ? `stages:${stage.lines.join(",")}` : sel.reason, ids, sent, chars: text.length, scopeTask });
  // A tool-result note adds only what this turn did not already carry (7D.17: the one line actually chosen).
  const given = new Set(ids);
  const hadPreamble = text.length > 0;
  // 7D.17 N6: a withheld state (a person handling, a payment dispute, no conversation, an unmapped role) gets no
  // tool-result note either: the doctrine stays out of the whole turn.
  const withheld = st.blocked || !st.situation;
  const noted = new Set<string>();

  const wrapTools = (tools: ToolImpl[]) => {
    if (withheld) return;
    for (const t of tools) {
      const sitId = TOOL_SITUATION[t.name];
      if (!sitId) continue;
      const run = t.run;
      t.run = async (input: unknown) => {
        const out = await run(input);
        try {
          if (noted.has(sitId)) return out;
          const m = effectiveMode(ws, o.agent, sitId);
          if (m === "off") return out;
          // The tool computed its result; the product state is what it is. The note only shapes the wording.
          const s = selectGuidance({ mode: m, locale, situation: SITUATIONS[sitId], role, disabled, given, withPreamble: !hadPreamble, policyChecked: true, blocked: false, salesSuppressed: st.salesSuppressed });
          noted.add(sitId);
          const adds = m === "apply" && !!s.text && typeof out === "string";
          logGuidance({ ws, agentKey: role, channel: o.channel, depth: o.depth, via: "tool", situation: sitId, state: t.name, version: s.version, mode: m, reason: s.reason, ids: s.ids, sent: adds ? s.ids : [], chars: adds ? s.text.length : 0, scopeTask });
          if (!adds) return out;
          for (const id of s.ids) given.add(id);
          return `${out}\n\n${s.text}`;
        } catch (e) {
          console.error("guidance tool note:", (e as Error).message);
          return out;
        }
      };
    }
  };

  const run = async <T>(fn: () => Promise<T>): Promise<T> => {
    const t0 = Date.now();
    try {
      return await withBudgetScope({ task: scopeTask }, fn);
    } finally {
      try {
        logTime(logId, Date.now() - t0);
      } catch {
        /* the record is best effort */
      }
    }
  };

  return { mode, situation: st.situation, state: st.state, ids, sent, stages: stage?.lines ?? [], text: mode === "apply" ? text : "", wrapTools, run };
}
