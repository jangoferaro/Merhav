/**
 * 7D.14-T6: the decision preview is read only and says, per dummy business of every plan (he, it), what each
 * pending decision would change. Also: the admin route is the platform admin's only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { sha256 } = await import("../auth");
const { createApp } = await import("../index");
const { buildDummyBusinesses } = await import("./fixture");
const { previewAll, previewBusiness } = await import("../decisionPreview");

const AT = Date.now(); // the plan (trial or not) is read against the real clock
let server: Server;
let base = "";

function dump() {
  const tables = (db().prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
  return tables.map((t) => `${t}:${JSON.stringify(db().prepare(`SELECT * FROM "${t}"`).all())}`).join("\n");
}

beforeAll(async () => {
  for (const k of ["DECISION_FREE_CHANNEL_HANDOFF", "DECISION_PAUSE_OVER_ALLOWANCE"]) delete process.env[k];
  // Both markets in one database for the test: the business's own locale decides (MARKET=multi).
  Object.assign(ENV, { publicUrl: "https://app.example", adminEmails: ["boss@example.test"], market: null });
  setDb(openDb(":memory:"));
  buildDummyBusinesses(AT);
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('boss','boss@example.test','boss','x',0,1)").run();
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
const MARKET = ENV.market;
afterAll(() => {
  server.close();
  ENV.market = MARKET;
});

const session = (user: string, ws: string) => {
  const token = `tok-${user}-${Math.random().toString(36).slice(2)}`;
  db().prepare("INSERT INTO sessions (token_hash, user_id, workspace_id, expires_at, created_at) VALUES (?,?,?,?,?)").run(sha256(token), user, ws, Date.now() + 864e5, Date.now());
  return { cookie: `sid=${token}` };
};

describe("the preview", () => {
  it("changes nothing in the database", () => {
    const before = dump();
    previewAll(AT);
    expect(dump()).toBe(before);
  });

  it.each(["he", "it"])("%s: what each decision would change, per plan", (l) => {
    const p = (c: string) => previewBusiness(`${l}-${c}`, AT);
    // Nothing is in force by default.
    for (const c of ["free-trial", "starter", "business"]) expect(Object.values(p(c).decisions).every((d) => !d.inForce && d.source === "default")).toBe(true);
    // Pause over allowance: Free after the trial keeps 2 of 31, Starter 8 of 31; Pro and Business none.
    expect(p("free-trial").pauseOverAllowance.now.wouldPause).toHaveLength(29);
    expect(p("free-trial").pauseOverAllowance.now.customerFacingPaused).toEqual([]);
    expect(p("starter").pauseOverAllowance.now.wouldPause).toHaveLength(23);
    expect(p("pro").pauseOverAllowance.now.wouldPause).toEqual([]);
    expect(p("business").pauseOverAllowance.now.wouldPause).toEqual([]);
    expect(p("free-small").pauseOverAllowance.now.wouldPause).toEqual([]);
    // On the trial nothing pauses now; when it ends with no plan bought (Free), 29 would.
    expect(p("trial").pauseOverAllowance.now.wouldPause).toEqual([]);
    expect(p("trial").pauseOverAllowance.afterTrial).toMatchObject({ plan: "free" });
    expect(p("trial").pauseOverAllowance.afterTrial!.wouldPause).toHaveLength(29);
    // Free channels: only the Free businesses; 3 WhatsApp + 2 e-mail conversations, 10 customer messages.
    expect(p("free-trial").freeChannelHandoff).toMatchObject({ applies: true, conversations: { whatsapp: 3, email: 2 }, customerMessages: 10 });
    expect(p("starter").freeChannelHandoff).toMatchObject({ applies: false, conversations: { whatsapp: 0, email: 0 }, customerMessages: 0 });
    // Staff: nobody got approval automatically; the one explicit grant shows.
    for (const s of p("starter").staff) expect(s).toMatchObject({ nowCanApprove: [], needsOwnerGrantFor: ["messages", "bookings", "studio"] });
    const biz = p("business").staff;
    expect(biz.find((s) => s.role === "admin")).toMatchObject({ nowCanApprove: ["bookings"], needsOwnerGrantFor: ["messages", "studio"] });
    expect(biz.find((s) => s.role === "member")!.nowCanApprove).toEqual([]);
  });
});

describe("the admin route", () => {
  it("is the platform admin's only, and read only", async () => {
    const owner = await fetch(`${base}/api/admin/decisions/preview`, { headers: session("he-pro-owner", "he-pro") });
    expect(owner.status).toBe(403);
    const before = dump().replace(/sessions:.*\n/, "");
    const r = await fetch(`${base}/api/admin/decisions/preview?ws=it-starter`, { headers: session("boss", "it-starter") });
    expect(r.status).toBe(200);
    expect((await r.json()).pauseOverAllowance.now.wouldPause).toHaveLength(23);
    expect(dump().replace(/sessions:.*\n/, "")).toBe(before);
    expect((await fetch(`${base}/api/admin/decisions/preview?ws=nope`, { headers: session("boss", "it-starter") })).status).toBe(404);
  });
});
