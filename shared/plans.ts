import type { Locale } from "./locale";

/**
 * Plans and what each includes. Prices per market are shown to owners; limits are enforced on
 * the server. A new workspace starts with a trial (Pro limits) for TRIAL_DAYS, then Free until
 * it upgrades. Prices approved by the owner (both markets).
 */
export const PLAN_KEYS = ["free", "starter", "pro", "business", "personal"] as const;
/** The plans a business chooses from. "personal" is the assistant alone, for a person (Israel only). */
export const BUSINESS_PLAN_KEYS = ["free", "starter", "pro", "business"] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];
export const TRIAL_DAYS = 14;
/** Whoever signed up before this moment was promised thirty days, and keeps them. */
export const LONGER_TRIAL_UNTIL = Date.UTC(2026, 11, 26, 12);
export const trialDaysOf = (createdAt: number) => (createdAt < LONGER_TRIAL_UNTIL ? 30 : TRIAL_DAYS);

export type PlanLimits = {
  /** AI replies per calendar month: agent turns (all channels), business-brain answers, AI building. */
  aiReplies: number;
  agents: number;
  apps: number;
  docs: number;
  /** Images and videos made in the content studio, per calendar month. */
  media: number;
  /** Requests the owner gives the team per calendar month (dashboard, WhatsApp line, routines). The team's internal hand-offs are free. */
  teamTasks: number;
  /** Minutes of the phone receptionist per calendar month. */
  phoneMinutes: number;
  whatsapp: boolean;
  email: boolean;
  customDomain: boolean;
  removeBranding: boolean;
};

const UNLIMITED = 1_000_000;

export const PLANS: Record<PlanKey, PlanLimits> = {
  free: { aiReplies: 50, agents: 2, apps: 1, docs: 10, media: 10, teamTasks: 5, phoneMinutes: 0, whatsapp: false, email: false, customDomain: false, removeBranding: false },
  starter: { aiReplies: 600, agents: 8, apps: 3, docs: 50, media: 60, teamTasks: 30, phoneMinutes: 0, whatsapp: true, email: true, customDomain: false, removeBranding: false },
  pro: { aiReplies: 2000, agents: 40, apps: 10, docs: 300, media: 150, teamTasks: 100, phoneMinutes: 60, whatsapp: true, email: true, customDomain: true, removeBranding: false },
  business: { aiReplies: 4000, agents: UNLIMITED, apps: UNLIMITED, docs: 2000, media: 400, teamTasks: 200, phoneMinutes: 200, whatsapp: true, email: true, customDomain: true, removeBranding: true },
  // The personal assistant: one agent who talks with the person on WhatsApp and calls for them (15 calls, see addons).
  personal: { aiReplies: 300, agents: 1, apps: 0, docs: 10, media: 0, teamTasks: 300, phoneMinutes: 0, whatsapp: true, email: false, customDomain: false, removeBranding: false },
};
/** Calls the personal assistant makes a month, and during the free trial. */
export const PERSONAL_CALLS = { paid: 15, trial: 3 } as const;

/** A request to the team, as opposed to a reply to a customer (see teamTasks). */
export const TEAM_TASK_KINDS = ["agent:web", "agent:owner_whatsapp", "agent:routine"] as const;
/** The team's internal hand-offs: recorded for cost reports, counted in no allowance. */
export const FREE_KINDS = ["agent:team"] as const;

/** Monthly price per market, as shown to the owner. */
export const PRICES: Record<Locale, Record<PlanKey, string>> = {
  // Israel: final prices, VAT included (what the owner pays). Italy: before VAT (IVA esclusa).
  he: { free: "₪0", starter: "₪169", pro: "₪399", business: "₪949", personal: "₪49" },
  it: { free: "€0", starter: "€39", pro: "€89", business: "€199", personal: "€12" },
};

/** The files of the site our designer built, bought once to take along without a plan. The same VAT rule as above. */
export const SITE_PRICE: Record<Locale, string> = { he: "₪1,490", it: "€390" };
/** So long on Business in one stretch, and the files are theirs without paying. */
export const SITE_GIFT_DAYS = 365;

export const isPlanKey = (v: unknown): v is PlanKey => typeof v === "string" && (PLAN_KEYS as readonly string[]).includes(v);
export const isUnlimited = (n: number) => n >= UNLIMITED;

/** The plan in force: an active trial counts as Pro. Unknown stored values (old "free"/"pro") map safely. */
export function effectivePlan(stored: string, trialEndsAt: number | null, now: number): { plan: PlanKey; trial: boolean } {
  const plan = isPlanKey(stored) ? stored : "free";
  if (plan === "free" && trialEndsAt && trialEndsAt > now) return { plan: "pro", trial: true };
  return { plan, trial: false };
}
