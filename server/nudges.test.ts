import { describe, expect, it, vi } from "vitest";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { saveAgent } from "./modules/agents";
import { assistantOffered, dueNudges, markNudge, needsOptions, needsPrompt, nextNudge, nudgeTools, ownerNeeds } from "./modules/nudges";

setDb(openDb(":memory:"));
const T0 = Date.parse("2026-12-08T09:00:00Z"); // 11:00 in Israel
db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u','g@example.com','גלית כהן','x',0)").run();
for (const [id, phone] of [["a", "+972501111111"], ["b", "+972502222222"]] as const) {
  db().prepare("INSERT INTO workspaces (id, name, locale, created_at, owner_whatsapp) VALUES (?,?,'he',?,?)").run(id, `עסק ${id}`, T0 - 2 * 864e5, phone);
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,'u','owner')").run(id);
  db().prepare("INSERT INTO owner_phone_verified (phone, workspace_id, at) VALUES (?,?,1)").run(phone, id);
  saveAgent(id, { name: "מאיה", role: "manager" as const, tools: [], description: "", instructions: "", rules: "", widget_enabled: false, greeting: "" });
}

describe("Maya moves a new business forward, without nagging", () => {
  it("asks what the owner needs first, and offers only what serves it", async () => {
    expect(needsPrompt("a")).toContain("ask once");
    expect(await nextNudge("a")).toMatchObject({ key: "needs" });
    markNudge("a", "needs");
    expect(await nextNudge("a")).toMatchObject({ key: "needs2" });
    const [save] = nudgeTools("a") as unknown as { run: (x: object) => Promise<string> }[];
    await save.run({ needs: ["customers", "assistant"], note: "אני מוכר שירות באינטרנט, בלי תורים" });
    expect(ownerNeeds("a").needs).toEqual(["customers", "assistant"]);
    expect(needsPrompt("a")).toContain("בלי תורים");
    // The profile question never asks how customers book, for a business without appointments.
    const n = await nextNudge("a");
    expect(n?.key).toBe("profile");
    expect(n?.vars.question).not.toContain("קובע");
    markNudge("a", "profile");
    expect((await nextNudge("a"))?.key).toBe("customers");
    markNudge("a", "customers");
    // The assistant is offered only where it can really be bought (on sale here, the phone voice set up).
    expect(assistantOffered("a")).toBe(false);
    expect((await nextNudge("a"))?.key).toBe("site");
    expect(needsOptions("a")).not.toContain("עוזרת אישית");
  });

  it("one message, then waits days; stops after two without an answer, and once customers come in", async () => {
    Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+14155238886" });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({ sid: "SM1" }), { status: 201 }));
    vi.useFakeTimers({ now: new Date(T0), toFake: ["Date"] });
    expect(await dueNudges()).toBe(1); // b: the needs question (a already has three nudges, the last one just now)
    expect(await dueNudges()).toBe(0); // not twice the same day
    const msg = new URLSearchParams(String((fetchMock.mock.calls[0][1] as RequestInit).body)).get("Body") ?? "";
    expect(msg).toContain("היי גלית");
    vi.setSystemTime(T0 + 3 * 864e5);
    expect(await dueNudges()).toBeGreaterThanOrEqual(1); // b: asked again, two days later
    vi.setSystemTime(T0 + 20 * 864e5);
    db().prepare("DELETE FROM owner_nudges WHERE workspace_id = 'a'").run();
    db().prepare("INSERT INTO conversations (id, workspace_id, channel, created_at, updated_at) VALUES ('c','a','widget',1,1)").run();
    expect(await dueNudges()).toBe(0); // b: two unanswered in a row; a: customers came in
    vi.useRealTimers();
    fetchMock.mockRestore();
  });

  it("Maya knows who Nirit is, even before the add-on is on", async () => {
    const { errandPrompt } = await import("./modules/errands");
    const p = await errandPrompt("a");
    expect(p).toContain("נירית");
    expect(p).toContain("ask the owner for the number");
  });
});
