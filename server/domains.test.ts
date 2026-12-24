import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, openDb, setDb } from "./db";

setDb(openDb(":memory:"));
Object.assign(process.env, { RAILWAY_API_TOKEN: "t", RAILWAY_PROJECT_ID: "p", RAILWAY_ENVIRONMENT_ID: "e", RAILWAY_SERVICE_ID: "s" });
const notified: string[] = [];
vi.mock("./modules/ownerline", async (orig) => ({ ...(await orig<object>()), notifyOwner: async (_ws: string, text: string) => void notified.push(text) }));
const d = await import("./modules/domains");

db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו גל','he','pro',0), ('x','אחר','he','pro',0), ('f','חינם','he','free',0)").run();

// Railway: what was asked, and a status the test sets.
const asked: { query: string; variables: Record<string, unknown> }[] = [];
let status = { verified: false, certificateStatus: "CERTIFICATE_STATUS_TYPE_VALIDATING_OWNERSHIP", verificationToken: "abc123", dnsRecords: [] as Record<string, string>[] };
const rec = (host: string, ok: boolean) => ({ hostlabel: host.split(".")[0], zone: host.split(".").slice(1).join("."), recordType: "DNS_RECORD_TYPE_CNAME", requiredValue: "x1y2.up.railway.app", currentValue: ok ? "x1y2.up.railway.app" : "", status: ok ? "DNS_RECORD_STATUS_PROPAGATED" : "DNS_RECORD_STATUS_REQUIRES_UPDATE" });
let n = 0;
d.setRailwayFetch((async (_u: string, init: RequestInit) => {
  const body = JSON.parse(String(init.body));
  asked.push(body);
  const json = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200 });
  if (body.query.includes("__type")) {
    if (body.variables.n === "CustomDomainStatus")
      return json({ __type: { fields: ["verified", "certificateStatus", "verificationToken", "dnsRecords"].map((name) => ({ name, type: { name: null, ofType: { name: name === "dnsRecords" ? "DNSRecords" : "String", ofType: null } } })) } });
    return json({ __type: { fields: ["hostlabel", "zone", "recordType", "requiredValue", "currentValue", "status"].map((name) => ({ name, type: { name: "String", ofType: null } })) } });
  }
  if (body.query.includes("customDomainCreate")) return json({ customDomainCreate: { id: `rid${++n}`, domain: body.variables.input.domain, status: { ...status, dnsRecords: [rec(body.variables.input.domain, false)] } } });
  if (body.query.includes("customDomainDelete")) return json({ customDomainDelete: true });
  return json({ customDomain: { id: body.variables.id, domain: "", status } });
}) as unknown as typeof fetch);

let sites = new Set<string>();
let forwards = false;
let ns = ["ns1.livedns.co.il", "ns2.livedns.co.il"];
d.setDomainLookups({ ns: async () => ns, site: async (h) => sites.has(h), redirects: async () => forwards });

beforeEach(() => {
  notified.length = 0;
  sites = new Set();
});
afterAll(() => {
  d.setRailwayFetch(null);
  d.setDomainLookups(null);
});

describe("own domain", () => {
  it("reads names", () => {
    expect(d.cleanDomain(" HTTPS://Www.Studio-Gal.co.il/about ")).toBe("www.studio-gal.co.il");
    expect(d.baseDomain("www.studio-gal.co.il")).toBe("studio-gal.co.il");
    expect(d.baseDomain("book.pizzeria.it")).toBe("pizzeria.it");
  });

  it("puts the page on www when nothing lives on the domain, and writes the message to forward", async () => {
    const v = await d.connectDomain("w", "studio-gal.co.il");
    expect(v.host).toBe("www.studio-gal.co.il");
    expect(v.mode).toBe("www");
    expect(v.provider).toBe("LiveDNS");
    expect(v.records).toEqual([
      { type: "CNAME", name: "www", value: "x1y2.up.railway.app", ok: false },
      { type: "TXT", name: "_railway-verify.www", value: "railway-verify=abc123", ok: false },
    ]);
    expect(v.message).toContain("CNAME  www  →  x1y2.up.railway.app");
    expect(v.message).toContain("https://www.studio-gal.co.il");
    const create = asked.find((a) => a.query.includes("customDomainCreate"))!;
    expect(create.variables.input).toEqual({ domain: "www.studio-gal.co.il", projectId: "p", environmentId: "e", serviceId: "s" });
    expect((db().prepare("SELECT custom_domain FROM workspaces WHERE id = 'w'").get() as { custom_domain: string }).custom_domain).toBe("studio-gal.co.il");
  });

  it("keeps an existing website: the page goes on a subdomain, and the old attachment is removed", async () => {
    sites.add("studio-gal.co.il");
    const v = await d.connectDomain("w", "studio-gal.co.il");
    expect(v.host).toBe("page.studio-gal.co.il");
    expect(v.mode).toBe("keep");
    expect(v.message).toContain("בלי לשנות שום רשומה קיימת");
    expect(asked.some((a) => a.query.includes("customDomainDelete") && a.variables.id === "rid1")).toBe(true);
  });

  it("one business per address, and only on plans with an own domain", async () => {
    await expect(d.connectDomain("x", "page.studio-gal.co.il")).rejects.toThrow();
    await expect(d.connectDomain("f", "other.co.il")).rejects.toThrow();
    await expect(d.connectDomain("x", "beesness.ai")).rejects.toThrow();
  });

  it("goes live when Railway sees the records and the certificate, and tells the owner", async () => {
    let v = await d.checkDomain("w");
    expect(v!.status).toBe("pending");
    expect(notified).toEqual([]);
    status = { verified: true, certificateStatus: "CERTIFICATE_STATUS_TYPE_VALID", verificationToken: "abc123", dnsRecords: [rec("page.studio-gal.co.il", true)] };
    v = await d.checkDomain("w");
    expect(v!.status).toBe("live");
    expect(v!.message).toBe("");
    expect(notified[0]).toContain("https://page.studio-gal.co.il");
  });

  it("reminds once after a day, offering a call after three", async () => {
    status = { verified: false, certificateStatus: "", verificationToken: "t2", dnsRecords: [] };
    await d.connectDomain("x", "pizza-roma.co.il");
    const back = (ms: number) => db().prepare("UPDATE site_domains SET started_at = started_at - ?, checked_at = 0 WHERE workspace_id = 'x'").run(ms);
    back(25 * 3600_000);
    await d.dueDomains();
    expect(notified.length).toBe(1);
    expect(notified[0]).toContain("www.pizza-roma.co.il");
    db().prepare("UPDATE site_domains SET checked_at = 0 WHERE workspace_id = 'x'").run();
    await d.dueDomains();
    expect(notified.length).toBe(1);
    back(2 * 24 * 3600_000);
    await d.dueDomains();
    expect(notified[1]).toContain("נירית");
  });

  it("a page our designer laid out goes online through its check: the domain is connected, the page waits when customers could not reach the business", async () => {
    const { setInspector, checkDone, checkView } = await import("./modules/siteInspect");
    const { getSiteContent, getSiteSettings, saveSiteContent } = await import("./modules/site");
    const { SiteContentSchema } = await import("../shared/site");
    setInspector(async () => ({ faults: [], controls: 1, messages: 1, pages: 0, outside: [], shots: [] }));
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES ('q','סטודיו נור','he','pro',0,'{}'), ('q2','סטודיו עדי','he','pro',0,'{\"phone\":\"0525550143\"}'), ('q3','סטודיו ליב','he','pro',0,'{}')").run();
    for (const [id, name, live] of [["q", "nur", false], ["q2", "adi", true], ["q3", "liv", true]] as const) {
      // The third has a page from before: online at once, as always.
      saveSiteContent(id, id === "q3" ? { ...getSiteContent(id), headline: "x" } : SiteContentSchema.parse({ headline: "שיעור ראשון", design: { layout: "sign" } }));
      const v = await d.connectDomain(id, `${name}-studio.co.il`);
      expect(v.host).toBe(`www.${name}-studio.co.il`);
      expect(getSiteSettings(id).enabled).toBe(id === "q3");
      await checkDone(id);
      expect([id, getSiteSettings(id).enabled]).toEqual([id, live]);
    }
    expect(checkView("q").report!.found.map((f) => f.key)).toContain("noContact");
    expect(checkView("q3").status).toBe("none");
  });

  it("knows OVHcloud", async () => {
    ns = ["dns200.anycast.me", "ns200.anycast.me"];
    expect((await d.dnsProvider("pizzeria.it"))?.name).toBe("OVHcloud");
    ns = ["dns10.ovh.net"];
    expect((await d.dnsProvider("pizzeria.it"))?.key).toBe("ovh");
    ns = ["ns1.livedns.co.il"];
  });

  it("a parking page is not a website", () => {
    expect(d.looksParked("<html><body><h1>This domain is parked free, courtesy of GoDaddy.com</h1>" + "x".repeat(500) + "</body></html>")).toBe(true);
    expect(d.looksParked("<html><body><h1>הדומיין רשום ב-LiveDNS</h1>" + "x".repeat(500) + "</body></html>")).toBe(true);
    expect(d.looksParked("<html><body>" + "<p>פילאטיס בקבוצות קטנות, שיעור ניסיון חינם, קביעת תור באתר</p>".repeat(10) + "</body></html>")).toBe(false);
  });

  it("on www, waits for the bare name to forward and asks once", async () => {
    status = { verified: true, certificateStatus: "CERTIFICATE_STATUS_TYPE_VALID", verificationToken: "t3", dnsRecords: [rec("www.pizza-roma.co.il", true)] };
    let v = await d.checkDomain("x");
    expect(v!.status).toBe("live");
    expect(v!.bareOk).toBe(false);
    db().prepare("UPDATE site_domains SET live_at = live_at - ?, checked_at = 0 WHERE workspace_id = 'x'").run(25 * 3600_000);
    notified.length = 0;
    await d.dueDomains();
    expect(notified[0]).toContain("pizza-roma.co.il בלי www");
    forwards = true;
    db().prepare("UPDATE site_domains SET checked_at = 0 WHERE workspace_id = 'x'").run();
    await d.dueDomains();
    v = d.domainView("x");
    expect(v!.bareOk).toBe(true);
    expect(notified.length).toBe(1);
  });

  it("on Cloudflare, attaches the bare name too: no forwarding", async () => {
    ns = ["ada.ns.cloudflare.com"];
    status = { verified: false, certificateStatus: "", verificationToken: "t4", dnsRecords: [] };
    const v = await d.connectDomain("x", "trattoria.co.il");
    expect(v.forwardBare).toBe(false);
    expect(v.records.map((r) => r.name)).toEqual(["www", "_railway-verify.www", "@", "_railway-verify"]);
    expect(v.message).not.toContain("Redirect");
    ns = ["ns1.livedns.co.il"];
  });

  it("disconnects", async () => {
    await d.removeDomain("x");
    expect(d.domainView("x")).toBeNull();
    expect((db().prepare("SELECT custom_domain FROM workspaces WHERE id = 'x'").get() as { custom_domain: string | null }).custom_domain).toBeNull();
  });
});
