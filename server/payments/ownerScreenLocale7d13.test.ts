/**
 * 7D.13-H (QA): the owner's payments screen speaks the business's language. Found in the local run:
 * a Hebrew / Italian owner saw English on /payments (refused actions, "not included" lines, the
 * history's " by the owner"). Agents keep the English texts (prompt-facing); the owner's API answers
 * in the workspace language and gives codes the screen can translate.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb } from "../db";
import { createApp } from "../index";

setDb(openDb(":memory:"));

const ENGLISH = /\b(the|is|than|nothing|was|balance|recorded|by)\b/i;

describe("payments owner screen in he / it", () => {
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
    await call("he", "/api/auth/register", { name: "o", email: "he@payscreen.test", password: "tramonto-verde-42", workspaceName: "סלון", locale: "he" });
    await call("it", "/api/auth/register", { name: "o", email: "it@payscreen.test", password: "tramonto-verde-42", workspaceName: "Salone", locale: "it" });
  });
  afterAll(() => server.close());

  for (const [who, script] of [
    ["he", /[֐-׿]/],
    ["it", /[àèéìòù]|\b(il|la|del|non|è)\b/i],
  ] as const) {
    it(`${who}: a refused action is explained in the owner's language, with its code`, async () => {
      const id = (await call(who, "/api/payments", { customer_name: "A", amount: 100 })).json.request.id as string;
      const over = await call(who, `/api/payments/${id}/payment`, { amount: 500 });
      expect(over.status).toBe(409);
      expect(over.json.code).toBe("over_balance");
      expect(over.json.error).toMatch(script);
      expect(over.json.error).not.toMatch(ENGLISH);
      const bad = await call(who, `/api/payments/${id}/payment`, { amount: "abc" });
      expect(bad.json.code).toBe("bad_amount");
      expect(bad.json.error).toMatch(script);
      const remind = await call(who, `/api/payments/${id}/remind`, {});
      expect(remind.status).toBe(409);
      expect(remind.json.code).toBe("blocked");
      expect(remind.json.error).toMatch(script);
    });

    it(`${who}: the summary's "not included" lines come with codes; the history has no English suffix`, async () => {
      const list = await call(who, "/api/payments");
      expect(list.json.summary.missing_codes).toContainEqual({ code: "no_contact", n: 1 });
      const id = list.json.requests[0].id as string;
      const paid = await call(who, `/api/payments/${id}/payment`, { amount: 10, method: "cash" });
      expect(paid.status).toBe(200);
      const rec = (paid.json.history as { action: string; detail: string }[]).find((h) => h.action === "payment")!;
      expect(rec.detail).not.toMatch(/by the owner/);
    });
  }
});
