/**
 * 7D.16 M1: the reconciliation path for calls "sent, state unknown": the admin lists them and closes one with what is
 * now known (usage data, a provider bill, or a decision). Owners cannot (internal dollar costs are admin-only).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { sha256 } = await import("../auth");
const { createApp } = await import("../index");
const B = await import("../modules/economy/budget");

let server: Server;
let base = "";
beforeAll(async () => {
  Object.assign(ENV, { adminEmails: ["admin@x.test"] });
  setDb(openDb(":memory:"));
  const d = db();
  d.prepare(
    "INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','דמו','he','business',0)",
  ).run();
  for (const [id, email] of [
    ["o1", "o1@x.test"],
    ["adm", "admin@x.test"],
  ])
    d.prepare(
      "INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES (?,?,?,'x',0,1)",
    ).run(id, email, id);
  d.prepare(
    "INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','o1','owner'), ('he1','adm','member')",
  ).run();
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

function session(user: string) {
  const token = `tok-${user}-${Math.random().toString(36).slice(2)}`;
  db()
    .prepare(
      "INSERT INTO sessions (token_hash, user_id, workspace_id, expires_at, created_at) VALUES (?,?,?,?,?)",
    )
    .run(sha256(token), user, "he1", Date.now() + 864e5, Date.now());
  return { cookie: `sid=${token}` };
}
const call = async (
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: unknown,
) => {
  const r = await fetch(`${base}/api${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: r.status,
    json: (await r.json().catch(() => null)) as Record<string, unknown> | null,
  };
};

describe("admin reconciliation of sent-unknown calls", () => {
  it("lists them, resolves one, refuses owners and bad input", async () => {
    const r = B.reserve({
      ws: "he1",
      kind: "llm",
      what: "agent",
      estUsd: 0.32,
    });
    if (!r.ok) throw new Error("reserve");
    B.holdUnknown(r.id, "timeout");
    expect(
      (await call("GET", "/admin/costs/unknown", session("o1"))).status,
    ).toBe(403);
    const list = await call("GET", "/admin/costs/unknown", session("adm"));
    expect(list.status).toBe(200);
    expect((list.json!.calls as { id: string }[]).map((c) => c.id)).toEqual([
      r.id,
    ]);
    expect(
      (
        await call(
          "POST",
          `/admin/costs/unknown/${r.id}/resolve`,
          session("o1"),
          { costUsd: 0, source: "admin" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await call(
          "POST",
          `/admin/costs/unknown/${r.id}/resolve`,
          session("adm"),
          { costUsd: -1, source: "admin" },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await call(
          "POST",
          `/admin/costs/unknown/${r.id}/resolve`,
          session("adm"),
          { costUsd: 0.1, source: "guess" },
        )
      ).status,
    ).toBe(400);
    const ok = await call(
      "POST",
      `/admin/costs/unknown/${r.id}/resolve`,
      session("adm"),
      { costUsd: 0.04, source: "usage", note: "usage export" },
    );
    expect(ok.status).toBe(200);
    expect(
      (await call("GET", "/admin/costs/unknown", session("adm"))).json!.calls,
    ).toEqual([]);
    expect(
      (
        await call(
          "POST",
          `/admin/costs/unknown/${r.id}/resolve`,
          session("adm"),
          { costUsd: 0.04, source: "usage" },
        )
      ).status,
    ).toBe(409);
    expect(
      db()
        .prepare(
          "SELECT cost_usd, measured_usd, resolution, resolved_by FROM budget_ledger WHERE id = ?",
        )
        .get(r.id),
    ).toEqual({
      cost_usd: 0.04,
      measured_usd: 0.04,
      resolution: "usage",
      resolved_by: "admin@x.test",
    });
  });
});
