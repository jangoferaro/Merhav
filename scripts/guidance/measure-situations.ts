// 7D.15 K1: characters and estimated tokens of the advice per product situation and market (calculated, no model).
// Usage: npx tsx scripts/guidance/measure-situations.ts > docs/agents-audit/7d15/K1/measure-situations.json
import { selectGuidance } from "../../server/guidance/select";
import { SITUATIONS } from "../../server/guidance/situations";
const out: Record<string, unknown> = {};
for (const s of Object.values(SITUATIONS)) {
  const role = s.roles === "*" ? "frontdesk" : s.roles[0];
  for (const locale of ["he", "it"] as const) {
    const g = { policyChecked: true, blocked: false, salesSuppressed: false, contactPermitted: true, followupDue: true, usefulUpdate: true };
    const sys = selectGuidance({ mode: "apply", locale, situation: s, role, ...g });
    const note = selectGuidance({ mode: "apply", locale, situation: s, role, ...g, withPreamble: false });
    const chars = sys.text.length + 2; // "\n\n" before it
    out[`${s.id}:${locale}`] = { ids: sys.ids, chars, estTokens_2_5: Math.ceil(chars / 2.5), toolNoteCharsNoPreamble: note.text.length + 2 };
  }
}
console.log(JSON.stringify(out, null, 1));
