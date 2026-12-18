/**
 * 7D.16-M4, owner decision (verbatim): "עלויות ה-AI הפנימיות בדולרים יוצגו למנהל המערכת בלבד בשלב זה."
 * Our internal AI cost in dollars is the platform admin's only: the owner, staff and API keys are refused on
 * the server (not only hidden in the UI), and no screen an owner or staff member opens gets a dollar cost.
 * No network, no keys, dummy data only.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "../db";
import { ENV } from "../env";
import { createApiKey, createUserWithMembership } from "../auth";
import { createApp } from "../index";
import { installTeam } from "../modules/team";

setDb(openDb(":memory:"));

let server: Server;
let base = "";
let wsId = "";
let key = "";
const jar: Record<string, string> = {};
const call = async (who: string, p: string, headers: Record<string, string> = {}, body?: unknown) => {
  const res = await fetch(base + p, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(jar[who] ? { cookie: jar[who] } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  const set = res.headers.get("set-cookie");
  if (set) jar[who] = set.split(";")[0];
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, json, text };
};

beforeAll(async () => {
  (ENV as { adminEmails: string[] }).adminEmails = ["admin@m4.test"];
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await call("owner", "/api/auth/register", {}, { name: "o", email: "owner@m4.test", password: "tramonto-verde-42", workspaceName: "x", locale: "he" });
  wsId = (db().prepare("SELECT id FROM workspaces LIMIT 1").get() as { id: string }).id;
  installTeam(wsId);
  createUserWithMembership("staff@m4.test", "s", "tramonto-verde-43", wsId, "member");
  await call("staff", "/api/auth/login", {}, { email: "staff@m4.test", password: "tramonto-verde-43" });
  await call("admin", "/api/auth/register", {}, { name: "a", email: "admin@m4.test", password: "tramonto-verde-44", workspaceName: "adm", locale: "he" });
  db().prepare("UPDATE users SET email_verified = 1 WHERE email = 'admin@m4.test'").run();
  key = createApiKey(wsId, "k").key;
  // One metered call and one ledger row for this business: there is a dollar cost to leak.
  db()
    .prepare("INSERT INTO usage (workspace_id, feature, model, input_tokens, output_tokens, created_at, cost_usd, basis) VALUES (?,?,?,?,?,?,?,?)")
    .run(wsId, "agent:x", "claude-opus-5-5", 12000, 800, Date.now(), 0.08, "measured");
});
afterAll(() => {
  server.close();
});

describe("7D.16-M4: internal AI cost in dollars is the platform admin's only", () => {
  it("GET /api/costs: owner, staff and API key are refused; the admin gets it", async () => {
    expect((await call("owner", "/api/costs")).status).toBe(403);
    expect((await call("staff", "/api/costs")).status).toBe(403);
    expect([401, 403]).toContain((await call("anon", "/api/costs", { authorization: `Bearer ${key}` })).status);
    expect((await call("admin", "/api/costs")).status).toBe(200);
    expect((await call("admin", "/api/admin/costs")).status).toBe(200);
  });

  it("GET /api/usage (tokens and dollars by feature): owner and staff are refused; the admin gets it", async () => {
    expect((await call("owner", "/api/usage")).status).toBe(403);
    expect((await call("staff", "/api/usage")).status).toBe(403);
    expect([401, 403]).toContain((await call("anon", "/api/usage", { authorization: `Bearer ${key}` })).status);
    const a = await call("admin", "/api/usage");
    expect(a.status).toBe(200);
    expect(a.json).toHaveProperty("totalUsd");
  });

  it("no GET route the app's screens call gives the owner or staff a dollar cost", async () => {
    // Every literal /api/... GET path in the client's code (the screens an owner or staff member can open).
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of fs.readdirSync(d)) {
        const f = path.join(d, n);
        if (fs.statSync(f).isDirectory()) walk(f);
        else if (/\.tsx?$/.test(n) && !/\.test\./.test(n)) files.push(f);
      }
    };
    walk(path.join(__dirname, "../../client/src"));
    const paths = new Set<string>();
    for (const f of files) for (const m of fs.readFileSync(f, "utf8").matchAll(/["'`](\/api\/[a-z0-9\-/]+)["'`?]/gi)) paths.add(m[1]);
    // And every GET route without a parameter the server mounts under /api (a screen may come later; the
    // route is what decides who can read it).
    const routes = path.join(__dirname, "../routes");
    for (const n of fs.readdirSync(routes).filter((x) => x.endsWith(".ts") && !x.includes(".test.")))
      for (const m of fs.readFileSync(path.join(routes, n), "utf8").matchAll(/\.get\(\s*"(\/[a-z0-9\-/]+)"/gi)) paths.add(`/api${m[1]}`);
    const skip = (p: string) => p.startsWith("/api/admin") || /\/(connect|callback|oauth|logout|delete)\b/.test(p);
    const checked: string[] = [];
    const leaks: string[] = [];
    for (const p of [...paths].filter((x) => !skip(x)).sort()) {
      for (const who of ["owner", "staff"]) {
        const r = await call(who, p).catch(() => null);
        if (!r || r.status !== 200) continue;
        checked.push(`${who} ${p}`);
        // A dollar amount by key ("usd", "costUsd", "totalUsd", "cost_usd") or by text ("$0.08").
        if (/"[A-Za-z_]*(usd|Usd|USD)[A-Za-z_]*"\s*:/.test(r.text) || /\$\d/.test(r.text)) leaks.push(`${who} ${p}`);
      }
    }
    expect(checked.length).toBeGreaterThan(20);
    expect(checked).toContain("owner /api/plan");
    expect(checked).toContain("owner /api/meters");
    expect(leaks).toEqual([]);
  });
});
