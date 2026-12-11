/**
 * AUTH-2: deleting a business leaves its custom domain attached at Railway.
 *
 * POST /api/account/delete (core.ts:483-510) releases the phone number, the voice clone, the twin and
 * Google, then deleteWorkspace() drops the site_domains row (deleteAccount.ts:21), but never calls
 * removeDomain() (domains.ts:395), so customDomainDelete is never sent. The host stays routed to the
 * platform with a certificate; with its row gone, siteForHost() no longer marks it a business domain
 * (index.ts:57), so the full app (login, API, sessions) is served on a domain the ex-owner controls, and
 * the Railway slot counted by placesUsed() (domains.ts:265) leaks.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "../../server/db";

setDb(openDb(":memory:"));
const { createApp } = await import("../../server/index");
const { setRailwayFetch } = await import("../../server/modules/domains");

let server: Server;
let base = "";
const railwayCalls: string[] = [];
beforeAll(async () => {
  Object.assign(process.env, { RAILWAY_API_TOKEN: "t", RAILWAY_PROJECT_ID: "p", RAILWAY_ENVIRONMENT_ID: "e", RAILWAY_SERVICE_ID: "s" });
  setRailwayFetch((async (_u: unknown, init?: { body?: string }) => {
    railwayCalls.push(String(init?.body ?? ""));
    return new Response(JSON.stringify({ data: { customDomainDelete: true } }), { status: 200 });
  }) as typeof fetch);
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  setRailwayFetch(null);
  server.close();
});

describe("AUTH-2 business deletion", () => {
  it("detaches the business's custom domain", async () => {
    let cookie = "";
    const call = async (path: string, body?: unknown, host?: string) => {
      const r = await fetch(base + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...(host ? { "x-host": host } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const set = r.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      return r;
    };
    expect((await call("/api/auth/register", { name: "Dana", email: "dana@shop.test", password: "amber-willow-canyon-5", workspaceName: "Dana Shop" })).status).toBe(200);
    const ws = (db().prepare("SELECT workspace_id FROM members").get() as { workspace_id: string }).workspace_id;
    db().prepare("UPDATE workspaces SET site_enabled = 1, site_slug = 'dana-shop', custom_domain = 'danashop.test' WHERE id = ?").run(ws);
    db().prepare("INSERT INTO site_domains (workspace_id, host, base, mode, rid, status, started_at) VALUES (?, 'www.danashop.test', 'danashop.test', 'www', 'rw-domain-1', 'live', 0)").run(ws);

    expect((await call("/api/account/delete", { confirm: "Dana Shop" })).status).toBe(200);
    expect(db().prepare("SELECT 1 FROM workspaces WHERE id = ?").get(ws)).toBeUndefined();

    // Secure behaviour: the domain is taken off the platform's service when the business goes.
    expect(railwayCalls.some((b) => b.includes("customDomainDelete") && b.includes("rw-domain-1"))).toBe(true);
  });
});
