import type { Locale } from "./locale";

/**
 * Plans and what each includes. Prices per market are shown to owners; limits are enforced on
 * the server. A new workspace starts with a trial (Pro limits) for TRIAL_DAYS, then Free until
 * it upgrades. Israeli prices are a proposal, to be confirmed.
 */
export const PLAN_KEYS = ["free", "starter", "pro", "business"] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];
export const TRIAL_DAYS = 30;

export type PlanLimits = {
  /** AI replies per calendar month: agent turns (all channels), business-brain answers, AI building. */
  aiReplies: number;
  agents: number;
  apps: number;
  docs: number;
  /** Images and videos made in the content studio, per calendar month. */
  media: number;
  whatsapp: boolean;
  email: boolean;
  customDomain: boolean;
  removeBranding: boolean;
};

const UNLIMITED = 1_000_000;

export const PLANS: Record<PlanKey, PlanLimits> = {
  free: { aiReplies: 50, agents: 1, apps: 1, docs: 10, media: 10, whatsapp: false, email: false, customDomain: false, removeBranding: false },
  starter: { aiReplies: 500, agents: 3, apps: 3, docs: 50, media: 60, whatsapp: false, email: true, customDomain: false, removeBranding: false },
  pro: { aiReplies: 2000, agents: 10, apps: 10, docs: 300, media: 200, whatsapp: true, email: true, customDomain: true, removeBranding: false },
  business: { aiReplies: 6000, agents: UNLIMITED, apps: UNLIMITED, docs: 2000, media: 600, whatsapp: true, email: true, customDomain: true, removeBranding: true },
};

/** Monthly price per market, before VAT. */
export const PRICES: Record<Locale, Record<PlanKey, string>> = {
  he: { free: "₪0", starter: "₪99", pro: "₪249", business: "₪499" },
  it: { free: "€0", starter: "€29", pro: "€79", business: "€149" },
};

export const isPlanKey = (v: unknown): v is PlanKey => typeof v === "string" && (PLAN_KEYS as readonly string[]).includes(v);
export const isUnlimited = (n: number) => n >= UNLIMITED;

/** The plan in force: an active trial counts as Pro. Unknown stored values (old "free"/"pro") map safely. */
export function effectivePlan(stored: string, trialEndsAt: number | null, now: number): { plan: PlanKey; trial: boolean } {
  const plan = isPlanKey(stored) ? stored : "free";
  if (plan === "free" && trialEndsAt && trialEndsAt > now) return { plan: "pro", trial: true };
  return { plan, trial: false };
}
