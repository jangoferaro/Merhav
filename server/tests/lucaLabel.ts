/**
 * For the frozen request baselines of earlier phases (T19 requests-before-t19.json, the DESIGN_TOOLKIT off-identity
 * hashes): the owner's decision of round 2 renamed Luca's role for NEW installs (upgrades/releases.ts
 * RELEASES_LUCA_CREATIVO). Those baselines install a new Italian team, so their Italian requests now carry the new
 * label. Round 3 adds the creative lead's new opening (creative v4). This maps exactly those new texts back to the texts they replaced, and nothing else, so each frozen
 * baseline still proves that nothing ELSE changed.
 */
import { CREATIVE_IDENTITY, LUCA_CREATIVO } from "../upgrades/releases";

const BEFORE: [string, string][] = [
  [LUCA_CREATIVO.name, "Luca · Grafica e studio"],
  [LUCA_CREATIVO.description, "Produttore creativo: post, storie, caroselli, reel e brevi video per l'attività, dal brief professionale alla bozza pronta da approvare"],
  [LUCA_CREATIVO.cmo.to, LUCA_CREATIVO.cmo.from],
  [LUCA_CREATIVO.social.to, LUCA_CREATIVO.social.from],
  // Round 3 (owner decision 3): the creative lead's new opening (creative v4, new installs only), both markets.
  [CREATIVE_IDENTITY.it.to, CREATIVE_IDENTITY.it.from],
  [CREATIVE_IDENTITY.he.to, CREATIVE_IDENTITY.he.from],
];
/** Whole texts first; then a description cut short by a team list (agents.ts shows the first characters) maps to the
 * old description cut at the same length. */
export function asBeforeLucaLabel(s: string): string {
  let t = BEFORE.reduce((x, [now, was]) => x.split(now).join(was), s);
  const [now, was] = BEFORE[1];
  for (let k = now.length - 1; k >= 40; k--) if (t.includes(now.slice(0, k))) t = t.split(now.slice(0, k)).join(was.slice(0, k));
  return t;
}
