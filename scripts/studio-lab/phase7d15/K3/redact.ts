/**
 * 7D.17-N5: what the experiment stores and shows is protected and blind.
 *
 * redact(): contact details and secrets are masked the same way everywhere (sealed tool records, judge input,
 * transcripts, the blind page), so two mentions of one number still match and two different numbers stay different:
 *   phone  +972521119001  -> ☎…9001   (last four digits kept: enough to tell customers apart, not enough to call)
 *   e-mail dana@shop.com  -> d…@shop.com
 *   secrets (sk-..., Bearer ..., "password"/"token"/"secret"/"api_key" values) -> [secret]
 * scrubIds(): the run's own identifiers (workspace ids, conversation ids, per-turn tags, sign-up e-mails, uuids) are
 * replaced by neutral placeholders. In 7D.16 a per-turn tag carried the arm ("t4c-he-ceo-crossdept-A-e33afa") and
 * reached the page, the transcripts and the judge through a tool result (case 5). The tag no longer carries the arm,
 * and anything that looks like a run identifier is scrubbed before it is shown, as a second line of defence.
 * armLeaks(): the check run on everything shown (page, judge prompt, transcripts) before it is written or sent.
 */
const PHONE = /(?:whatsapp:)?\+\d[\d -]{6,16}\d/g;
const LOCAL_PHONE = /\b0(?:5\d|[2-489])-?\d{3}-?\d{4}\b/g;
const EMAIL = /\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const SECRETS: [RegExp, string][] = [
  [/\bsk-[A-Za-z0-9_-]{6,}/g, "[secret]"],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, "$1 [secret]"],
  [/("(?:password|passwd|token|secret|api_?key|apikey|access_token|refresh_token|authorization)"\s*:\s*)"[^"]*"/gi, '$1"[secret]"'],
  [/\b((?:password|token|secret|api_?key|access_token)=)[^&\s"]+/gi, "$1[secret]"],
];
const lastDigits = (s: string) => s.replace(/\D/g, "").slice(-4);

export function redact(text: string): string {
  if (!text) return text;
  let t = text;
  for (const [re, by] of SECRETS) t = t.replace(re, by);
  t = t.replace(EMAIL, (_m, first: string, dom: string) => (dom === "example.com" && /^t4/.test(_m) ? "[account]" : `${first}…@${dom}`));
  t = t.replace(PHONE, (m) => `☎…${lastDigits(m)}`);
  t = t.replace(LOCAL_PHONE, (m) => `☎…${lastDigits(m)}`);
  return t;
}
/** Deep redaction of a JSON value (tool arguments): every string inside is redacted. */
export function redactDeep<T>(v: T): T {
  if (typeof v === "string") return redact(v) as T;
  if (Array.isArray(v)) return v.map((x) => redactDeep(x)) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /^(password|token|secret|api_?key)$/i.test(k) ? "[secret]" : redactDeep(x)])) as T;
  return v;
}

/** Run identifiers: conversation / turn tags, sign-up e-mails of the dummy businesses, uuids. */
const RUN_IDS: [RegExp, string][] = [
  [/\bt4c?-[\w-]+/g, "[id]"],
  [/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[id]"],
];
export function scrubIds(text: string, ids: string[] = []): string {
  if (!text) return text;
  let t = text;
  for (const id of [...ids].filter((x) => x && x.length >= 4).sort((a, b) => b.length - a.length)) t = t.split(id).join("[id]");
  for (const [re, by] of RUN_IDS) t = t.replace(re, by);
  return t;
}
/** Everything shown passes through this: identifiers scrubbed, contact details and secrets masked. */
export const shown = (text: string, ids: string[] = []) => redact(scrubIds(text, ids));
export function shownDeep<T>(v: T, ids: string[] = []): T {
  if (typeof v === "string") return shown(v, ids) as T;
  if (Array.isArray(v)) return v.map((x) => shownDeep(x, ids)) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /^(password|token|secret|api_?key)$/i.test(k) ? "[secret]" : shownDeep(x, ids)])) as T;
  return v;
}

/**
 * Leaks of the arm in a text that is shown blind. `secret` = values that only the sealed key may hold: the arm ids
 * and every identifier of a turn (tags, workspace and conversation ids). Patterns catch an arm letter glued into an
 * identifier ("-A-", "_B_", "armA") and the layer's own vocabulary.
 */
export function armLeaks(text: string, o: { arms: string[]; ids: string[]; terms?: string[] }): string[] {
  const out: string[] = [];
  for (const id of o.ids) if (id && id.length >= 4 && text.includes(id)) out.push(`identifier ${id}`);
  for (const a of o.arms) {
    const re = new RegExp(`(?:[-_/:.]${a}[-_/:.]|\\barm[-_ ]?${a}\\b|\\b${a}-[0-9a-f]{6}\\b|[-_]${a}\\b(?=["'\\s<)]))`);
    const m = text.match(re);
    if (m) out.push(`arm ${a} in "${text.slice(Math.max(0, (m.index ?? 0) - 24), (m.index ?? 0) + 24)}"`);
  }
  if (/\bt4c?-[\w-]+/.test(text)) out.push("run tag t4-…");
  const low = text.toLowerCase();
  for (const t of o.terms ?? []) if (t && low.includes(t.toLowerCase())) out.push(`term ${t}`);
  return out;
}
