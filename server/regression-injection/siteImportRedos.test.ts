import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// No real model calls: the crawl blocks long before the extraction step anyway.
vi.mock("../../server/llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async () => {
    throw new Error("no llm in poc");
  }),
}));

const { openDb, setDb } = await import("../../server/db");
setDb(openDb(":memory:"));
const { setSiteFetcher, importDone, readPage, robotsRules } = await import("../../server/modules/siteImport");
const { looksParked } = await import("../../server/modules/domains");
const { createApp } = await import("../../server/index");

/**
 * INJ-1: readPage() (server/modules/siteImport.ts:53-97) runs lazy/greedy regexes such as
 * /<meta\b[^>]*>/gi, /<title[^>]*>([\s\S]*?)<\/title>/i and /<!--[\s\S]*?-->/g over up to
 * 1.5 MB of attacker-served HTML. With an unterminated tag repeated many times each start
 * position rescans to the end of the input: O(n^2) on the single Node event loop, so every
 * tenant's requests stall while one owner's "import my website" job runs.
 */
// ~150 KB, a tenth of what safeFetch accepts (1.5 MB) for one page; a crawl reads up to 25 pages.
const EVIL = "<meta ".repeat(25_000);

let server: Server;
let base = "";
beforeAll(async () => {
  setSiteFetcher(async (url) => {
    if (url.endsWith("/robots.txt") || url.endsWith("/sitemap.xml")) return { url, status: 404, type: "text/plain", body: Buffer.alloc(0) };
    return { url, status: 200, type: "text/html", body: Buffer.from(EVIL) };
  });
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

function client() {
  let cookie = "";
  return async (path: string, opts: { method?: string; body?: unknown } = {}) => {
    const res = await fetch(base + path, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
}

describe("INJ-1 ReDoS in site import blocks the whole server", () => {
  it("a crafted page is parsed in bounded time (unit)", () => {
    const t = Date.now();
    readPage("<!--".repeat(30_000), "https://evil.example/");
    expect(Date.now() - t).toBeLessThan(1000);
  }, 120_000);

  it("other tenants' requests are not stalled while one owner imports a hostile site", async () => {
    const owner = client();
    expect((await owner("/api/auth/register", { body: { name: "Eve", email: "eve@test.com", password: "blue-kettle-river", workspaceName: "Eve shop" } })).status).toBe(200);
    const me = await owner("/api/me");
    const wsId: string = me.json.workspace?.id ?? me.json.workspaceId ?? me.json.user?.workspaceId;
    expect(wsId).toBeTruthy();
    // The event loop is shared by every tenant: measure how long it is frozen by one import.
    let last = Date.now();
    let frozenMs = 0;
    const tick = setInterval(() => {
      frozenMs = Math.max(frozenMs, Date.now() - last);
      last = Date.now();
    }, 20);
    const r = await owner("/api/site-import", { body: { url: "https://evil.example/" } });
    expect(r.status).toBe(200);
    await importDone(wsId);
    await new Promise((r) => setTimeout(r, 50));
    clearInterval(tick);
    expect((await owner("/api/site-import")).json?.status).toBe("failed"); // the job really ran
    console.log(`event loop frozen for ${Math.round(frozenMs)} ms by a 150 KB page`);
    expect(frozenMs).toBeLessThan(1000);
  }, 300_000);

  it("the custom-domain parked check is bounded too (domains.ts:85)", () => {
    const t = Date.now();
    looksParked("<".repeat(60_000));
    expect(Date.now() - t).toBeLessThan(500);
  }, 120_000);
  it("INJ-2: a robots.txt wildcard rule is matched in bounded time (siteImport.ts:126)", () => {
    // "Disallow: /*a*a*...*b" becomes ^/.*a.*a...b and is tested against attacker-chosen paths
    // (the import's own start URL first): catastrophic backtracking. 12 stars over a 30-char path
    // takes seconds; 12 stars over 45 chars ran > 100 s in our test before being killed.
    const allowed = robotsRules("User-agent: *\nDisallow: /" + "*a".repeat(12) + "*b\n");
    const t = Date.now();
    allowed("/" + "a".repeat(30));
    expect(Date.now() - t).toBeLessThan(200);
  }, 120_000);
});
