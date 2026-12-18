// 7D.16 M2: the doctrine version after the changes, frozen for the pilot: version id, fingerprint, and the exact text
// each product situation adds (per market, and for the customer stage guide per trusted-gate variant), with its
// size (characters measured; tokens estimated at the product's conservative 2.5 chars/token). No model, no network.
// Usage: npx tsx scripts/guidance/freeze-doctrine.ts > docs/agents-audit/7d16/M2/doctrine-7d16.json
import { selectGuidance } from "../../server/guidance/select";
import { SITUATIONS, TOOL_SITUATION } from "../../server/guidance/situations";
import { NO_GATES, STAGE_SETS, doctrineVersion, stageGuide, type StageGates } from "../../server/guidance/stages";

const g = { policyChecked: true, blocked: false, salesSuppressed: false, contactPermitted: true, followupDue: true, usefulUpdate: true };
const size = (t: string) => ({ chars: t.length + 2, estTokens_2_5: Math.ceil((t.length + 2) / 2.5) });
const variants: Record<string, StageGates> = {
  "catalog_priced(>=2 services, priced), sales ok": { salesOk: true, options: 3, priced: 3, returning: false },
  "catalog_priced + verified returning": { salesOk: true, options: 3, priced: 3, returning: true },
  "one priced service": { salesOk: true, options: 1, priced: 1, returning: false },
  "no catalog, sales ok": { salesOk: true, options: 0, priced: 0, returning: false },
  "opted out / opt-out unknown (neutral)": { ...NO_GATES },
};
const situations: Record<string, unknown> = {};
for (const s of Object.values(SITUATIONS)) {
  const role = s.roles === "*" ? "frontdesk" : s.roles[0];
  for (const locale of ["he", "it"] as const) {
    const base = selectGuidance({ mode: "apply", locale, situation: s, role, ...g });
    if (!STAGE_SETS[s.id]) {
      situations[`${s.id}:${locale}`] = { ids: base.ids, ...size(base.text), text: base.text };
      continue;
    }
    const vs = s.id === "inbox.direct" ? variants : { team: { ...NO_GATES, salesOk: true } };
    for (const [name, gates] of Object.entries(vs)) {
      const st = stageGuide({ situation: s.id, locale, mode: "apply", gates })!;
      situations[`${s.id}:${locale}:${name}`] = { ids: st.ids, lines: st.lines, ...size(st.text), v1Chars: base.text.length + 2, text: st.text };
    }
  }
}
const v = doctrineVersion(SITUATIONS);
console.log(JSON.stringify({ version: v.id, sha256: v.sha256, baseline: "docs/agents-audit/7d16/M2/doctrine-v1-7d15.json (7D.15 layer, prime-brains@1.0.0)", toolSituations: TOOL_SITUATION, situations }, null, 1));
