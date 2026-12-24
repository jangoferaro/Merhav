/**
 * Release 2026-12-21, owner decision: the business-payments screen and its new tools are hidden until they are ready
 * (BIZ_PAYMENTS off, the release default). Subscription billing is not touched.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb } from "../db";
import { createApp } from "../index";
import { installVersion, latestVersion } from "../upgrades/catalog";

setDb(openDb(":memory:"));

describe("payments hidden (BIZ_PAYMENTS off)", () => {
  let server: Server;
  let base = "";
  let cookie = "";
  const call = async (p: string, body?: unknown) => {
    const res = await fetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  beforeAll(async () => {
    process.env.BIZ_PAYMENTS = "off";
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await call("/api/auth/register", { name: "o", email: "owner@payoff.test", password: "tramonto-verde-42", workspaceName: "x", locale: "he" });
  });
  afterAll(() => {
    server.close();
    process.env.BIZ_PAYMENTS = "on";
  });

  it("no menu item and no API, even for the owner", async () => {
    expect((await call("/api/me")).json.features).toMatchObject({ payments: false });
    expect((await call("/api/payments")).status).toBe(404);
    expect((await call("/api/payments", { customer_name: "דנה", customer_contact: "+972521239999", amount: 500, description: "x" })).status).toBe(404);
  });

  it("new businesses get the agents' texts from before the ledger; the upgrade path keeps the newest", () => {
    for (const key of ["coo", "collections"]) {
      expect(installVersion(key)).toBeLessThan(latestVersion(key));
      expect(installVersion(key)).toBeGreaterThan(0);
    }
    process.env.BIZ_PAYMENTS = "on";
    expect(installVersion("coo")).toBe(latestVersion("coo"));
    process.env.BIZ_PAYMENTS = "off";
  });
});
