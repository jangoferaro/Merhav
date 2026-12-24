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

/** How what they do is given: "" until they say. Not everyone sells: some volunteer, some live on donations. */
export const GIVEN = ["", "paid", "free", "donation"] as const;
export type Given = (typeof GIVEN)[number];

export const ProfileSchema = z.object({
  given: z.enum(GIVEN).default(""),
  /** What the owner said has no place with them ("nobody cancels here"): never asked again, never counted as missing. */
  notHere: z.array(z.string().max(40)).max(20).default([]),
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
const KEY_FIELDS: { key: string; has: (p: Profile, about: string) => boolean }[] = [
  { key: "about", has: (_p, about) => about.trim().length > 30 },
  { key: "prices", has: (p) => p.services.some((s) => s.name && (s.price || unpaid(p))) },
  { key: "hours", has: (p) => !!p.hours.trim() },
  { key: "where", has: (p) => !!(p.address.trim() || p.serviceArea.trim()) },
  { key: "contact", has: (p) => !!(p.phone.trim() || p.email.trim()) },
  { key: "booking", has: (p) => !!(p.bookingInfo.trim() || p.bookingLink.trim()) },
  { key: "cancel", has: (p) => !!p.cancellationPolicy.trim() },
  { key: "payment", has: (p) => !!p.paymentMethods.trim() },
  { key: "faq", has: (p) => p.faq.length >= 3 },
  { key: "escalation", has: (p) => !!p.escalation.trim() },
];

/** Nobody has to pay here: volunteering, a free service, a community, an association that lives on donations. */
export const unpaid = (p: Pick<Profile, "given">) => p.given === "free" || p.given === "donation";
/** A detail that has no place with them: they said so, or nobody pays here. */
export const notHere = (p: Profile, key: string) => p.notHere.includes(key) || (unpaid(p) && (key === "payment" || key === "cancel"));

export function completeness(p: Profile, about: string) {
  const asked = KEY_FIELDS.filter((f) => f.has(p, about) || !notHere(p, f.key));
  const done = asked.filter((f) => f.has(p, about)).length;
  return { done, total: asked.length, percent: Math.round((done / asked.length) * 100) };
}

/** Answers of one press to a question about the business, for whoever doesn't work like a shop. */
export const QUICK = ["free", "donation", "arrange", "online", "none"] as const;
export type Quick = (typeof QUICK)[number];
export const QUICK_FOR: Record<string, Quick[]> = { prices: ["free", "donation"], payment: ["free", "donation"], hours: ["arrange"], where: ["online"], booking: ["none"], cancel: ["none"] };

/** For whoever writes, designs or talks for a business that doesn't sell: what that means. "" for all the others. */
export function givenNote(p: Pick<Profile, "given">): string {
  if (!unpaid(p)) return "";
  const people = "Speak of the people the way the owner does (students, participants, members, neighbours, families), not as customers or deals; what counts is who is reached, who comes and who comes back.";
  return p.given === "free"
    ? `How it is given: free of charge, nobody pays (volunteering, a free service, a community). It is not a special offer and not a trial. Never quote, ask for or hint at a price, a deposit, a payment or an invoice, and never push a sale: invite. ${people}`
    : `How it is given: it lives on donations, and taking part does not depend on giving. Never make a donation a condition, never press for one, never name a sum or a way to give that the owner did not name, and say nothing about tax or receipts unless it is written here. ${people}`;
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
  if (unpaid(p)) lines.push(givenNote(p));
  if (p.services.length) {
    lines.push(
      (unpaid(p) ? "What is given (never invent one that is not listed):\n" : "Services and prices (quote these exactly; never invent a price or a service that is not listed):\n") +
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
