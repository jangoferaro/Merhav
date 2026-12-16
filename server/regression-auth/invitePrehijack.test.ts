/**
 * AUTH-1: pre-registering a victim's e-mail through an invite survives the "take back".
 *
 * An owner (attacker) invites a co-owner by link, then accepts the link himself, creating an account
 * with the victim's e-mail address (no proof of the address is needed: team.ts:281-291). The victim
 * later signs up / resets / signs in with Google. takeBack() (emailVerify.ts:85-88) skips every business
 * with more than one owner, so the account the victim now holds stays a co-owner inside the attacker's
 * business, where the attacker is the primary owner who can't be removed (team.ts:241). The victim lands
 * in that business (members LIMIT 1) and everything they connect there is the attacker's.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "../../server/db";

setDb(openDb(":memory:"));
const { createApp } = await import("../../server/index");
const { sentMail } = await import("../../server/mailer");

let server: Server;
let base = "";
function client() {
  let cookie = "";
  return async (path: string, opts: { method?: string; body?: unknown } = {}) => {
    const res = await fetch(base + path, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      redirect: "manual",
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

describe("AUTH-1 invite pre-hijack", () => {
  it("the mailbox owner taking the account back is not left inside the attacker's business", async () => {
    // Attacker: an ordinary verified owner of his own business.
    const attacker = client();
    expect((await attacker("/api/auth/register", { body: { name: "Mallory", email: "mallory@evil.test", password: "copper-lantern-violet-9", workspaceName: "Victim Bakery" } })).status).toBe(200);
    const vmail = sentMail.find((m) => m.to === "mallory@evil.test" && m.text.includes("/api/auth/verify/"))!;
    const vtoken = vmail.text.match(/\/api\/auth\/verify\/([\w-]+)/)![1];
    await attacker(`/api/auth/verify/${vtoken}`, { method: "POST" });
    const wsA = (await attacker("/api/me")).json.workspace.id as string;

    // A co-owner invite by link; the attacker accepts it himself, as the victim's address.
    const inv = await attacker("/api/team/invites", { body: { role: "owner" } });
    expect(inv.status).toBe(200);
    const token = inv.json.link.split("/invite/")[1];
    const mallory2 = client();
    expect((await mallory2(`/api/invites/${token}/accept`, { body: { name: "Victim", email: "victim@corp.test", password: "granite-meadow-falcon-4" } })).status).toBe(200);
    const x = db().prepare("SELECT id FROM users WHERE email = 'victim@corp.test'").get() as { id: string };

    // Later the victim arrives: sign-up says the e-mail is taken, so "forgot password" (or Google).
    const victim = client();
    expect((await victim("/api/auth/register", { body: { name: "Victim", email: "victim@corp.test", password: "silver-harbor-quartz-2", workspaceName: "My shop" } })).status).toBe(409);
    await victim("/api/auth/forgot", { body: { email: "victim@corp.test" } });
    await new Promise((r) => setTimeout(r, 30));
    const rmail = sentMail.find((m) => m.to === "victim@corp.test" && m.text.includes("/reset/"))!;
    const rtoken = rmail.text.match(/\/reset\/([\w-]+)/)![1];
    expect((await victim("/api/auth/reset", { body: { token: rtoken, password: "silver-harbor-quartz-2" } })).status).toBe(200);

    const me = (await victim("/api/me")).json;
    // Today: the victim is signed in to the attacker's business, as a co-owner under the attacker as primary.
    const primary = (db().prepare("SELECT primary_owner FROM workspaces WHERE id = ?").get(wsA) as { primary_owner: string }).primary_owner;
    console.log("victim lands in", me.workspace?.name, "attacker's ws?", me.workspace?.id === wsA, "primary is attacker?", primary !== x.id);

    // Secure behaviour: what the earlier registrant set up (a membership in his own business) does not survive.
    expect(me.workspace?.id).not.toBe(wsA);
    expect(db().prepare("SELECT 1 FROM members WHERE user_id = ? AND workspace_id = ?").get(x.id, wsA)).toBeUndefined();
  });
});
