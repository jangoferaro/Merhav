import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http, { type Server } from "node:http";
import { db, openDb, setDb } from "./db";

setDb(openDb(":memory:"));
const { createApp } = await import("./index");
let server: Server;
let base = "";
beforeAll(async () => {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, site_enabled, site_slug, custom_domain) VALUES ('w','עסק','he','pro',1,1,'shop','shop.example')").run();
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => server.close());

// fetch() won't set Host, so plain http.
const get = (path: string, host: string, init: { method?: string; body?: string } = {}) =>
  new Promise<{ status: number }>((ok, fail) => {
    const r = http.request(base + path, { method: init.method ?? "GET", headers: { host, "content-type": "application/json" } }, (res) => {
      res.resume();
      res.on("end", () => ok({ status: res.statusCode ?? 0 }));
    });
    r.on("error", fail);
    r.end(init.body);
  });

describe("a business's own domain", () => {
  it("shows the site, never signing in or the app", async () => {
    expect((await get("/login", "shop.example")).status).toBe(404);
    expect((await get("/dashboard", "www.shop.example")).status).toBe(404);
    expect((await get("/api/auth/login", "shop.example", { method: "POST", body: "{}" })).status).toBe(404);
    // Express matches paths whatever their letter case: so does the block.
    expect((await get("/api/Auth/login", "shop.example", { method: "POST", body: "{}" })).status).toBe(404);
    expect((await get("/API/invites/x/accept", "shop.example", { method: "POST", body: "{}" })).status).toBe(404);
    expect((await get("/Dashboard", "shop.example")).status).toBe(404);
    expect((await get("/api/healthz", "shop.example")).status).toBe(200);
    // The platform's own address is unchanged.
    expect((await get("/api/auth/login", "127.0.0.1", { method: "POST", body: "{}" })).status).not.toBe(404);
  });
});
