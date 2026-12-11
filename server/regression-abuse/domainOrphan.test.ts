/**
 * ABUSE-4: deleting a business (/api/account/delete, core.ts:478-506 -> deleteAccount.ts:11) drops the
 * site_domains row but never calls removeDomain(), so the custom domain stays attached to the platform's
 * Railway service (routing + certificate) while nothing in the DB owns it. Any new sign-up (an unverified
 * 3-day trial counts as Pro, so customDomain is on) then claims the same host: connectDomain writes
 * workspaces.custom_domain before any ownership proof, and siteForHost() serves the attacker's page on
 * the former business's domain at once.
 * Secure behaviour asserted: deletion detaches the domain at Railway.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import { openDb, setDb, db } from "../../server/db";
import { setDomainLookups, setRailwayFetch } from "../../server/modules/domains";
import { siteForHost } from "../../server/modules/site";
import { call, listen, register } from "./helpers";

setDb(openDb(":memory:"));
Object.assign(process.env, { RAILWAY_API_TOKEN: "t", RAILWAY_PROJECT_ID: "p", RAILWAY_ENVIRONMENT_ID: "e", RAILWAY_SERVICE_ID: "s" });
const { createApp } = await import("../../server/index");

let server: Server;
let base = "";
const railwayCalls: string[] = [];
let n = 0;

beforeAll(async () => {
  ({ server, base } = await listen(createApp));
  setDomainLookups({ ns: async () => [], cname: async () => [], site: async () => false, redirects: async () => false });
  setRailwayFetch((async (_u: string, init: RequestInit) => {
    const q = JSON.parse(String(init.body)).query as string;
    railwayCalls.push(q);
    let data: unknown = { __type: null };
    if (q.includes("customDomainCreate")) data = { customDomainCreate: { id: `rd-${++n}`, domain: "www.oldshop.example", status: { dnsRecords: [] } } };
    if (q.includes("customDomainDelete")) data = { customDomainDelete: true };
    return new Response(JSON.stringify({ data }), { status: 200 });
  }) as typeof fetch);
});
afterAll(() => server.close());

describe("ABUSE-4 orphaned custom domain after account deletion", () => {
  it("deleting the business detaches its domain, so nobody else can take it over", async () => {
    const owner = await register(base, "owner@oldshop.example", "Old Shop", "198.51.100.20");
    const c = await call(base, "POST", "/api/site/domain", { domain: "www.oldshop.example", keepSite: false }, { cookie: owner });
    expect(c.status).toBe(200);
    expect(railwayCalls.some((q) => q.includes("customDomainCreate"))).toBe(true);

    const del = await call(base, "POST", "/api/account/delete", { confirm: "Old Shop" }, { cookie: owner });
    expect(del.status).toBe(200);
    const detached = railwayCalls.some((q) => q.includes("customDomainDelete"));

    // The takeover that follows: a throw-away trial claims the host and is served on it immediately.
    const attacker = await register(base, "x@mailinator.example", "Old Shop (new)", "198.51.100.21");
    await call(base, "PUT", "/api/site", { enabled: true, slug: "evilpage" }, { cookie: attacker });
    const c2 = await call(base, "POST", "/api/site/domain", { domain: "www.oldshop.example", keepSite: false }, { cookie: attacker });
    const status = (db().prepare("SELECT status FROM site_domains").get() as { status: string } | undefined)?.status;
    console.log("detached on delete:", detached, "| attacker claim:", c2.status, "status:", status, "| siteForHost:", siteForHost("www.oldshop.example"));

    expect(detached).toBe(true);
  });
});
