/**
 * F01: the appointment Nirit agreed on a call goes to the owner's calendar. Before 7B the report
 * always said "I added it to your calendar", even when the calendar was not connected or the
 * Google call failed. Now the report says what really happened, backed by an action record.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const told = vi.hoisted(() => [] as string[]);
const google = vi.hoisted(() => ({ connected: false, fail: "" as string, made: 0 }));
vi.mock("../modules/ownerline", async (orig) => ({
  ...((await orig()) as object),
  notifyOwner: vi.fn(async (_ws: string, text: string) => (told.push(text), true)),
  ownerPhones: () => [],
}));
vi.mock("../modules/google", async (orig) => ({
  ...((await orig()) as object),
  hasGoogleScope: () => google.connected,
  gapi: vi.fn(async () => {
    if (google.fail) throw new Error(google.fail);
    google.made++;
    return { id: `ev${google.made}` };
  }),
}));

const { db } = await import("../db");
const { freshDb, errand } = await import("./errands.setup");
const e = await import("../modules/errands");
const { listActions } = await import("../actionResults");

type Tool = { name: string; run: (x: object) => Promise<string> };
async function finish(ws: string) {
  const id = errand(ws);
  const row = db().prepare("SELECT * FROM errands WHERE id = ?").get(id) as never;
  const tools = e.callTools(row, {}, {}) as unknown as Tool[];
  await tools.find((t) => t.name === "finish_call")!.run({ outcome: "done", summary: "נקבע ליום חמישי 10:00", appointment: { start: "2026-12-17T10:00", minutes: 30 } });
  await e.errandEnded(id, "completed");
  return id;
}

beforeEach(() => {
  freshDb();
  told.length = 0;
  Object.assign(google, { connected: false, fail: "", made: 0 });
});

describe("F01 errand appointment and the calendar", () => {
  it("calendar not connected: the report does not claim it was added, and says how to fix it (he)", async () => {
    await finish("he1");
    const report = told.at(-1)!;
    expect(report).not.toContain("הוספתי את זה ליומן");
    expect(report).toContain("לא נוסף ליומן");
    const a = listActions("he1").find((r) => r.kind === "errand.calendar")!;
    expect(a).toMatchObject({ status: "FAILED", failure: "not_connected", needsHuman: true });
  });

  it("Google call fails: honest report, temporary failure recorded (it)", async () => {
    db().prepare("INSERT INTO google_accounts (workspace_id, email, calendar_id, refresh_token, scopes, created_at) VALUES ('it1','x@y.z','primary','r','calendar',0)").run();
    Object.assign(google, { connected: true, fail: "HTTP 503" });
    await finish("it1");
    expect(told.at(-1)!).not.toMatch(/aggiunto al tuo calendario|aggiunto in agenda/i);
    expect(told.at(-1)!).toContain("non è stato aggiunto");
    expect(listActions("it1").find((r) => r.kind === "errand.calendar")).toMatchObject({ status: "FAILED", failure: "temporary" });
  });

  it("added for real: the line is there and the record has the event id as proof", async () => {
    db().prepare("INSERT INTO google_accounts (workspace_id, email, calendar_id, refresh_token, scopes, created_at) VALUES ('he1','x@y.z','primary','r','calendar',0)").run();
    google.connected = true;
    await finish("he1");
    expect(told.at(-1)!).toContain("הוספתי את זה ליומן");
    expect(listActions("he1").find((r) => r.kind === "errand.calendar")).toMatchObject({ status: "SUCCESS", proof: { eventId: "ev1" } });
  });
});
