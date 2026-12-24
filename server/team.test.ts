import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { sentMail } from "./mailer";
import { createApp } from "./index";

setDb(openDb(":memory:"));

let server: Server;
let base: string;

/** A tiny client with its own cookie jar, so each test user is a separate browser. */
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

beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

describe("password reset", () => {
  it("resets with an e-mailed link, once, and logs out old sessions", async () => {
    const owner = client();
    await owner("/api/auth/register", { body: { name: "רות", email: "ruth@test.com", password: "blue-kettle-river", workspaceName: "עסק" } });

    const anon = client();
    expect((await anon("/api/auth/forgot", { body: { email: "nobody@test.com" } })).status).toBe(200); // no leak
    await anon("/api/auth/forgot", { body: { email: "ruth@test.com" } });
    await new Promise((r) => setTimeout(r, 20)); // the reset mail goes out without holding the answer
    const mail = sentMail.find((m) => m.to === "ruth@test.com" && m.text.includes("/reset/"))!;
    const token = mail.text.match(/\/reset\/([\w-]+)/)![1];

    expect((await anon("/api/auth/reset", { body: { token, password: "short" } })).status).toBe(400);
    expect((await anon("/api/auth/reset", { body: { token, password: "sea-glass-orchard" } })).status).toBe(200);
    expect((await anon("/api/auth/reset", { body: { token, password: "paper-moon-ladder" } })).status).toBe(400); // single use

    expect((await owner("/api/me")).json.user).toBeNull(); // old session ended
    const fresh = client();
    expect((await fresh("/api/auth/login", { body: { email: "ruth@test.com", password: "blue-kettle-river" } })).status).toBe(401);
    expect((await fresh("/api/auth/login", { body: { email: "ruth@test.com", password: "sea-glass-orchard" } })).status).toBe(200);
  });
});

describe("team invites", () => {
  it("lets an owner invite a new member who can then switch workspaces", async () => {
    const owner = client();
    await owner("/api/auth/register", { body: { name: "בעלים", email: "own@test.com", password: "tramonto-verde-42", workspaceName: "סטודיו" } });
    // Inviting needs a proven e-mail: the first try mails the link; opening it proves the address.
    const first = await owner("/api/team/invites", { body: { email: "emp@test.com" } });
    expect(first.status).toBe(403);
    const mail = sentMail.find((m) => m.to === "own@test.com" && m.text.includes("/api/auth/verify/"))!;
    const vtoken = mail.text.match(/\/api\/auth\/verify\/([\w-]+)/)![1];
    // Opening the link only shows a button (mail scanners open links too); pressing it verifies.
    const page = await owner(`/api/auth/verify/${vtoken}`);
    expect(page.status).toBe(200);
    expect((await owner("/api/team/invites", { body: { email: "emp@test.com" } })).status).toBe(403);
    await owner(`/api/auth/verify/${vtoken}`, { body: {} });
    const inv = await owner("/api/team/invites", { body: { email: "emp@test.com" } });
    const token = inv.json.link.split("/invite/")[1];

    const emp = client();
    expect((await emp(`/api/invites/${token}`)).json.workspace).toBe("סטודיו");
    expect((await emp(`/api/invites/${token}/accept`, { body: { name: "עובד", email: "other@test.com", password: "olive-tree-mango-7" } })).status).toBe(400);
    expect((await emp(`/api/invites/${token}/accept`, { body: { name: "עובד", email: "emp@test.com", password: "olive-tree-mango-7" } })).status).toBe(200);
    expect((await emp("/api/me")).json.workspace.name).toBe("סטודיו");
    expect((await emp(`/api/invites/${token}/accept`, { body: {} })).status).toBe(404); // used

    // A member can't invite or remove others.
    expect((await emp("/api/team/invites", { body: {} })).status).toBe(403);
    const team = await owner("/api/team");
    expect(team.json.members).toHaveLength(2);
    const ownerId = team.json.members.find((m: { email: string }) => m.email === "own@test.com").id;
    expect((await emp(`/api/team/members/${ownerId}`, { method: "DELETE" })).status).toBe(403);

    // Joining a second business and switching between them.
    const other = client();
    await other("/api/auth/register", { body: { name: "שני", email: "second@test.com", password: "amber-fox-tunnel", workspaceName: "מאפייה" } });
    db().prepare("UPDATE users SET email_verified = 1 WHERE email = 'second@test.com'").run();
    const inv2 = await other("/api/team/invites", { body: {} });
    await emp(`/api/invites/${inv2.json.link.split("/invite/")[1]}/accept`, { body: {} });
    expect((await emp("/api/me")).json.workspace.name).toBe("מאפייה");
    const list = (await emp("/api/workspaces")).json as { id: string; name: string }[];
    expect(list.map((w) => w.name).sort()).toEqual(["מאפייה", "סטודיו"]);
    await emp("/api/workspaces/switch", { body: { id: list.find((w) => w.name === "סטודיו")!.id } });
    expect((await emp("/api/me")).json.workspace.name).toBe("סטודיו");

    // The last owner can't be removed; a removed member loses access at once.
    expect((await owner(`/api/team/members/${ownerId}`, { method: "DELETE" })).status).toBe(400);
    const empId = (await owner("/api/team")).json.members.find((m: { email: string }) => m.email === "emp@test.com").id;
    expect((await owner(`/api/team/members/${empId}`, { method: "DELETE" })).status).toBe(200);
    expect((await emp("/api/overview")).status).toBe(401);
    expect(db().prepare("SELECT count(*) AS n FROM members WHERE user_id = ?").get(empId)).toEqual({ n: 1 });
  });
});
