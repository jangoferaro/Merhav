// 7D.16 M2 / 7D.17 N6: the doctrine version, frozen: version id, fingerprint, and the exact text each product
// situation adds (per market, and for a stage set per trusted-gate variant), with its size (characters measured;
// tokens estimated at the product's conservative 2.5 chars/token). No model, no network.
// Usage: npx tsx scripts/guidance/freeze-doctrine.ts > docs/agents-audit/7d17/N6/doctrine-7d17.json
// (7D.16's output, stages.1, is kept at docs/agents-audit/7d16/M2/doctrine-7d16.json.)
import { selectGuidance } from "../../server/guidance/select";
import { SITUATIONS, TOOL_SITUATION } from "../../server/guidance/situations";
import { NO_GATES, STAGE_SETS, doctrineVersion, stageGuide, type StageGates } from "../../server/guidance/stages";

const g = { policyChecked: true, blocked: false, salesSuppressed: false, contactPermitted: true, followupDue: true, usefulUpdate: true };
const size = (t: string) => ({ chars: t.length + 2, estTokens_2_5: Math.ceil((t.length + 2) / 2.5) });
// Same keys as 7D.16 (so the two files compare line by line), plus the dormant lines a TRUSTED stage would pick
// (no product path sets one today: listed so the frozen text of every reachable request is on record).
const variants: Record<string, StageGates> = {
  "catalog_priced(>=2 services, priced), sales ok": { salesOk: true, options: 3, priced: 3, returning: false },
  "catalog_priced + verified returning": { salesOk: true, options: 3, priced: 3, returning: true },
  "one priced service": { salesOk: true, options: 1, priced: 1, returning: false },
  "no catalog, sales ok": { salesOk: true, options: 0, priced: 0, returning: false },
  "opted out / opt-out unknown (neutral)": { ...NO_GATES },
  "anonymous site chat, priced catalog (7D.17: not sales ok)": { ...NO_GATES, options: 3, priced: 3 },
};
const dormant = (sit: string): Record<string, StageGates> =>
  Object.fromEntries(
    STAGE_SETS[sit].lines.slice(1).map((l) => [`DORMANT trusted stage '${l.id}' (no product path sets it)`, { salesOk: true, options: 3, priced: 3, returning: false, stage: l.id }])
  );
const situations: Record<string, unknown> = {};
for (const s of Object.values(SITUATIONS)) {
  const role = s.roles === "*" ? "frontdesk" : s.roles[0];
  for (const locale of ["he", "it"] as const) {
    const base = selectGuidance({ mode: "apply", locale, situation: s, role, ...g });
    if (!STAGE_SETS[s.id]) {
      situations[`${s.id}:${locale}`] = { ids: base.ids, ...size(base.text), text: base.text };
      continue;
    }
    const vs = { ...(s.id === "inbox.direct" ? variants : { team: { ...NO_GATES, salesOk: true } }), ...dormant(s.id) };
    for (const [name, gates] of Object.entries(vs)) {
      const st = stageGuide({ situation: s.id, locale, mode: "apply", gates })!;
      situations[`${s.id}:${locale}:${name}`] = { ids: st.ids, lines: st.lines, ...size(st.text), v1Chars: base.text.length + 2, text: st.text };
    }
  }
}
const v = doctrineVersion(SITUATIONS);
console.log(JSON.stringify({ version: v.id, sha256: v.sha256, baseline: "docs/agents-audit/7d16/M2/doctrine-7d16.json (stages.1, the pilot's arm B) and docs/agents-audit/7d16/M2/doctrine-v1-7d15.json (7D.15 layer)", toolSituations: TOOL_SITUATION, situations }, null, 1));
