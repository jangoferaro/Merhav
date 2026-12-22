import dns from "node:dns/promises";
import { z } from "zod";
import { db, now, logActivity } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import { assertFeature } from "../plans";
import { wsText } from "../locale";
import { isPlatformHost } from "./site";
import { isDesigned, publishSite } from "./siteInspect";
import { notifyOwner } from "./ownerline";
import { getBookingSettings } from "./booking";
import { rateLimit } from "../auth";

/**
 * The business's own domain, connected for them. The owner bought it (or has had it for years) and
 * only gives us its name. We do the rest:
 *  - decide the address: www.<domain>, or, when a website already lives on it, a subdomain
 *    (book.<domain>) so nothing they have breaks;
 *  - attach it to our service on Railway (public API), which issues the certificate;
 *  - find who runs the domain's DNS (from its name servers) and write the exact records, as steps
 *    for that provider and as a ready message the owner forwards to the provider's support (or that
 *    Nirit reads to them on the phone);
 *  - watch until it works, tell the owner when it is live, and remind them once if it stalls.
 * Without a Railway token the records point at DOMAIN_CNAME_TARGET and the platform admin attaches
 * the domain by hand (logged).
 */

// ---- Names ------------------------------------------------------------------------------------

const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
// Second-level suffixes under which a registrable name has three labels (studio.co.il).
const TWO_LEVEL = new Set(["co.il", "org.il", "net.il", "ac.il", "gov.il", "muni.il", "k12.il", "idf.il", "co.uk", "org.uk", "me.uk", "com.au", "net.au", "org.au", "co.nz", "com.br", "co.za"]);

export function cleanDomain(input: string) {
  return input
    .toLowerCase()
    .trim()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
}

/** The registrable name of a host: studio.co.il for www.studio.co.il, studio.it for book.studio.it. */
export function baseDomain(host: string) {
  const parts = host.split(".");
  const n = TWO_LEVEL.has(parts.slice(-2).join(".")) ? 3 : 2;
  return parts.slice(-n).join(".");
}

// ---- Who runs the DNS -------------------------------------------------------------------------

type Provider = { key: string; name: string };
const PROVIDERS: [RegExp, Provider][] = [
  [/cloudflare\.com$/, { key: "cloudflare", name: "Cloudflare" }],
  [/domaincontrol\.com$/, { key: "godaddy", name: "GoDaddy" }],
  [/wixdns\.net$/, { key: "wix", name: "Wix" }],
  [/registrar-servers\.com$/, { key: "namecheap", name: "Namecheap" }],
  [/googledomains\.com$|squarespacedns\.com$/, { key: "squarespace", name: "Squarespace (Google Domains)" }],
  [/awsdns/, { key: "aws", name: "Amazon Route 53" }],
  [/ui-dns\.|ionos/, { key: "ionos", name: "IONOS" }],
  [/hostinger|dns-parking\.com$/, { key: "hostinger", name: "Hostinger" }],
  [/livedns\.co\.il$/, { key: "livedns", name: "LiveDNS" }],
  [/domainthenet|dtnt\./, { key: "domainthenet", name: "Domain The Net" }],
  [/upress/, { key: "upress", name: "uPress" }],
  [/technorail\.com$|aruba\.it$/, { key: "aruba", name: "Aruba" }],
  [/register\.it$/, { key: "registerit", name: "Register.it" }],
  [/ovh\.(?:net|com|ca)$|anycast\.me$/, { key: "ovh", name: "OVHcloud" }],
  [/siteground/, { key: "siteground", name: "SiteGround" }],
  [/shopify/, { key: "shopify", name: "Shopify" }],
  [/wordpress\.com$/, { key: "wordpress", name: "WordPress.com" }],
];

type Lookups = {
  ns: (name: string) => Promise<string[]>;
  cname: (name: string) => Promise<string[]>;
  a: (name: string) => Promise<string[]>;
  /** Whether a real website answers on this host (a registrar's parking page does not count). */
  site: (host: string) => Promise<boolean>;
  /** Whether https://<from>/ ends up on https://<to>/ (the bare name forwarding to www). */
  redirects: (from: string, to: string) => Promise<boolean>;
};

// Pages registrars and parking services put on a domain nobody has built yet.
const PARKED = /domain (?:is )?(?:parked|for sale)|this domain (?:is|has been|may be)|buy this domain|parked (?:free|domain)|sedoparking|parkingcrew|bodis\.com|afternic|dan\.com|hugedomains|domain-parking|דומיין זה|הדומיין (?:רשום|נרשם|למכירה)|האתר בבנייה|בקרוב|under construction|coming soon|dominio (?:registrato|in vendita)|questo dominio è stato registrato|sito in costruzione|in costruzione|pagina in allestimento|sito in manutenzione|default web site page|welcome to nginx|it works!/i;
export const looksParked = (html: string) => html.replace(/<[^<>]+>/g, " ").trim().length < 400 || PARKED.test(html);
const realLookups: Lookups = {
  ns: (n) => dns.resolveNs(n).catch(() => []),
  cname: (n) => dns.resolveCname(n).catch(() => []),
  a: (n) => dns.resolve4(n).catch(() => []),
  // Through safeFetch: only public addresses (checked at connect time), redirects re-checked.
  site: async (host) => {
    const { safeFetch } = await import("../safeFetch");
    for (const scheme of ["https", "http"]) {
      try {
        const r = await safeFetch(`${scheme}://${host}/`, { maxBytes: 200_000, accept: "text/html" });
        if (r.status >= 400 || !/text\/html/.test(r.type) || isPlatformHost(new URL(r.url).hostname)) return false;
        return !looksParked(r.body.toString("utf8"));
      } catch {
        /* try plain http, then give up */
      }
    }
    return false;
  },
  redirects: async (from, to) => {
    const { safeFetch } = await import("../safeFetch");
    try {
      const r = await safeFetch(`https://${from}/`, { maxBytes: 50_000 });
      return new URL(r.url).hostname === to;
    } catch {
      return false;
    }
  },
};
let lookups = realLookups;
/** Tests replace DNS and the web. */
export function setDomainLookups(l: Partial<Lookups> | null) {
  lookups = l ? { ...realLookups, ...l } : realLookups;
}

export async function dnsProvider(base: string): Promise<Provider | null> {
  const ns = (await lookups.ns(base)).map((x) => x.toLowerCase().replace(/\.$/, ""));
  for (const n of ns) for (const [re, p] of PROVIDERS) if (re.test(n)) return p;
  if (ns.length) return { key: "other", name: baseDomain(ns[0]) };
  return null;
}

// ---- Railway (public API) ---------------------------------------------------------------------

const RAILWAY_API = "https://backboard.railway.com/graphql/v2";
type Fetch = typeof fetch;
let railwayFetch: Fetch | null = null;
/** Tests replace the Railway API. */
export function setRailwayFetch(f: Fetch | null) {
  railwayFetch = f;
  fieldCache = null;
}

/** A workspace or account token (RAILWAY_API_TOKEN) or a project token (RAILWAY_PROJECT_TOKEN); the ids Railway gives the running service. */
export const railwayReady = () =>
  Boolean((process.env.RAILWAY_API_TOKEN || process.env.RAILWAY_PROJECT_TOKEN) && process.env.RAILWAY_PROJECT_ID && process.env.RAILWAY_ENVIRONMENT_ID && process.env.RAILWAY_SERVICE_ID) &&
  (!process.env.VITEST || railwayFetch !== null);

async function railway<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.RAILWAY_API_TOKEN) headers.Authorization = `Bearer ${process.env.RAILWAY_API_TOKEN}`;
  else headers["Project-Access-Token"] = process.env.RAILWAY_PROJECT_TOKEN ?? "";
  const res = await (railwayFetch ?? fetch)(RAILWAY_API, { method: "POST", headers, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(20_000) });
  const body = (await res.json().catch(() => ({}))) as { data?: T; errors?: { message: string }[] };
  if (!res.ok || body.errors?.length || !body.data) throw new Error(`railway: ${body.errors?.map((e) => e.message).join("; ") || res.status}`);
  return body.data;
}

// The status fields are read from the schema itself (introspection), so a renamed or new field
// never breaks the query; the fallback is the set every version has had.
const WANT_STATUS = ["verified", "certificateStatus", "verificationToken"];
const WANT_RECORD = ["hostlabel", "fqdn", "zone", "recordType", "purpose", "requiredValue", "currentValue", "status"];
let fieldCache: string | null = null;
async function statusSelection() {
  if (fieldCache) return fieldCache;
  type F = { name: string; type: { name: string | null; ofType: { name: string | null; ofType: { name: string | null; ofType: { name: string | null } | null } | null } | null } };
  const typeName = (f: F) => f.type.name ?? f.type.ofType?.name ?? f.type.ofType?.ofType?.name ?? f.type.ofType?.ofType?.ofType?.name ?? "";
  const fields = async (name: string) =>
    (await railway<{ __type: { fields: F[] } | null }>(`query($n: String!) { __type(name: $n) { fields { name type { name ofType { name ofType { name ofType { name } } } } } } }`, { n: name })).__type?.fields ?? [];
  try {
    const status = await fields("CustomDomainStatus");
    const rec = status.find((f) => f.name === "dnsRecords");
    const recFields = rec ? (await fields(typeName(rec))).map((f) => f.name) : [];
    const have = status.map((f) => f.name);
    const r = WANT_RECORD.filter((f) => recFields.includes(f));
    fieldCache = `${WANT_STATUS.filter((f) => have.includes(f)).join(" ")} dnsRecords { ${r.length ? r.join(" ") : "hostlabel recordType requiredValue currentValue status"} }`;
  } catch {
    fieldCache = "dnsRecords { hostlabel recordType requiredValue currentValue status }";
  }
  return fieldCache;
}

type RailwayRecord = { hostlabel?: string; fqdn?: string; zone?: string; recordType?: string; purpose?: string; requiredValue?: string; currentValue?: string; status?: string };
type RailwayStatus = { verified?: boolean; certificateStatus?: string; verificationToken?: string; dnsRecords?: RailwayRecord[] };
type RailwayDomain = { id: string; domain: string; status: RailwayStatus };

async function attachDomain(host: string): Promise<RailwayDomain> {
  const sel = await statusSelection();
  const d = await railway<{ customDomainCreate: RailwayDomain }>(
    `mutation($input: CustomDomainCreateInput!) { customDomainCreate(input: $input) { id domain status { ${sel} } } }`,
    { input: { domain: host, projectId: process.env.RAILWAY_PROJECT_ID, environmentId: process.env.RAILWAY_ENVIRONMENT_ID, serviceId: process.env.RAILWAY_SERVICE_ID } }
  );
  return d.customDomainCreate;
}

async function railwayStatus(id: string): Promise<RailwayDomain> {
  const sel = await statusSelection();
  const d = await railway<{ customDomain: RailwayDomain }>(`query($id: String!, $p: String!) { customDomain(id: $id, projectId: $p) { id domain status { ${sel} } } }`, {
    id,
    p: process.env.RAILWAY_PROJECT_ID,
  });
  return d.customDomain;
}

async function detachDomain(id: string) {
  await railway(`mutation($id: String!) { customDomainDelete(id: $id) }`, { id });
}

// ---- The records the owner's provider adds ----------------------------------------------------

export type DnsRecord = { type: string; name: string; value: string; ok: boolean };

/** Railway's records as the provider's form wants them: the name relative to the domain ("www", "@"). */
export function recordsFrom(host: string, s: RailwayStatus): DnsRecord[] {
  const base = baseDomain(host);
  const rel = (fqdn: string) => (fqdn === base ? "@" : fqdn.endsWith(`.${base}`) ? fqdn.slice(0, -base.length - 1) : fqdn);
  const label = rel(host);
  const out: DnsRecord[] = (s.dnsRecords ?? []).map((r) => {
    const fqdn = r.fqdn || (r.hostlabel ? `${r.hostlabel}.${r.zone || base}` : r.zone || host);
    return {
      type: (r.recordType ?? "CNAME").replace(/^DNS_RECORD_TYPE_/, ""),
      name: rel(fqdn.replace(/\.$/, "")),
      value: (r.requiredValue ?? "").replace(/\.$/, ""),
      ok: /PROPAGATED/.test(r.status ?? ""),
    };
  });
  // Ownership: a TXT record, when Railway gives the token apart from the routing records.
  if (s.verificationToken && !out.some((r) => r.type === "TXT")) {
    const value = s.verificationToken.startsWith("railway-verify=") ? s.verificationToken : `railway-verify=${s.verificationToken}`;
    out.push({ type: "TXT", name: label === "@" ? "_railway-verify" : `_railway-verify.${label}`, value, ok: Boolean(s.verified) });
  }
  return out;
}

const manualTarget = () => {
  if (process.env.DOMAIN_CNAME_TARGET) return process.env.DOMAIN_CNAME_TARGET;
  try {
    return new URL(ENV.publicUrl).hostname;
  } catch {
    return "";
  }
};

// ---- State --------------------------------------------------------------------------------------

type Row = {
  workspace_id: string;
  host: string;
  base: string;
  /** www: the page is the domain's site; sub: they named a subdomain; keep: a website lives on the domain, so a subdomain. */
  mode: "www" | "sub" | "keep";
  provider: string;
  rid: string;
  /** The bare name, attached too where the provider can point it at us (Cloudflare). */
  rid2: string;
  /** www mode without rid2: the bare name forwards to www (checked over https). */
  bare_ok: number;
  records: string;
  status: "pending" | "live" | "waiting";
  started_at: number;
  checked_at: number;
  reminded: number;
  live_at: number;
  error: string;
};

const row = (ws: string) => (db().prepare("SELECT * FROM site_domains WHERE workspace_id = ?").get(ws) as Row | undefined) ?? null;

/** Places on the service for businesses' domains (Railway: 20 a service on Pro, two of them ours). */
const domainLimit = () => Number(process.env.DOMAIN_LIMIT || 18);
const placesUsed = () => (db().prepare("SELECT (SELECT COUNT(*) FROM site_domains WHERE rid <> '') + (SELECT COUNT(*) FROM site_domains WHERE rid2 <> '') AS n").get() as { n: number }).n;

export function domainView(ws: string) {
  const r = row(ws);
  if (!r) return null;
  const provider = JSON.parse(r.provider || "null") as Provider | null;
  const records = JSON.parse(r.records || "[]") as DnsRecord[];
  return {
    host: r.host,
    base: r.base,
    mode: r.mode,
    provider: provider?.name ?? "",
    providerKey: provider?.key ?? "",
    records,
    /** www.<domain>: the bare name should forward to it at the provider (unless we attached it too). */
    forwardBare: r.mode === "www" && !r.rid2,
    bareOk: r.mode !== "www" || Boolean(r.rid2) || Boolean(r.bare_ok),
    status: r.status,
    since: r.started_at,
    liveAt: r.live_at || null,
    message: r.status === "live" ? "" : forwardMessage(ws, r, records, provider),
  };
}

/** The ready message to the provider's support: what to add, exactly. The owner only forwards it. */
function forwardMessage(ws: string, r: Row, records: DnsRecord[], provider: Provider | null) {
  const lines = records.map((x) => `${x.type}  ${x.name}  →  ${x.value}`).join("\n");
  return wsText(ws, r.mode === "www" ? (r.rid2 ? "domain.forwardBoth" : "domain.forwardWww") : "domain.forwardSub", {
    provider: provider && provider.key !== "other" ? provider.name : wsText(ws, "domain.yourProvider"),
    domain: r.base,
    host: r.host,
    records: lines,
  });
}

/**
 * Connects a domain: decides the address, attaches it, writes the records. `keepSite` true keeps
 * an existing website on the domain (a subdomain for the page), false puts the page on www (the
 * owner asked for it to replace the old site); left out, we look whether a website answers there.
 */
export async function connectDomain(ws: string, input: string, opts: { keepSite?: boolean } = {}) {
  assertFeature(ws, "customDomain");
  // Each try attaches and detaches at Railway: a few a day are plenty.
  if (!rateLimit(`domain:${ws}`, Number(process.env.DOMAIN_TRIES_PER_DAY) || 6, 864e5)) throw new UserError("err.tooManyAttempts", undefined, 429);
  const name = cleanDomain(input);
  if (!DOMAIN_RE.test(name) || isPlatformHost(name)) throw new UserError("err.siteDomain");
  const base = baseDomain(name);
  const asked = name.replace(/^www\./, "");
  let host: string;
  let mode: Row["mode"];
  if (asked !== base) {
    // They named a subdomain themselves.
    host = asked;
    mode = "sub";
  } else {
    const hasSite = opts.keepSite ?? ((await lookups.site(base)) || (await lookups.site(`www.${base}`)));
    if (hasSite) {
      const label = getBookingSettings(ws).settings.enabled ? "book" : "page";
      host = `${label}.${base}`;
      mode = "keep";
    } else {
      host = `www.${base}`;
      mode = "www";
    }
  }
  const taken = db().prepare("SELECT workspace_id FROM site_domains WHERE host = ? AND workspace_id <> ?").get(host, ws);
  if (taken) throw new UserError("err.siteTaken", undefined, 409);
  await removeDomain(ws, { keepSetting: true });
  const provider = await dnsProvider(base);
  let rid = "";
  let records: DnsRecord[];
  let status: Row["status"] = "pending";
  let error = "";
  const used = placesUsed();
  let attached: RailwayDomain | null = null;
  if (railwayReady() && used < domainLimit()) {
    try {
      attached = await attachDomain(host);
    } catch (e) {
      // Railway said no for now: it waits, and the scheduler tries again.
      console.error("domains: attach", host, (e as Error).message);
    }
  }
  let rid2 = "";
  if (attached) {
    rid = attached.id;
    records = recordsFrom(host, attached.status);
    // Cloudflare points a bare name at another name (CNAME flattening): attach it too, no forwarding needed.
    if (mode === "www" && provider?.key === "cloudflare" && used + 1 < domainLimit()) {
      try {
        const bare = await attachDomain(base);
        rid2 = bare.id;
        records = [...records, ...recordsFrom(base, bare.status)];
      } catch (e) {
        console.error("domains: attach", base, (e as Error).message);
      }
    }
  } else {
    if (railwayReady() && used >= domainLimit()) {
      // Every place is taken: the admin asks Railway for more (or moves to Cloudflare for SaaS).
      status = "waiting";
      error = "domain limit";
      console.error(`domains: limit of ${domainLimit()} reached; ${host} is waiting. Ask Railway to raise it, then set DOMAIN_LIMIT.`);
    } else if (railwayReady()) {
      status = "waiting";
      error = "attach failed";
    } else {
      console.error(`domains: no RAILWAY_API_TOKEN; attach ${host} to the service by hand.`);
    }
    records = [{ type: "CNAME", name: host.slice(0, -base.length - 1), value: manualTarget(), ok: false }];
  }
  db()
    .prepare(
      `INSERT INTO site_domains (workspace_id, host, base, mode, provider, rid, rid2, bare_ok, records, status, started_at, checked_at, reminded, live_at, error) VALUES (?,?,?,?,?,?,?,0,?,?,?,?,0,0,?)
       ON CONFLICT(workspace_id) DO UPDATE SET host=excluded.host, base=excluded.base, mode=excluded.mode, provider=excluded.provider, rid=excluded.rid, rid2=excluded.rid2, bare_ok=0, records=excluded.records, status=excluded.status, started_at=excluded.started_at, checked_at=excluded.checked_at, reminded=0, live_at=0, error=excluded.error`
    )
    .run(ws, host, base, mode, JSON.stringify(provider), rid, rid2, JSON.stringify(records), status, now(), now(), error);
  // The page answers on that host (and on the bare name when it is www).
  try {
    // A page our designer laid out goes online through its check (below); any other, right away.
    db().prepare(`UPDATE workspaces SET custom_domain = ?${isDesigned(ws) ? "" : ", site_enabled = 1"} WHERE id = ?`).run(host.replace(/^www\./, ""), ws);
  } catch {
    db().prepare("DELETE FROM site_domains WHERE workspace_id = ?").run(ws);
    for (const id of [rid, rid2]) if (id) await detachDomain(id).catch(() => {});
    throw new UserError("err.siteTaken", undefined, 409);
  }
  logActivity(ws, "site", wsText(ws, "domain.activity", { host }), {});
  if (isDesigned(ws)) void publishSite(ws).done;
  return domainView(ws)!;
}

/** Disconnects: off Railway, and (unless replaced right away) off the page settings. */
export async function removeDomain(ws: string, opts: { keepSetting?: boolean } = {}) {
  const r = row(ws);
  for (const id of [r?.rid, r?.rid2]) {
    if (!id || !railwayReady()) continue;
    try {
      await detachDomain(id);
    } catch (e) {
      console.error("domains: detach", r!.host, (e as Error).message);
    }
  }
  db().prepare("DELETE FROM site_domains WHERE workspace_id = ?").run(ws);
  if (!opts.keepSetting) db().prepare("UPDATE workspaces SET custom_domain = NULL WHERE id = ?").run(ws);
}

/** Looks again (Railway's view of the records and the certificate, or DNS itself without Railway). */
export async function checkDomain(ws: string) {
  const r = row(ws);
  if (!r) return null;
  if (r.status === "live") {
    // Live on www: is the bare name forwarding yet (over https)?
    if (r.mode === "www" && !r.rid2 && !r.bare_ok && (await lookups.redirects(r.base, r.host))) {
      db().prepare("UPDATE site_domains SET bare_ok = 1 WHERE workspace_id = ?").run(ws);
    }
    db().prepare("UPDATE site_domains SET checked_at = ? WHERE workspace_id = ?").run(now(), ws);
    return domainView(ws);
  }
  let live = false;
  let records = JSON.parse(r.records) as DnsRecord[];
  if (r.rid && railwayReady()) {
    const ready = (d: RailwayDomain, host: string) => {
      const recs = recordsFrom(host, d.status);
      const cert = d.status.certificateStatus ?? "";
      return { recs, ok: recs.every((x) => x.ok) && (d.status.verified ?? true) && (!cert || /VALID|ISSUED/.test(cert)) };
    };
    const main = ready(await railwayStatus(r.rid), r.host);
    const bare = r.rid2 ? ready(await railwayStatus(r.rid2), r.base) : null;
    records = [...main.recs, ...(bare?.recs ?? [])];
    live = main.ok && (!bare || bare.ok);
  } else if (r.status === "waiting" && railwayReady()) {
    // A place may have opened.
    if (placesUsed() < domainLimit()) {
      const d = await attachDomain(r.host);
      records = recordsFrom(r.host, d.status);
      db().prepare("UPDATE site_domains SET rid = ?, status = 'pending', error = '' WHERE workspace_id = ?").run(d.id, ws);
    }
  } else {
    const target = manualTarget();
    const cn = (await lookups.cname(r.host)).map((x) => x.toLowerCase().replace(/\.$/, ""));
    records = records.map((x) => ({ ...x, ok: cn.includes(x.value.toLowerCase()) }));
    live = Boolean(target) && cn.includes(target.toLowerCase());
  }
  db().prepare("UPDATE site_domains SET records = ?, checked_at = ? WHERE workspace_id = ?").run(JSON.stringify(records), now(), ws);
  if (live) {
    const bareOk = r.mode === "www" && !r.rid2 ? await lookups.redirects(r.base, r.host) : true;
    db().prepare("UPDATE site_domains SET status = 'live', live_at = ?, bare_ok = ? WHERE workspace_id = ?").run(now(), bareOk ? 1 : 0, ws);
    // The domain points at us: it's proven theirs, so it counts toward one trial per business. (Not
    // before: typing a domain proves nothing, and anyone could spoil another business's trial.)
    (await import("./trial")).noteIdentity(ws, "site", r.base);
    logActivity(ws, "site", wsText(ws, "domain.liveActivity", { host: r.host }), {});
    await notifyOwner(ws, wsText(ws, r.mode === "www" ? "domain.liveWww" : "domain.liveSub", { host: r.host, domain: r.base }));
  }
  return domainView(ws);
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** The scheduler: look often at first, then less; remind the owner once after a day, once more after three. */
export async function dueDomains() {
  const rows = db().prepare("SELECT * FROM site_domains WHERE status <> 'live' OR (mode = 'www' AND rid2 = '' AND bare_ok = 0)").all() as Row[];
  for (const r of rows) {
    if (r.status === "live") {
      // The page works on www; the bare name does not forward yet. Look every six hours for two weeks, and ask once.
      if (now() - r.live_at > 14 * DAY || now() - r.checked_at < 6 * HOUR) continue;
      try {
        const v = await checkDomain(r.workspace_id);
        if (!v?.bareOk && r.reminded < 9 && now() - r.live_at > DAY) {
          db().prepare("UPDATE site_domains SET reminded = 9 WHERE workspace_id = ?").run(r.workspace_id);
          await notifyOwner(r.workspace_id, wsText(r.workspace_id, "domain.bareMissing", { host: r.host, domain: r.base }));
        }
      } catch (e) {
        console.error("domains:", r.base, (e as Error).message);
      }
      continue;
    }
    const age = now() - r.started_at;
    const every = age < 2 * HOUR ? 5 * MIN : age < 3 * DAY ? 30 * MIN : 6 * HOUR;
    // Never pointed here in 30 days: let the name go, so nobody holds a domain they don't control.
    if (age > 30 * DAY) {
      await removeDomain(r.workspace_id).catch((e) => console.error("domains: release", r.host, (e as Error).message));
      logActivity(r.workspace_id, "domain", wsText(r.workspace_id, "domain.released", { host: r.host }));
      continue;
    }
    if (now() - r.checked_at < every) continue;
    try {
      const v = await checkDomain(r.workspace_id);
      if (v?.status === "live" || r.status === "waiting") continue;
      if ((r.reminded === 0 && age > DAY) || (r.reminded === 1 && age > 3 * DAY)) {
        db().prepare("UPDATE site_domains SET reminded = reminded + 1 WHERE workspace_id = ?").run(r.workspace_id);
        await notifyOwner(r.workspace_id, wsText(r.workspace_id, r.reminded === 0 ? "domain.remind" : "domain.remindCall", { host: r.host, provider: v?.provider || r.base, assistant: wsText(r.workspace_id, "errand.assistant") }) + `\n\n${v?.message ?? ""}`);
      }
    } catch (e) {
      console.error("domains:", r.host, (e as Error).message);
    }
  }
}

/** Where we send a business to buy a domain (DOMAIN_BUY_URL_HE / _IT): the registrar we chose, so everything after works. */
export function domainBuyLink(ws: string) {
  const it = db().prepare("SELECT locale FROM workspaces WHERE id = ?").get(ws) as { locale: string } | undefined;
  return (it?.locale === "it" ? process.env.DOMAIN_BUY_URL_IT : process.env.DOMAIN_BUY_URL_HE) || "";
}

// ---- The team's tools ---------------------------------------------------------------------------

/**
 * 7B F22: whether our side can make the domain live by itself. When it cannot (no Railway token, every
 * place taken, the attach refused), the owner is not sent to do DNS work as if it will just work.
 */
async function sideReady(ws: string, status: string) {
  const error = (db().prepare("SELECT error FROM site_domains WHERE workspace_id = ?").get(ws) as { error: string } | undefined)?.error ?? "";
  if (status === "live") return { ok: true as const };
  const { recordAction } = await import("../actionResults");
  if (!railwayReady()) {
    recordAction({ workspaceId: ws, kind: "domain.connect", status: "BLOCKED", failure: "not_connected", reason: "the platform cannot attach domains automatically here (no Railway token)", recovery: "the team attaches it by hand first; only then the owner forwards the message", needsHuman: true, idemKey: `domain:${ws}:manual` });
    return { ok: false as const, next: "Our side is not ready to connect this domain automatically yet: the team has to attach it first. Do NOT give the owner the message to forward yet and do not promise a time. Tell them the team is setting it up and that you will come back to them when they need to do something." };
  }
  if (status === "waiting") {
    const full = error === "domain limit";
    recordAction({ workspaceId: ws, kind: "domain.connect", status: "BLOCKED", failure: full ? "over_budget" : "temporary", reason: full ? "every domain place on our side is taken" : "attaching the domain was refused for now", recovery: "tried again automatically; the team is told", needsHuman: full, idemKey: `domain:${ws}:waiting` });
    return { ok: false as const, next: "Our side is not ready to attach this domain yet (it is waiting and tried again automatically). Do NOT give the owner the message to forward yet; tell them it is waiting on our side, not on them, and that they will be told when they need to do something." };
  }
  return { ok: true as const };
}

export function domainTools(ws: string) {
  return [
    {
      name: "connect_domain",
      description:
        "Connect the business's own domain (one they already bought) to its page. We decide the address (www.<domain>, or book.<domain> when a website already lives on the domain), attach it, and get the exact records plus a ready message the owner forwards to their domain provider's support. " +
        "Never explain DNS to the owner: send them the ready message to forward, from the e-mail address registered with their provider (so the provider can verify it is them). Their assistant can call the provider to find out exactly what is needed, but cannot promise to get it done on the call. If they have no domain yet, give them the link to buy one (domain_buy_link) and ask for its name.",
      schema: z.object({ domain: z.string().min(4).max(253), keep_existing_site: z.boolean().optional() }),
      inputSchema: {
        type: "object",
        properties: {
          domain: { type: "string", description: "The domain as the owner wrote it" },
          keep_existing_site: { type: "boolean", description: "true to keep a website already on the domain (page on a subdomain), false when the owner says the page should replace the old site; leave out to decide by looking (a registrar's parking page is not a website)" },
        },
        required: ["domain"],
      },
      run: async ({ domain, keep_existing_site }: { domain: string; keep_existing_site?: boolean }) => {
        const v = await connectDomain(ws, domain, { keepSite: keep_existing_site });
        const side = await sideReady(ws, v.status);
        return JSON.stringify({
          address: `https://${v.host}`,
          why:
            v.mode === "keep"
              ? "A website already lives on the domain, so the page gets its own address there and nothing breaks. If the owner wants the page to replace the old site, call again with keep_existing_site false."
              : v.mode === "sub"
                ? "The address the owner asked for."
                : "The page will be the domain's website.",
          domain_buy_link: domainBuyLink(ws) || undefined,
          provider: v.provider || "unknown",
          status: v.status,
          message_to_forward: side.ok ? v.message : undefined,
          next: side.ok ? "Send the owner the message to forward to their provider, as is, in a separate message. We watch and tell them when it is live (usually within hours)." : side.next,
        });
      },
    },
    {
      name: "domain_status",
      description: "Whether the business's own domain works yet, which records are still missing, and the ready message to forward to the provider.",
      schema: z.object({}),
      inputSchema: { type: "object", properties: {} },
      run: async () => {
        const v = await checkDomain(ws);
        if (!v) return "No domain connected yet.";
        const side = await sideReady(ws, v.status);
        return JSON.stringify({ address: `https://${v.host}`, status: v.status, provider: v.provider, missing: v.records.filter((r) => !r.ok), message_to_forward: (side.ok && v.message) || undefined, ...(side.ok ? {} : { next: side.next }) });
      },
    },
  ] as unknown as import("../llm").ToolImpl[];
}
