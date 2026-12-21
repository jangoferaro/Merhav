/**
 * T9: the names of the people the designer works with, as THIS business has them. Never hard-coded: the installed
 * agent's own first name (an owner's rename included), else the market's catalogue person (Alon and Adi in Hebrew,
 * Luca and Noemi in Italian). Before T9 the tool texts said "Alon and Adi" to the Italian designer, whose own
 * instructions name Luca and Noemi (T7 I-2).
 */
import { listAgents } from "../agents";
import { workspaceLocale } from "../../locale";
import { TEAM_HE } from "../../../shared/team/he";
import { TEAM_IT } from "../../../shared/team/it";
import type { Team } from "../../../shared/team/types";

const CATALOG: Record<string, Team> = { he: TEAM_HE, it: TEAM_IT };
export type PeerRole = "creative" | "copywriter" | "designer";

/** The catalogue person of a role in a market ("Luca"), or the role's catalogue name when it has no person. */
export function catalogPerson(locale: string, role: PeerRole): string {
  const m = (CATALOG[locale] ?? TEAM_HE).members.find((x) => x.key === role);
  return m?.person ?? m?.name ?? role;
}

/** First name of the business's agent in this role ("Luca · Grafica e studio" -> "Luca"), else the catalogue person. */
export function peerName(ws: string, role: PeerRole): string {
  const a = listAgents(ws).find((x) => x.catalog_key === role);
  const first = a?.name.split(" · ")[0]?.trim();
  return first || catalogPerson(workspaceLocale(ws), role);
}

export function peerNames(ws: string): Record<PeerRole, string> {
  return { creative: peerName(ws, "creative"), copywriter: peerName(ws, "copywriter"), designer: peerName(ws, "designer") };
}
