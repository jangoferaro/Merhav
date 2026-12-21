/**
 * 7D.10 part 6: what kind of fix Tamar may choose, and what each one costs and needs.
 *
 * A fix is not always "move things around": sometimes the words must be rewritten, the visual language changed,
 * the idea sent back to the team, the method changed, a paid AI edit made, or the idea dropped. Each kind has its
 * own price and permission; code decides which are open for this job (money left, owner's approval, keys), and
 * only those are offered. Kinds that need a new production round are recorded and offered to the owner, not run
 * inside the same fix (one fix = one patch on the same layer document).
 */
import { FIX_TYPES } from "./blindCritic";

export type FixType = (typeof FIX_TYPES)[number];
type Info = { he: string; what: string; patch: boolean; calls: number; paid: "no" | "model" | "image"; needs?: "owner_approval" | "image_key" };

export const FIX_TYPE_INFO: Record<FixType, Info> = {
  technical: { he: "תיקון טכני", what: "a measured fault (overflow, contrast, overlap, an edge)", patch: true, calls: 0, paid: "no" },
  typography: { he: "טיפוגרפיה", what: "type: family, size, weight, spacing, line breaks, hierarchy", patch: true, calls: 1, paid: "model" },
  composition: { he: "קומפוזיציה", what: "where things are, their size, the crop, the empty space", patch: true, calls: 1, paid: "model" },
  copy_rewrite: { he: "כתיבה מחדש", what: "the words themselves (headline, body, call to action) from the verified facts", patch: true, calls: 1, paid: "model" },
  visual_language: { he: "שפה חזותית", what: "palette, texture, illustration style, the photo's treatment", patch: true, calls: 1, paid: "model" },
  back_to_team: { he: "חזרה לצוות", what: "a new concept from the creative team (a new production round)", patch: false, calls: 3, paid: "model" },
  method_change: { he: "שינוי שיטה", what: "another method (e.g. cut-out instead of the full photo, illustration, type only): a new production round", patch: false, calls: 2, paid: "model" },
  ai_edit: { he: "עריכת AI", what: "a paid AI picture or edit (never the product itself)", patch: false, calls: 1, paid: "image", needs: "owner_approval" },
  reject_restart: { he: "רעיון חדש", what: "drop the idea and start again from the brief", patch: false, calls: 4, paid: "model" },
  none: { he: "אין", what: "nothing more to do", patch: false, calls: 0, paid: "no" },
};

/** Which kinds are open now, and why the others are not. roomUsd: what the job's money can still pay. */
export function fixTypesOpen(o: { roomUsd: number | null; callUsd: number; imageKey: boolean; imageApproved: boolean; roundsLeft: number }): { type: FixType; open: boolean; why: string }[] {
  return (FIX_TYPES.filter((t) => t !== "none") as FixType[]).map((type) => {
    const i = FIX_TYPE_INFO[type];
    const cost = i.calls * o.callUsd;
    if (i.needs === "owner_approval" && !o.imageKey) return { type, open: false, why: "no picture service on this server" };
    if (i.needs === "owner_approval" && !o.imageApproved) return { type, open: false, why: "needs the owner's approval of its cost" };
    if (!i.patch && o.roundsLeft <= 0) return { type, open: false, why: "a new production round; none is left in this job (offered to the owner)" };
    if (o.roomUsd != null && cost > o.roomUsd) return { type, open: false, why: `about $${cost.toFixed(2)}; the job has $${o.roomUsd.toFixed(2)} left` };
    return { type, open: true, why: i.patch ? "a patch on this piece" : "a new production round" };
  });
}

export function fixTypesText(open: ReturnType<typeof fixTypesOpen>): string {
  return [
    "fix_type: the kind of fix you choose (one). Open now:",
    ...open.filter((x) => x.open).map((x) => `- ${x.type}: ${FIX_TYPE_INFO[x.type].what}`),
    ...(open.some((x) => !x.open) ? ["Not open now (say it in rationale if one of these is what the piece needs; it is offered to the owner):", ...open.filter((x) => !x.open).map((x) => `- ${x.type}: ${x.why}`)] : []),
  ].join("\n");
}
