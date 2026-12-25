/**
 * Where a person who signed up had come from: the advertisement, the search engine, the AI assistant or the site that
 * led them here. Read from the address they arrived at and from what the browser says about the page before it, and sent
 * once, with the sign-up. Nothing is kept in the visitor's browser, and no advertiser's number of a person is taken.
 */
export const CHANNELS = ["google_ads", "meta_ads", "ads", "search", "ai", "social", "site", "link", "direct"] as const;
export type Channel = (typeof CHANNELS)[number];
export type CameFrom = { channel: Channel; source: string; campaign: string; page: string };

const AI = /(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com|grok\.com|deepseek\.com|mistral\.ai|you\.com)$/;
const SEARCH = /(^|\.)(google\.[a-z.]{2,6}|bing\.com|duckduckgo\.com|yahoo\.com|ecosia\.org|yandex\.[a-z.]{2,6}|qwant\.com|search\.brave\.com)$/;
const SOCIAL = /(^|\.)(facebook\.com|instagram\.com|linkedin\.com|lnkd\.in|tiktok\.com|youtube\.com|t\.co|x\.com|threads\.(net|com)|pinterest\.[a-z.]{2,6}|whatsapp\.com|wa\.me|t\.me|reddit\.com)$/;
const META = /^(facebook|instagram|fb|ig|meta|threads)$/;
const PAID = /^(cpc|ppc|paid|paid[-_ ]?(social|search)|cpm|display|ads?)$/;

/** Letters, digits and a few signs: what is written here is shown on a screen, and anybody can write an address. */
const word = (v: unknown, n = 60) => (typeof v === "string" ? v.replace(/[^\p{L}\p{N} ._\-/]/gu, "").trim().slice(0, n) : "");

/** `search`: what follows the ? of the address. `referrer`: the page before. `host`: ours, so that a click inside is not a visit from outside. */
export function cameFrom(search: string, referrer: string, host: string, path: string): CameFrom {
  const q = new URLSearchParams(search);
  const source = word(q.get("utm_source")).toLowerCase();
  const medium = word(q.get("utm_medium")).toLowerCase();
  let ref = "";
  try {
    const h = new URL(referrer).hostname.toLowerCase().replace(/^www\./, "");
    ref = h === host.toLowerCase().replace(/:\d+$/, "").replace(/^www\./, "") ? "" : h;
  } catch {
    /* no page before */
  }
  const said = source || ref;
  const paid = PAID.test(medium);
  const channel: Channel =
    q.has("gclid") || q.has("gbraid") || q.has("wbraid") || (paid && source === "google") ? "google_ads"
    : paid && META.test(source) ? "meta_ads"
    : paid ? "ads"
    : AI.test(said) || source === "chatgpt" ? "ai"
    : SEARCH.test(said) || source === "google" ? "search"
    : SOCIAL.test(said) || META.test(source) || q.has("fbclid") ? "social"
    : source || q.has("utm_campaign") ? "link"
    : ref ? "site"
    : "direct";
  // Only the kind of page: the rest of an address may hold a private link.
  const page = "/" + word(path.split("/")[1] ?? "", 20);
  return { channel, source: said, campaign: word(q.get("utm_campaign")), page };
}

/** What a browser sent, taken only when it is one of ours; anything else is as if nothing was said. */
export function readCameFrom(v: unknown): CameFrom | null {
  let o = v as Record<string, unknown> | null;
  if (typeof v === "string") {
    try {
      o = JSON.parse(v.slice(0, 600));
    } catch {
      return null;
    }
  }
  if (!o || typeof o !== "object" || !CHANNELS.includes(o.channel as Channel)) return null;
  return { channel: o.channel as Channel, source: word(o.source), campaign: word(o.campaign), page: "/" + word(o.page, 21).replace(/^\/+/, "") };
}
