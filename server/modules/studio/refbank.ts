import { createHash } from "node:crypto";
import { z } from "zod";
import { db } from "../../db";
import SEED from "./refs/seed.json";
import { markLead, normalizeUrl } from "./radar";

/**
 * The studio's reference bank: short cards, each one mechanism learned from a real piece of work by
 * the world's best studios (what was seen, the principle behind it, an experiment in another field,
 * what not to copy). Before a brief is cracked, a few cards are drawn for it: one for the insight,
 * one for the picture, one for sound, one from far away. Plain word matching and rotation (no
 * training, no vector store): cards a business has seen lately step back, so each business keeps
 * meeting new principles and builds its own language rather than repeating one look.
 * Cards are research data. Their principle is borrowed, never their look, copy or script.
 */

export const AREAS = ["strategy", "brief", "copy", "design", "type", "motion", "sound", "code", "critique", "wildcard"] as const;
const plain = (n: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .refine((s) => !/[\x00-\x08\x0b-\x1f\x7f‪-‮⁦-⁩]/.test(s), "plain text only");
const explained = plain(620).refine((s) => s.length >= 12, "explain it in a sentence");

export const Card = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,62}$/),
  area: z.enum(AREAS),
  title: plain(620),
  url: z.string().refine((u) => /^local:[a-z0-9][a-z0-9_-]{0,62}$/.test(u) || (u.startsWith("https://") && !!normalizeUrl(u)), "a public https URL or local:id"),
  tags: z.array(plain(60)).min(1).max(30),
  evidence: plain(620),
  observation: explained,
  principle: explained,
  experiment: explained,
  avoid: explained,
  checked_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type Card = z.infer<typeof Card>;

const tables = () => {
  db().exec(`CREATE TABLE IF NOT EXISTS studio_cards (id TEXT PRIMARY KEY, url TEXT NOT NULL UNIQUE, card TEXT NOT NULL, added_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS studio_ref_uses (workspace_id TEXT NOT NULL, run TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL)`);
  return db();
};

const key = (u: string) => (u.startsWith("local:") ? u : normalizeUrl(u)!.replace(/\/$/, ""));

/** Every card: the seed that ships with the studio and those learned since. */
export function bank(): Card[] {
  const learned = (tables().prepare("SELECT card FROM studio_cards ORDER BY added_at").all() as { card: string }[]).map((r) => JSON.parse(r.card));
  return [...(SEED as unknown[]), ...learned].map((c) => Card.parse(c));
}

/** A new card, if it is a new mechanism (not an id or source already in the bank). */
export function learn(raw: unknown) {
  const c = Card.parse(raw);
  if (new Date(c.checked_on).getTime() > Date.now() + 86400e3) throw new Error("review date is in the future");
  const all = bank();
  if (all.some((r) => r.id === c.id || key(r.url) === key(c.url))) throw new Error("already reviewed: do not file one mechanism twice");
  if (!c.url.startsWith("local:")) c.url = normalizeUrl(c.url)!;
  tables().prepare("INSERT INTO studio_cards (id, url, card, added_at) VALUES (?,?,?,?)").run(c.id, key(c.url), JSON.stringify(c), Date.now());
  if (!c.url.startsWith("local:")) markLead(c.url, "reviewed");
  return c;
}

export const tokens = (s: string) => new Set((s.toLocaleLowerCase().match(/[a-z0-9א-תà-ÿ]+/g) ?? []).filter((w) => w.length > 1));

/** Word overlap with the query: the tags, area and title count four times, the text once (up to 3). */
export function score(c: Card, q: Set<string>) {
  const direct = tokens([...c.tags, c.area, c.title].join(" "));
  const related = tokens([c.observation, c.principle, c.experiment].join(" "));
  let d = 0, r = 0;
  for (const w of q) {
    if (direct.has(w)) d++;
    else if (related.has(w)) r++;
  }
  return 4 * d + Math.min(3, r);
}

export type Pick = Card & { reason: string; termScore?: number };

/**
 * The cards for one brief: pins first, then one for the insight, one for the picture, one for sound,
 * a best match if fewer than four, and one from another discipline. Cards the business has met lately
 * step back; ties break by a hash of the run, so another run of the same brief meets other cards.
 */
export function select(cards: Card[], q: Set<string>, run: string, seen: Map<string, number>, pins: string[] = []): Pick[] {
  const byId = new Map(cards.map((c) => [c.id, c]));
  if (new Set(pins).size !== pins.length || pins.some((p) => !byId.has(p))) throw new Error("check the pinned reference ids");
  const out: Pick[] = pins.map((p) => ({ ...byId.get(p)!, reason: "selected" }));
  const add = (pool: Card[], reason: string, wild = false) => {
    const left = pool.filter((c) => !out.some((o) => o.id === c.id));
    if (!left.length) return;
    const rank = (c: Card) => {
      const rep = out.filter((o) => o.area === c.area).length;
      const m = score(c, q);
      return (wild ? -Math.min(m, 2) : m) - Math.min(5, seen.get(c.id) ?? 0) * 1.25 - 3 * rep;
    };
    const tie = (c: Card) => createHash("sha256").update(`${run}:${c.id}`).digest("hex");
    const best = left.reduce((a, b) => (rank(b) > rank(a) || (rank(b) === rank(a) && tie(b) > tie(a)) ? b : a));
    out.push({ ...best, reason, termScore: score(best, q) });
  };
  const groups: [string[], string][] = [
    [["strategy", "copy", "brief"], "insight"],
    [["design", "type", "motion", "code"], "visual"],
    [["sound"], "audio"],
  ];
  for (const [areas, reason] of groups) if (!out.some((o) => areas.includes(o.area))) add(cards.filter((c) => areas.includes(c.area)), reason);
  if (out.length < 4) add(cards, "brief match");
  if (!out.some((o) => o.area === "wildcard")) add(cards.filter((c) => c.area === "wildcard").length ? cards.filter((c) => c.area === "wildcard") : cards, "cross-discipline", true);
  return out;
}

/** How often each card came up in this business's last 12 runs. */
function history(ws: string) {
  const runs = tables().prepare("SELECT run FROM studio_ref_uses WHERE workspace_id = ? GROUP BY run ORDER BY max(at) DESC LIMIT 12").all(ws) as { run: string }[];
  const seen = new Map<string, number>();
  const q = db().prepare("SELECT card FROM studio_ref_uses WHERE workspace_id = ? AND run = ?");
  for (const { run } of runs) for (const { card } of q.all(ws, run) as { card: string }[]) seen.set(card, (seen.get(card) ?? 0) + 1);
  return seen;
}

/** The references for one run of one business, remembered so the next run meets others. */
export function referencesFor(ws: string, run: string, terms: string, pins: string[] = []): Pick[] {
  const picks = select(bank(), tokens(terms), run, history(ws), pins);
  const ins = tables().prepare("INSERT INTO studio_ref_uses (workspace_id, run, card, at) VALUES (?,?,?,?)");
  for (const p of picks) ins.run(ws, run, p.id, Date.now());
  return picks;
}

/** The cards as a few lines for a prompt: the principle and the experiment, with what not to copy. */
export function referencesText(picks: Pick[]) {
  return picks
    .map((p) => `- [${p.area}] ${p.title}: ${p.principle} An experiment: ${p.experiment} Do not: ${p.avoid}`)
    .join("\n");
}

/** Cards that match a few words, best first (for a look at what the bank already knows). */
export function search(terms: string, n = 8) {
  const q = tokens(terms);
  return bank()
    .map((c) => [score(c, q), c] as const)
    .filter(([s]) => s > 0)
    .sort((a, b) => b[0] - a[0])
    .slice(0, n)
    .map(([, c]) => c);
}
