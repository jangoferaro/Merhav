/** 7D.2: the decisions screen in the app: off by default; on, only the business owner sees it (staff do not). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { createUserWithMembership } from "./auth";
import { createApp } from "./index";

setDb(openDb(":memory:"));

describe("decisions screen access", () => {
  let server: Server;
  let base: string;
  const jar: Record<string, string> = {};
  const call = async (who: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(jar[who] ? { cookie: jar[who] } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) jar[who] = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await call("owner", "/api/auth/register", { name: "o", email: "owner@dec.test", password: "tramonto-verde-42", workspaceName: "x", locale: "he" });
    const ws = (db().prepare("SELECT id FROM workspaces LIMIT 1").get() as { id: string }).id;
    createUserWithMembership("staff@dec.test", "s", "tramonto-verde-43", ws, "member");
    await call("staff", "/api/auth/login", { email: "staff@dec.test", password: "tramonto-verde-43" });
  });
  afterAll(() => {
    server.close();
    delete process.env.OWNER_DECISIONS;
  });

  it("off by default: nobody sees it, and the API answers 404", async () => {
    delete process.env.OWNER_DECISIONS;
    expect((await call("owner", "/api/me")).json.features).toEqual({ decisions: false, payments: true });
    expect((await call("owner", "/api/decisions")).status).toBe(404);
  });

  it("on: the owner sees it; a staff member neither sees it in the menu nor can open it", async () => {
    process.env.OWNER_DECISIONS = "on";
    expect((await call("owner", "/api/me")).json.features).toEqual({ decisions: true, payments: true });
    expect((await call("owner", "/api/decisions")).status).toBe(200);
    expect((await call("staff", "/api/me")).json.features).toEqual({ decisions: false, payments: false });
    expect((await call("staff", "/api/decisions")).status).toBe(403);
  });
});
