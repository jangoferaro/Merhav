import type { Locale } from "./locale";
import type { PlanKey } from "./plans";

/**
 * Paid add-ons (approved by the owner, docs/addons/index.html): Starter and Pro buy what they need,
 * Business gets every one of them included, each with a fair monthly quota. A bundle sells a few
 * add-ons together for less. Prices are monthly: Israel with VAT, Italy before IVA.
 *
 * `ready`: the add-on works end to end and can be sold. The others show as "coming soon".
 */
export const ADDON_KEYS = [
  "phone",
  "videoAgent",
  "twin",
  "voiceClone",
  "ads",
  "reviews",
  "broadcast",
  "ownNumber",
  "languages",
  "studioPlus",
  "invoices",
  "leadCallback",
  "meetings",
  "assistantCalls",
] as const;
export type AddonKey = (typeof ADDON_KEYS)[number];

export const BUNDLE_KEYS = ["bundleVoice", "bundleVideo", "bundleGrowth"] as const;
export type BundleKey = (typeof BUNDLE_KEYS)[number];
export type ProductKey = AddonKey | BundleKey;
export const PRODUCT_KEYS = [...ADDON_KEYS, ...BUNDLE_KEYS] as unknown as readonly [ProductKey, ...ProductKey[]];

/** What a quota counts. */
export type AddonUnit = "minutes" | "videos" | "messages" | "media" | "recordings" | "languages" | "calls" | "none";

export type Addon = {
  key: AddonKey;
  unit: AddonUnit;
  /** Monthly quota when bought (Starter / Pro), and what Business gets included. 0 with unit "none". */
  quota: { starter: number; pro: number; business: number };
  price: Record<Locale, number>;
  ready: boolean;
  /** Needs the owner's consent recording (voice or face of the owner only). */
  consent?: boolean;
  /** Markets it is sold in; all when absent. (Italian invoices must go through SdI, so not there yet.) */
  markets?: Locale[];
};

const a = (key: AddonKey, unit: AddonUnit, quota: Addon["quota"], he: number, it: number, ready: boolean, extra: Partial<Addon> = {}): Addon => ({
  key,
  unit,
  quota,
  price: { he, it },
  ready,
  ...extra,
});

export const ADDONS: Record<AddonKey, Addon> = {
  // Pro has 60 phone minutes in the plan; the add-on adds 150. Starter gets 100 and the line.
  phone: a("phone", "minutes", { starter: 100, pro: 150, business: 0 }, 199, 49, true),
  videoAgent: a("videoAgent", "minutes", { starter: 60, pro: 60, business: 120 }, 249, 59, false), // "coming soon" until we choose the video provider
  twin: a("twin", "videos", { starter: 8, pro: 8, business: 15 }, 229, 49, false, { consent: true }), // same
  voiceClone: a("voiceClone", "none", { starter: 0, pro: 0, business: 0 }, 49, 12, true, { consent: true }),
  ads: a("ads", "none", { starter: 0, pro: 0, business: 0 }, 199, 49, false),
  reviews: a("reviews", "none", { starter: 0, pro: 0, business: 0 }, 69, 15, true),
  broadcast: a("broadcast", "messages", { starter: 200, pro: 200, business: 500 }, 79, 19, true),
  ownNumber: a("ownNumber", "none", { starter: 0, pro: 0, business: 0 }, 49, 12, true),
  languages: a("languages", "languages", { starter: 3, pro: 3, business: 3 }, 49, 12, true),
  studioPlus: a("studioPlus", "media", { starter: 100, pro: 100, business: 100 }, 89, 19, true),
  invoices: a("invoices", "none", { starter: 0, pro: 0, business: 0 }, 39, 9, true, { markets: ["he"] }),
  leadCallback: a("leadCallback", "minutes", { starter: 60, pro: 60, business: 60 }, 149, 35, true),
  meetings: a("meetings", "recordings", { starter: 20, pro: 20, business: 20 }, 39, 9, true),
  // Nirit calls for the owner (a haircut, a garage, a clinic): 10 answered calls a month.
  assistantCalls: a("assistantCalls", "calls", { starter: 10, pro: 10, business: 10 }, 29, 9, true),
};

export type Bundle = { key: BundleKey; items: AddonKey[]; price: Record<Locale, number> };
export const BUNDLES: Record<BundleKey, Bundle> = {
  bundleVoice: { key: "bundleVoice", items: ["phone", "leadCallback", "voiceClone"], price: { he: 319, it: 79 } },
  bundleVideo: { key: "bundleVideo", items: ["videoAgent", "twin"], price: { he: 389, it: 89 } },
  bundleGrowth: { key: "bundleGrowth", items: ["ads", "reviews", "broadcast"], price: { he: 279, it: 65 } },
};

/** Meeting summaries every plan has without the add-on, per month. */
export const BASE_RECORDINGS: Record<PlanKey, number> = { free: 1, starter: 3, pro: 5, business: 20, personal: 0 };

export const isAddonKey = (v: unknown): v is AddonKey => typeof v === "string" && (ADDON_KEYS as readonly string[]).includes(v);
export const isBundleKey = (v: unknown): v is BundleKey => typeof v === "string" && (BUNDLE_KEYS as readonly string[]).includes(v);
export const isProductKey = (v: unknown): v is ProductKey => isAddonKey(v) || isBundleKey(v);

/** A bundle can be sold only when everything in it is ready. */
export const soldIn = (k: AddonKey, loc: Locale) => !ADDONS[k].markets || ADDONS[k].markets!.includes(loc);
export const productReady = (k: ProductKey) => (isBundleKey(k) ? BUNDLES[k].items.every((i) => ADDONS[i].ready) : ADDONS[k].ready);
export const productPrice = (k: ProductKey, locale: Locale) => (isBundleKey(k) ? BUNDLES[k].price[locale] : ADDONS[k].price[locale]);
export const productItems = (k: ProductKey): AddonKey[] => (isBundleKey(k) ? BUNDLES[k].items : [k]);

/** Add-ons that need a phone/WhatsApp line: not sold on a server where Twilio isn't set up. */
export const NEEDS_LINE: ReadonlySet<AddonKey> = new Set<AddonKey>(["phone", "broadcast", "ownNumber", "leadCallback", "assistantCalls"]);
/** What Pro costs with the same add-ons, when that is more than Business; null when it is not, and then nobody is told to compare. */
export function besidePro(prices: { pro: string; business: string }, sum: number) {
  const n = (s: string) => Number(s.replace(/\D/g, "")), full = n(prices.pro) + sum;
  return full > n(prices.business) ? full : null;
}
/** What Business includes that can be had today, and what the same costs one by one beside another plan. `line`: phone and WhatsApp work here. */
export function extrasOf(loc: Locale, line: boolean) {
  const keys = ADDON_KEYS.filter((k) => ADDONS[k].ready && soldIn(k, loc) && (line || !NEEDS_LINE.has(k)));
  return { keys, sum: keys.reduce((s, k) => s + ADDONS[k].price[loc], 0) };
}

/** Shown price, in the market's currency. */
export const formatPrice = (n: number, locale: Locale) => `${locale === "he" ? "₪" : "€"}${n.toLocaleString("en-US")}`;
