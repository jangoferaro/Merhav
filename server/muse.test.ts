import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { db, openDb, setDb } from "./db";

setDb(openDb(":memory:"));
const { createApp } = await import("./index");
const { createApiKey, sha256 } = await import("./auth");
const { saveUpload } = await import("./modules/studio");
const { dueSocial } = await import("./modules/social");
const { applyMarketToHtml } = await import("../shared/marketHtml");
const { ENV } = await import("./env");

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
let server: Server, base = "", photo = "", other = "";
const cookie: Record<string, string> = {};
const seed = (ws: string, locale: string) => {
  db().prepare("INSERT INTO workspaces (id, name, plan, locale, created_at) VALUES (?,?,'business',?,1)").run(ws, `עסק ${ws}`, locale);
  for (const role of ["owner", "staff"]) {
    const u = `${ws}-${role}`;
    db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES (?,?,?,?,1,1)").run(u, `${u}@x.test`, u, "x");
    db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?,?)").run(ws, u, role);
    db().prepare("INSERT INTO sessions (token_hash, user_id, workspace_id, expires_at, created_at) VALUES (?,?,?,?,?)").run(sha256(`s-${u}`), u, ws, Date.now() + 864e5, Date.now());
    cookie[u] = `s-${u}`;
  }
};
let cookieName = "";
const call = async (method: string, path: string, { as = "", key = "", body }: { as?: string; key?: string; body?: unknown } = {}) => {
  const r = await fetch(base + path, { method, headers: { ...(as && { cookie: `${cookieName}=${cookie[as]}` }), ...(key && { authorization: `Bearer ${key}` }), ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* text */ }
  return { status: r.status, text, json };
};
const connect = async (ws = "a") => (await call("POST", "/api/muse/connection", { as: `${ws}-owner`, body: {} })).json.key as string;
const give = async (ws = "a", x: object = {}) => (await call("POST", "/api/muse/hand-over", { as: `${ws}-owner`, body: { mediaId: ws === "a" ? photo : other, caption: "חלות חמות", ...x } })).json.id as string;

beforeAll(async () => {
  cookieName = (await import("node:fs")).readFileSync(new URL("./auth.ts", import.meta.url), "utf8").match(/COOKIE = "([^"]+)"/)![1];
  seed("a", "he"); seed("b", "he"); seed("c", "it");
  photo = (await saveUpload("a", "p.png", PNG) as { id: string }).id;
  other = (await saveUpload("b", "p.png", PNG) as { id: string }).id;
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { delete process.env.MUSE; server.close(); });
beforeEach(() => { process.env.MUSE = "on"; db().exec("DELETE FROM social_posts; DELETE FROM api_keys;"); });

describe("Muse: whom it is open to", () => {
  it("nobody without the switch, and never an Italian business", async () => {
    const key = await connect();
    expect((await call("GET", "/api/muse/posts", { key })).status).toBe(200);
    delete process.env.MUSE;
    expect((await call("GET", "/api/muse/connection", { as: "a-owner" })).json).toMatchObject({ on: false, state: "none" });
    expect((await call("POST", "/api/muse/connection", { as: "a-owner", body: {} })).status).toBe(404);
    expect((await call("GET", "/api/muse/posts", { key })).status).toBe(401);
    process.env.MUSE = "own";
    expect((await call("GET", "/api/muse/connection", { as: "a-owner" })).json.on).toBe(false);
    process.env.MUSE = "on";
    expect((await call("GET", "/api/muse/connection", { as: "c-owner" })).json.on).toBe(false);
  });
  it("the home page tells about it only when it is open to everybody", () => {
    expect(applyMarketToHtml("<html><title>x</title>", "he")).not.toContain("data-muse");
    expect(applyMarketToHtml("<html><title>x</title>", "he", { muse: true })).toContain('data-muse="on"');
  });
});

describe("Muse: the connection", () => {
  it("is the owner's; it is connected only once Muse came; a new key ends the old one", async () => {
    expect((await call("POST", "/api/muse/connection", { as: "a-staff", body: {} })).status).toBe(403);
    expect((await call("POST", "/api/muse/connection", { key: createApiKey("a", "k").key, body: {} })).status).toBe(403);
    const first = await connect();
    expect((await call("GET", "/api/muse/connection", { as: "a-owner" })).json.state).toBe("waiting");
    await call("GET", "/api/muse/posts", { key: first });
    const now = await call("GET", "/api/muse/connection", { as: "a-owner" });
    expect(now.json.state).toBe("connected");
    expect(now.text).not.toContain(first);
    const second = await connect();
    expect((await call("GET", "/api/muse/posts", { key: first })).status).toBe(401);
    expect((await call("GET", "/api/muse/posts", { key: second })).status).toBe(200);
    await call("DELETE", "/api/muse/connection", { as: "a-owner" });
    expect((await call("GET", "/api/muse/posts", { key: second })).status).toBe(401);
  });
  it("its key opens nothing else, and an ordinary key does not open this", async () => {
    const key = await connect();
    for (const path of ["/api/apps", "/api/agents", "/api/social", "/api/muse/connection", "/api/profile", "/api/keys", "/api/studio/media"]) expect((await call("GET", path, { key })).status, path).toBe(401);
    expect((await call("POST", "/api/mcp", { key, body: { jsonrpc: "2.0", id: 1, method: "tools/list" } })).status).toBe(401);
    expect((await call("POST", "/api/muse/hand-over", { key, body: { mediaId: photo, caption: "x" } })).status).toBe(401);
    expect((await call("GET", "/api/muse/posts", { key: createApiKey("a", "k").key })).status).toBe(401);
    expect((await call("GET", "/api/muse/posts", { as: "a-owner" })).status).toBe(401);
  });
  it("the instructions hold no key and nothing of a business", async () => {
    const r = await call("GET", "/api/muse");
    expect(r.status).toBe(200);
    expect(r.text).toContain("/api/muse/mcp");
    expect(r.text).not.toMatch(/mv_|עסק/);
  });
});

describe("Muse: the posts", () => {
  it("gets only what the owner handed over, and only of its own business", async () => {
    const key = await connect(), keyB = await connect("b");
    db().prepare("INSERT INTO social_posts (id, workspace_id, media_id, caption, targets, status, publish_at, created_at) VALUES ('mine','a',?,'סוד','[\"facebook\"]','scheduled',?,1)").run(photo, Date.now() + 864e5);
    const id = await give();
    const list = await call("GET", "/api/muse/posts", { key });
    expect(list.json.posts).toEqual([{ id, caption: "חלות חמות", media_type: "image", publish_after: expect.any(String) }]);
    expect((await call("GET", "/api/muse/posts/mine", { key })).status).toBe(404);
    expect((await call("GET", "/api/muse/posts", { key: keyB })).json.posts).toEqual([]);
    expect((await call("GET", `/api/muse/posts/${id}`, { key: keyB })).status).toBe(404);
    expect((await call("POST", `/api/muse/posts/${id}/result`, { key: keyB, body: { published: true } })).status).toBe(404);
    expect((await call("POST", "/api/muse/posts/mine/result", { key, body: { published: true } })).status).toBe(404);
    expect((await call("POST", "/api/muse/hand-over", { as: "a-owner", body: { mediaId: other, caption: "x" } })).status).toBe(404);
    expect((await call("POST", "/api/muse/hand-over", { as: "a-staff", body: { mediaId: photo, caption: "x" } })).status).toBeGreaterThanOrEqual(400);
  });
  it("our own publisher leaves it alone; taken back, Muse does not see it", async () => {
    const key = await connect(), id = await give();
    await dueSocial();
    expect((await call("GET", "/api/muse/posts", { key })).json.posts).toHaveLength(1);
    await call("DELETE", `/api/social/posts/${id}`, { as: "a-owner" });
    expect((await call("GET", "/api/muse/posts", { key })).json.posts).toEqual([]);
  });
  it("told once, it counts once; only a link to a real post is kept", async () => {
    const key = await connect(), id = await give();
    expect((await call("POST", `/api/muse/posts/${id}/result`, { key, body: { published: true, where: "facebook", link: "javascript:alert(1)" } })).json.status).toBe("published");
    await call("POST", `/api/muse/posts/${id}/result`, { key, body: { published: false, reason: "x" } });
    let p = (await call("GET", "/api/social", { as: "a-owner" })).json.posts[0];
    expect(p.status).toBe("published");
    expect(p.results).toEqual({ muse: { ok: true, by: "muse", where: "facebook" } });
    const two = await give();
    await call("POST", `/api/muse/posts/${two}/result`, { key, body: { published: true, link: "https://www.facebook.com/p/1" } });
    p = (await call("GET", "/api/social", { as: "a-owner" })).json.posts.find((x: { id: string }) => x.id === two);
    expect(p.results.muse.link).toBe("https://www.facebook.com/p/1");
    const three = await give();
    await call("POST", `/api/muse/posts/${three}/result`, { key, body: { published: true, link: "https://facebook.com.evil.test/p" } });
    expect((await call("GET", "/api/social", { as: "a-owner" })).json.posts.find((x: { id: string }) => x.id === three).results.muse.link).toBeUndefined();
    const four = await give();
    expect((await call("POST", `/api/muse/handed/${four}/up`, { as: "a-owner", body: {} })).json.status).toBe("published");
  });
  it("works as an MCP server too", async () => {
    ENV.publicUrl ||= base;
    const key = await connect(), id = await give();
    const client = new Client({ name: "t", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/api/muse/mcp`), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
    const tools = (await client.listTools()).tools;
    expect(tools.map((t) => [t.name, t.annotations?.readOnlyHint])).toEqual([["list_ready_posts", true], ["get_ready_post", true], ["report_post", false]]);
    const read = async (name: string, args = {}) => ((await client.callTool({ name, arguments: args })) as { content: { text: string }[] }).content[0].text;
    expect(JSON.parse(await read("list_ready_posts")).posts[0].id).toBe(id);
    const url = JSON.parse(await read("get_ready_post", { id })).media_url as string;
    const picture = await fetch(base + new URL(url).pathname);
    expect([picture.status, picture.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
    expect(JSON.parse(await read("report_post", { id, published: true, where: "instagram" }))).toEqual({ id, status: "published" });
    expect(JSON.parse(await read("list_ready_posts")).posts).toEqual([]);
    await client.close();
  });
  it("whoever guesses a key is slowed down", async () => {
    let last = 0;
    for (let i = 0; i < 14; i++) last = (await call("GET", "/api/muse/posts", { key: "mv_wrong" })).status;
    expect(last).toBe(429);
  });
});
