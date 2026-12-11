/**
 * ABUSE-5 (Low): /api/auth/forgot (team.ts) is limited only per client IP (5/hour per IPv4 or IPv6 /64),
 * never per target account, so rotating addresses floods one user's inbox with reset mails.
 * Secure behaviour asserted: at most a few reset mails per account per hour.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import { openDb, setDb } from "../../server/db";
import { sentMail } from "../../server/mailer";
import { call, listen, register } from "./helpers";

setDb(openDb(":memory:"));
const { createApp } = await import("../../server/index");
let server: Server;
let base = "";
beforeAll(async () => ({ server, base } = await listen(createApp)));
afterAll(() => server.close());

describe("ABUSE-5 password-reset mail flood", () => {
  it("one account gets a bounded number of reset mails, whatever the source addresses", async () => {
    await register(base, "victim@example.org", "Victim Shop");
    const before = sentMail.length;
    for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) await call(base, "POST", "/api/auth/forgot", { email: "victim@example.org" }, { ip: `2001:db8:${i}::1` });
    await new Promise((r) => setTimeout(r, 50));
    const n = sentMail.slice(before).filter((m) => m.to === "victim@example.org").length;
    console.log("reset mails to one account in one hour:", n);
    expect(n).toBeLessThanOrEqual(5);
  });
});
