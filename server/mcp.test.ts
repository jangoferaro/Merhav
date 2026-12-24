import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { db, openDb, setDb } from "./db";
import { createApp } from "./index";

setDb(openDb(":memory:"));

describe("MCP server", () => {
  let server: Server;
  let base: string;
  let key = "";
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    let cookie = "";
    const call = async (path: string, body?: unknown) => {
      const res = await fetch(base + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const set = res.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      return res.json();
    };
    await call("/api/auth/register", { name: "מיכל", email: "m@t.com", password: "tramonto-verde-42", workspaceName: "הציפורניים של מיכל", locale: "he" });
    await call("/api/templates/he-beauty/install", {});
    db().prepare("UPDATE users SET email_verified = 1").run();
    key = (await call("/api/keys", { name: "claude" })).key;
  });
  afterAll(() => server.close());

  const connect = async (token: string) => {
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/api/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
    return client;
  };

  it("lists the business tools and runs them on that business only", async () => {
    const client = await connect(key);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["search_knowledge", "list_apps", "query_records", "create_record", "check_availability", "book_appointment", "list_agents", "ask_agent", "get_results", "get_business_profile"]));

    const apps = await client.callTool({ name: "list_apps", arguments: {} });
    expect(JSON.stringify(apps.content)).toContain("ניהול לקוחות ותורים");

    const created = await client.callTool({ name: "create_record", arguments: { app: "ניהול לקוחות ותורים", entity: "requests", data: { full_name: "רונית", phone: "052-1112233" } } });
    expect(created.isError).toBeFalsy();
    const q = await client.callTool({ name: "query_records", arguments: { app: "ניהול לקוחות ותורים", entity: "requests", search: "רונית" } });
    expect(JSON.stringify(q.content)).toContain("+972521112233");

    const bad = await client.callTool({ name: "create_record", arguments: { app: "nope", entity: "x", data: {} } });
    expect(bad.isError).toBe(true);
    await client.close();
  });

  it("refuses requests without a valid key", async () => {
    await expect(connect("mv_wrong")).rejects.toThrow();
    const r = await fetch(`${base}/api/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(r.status).toBe(401);
  });
});
