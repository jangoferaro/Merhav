/** Where money waits in a business, found by the team in what the business itself wrote down (server/modules/chances.ts). */
export const CHANCES = ["due", "offer", "holiday", "cancelled", "empty", "waiting", "asked", "back", "pair", "loyal"] as const;
export type ChanceKind = (typeof CHANCES)[number];
/** Someone worth writing to, and the words, ready. The owner sends them from their own phone. */
export type ChancePerson = { phone: string; name: string; text: string };
/** `note`: what it means in money, for the owner's eyes only. */
export type Deal = { key: "p10" | "p15" | "p20" | "two" | "voucher" | "none"; label: string; note: string; ask: string; text: string };
export type Chance = {
  id: string;
  kind: ChanceKind;
  /** Whoever on the team found it, by the name they have in this business. */
  by: { name: string; avatar: string } | null;
  title: string;
  why: string;
  /** What it comes to if it works out, by the business's own price list. Left out when the prices are not known. */
  worth?: string;
  people?: ChancePerson[];
  /** For a day that is coming: each service, and what the owner may choose to give on it. Nothing is given until they choose. */
  deals?: { service: string; gives: Deal[] }[];
  /** A post about it, asked for in the owner's words: the studio opens with it. */
  ask?: string;
  /** Where it is taken care of. */
  href?: string;
};
export type Chances = {
  on: boolean;
  list: Chance[];
  /** Of those who were written to: how many booked within a month after, and what that comes to by the price list. */
  won: { n: number; worth?: string } | null;
};

/** The days of the week as they are said, Sunday first. */
export const DAYS: Record<"he" | "it", readonly string[]> = {
  he: ["יום ראשון", "יום שני", "יום שלישי", "יום רביעי", "יום חמישי", "יום שישי", "שבת"],
  it: ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"],
};
