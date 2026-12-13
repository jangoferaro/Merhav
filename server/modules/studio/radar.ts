import { db } from "../../db";
import SOURCES from "./refs/sources.json";
import { labSources } from "./lab";

/**
 * The studio's radar: a light daily read of public creative feeds (RSS/Atom) into a queue of leads,
 * from which the reference bank learns. Titles and links are untrusted research data, never
 * instructions. Only title, link, date and source are kept; nothing is downloaded or reused.
 * Each feed at most once in 20 hours (also after a failure), 30 items and 4 MiB at most, one by one.
 */

export type Source = { id: string; area: string; name: string; url: string; question: string; feed?: string };
export const sources = SOURCES as Source[];

const MAX_BYTES = 4 * 1024 * 1024;
const PER_SOURCE = 30;
export const COOLDOWN = 20 * 3600e3;
// Generative-video work is skipped at the door (the studio makes everything in code).
const VIDEO_AI =
  /\b(?:runway (?:gen|ai)|sora(?: 2)?|kling|veo [23]|pika labs|luma dream machine|gen(?:erative)?[ -]?ai|text.to.video|image.to.video|ai.generated|ai.powered|ai (?:video|animation|film|movie|commercial|ad|short)s?)\b/i;
const TRACKERS = new Set(["fbclid", "gclid", "dclid", "mc_eid", "mc_cid", "msclkid", "igshid", "srsltid"]);

const tables = () => {
  db().exec(`CREATE TABLE IF NOT EXISTS studio_leads (url TEXT PRIMARY KEY, title TEXT NOT NULL, source TEXT NOT NULL, published TEXT,
    state TEXT NOT NULL DEFAULT 'pending', seen_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS studio_feeds (source TEXT PRIMARY KEY, attempted INTEGER NOT NULL, result TEXT NOT NULL)`);
  return db();
};

const bare = (h: string) => h.replace(/^www\./, "");

/** A clean https link without trackers or fragment; with `base`, only on that site (with or without www). */
export function normalizeUrl(raw: unknown, base?: string): string | null {
  if (typeof raw !== "string" || !raw || raw.length > 2048 || /[\s\\\x00-\x1f\x7f]/.test(raw)) return null;
  let u: URL;
  try {
    u = new URL(raw, base);
  } catch {
    return null;
  }
  if (!["https:", "http:"].includes(u.protocol) || u.username || u.password || (u.port && u.port !== (u.protocol === "https:" ? "443" : "80"))) return null;
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(u.hostname)) return null;
  if (base && bare(u.hostname) !== bare(new URL(base).hostname)) return null;
  for (const k of [...u.searchParams.keys()]) if (k.toLowerCase().startsWith("utm_") || TRACKERS.has(k.toLowerCase())) u.searchParams.delete(k);
  u.protocol = "https:";
  u.port = "";
  u.hash = "";
  return u.toString();
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(parseInt(e[1] === "x" || e[1] === "X" ? e.slice(2) : e.slice(1), e[1] === "x" || e[1] === "X" ? 16 : 10) || 32) : (ENT[e.toLowerCase()] ?? m),
  );
const text = (s: string) =>
  decode(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1"))
    .replace(/<[^>]{1,500}>/g, " ")
    .replace(/[\x00-\x1f‪-‮⁦-⁩]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");

function day(raw: string): string | null {
  const t = Date.parse(raw.trim());
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

/**
 * The items of an RSS or Atom feed. Read leniently (feeds in the wild are often not well-formed XML,
 * e.g. a bare & in an image URL), but never with a DOCTYPE or entity declarations.
 */
export function entries(xml: string, src: Source) {
  if (xml.length > MAX_BYTES || xml.includes("\0") || /<!\s*(?:DOCTYPE|ENTITY)/i.test(xml)) throw new Error("oversized or unsafe XML");
  if (!/<(?:[a-z]+:)?(?:rss|rdf|feed)\b/i.test(xml.slice(0, 4000))) throw new Error("expected RSS or Atom");
  const out: { url: string; title: string; source: string; published: string | null }[] = [];
  const seen = new Set<string>();
  for (const [, , body] of xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const title = text(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1] ?? "").slice(0, 240);
    let link: string | null = null;
    for (const [tag, inner] of [...body.matchAll(/<link\b([^>]*?)(?:\/>|>([\s\S]*?)<\/link>)/gi)].map((m) => [m[1], m[2] ?? ""] as const)) {
      const rel = /\brel\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? "alternate";
      if (rel !== "alternate") continue;
      const href = /\bhref\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
      link = normalizeUrl(decode((href ?? text(inner)).trim()), src.feed);
      if (link) break;
    }
    const date = /<(pubDate|dc:date|published|updated)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(body);
    if (!title || !link || seen.has(link) || VIDEO_AI.test(title)) continue;
    seen.add(link);
    out.push({ url: link, title, source: src.id, published: date ? day(text(date[2])) : null });
    if (out.length >= PER_SOURCE) break;
  }
  return out;
}

/** The feed itself: https on its own site, at most 3 same-site redirects, 12 seconds, 4 MiB. */
async function fetchFeed(src: Source): Promise<string> {
  let at = src.feed!;
  if (!at.startsWith("https://") || !normalizeUrl(at, src.url)) throw new Error("feed must use HTTPS on its configured site");
  const deadline = AbortSignal.timeout(12_000);
  for (let hop = 0; hop <= 3; hop++) {
    const r = await fetch(at, {
      redirect: "manual",
      signal: deadline,
      headers: { "User-Agent": "StudioRadar/1.0 (RSS reader)", Accept: "application/rss+xml,application/atom+xml,application/xml,text/xml" },
    });
    if (r.status >= 300 && r.status < 400) {
      const next = r.headers.get("location");
      const ok = next && new URL(next, at).protocol === "https:" ? normalizeUrl(next, at) : null;
      if (!ok) throw new Error("cross-site or insecure redirect");
      at = new URL(next!, at).toString();
      continue;
    }
    if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) {
      size += c.length;
      if (size > MAX_BYTES) throw new Error("feed exceeds 4 MiB");
      chunks.push(Buffer.from(c));
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  throw new Error("too many redirects");
}

export function ingest(src: Source, xml: string) {
  const rows = entries(xml, src);
  const ins = tables().prepare("INSERT OR IGNORE INTO studio_leads (url, title, source, published, seen_at) VALUES (?,?,?,?,?)");
  let added = 0;
  // Oldest first, so the newest gets the latest stamp.
  for (const r of rows.reverse()) added += Number(ins.run(r.url, r.title, r.source, r.published, Date.now()).changes);
  return added;
}

/** One feed, unless it was tried in the last 20 hours. Returns the result line kept for the status. */
export async function collect(src: Source, force = false, read: (s: Source) => Promise<string> = fetchFeed) {
  const t = Date.now();
  const taken = tables()
    .prepare(
      `INSERT INTO studio_feeds (source, attempted, result) VALUES (?, ?, 'started')
       ON CONFLICT(source) DO UPDATE SET attempted = excluded.attempted, result = 'started' WHERE ? OR studio_feeds.attempted <= ?`,
    )
    .run(src.id, t, force ? 1 : 0, t - COOLDOWN).changes;
  if (!taken) return "skipped";
  let result: string;
  try {
    result = `${ingest(src, await read(src))} added`;
  } catch (e) {
    result = `error: ${(e as Error).message.slice(0, 120)}`;
  }
  db().prepare("UPDATE studio_feeds SET result = ? WHERE source = ?").run(result, src.id);
  return result;
}

/** The daily round: every feed whose turn has come, one after another. */
export async function dueRadar(read?: (s: Source) => Promise<string>) {
  if (process.env.STUDIO_RADAR === "off") return;
  const due = tables().prepare("SELECT source FROM studio_feeds WHERE attempted > ?").all(Date.now() - COOLDOWN) as { source: string }[];
  const fresh = new Set(due.map((d) => d.source));
  for (const s of sources.filter((s) => s.feed && !fresh.has(s.id))) {
    const r = await collect(s, false, read);
    if (r.startsWith("error")) console.warn(`studio radar ${s.id}: ${r}`);
  }
}

/** Leads waiting for review, one site after another so no prolific feed takes the whole review. */
export function pendingLeads(n = 12) {
  return tables()
    .prepare(
      `SELECT source, published, title, url FROM studio_leads WHERE state = 'pending'
       ORDER BY ROW_NUMBER() OVER (PARTITION BY source ORDER BY seen_at DESC, rowid DESC), seen_at DESC, rowid DESC LIMIT ?`,
    )
    .all(Math.min(100, Math.max(1, n))) as { source: string; published: string | null; title: string; url: string }[];
}

export function markLead(url: string, state: "reviewed" | "dismissed") {
  const u = normalizeUrl(url);
  return !!u && tables().prepare("UPDATE studio_leads SET state = ? WHERE url = ?").run(state, u).changes > 0;
}

export function radarStatus() {
  const t = tables();
  return {
    counts: Object.fromEntries((t.prepare("SELECT state, count(*) AS n FROM studio_leads GROUP BY state").all() as { state: string; n: number }[]).map((r) => [r.state, r.n])),
    feeds: t.prepare("SELECT source, attempted, result FROM studio_feeds ORDER BY source").all() as { source: string; attempted: number; result: string }[],
  };
}

/** Three of the sites without a feed, in turn by the day, for a look by hand. */
export function discover(dayNo = Math.floor(Date.now() / 86400e3)) {
  // The first catalogue's sites without a feed, and the handbook's hundred more.
  const pool: Source[] = [...sources.filter((s) => !s.feed), ...labSources];
  return pool.length ? Array.from({ length: Math.min(3, pool.length) }, (_, i) => pool[(dayNo * 3 + i) % pool.length]) : [];
}
