/**
 * 7D.13-H (QA): a team member (not the owner) saw the Payments menu item and a bare "forbidden" page,
 * and the calendar set-up controls that the server refuses them. /me now says whether the signed-in
 * person is an owner, so the screens can hide what is the owner's.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { createUserWithMembership } from "./auth";
import { createApp } from "./index";

setDb(openDb(":memory:"));

describe("/me isOwner", () => {
  let server: Server;
  let base = "";
  const jar: Record<string, string> = {};
  const call = async (who: string, p: string, body?: unknown) => {
    const res = await fetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(jar[who] ? { cookie: jar[who] } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) jar[who] = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await call("owner", "/api/auth/register", { name: "o", email: "owner@meflag.test", password: "tramonto-verde-42", workspaceName: "x", locale: "he" });
    const wsId = (db().prepare("SELECT id FROM workspaces LIMIT 1").get() as { id: string }).id;
    createUserWithMembership("staff@meflag.test", "s", "tramonto-verde-43", wsId, "member");
    await call("staff", "/api/auth/login", { email: "staff@meflag.test", password: "tramonto-verde-43" });
  });
  afterAll(() => server.close());

  it("true for the owner, false for a team member", async () => {
    expect((await call("owner", "/api/me")).json.isOwner).toBe(true);
    expect((await call("staff", "/api/me")).json.isOwner).toBe(false);
    expect((await call("staff", "/api/payments")).status).toBe(403);
  });
});
