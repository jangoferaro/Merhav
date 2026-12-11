/**
 * ABUSE-2: anonymous visitors burn a paying business's whole monthly AI allowance through the chat
 * widget. public.ts:121-124 claims "many addresses together can't use up its monthly AI allowance",
 * but the per-business ceiling is 300/hour and 1,500/day, larger than the Starter month (600) and
 * close to Pro (2,000). Per-IP is 40/hour, keyed on the /64 for IPv6, so a handful of IPv4 addresses
 * (or one IPv6 /56 = 256 /64s) are enough. After that every real customer gets "limit reached" and
 * the conversation is dumped on the owner for the rest of the month.
 * The LLM is mocked; each accepted turn is counted in ai_replies like a real one.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";

vi.mock("../../server/llm", async (orig) => {
  const real = (await orig()) as object;
  return {
    ...real,
    runToolLoop: vi.fn(async () => ({ appended: [{ role: "assistant", content: [{ type: "text", text: "ok" }] }], text: "ok" })),
  };
});

import { openDb, setDb, db } from "../../server/db";
import { canUseAi, aiRepliesThisMonth, workspacePlan } from "../../server/plans";
import { saveAgent } from "../../server/modules/agents";
import { listen } from "./helpers";

setDb(openDb(":memory:"));
const { createApp } = await import("../../server/index");
let server: Server;
let base = "";
let token = "";

beforeAll(async () => {
  ({ server, base } = await listen(createApp));
  // A paying Starter business (600 AI replies a month), its widget on.
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('biz','Salon','he','starter',?)").run(Date.now() - 864e5);
  const a = saveAgent("biz", { name: "Desk", description: "", instructions: "", rules: "", tools: [], greeting: "hi", role: "manager", widget_enabled: true, parent_id: null } as never) as { public_token: string };
  token = a.public_token;
});
afterAll(() => server.close());

async function chat(ip: string, visitor: string) {
  const r = await fetch(`${base}/api/public/agents/${token}/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ message: "x".repeat(2000), visitor }),
  });
  await r.text();
  return r.status;
}

describe("ABUSE-2 anonymous widget flood vs the monthly AI allowance", () => {
  it("anonymous traffic within the server's own limits can't exhaust the month", async () => {
    const limit = workspacePlan("biz").limits.aiReplies;
    expect(limit).toBe(600);
    let accepted = 0;
    // Two hours in a row: 8 IPv6 /64s x 40 messages (the per-IP hour limit) each hour hits the 300/hour
    // business ceiling; the 1,500/day ceiling is never reached.
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let hour = 0; hour < 2; hour++) {
      vi.setSystemTime(Date.now() + 61 * 60e3);
      for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 40; j++) if ((await chat(`2001:db8:${hour}:${i.toString(16)}::1`, `visitor-${hour}-${i}-${j}`)) === 200) accepted++;
      }
    }
    vi.useRealTimers();
    console.log("accepted anonymous turns:", accepted, "ai replies counted:", aiRepliesThisMonth("biz"), "canUseAi:", canUseAi("biz"));
    // Secure: the per-business anonymous ceiling stays well under the month, so real customers keep being answered.
    expect(canUseAi("biz")).toBe(true);
  }, 120_000);
});
