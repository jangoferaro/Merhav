/**
 * WH-2: toll fraud through the public "call me back" button. Any anonymous visitor of an Italian
 * business's site can make the business's Twilio line dial an Italian premium-rate number (+39 89x,
 * e.g. 899/892), because the only check is /^\+39\d{8,11}$/ (server/modules/leadCallback.ts:102).
 * Secure behaviour asserted: premium / special-rate ranges are refused, nothing is queued or dialled.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import { db, openDb, setDb } from "../../server/db";
import { ENV } from "../../server/env";

setDb(openDb(":memory:"));
const { createApp } = await import("../../server/index");
const { saveAgent } = await import("../../server/modules/agents");
const { setPhoneFetch } = await import("../../server/modules/phoneNumbers");

let server: Server;
let base = "";
const dialled: string[] = [];

beforeAll(async () => {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, site_enabled, site_slug) VALUES ('it1','Pizzeria','it','business',0,1,'pizzeria')").run();
  const desk = saveAgent("it1", { name: "Desk", role: "manager" as const, tools: [], description: "", instructions: "", rules: "", widget_enabled: true, greeting: "" });
  db().prepare("INSERT INTO phone_numbers (workspace_id, number, sid, agent_id, created_at) VALUES ('it1','+390212345678','PN1',?,0)").run(desk.id);
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "tok", publicUrl: "https://platform.test" });
  setPhoneFetch((async (url: string, init: RequestInit) => {
    if (url.includes("/Calls.json")) dialled.push(new URLSearchParams(String(init.body)).get("To") ?? "");
    return new Response(JSON.stringify({ sid: "CA" + dialled.length }), { status: 201 });
  }) as typeof fetch);
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => server.close());

describe("WH-2 lead callback to premium-rate numbers", () => {
  it("an anonymous visitor cannot queue a call to an Italian 899 premium number", async () => {
    const r = await fetch(`${base}/api/public/site/pizzeria/callback`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Mario", phone: "+39899123456" }) });
    await new Promise((ok) => setTimeout(ok, 50));
    // The scheduler places the call at the next calling window.
    const { dueCallbacks, nextCallTime } = await import("../../server/modules/leadCallback");
    await dueCallbacks(nextCallTime("it1", Date.now()));
    const queued = db().prepare("SELECT phone FROM lead_callbacks").all() as { phone: string }[];
    // Today: 200 {ok:true}, the premium number is queued (and dialled at once inside calling hours).
    expect({ status: r.status, queued: queued.map((q) => q.phone), dialled }).toEqual({ status: 400, queued: [], dialled: [] });
  });
});
