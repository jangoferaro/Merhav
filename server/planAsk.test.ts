/**
 * While nobody can pay online, the plan page said "to change plan, contact us" and gave no way to do it. The owner asks
 * for the plan with one press; we hear of it by mail and in the list of what happened lately.
 */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";

setDb(openDb(":memory:"));
const { createApp } = await import("./index");
const { createUserWithWorkspace, startSession } = await import("./auth");
const { ENV } = await import("./env");
const { sentMail } = await import("./mailer");
const { adminStats } = await import("./modules/adminStats");

let server: Server, base = "";
const admins = [...ENV.adminEmails];
beforeAll(async () => {
  ENV.adminEmails.splice(0, ENV.adminEmails.length, "us@visit.test");
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  ENV.adminEmails.splice(0, ENV.adminEmails.length, ...admins);
  server.close();
});

const enter = (user: string, ws: string) => {
  let cookie = "";
  startSession({ cookie: (name: string, token: string) => void (cookie = `${name}=${token}`) } as never, user, ws);
  return async (path: string, body?: unknown) => {
    const r = await fetch(base + path, { method: body ? "POST" : "GET", headers: { cookie, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: (await r.json()) as { asked: string[]; onlinePayment: boolean } };
  };
};

describe("asking for a plan", () => {
  for (const [market, business, plan] of [["he", "קרמיקה עם נועה", "Pro"], ["it", "Bottega Lina", "Pro"]] as const)
    it(`reaches us once, and stays marked for the owner (${market})`, async () => {
      const o = createUserWithWorkspace(`o-${market}@visit.test`, "Noa", "blue-kettle-river-7", business, market, { verified: true });
      const go = enter(o.userId, o.workspaceId);
      expect((await go("/api/plan")).json).toMatchObject({ asked: [], onlinePayment: false });
      const before = sentMail.length;
      expect((await go("/api/plan/ask", { plan: "pro" })).status).toBe(200);
      expect((await go("/api/plan/ask", { plan: "pro" })).status).toBe(200);
      const mails = sentMail.slice(before);
      expect(mails).toHaveLength(1);
      expect(mails[0].to).toBe("us@visit.test");
      expect(mails[0].subject).toContain(business);
      expect(mails[0].text).toContain(plan);
      expect(mails[0].text).toContain(`o-${market}@visit.test`);
      expect(mails[0].text).toContain(market === "he" ? "המסלול היום: תקופת ניסיון" : "Piano di oggi: periodo di prova");
      expect(mails[0].text).not.toMatch(/[{}]/);
      expect((await go("/api/plan")).json.asked).toEqual(["pro"]);
      expect(adminStats().recent).toContainEqual(expect.objectContaining({ kind: "asked", business, what: "pro" }));
      // Nothing about the plan itself has changed, and no money is counted.
      expect((db().prepare("SELECT plan FROM workspaces WHERE id = ?").get(o.workspaceId) as { plan: string }).plan).toBe("free");
      expect(adminStats().revenue.total).toBe(0);
    });

  it("is the owner's: a member of staff can't, and nobody asks for a plan that is not theirs", async () => {
    const o = createUserWithWorkspace("boss@visit.test", "Noa", "blue-kettle-river-7", "סטודיו", "he", { verified: true });
    const s = createUserWithWorkspace("staff@visit.test", "Dan", "blue-kettle-river-7", "אחר", "he", { verified: true });
    db().prepare("INSERT INTO members (user_id, workspace_id, role) VALUES (?,?,'member')").run(s.userId, o.workspaceId);
    const before = sentMail.length;
    expect((await enter(s.userId, o.workspaceId)("/api/plan/ask", { plan: "pro" })).status).toBe(403);
    expect((await enter(o.userId, o.workspaceId)("/api/plan/ask", { plan: "personal" })).status).toBe(403);
    expect((await enter(o.userId, o.workspaceId)("/api/plan/ask", { plan: "free" })).status).toBe(400);
    expect(sentMail).toHaveLength(before);
  });
});
