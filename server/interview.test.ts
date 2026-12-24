import { describe, expect, it, vi } from "vitest";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { saveAgent } from "./modules/agents";
import { dueInterviews, interviewPrompt, interviewTools, missingAnswers } from "./modules/interview";
import { getSiteContent } from "./modules/site";

setDb(openDb(":memory:"));
// Three hours before the faked "now" of the WhatsApp test (11:00 in Israel), whatever the real clock says.
const old = Date.parse("2026-12-08T09:00:00Z") - 3 * 3600e3;
db().prepare("INSERT INTO workspaces (id, name, locale, created_at, owner_whatsapp) VALUES ('i','סטודיו','he',?, '+972501234567')").run(old);
db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u','g@example.com','גלית כהן','x',0)").run();
db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('i','u','owner')").run();

describe("page interview", () => {
  it("asks only for what is missing, and saves the owner's words", async () => {
    expect(missingAnswers("i")).toEqual(["story", "praise", "different", "detail"]);
    expect(interviewPrompt("i")).toContain("ONE missing question");
    const [save] = interviewTools("i");
    expect(await save.run({ question: "praise", answer: " שאני זוכרת את השם של כולם " } as never)).toContain("Still missing");
    expect(getSiteContent("i").brief.praise).toBe("שאני זוכרת את השם של כולם");
    for (const q of ["story", "different", "detail"]) await save.run({ question: q, answer: "x" } as never);
    expect(missingAnswers("i")).toEqual([]);
    expect(interviewPrompt("i")).toBe("");
  });

  it("opens once on the owner's WhatsApp, by first name, at a decent hour", async () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, created_at, owner_whatsapp, morning_brief) VALUES ('j','מספרה','he',?, '+972501234568', 0)").run(old);
    db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('j','u','owner')").run();
    db().prepare("INSERT INTO owner_phone_verified (phone, workspace_id, at) VALUES ('+972501234568','j',1)").run();
    saveAgent("j", { name: "נועה", role: "manager" as const, tools: [], description: "", instructions: "", rules: "", widget_enabled: false, greeting: "" });
    Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+14155238886" });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ sid: "SM1" }), { status: 201 }));
    vi.useFakeTimers({ now: new Date("2026-12-08T09:00:00Z"), toFake: ["Date"] }); // 11:00 in Israel
    expect(await dueInterviews()).toBe(1);
    expect(await dueInterviews()).toBe(0);
    const msg = new URLSearchParams(String((fetchMock.mock.calls[0][1] as RequestInit).body)).get("Body") ?? "";
    expect(msg).toContain("היי גלית");
    expect(msg).toContain("איך התחלת");
    vi.useRealTimers();
    fetchMock.mockRestore();
  });
});
