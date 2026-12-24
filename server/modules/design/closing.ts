/**
 * Spot2-1 (G1 he, K1 it, turn 2): the owner's closing message of a design turn that stopped on an error, written by
 * code from the records, with no model call.
 *
 * Root cause of the spot (both cases): the run's hard cap (evals/spendGuard.ts) refused the 11th/12th step with its own
 * BudgetStop; the agent loop (llm.ts) did not take it for a budget stop and rethrew it, so neither the loop's summary
 * from the records (llm.ts endNote, stages.summary) nor the status line under the answer (agents.ts deliveryLine and
 * ownerText polish) ran: both run only after a turn that returns. runAgentTurn rejected and the owner got no reply, no
 * status, although a corrected post was delivered ready in the same turn.
 *
 * The loop now treats the cap's refusal as a budget stop (llm.ts isBudgetStop). And whatever else makes a turn throw (a
 * failed call to the model service, its timeout, a broken stream after its retries, a fault in the loop), a turn that
 * did design work still ends with this message: why it stopped, every format asked with what was made, critiqued,
 * delivered and where its file is, what is missing, and what the owner can do now (deliveryLine.ts). On a budget stop
 * the open job is closed on its best piece by evidence first, as the loop's own budget stop does (adJob.ts
 * setBudgetCloser: ready only if it passed the technical check and the critic; otherwise a draft). On any other error
 * the open job stays open (the owner can ask to continue it). Returns null when the turn did no design work (the error
 * then goes on as before).
 */
import { workspaceLocale } from "../../locale";
import { closeInCode } from "../economy/outputBudget";
import { deliveryLine, turnChanges, type Stop } from "./deliveryLine";
import { polishOwnerText } from "./ownerText";

export async function closeStoppedTurn(ws: string, since: number, e: unknown, ownerText: string): Promise<string | null> {
  const { isBudgetStop } = await import("../../llm");
  const stopped: Stop = isBudgetStop(e) ? "budget" : "error";
  if (!deliveryLine(ws, since, { ownerText })) return null;
  if (stopped === "budget") await closeInCode(ws).catch((err) => console.error("code close:", (err as Error).message));
  const line = deliveryLine(ws, since, { ownerText, stopped });
  try {
    const { recordAction } = await import("../../actionResults");
    recordAction({
      workspaceId: ws,
      kind: "agent.turn",
      status: "PARTIAL_SUCCESS",
      failure: "partial",
      reason: stopped === "budget" ? "the money left for the request could not pay the next step; the system closed it from its records (no model call)" : "a step of the turn failed; the system closed it from its records (no model call)",
      recovery: "the owner can ask to continue",
      needsHuman: true,
    });
  } catch (err) {
    console.error("turn record:", (err as Error).message);
  }
  const toolNames = (e as { toolNames?: string[] } | null)?.toolNames;
  return polishOwnerText(line, { locale: workspaceLocale(ws) === "it" ? "it" : "he", toolNames, ownerText, moreThanPrice: turnChanges(ws, since).some((c) => c.changes.items.length > c.changes.prices.length) });
}
