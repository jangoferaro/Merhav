import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb } from "./db";
import { createApp } from "./index";

setDb(openDb(":memory:"));

describe("blog on the business page", () => {
  let server: Server;
  let base: string;
  let cookie = "";
  const call = async (path: string, opts: { method?: string; body?: unknown; anon?: boolean } = {}) => {
    const res = await fetch(base + path, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: { "content-type": "application/json", ...(cookie && !opts.anon ? { cookie } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set && !opts.anon) cookie = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await call("/api/auth/register", { body: { name: "נועה", email: "blog@test.com", password: "tramonto-verde-42", workspaceName: "סטודיו", locale: "he" } });
  });
  afterAll(() => server.close());

  it("shows only published articles, and only while the page is on", async () => {
    const draft = (await call("/api/blog", { body: { title: "טיפוח עור בחורף", excerpt: "חמש טעויות", body: "## למה\nכי." } })).json;
    expect(draft.status).toBe("draft");
    const s = (await call("/api/site")).json;
    expect((await call(`/api/public/site/${s.slug}/blog`, { anon: true })).status).toBe(404); // page off
    await call("/api/site", { method: "PUT", body: { ...s, enabled: true } });
    expect((await call(`/api/public/site/${s.slug}/blog`, { anon: true })).json).toEqual([]);
    expect((await call(`/api/public/site/${s.slug}/blog/${draft.slug}`, { anon: true })).status).toBe(404);
    await call(`/api/blog/${draft.id}`, { method: "PUT", body: { ...draft, status: "published" } });
    const list = (await call(`/api/public/site/${s.slug}/blog`, { anon: true })).json;
    expect(list).toHaveLength(1);
    expect(list[0].body).toBeUndefined();
    const post = (await call(`/api/public/site/${s.slug}/blog/${draft.slug}`, { anon: true })).json;
    expect(post).toMatchObject({ title: "טיפוח עור בחורף", body: "## למה\nכי." });
    expect(post.published_at).toBeGreaterThan(0);
  });
});
