import { z } from "zod";

/**
 * A link a business typed that is shown to the public: only http(s), or a link that stays on the
 * page. Anything else ("javascript:", "data:") would run code in the visitor's browser.
 */
export function safeLink(url: string | null | undefined): string {
  const u = (url ?? "").trim();
  if (!u) return "";
  if (/^https?:\/\//i.test(u) || (u.startsWith("/") && !/^\/[\/\\]/.test(u)) || u.startsWith("#")) return u;
  // "www.example.com" → https://www.example.com; any other scheme is dropped.
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u) && /^[\w-]+(\.[\w-]+)+(\/|$)/.test(u)) return `https://${u}`;
  return "";
}

/**
 * The business profile: what the owner fills in once, in their own words. Every agent and the
 * business brain receive it on every turn, so answers about prices, hours or policies always
 * follow the latest version. The free-text "about" lives in workspaces.business_description.
 */
export const ServiceSchema = z.object({
  name: z.string().max(120),
  price: z.string().max(60).default(""),
  duration: z.string().max(60).default(""),
  notes: z.string().max(500).default(""),
});

export const FaqSchema = z.object({ q: z.string().max(300), a: z.string().max(2000) });

export const TONES = ["warm", "professional", "casual", "luxury"] as const;

export const ProfileSchema = z.object({
  services: z.array(ServiceSchema).max(60).default([]),
  hours: z.string().max(500).default(""),
  address: z.string().max(300).default(""),
  serviceArea: z.string().max(300).default(""),
  phone: z.string().max(40).default(""),
  email: z.string().max(120).default(""),
  website: z.string().max(300).default(""),
  bookingInfo: z.string().max(1000).default(""),
  bookingLink: z.string().max(300).default(""),
  reviewLink: z.string().max(300).default(""),
  paymentMethods: z.string().max(300).default(""),
  /** A payment page of the business's own provider (Bit, PayBox, Cardcom, Grow, Stripe, Satispay...). */
  paymentLink: z.string().max(500).default(""),
  depositPolicy: z.string().max(1000).default(""),
  cancellationPolicy: z.string().max(1500).default(""),
  otherPolicies: z.string().max(3000).default(""),
  tone: z.enum(TONES).default("warm"),
  toneNotes: z.string().max(500).default(""),
  languages: z.array(z.string().max(30)).max(12).default([]),
  faq: z.array(FaqSchema).max(60).default([]),
  neverPromise: z.string().max(1500).default(""),
  escalation: z.string().max(1000).default(""),
});

export type Profile = z.infer<typeof ProfileSchema>;
export const emptyProfile = (): Profile => ProfileSchema.parse({});

/** Reads a stored profile, tolerating old or partial JSON. */
export function parseProfile(raw: unknown): Profile {
  try {
    const value = typeof raw === "string" ? JSON.parse(raw || "{}") : raw ?? {};
    const r = ProfileSchema.safeParse(value);
    return r.success ? r.data : emptyProfile();
  } catch {
    return emptyProfile();
  }
}

/** The fields that make the biggest difference to answers, for the completeness meter. */
const KEY_FIELDS: ((p: Profile, about: string) => boolean)[] = [
  (_p, about) => about.trim().length > 30,
  (p) => p.services.some((s) => s.name && s.price),
  (p) => !!p.hours.trim(),
  (p) => !!(p.address.trim() || p.serviceArea.trim()),
  (p) => !!(p.phone.trim() || p.email.trim()),
  (p) => !!(p.bookingInfo.trim() || p.bookingLink.trim()),
  (p) => !!p.cancellationPolicy.trim(),
  (p) => !!p.paymentMethods.trim(),
  (p) => p.faq.length >= 3,
  (p) => !!p.escalation.trim(),
];

export function completeness(p: Profile, about: string) {
  const done = KEY_FIELDS.filter((f) => f(p, about)).length;
  return { done, total: KEY_FIELDS.length, percent: Math.round((done / KEY_FIELDS.length) * 100) };
}

const TONE_TEXT: Record<(typeof TONES)[number], string> = {
  warm: "Warm and friendly, like a helpful person at the front desk. Short sentences, a personal touch, no pressure.",
  professional: "Professional and precise. Polite, to the point, no slang or emojis.",
  casual: "Casual and relaxed, like texting a friend who works there. Light humour is fine, emojis sparingly.",
  luxury: "Refined and attentive, like a concierge at a boutique hotel. Calm, elegant wording, never pushy.",
};

/**
 * The profile as a prompt section. Written in English labels (the model reads them), with the
 * owner's own text as is. Empty fields are left out, so the agent never sees blanks to fill.
 */
export function profilePrompt(p: Profile, opts?: { adVoice?: boolean }): string {
  const lines: string[] = [];
  const add = (label: string, value: string) => {
    if (value.trim()) lines.push(`${label}: ${value.trim()}`);
  };
  if (p.services.length) {
    lines.push(
      "Services and prices (quote these exactly; never invent a price or a service that is not listed):\n" +
        p.services
          .filter((s) => s.name.trim())
          .map((s) => `- ${s.name}${s.price ? ` — ${s.price}` : ""}${s.duration ? ` (${s.duration})` : ""}${s.notes ? `. ${s.notes}` : ""}`)
          .join("\n")
    );
  }
  add("Opening hours", p.hours);
  add("Address", p.address);
  add("Service area", p.serviceArea);
  add("Phone", p.phone);
  add("E-mail", p.email);
  add("Website", p.website);
  add("How to book", p.bookingInfo);
  add("Booking link (share it when someone wants to book)", p.bookingLink);
  add("Review link (only in review requests)", p.reviewLink);
  add("Payment methods", p.paymentMethods);
  add("Payment link (share it when the customer wants to pay or a deposit is due; never ask for card details in the chat)", p.paymentLink);
  add("Deposit", p.depositPolicy);
  add("Cancellation policy", p.cancellationPolicy);
  add("Other policies", p.otherPolicies);
  if (p.languages.length) add("Languages the business serves customers in", p.languages.join(", "));
  if (p.faq.length) {
    lines.push(
      "Frequent questions, with the owner's answers (use these answers, in the customer's language):\n" +
        p.faq.filter((f) => f.q.trim() && f.a.trim()).map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n")
    );
  }
  add("Never promise or say", p.neverPromise);
  add("Pass to a person (handoff) when", p.escalation);
  // Alon/Luca round 3 (CREATIVE_FREEDOM, the ad makers only; the caller decides): the chosen tone is how the business
  // talks in conversation, and it is said so; an ad's voice is not bound by the front-desk manner. Without opts: as before.
  const tone = opts?.adVoice
    ? `Tone of voice in conversation (how the business talks with its customers and with the owner): ${TONE_TEXT[p.tone]}${p.toneNotes.trim() ? ` ${p.toneNotes.trim()}` : ""}\n` +
      "Advertising voice: the conversation tone above is not a rule for ads. An ad's voice comes from its idea and its brief: it may be funny, strange, minimal or bold, as long as it stays true to the business's facts and character" +
      (p.toneNotes.trim() ? ", and the owner's own notes on tone above apply to ads too." : ".")
    : `Tone of voice: ${TONE_TEXT[p.tone]}${p.toneNotes.trim() ? ` ${p.toneNotes.trim()}` : ""}`;
  if (!lines.length) return tone;
  return `Business profile, written by the owner (the source of truth for facts about the business):\n${lines.join("\n")}\n\n${tone}`;
}

/** Placeholders the owner still has to fill: "[name]" or "[name, hint]". */
export const PLACEHOLDER_RE = /\[([^[\]\n]{1,80})\]/g;
export function findPlaceholders(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER_RE)].map((m) => m[1]);
}
