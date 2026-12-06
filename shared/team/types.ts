import type { Locale } from "../locale";
import type { ToolKey } from "../tools";

export const DEPARTMENTS = ["ceo", "marketing", "sales", "service", "operations"] as const;
export type Department = (typeof DEPARTMENTS)[number];

/** One member of the full team. `reportsTo` is the key of another member (null for the CEO). */
export type TeamMember = {
  key: string;
  name: string;
  department: Department;
  reportsTo: string | null;
  description: string;
  instructions: string;
  rules?: string;
  tools: ToolKey[];
  /** The member who answers customers in the site chat. Left out when the business already has one. */
  frontDesk?: boolean;
  greeting?: string;
  /** A first name for the member, shown with its role ("נועה · שיווק"), like a colleague. */
  person?: string;
  /** Short role label used with the first name, in the grammatical gender of the name. */
  roleShort?: string;
  /** The member's own character picture (client/public/brand/<brand>/agents/<avatar>.svg), when the brand has one. */
  avatar?: string;
};

export type TeamRoutine = { member: string; name: string; prompt: string; every_minutes: number };

/** The full AI team of one market: a CEO, department heads and their specialists. */
export type Team = {
  locale: Locale;
  /** Rules every member follows, added to each one's own rules. */
  sharedRules: string;
  members: TeamMember[];
  routines: TeamRoutine[];
};
