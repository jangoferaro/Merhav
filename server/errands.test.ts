import { describe, expect, it, vi } from "vitest";

const told = vi.hoisted(() => [] as string[]);
vi.mock("./modules/ownerline", async (orig) => ({
  ...((await orig()) as object),
  notifyOwner: vi.fn(async (_ws: string, text: string) => {
    told.push(text);
    return true;
  }),
}));

process.env.ELEVENLABS_API_KEY = "el";
process.env.ELEVENLABS_VOICE_ID = "v1";
process.env.ERRAND_FROM = "+97230000000";
const { openDb, setDb, db } = await import("./db");
const { ENV } = await import("./env");
const e = await import("./modules/errands");
const { maskValue } = await import("../shared/errands");
const { meters } = await import("./modules/meters");

Object.assign(ENV, { twilioSid: "AC1", twilioToken: "tok", publicUrl: "https://app.example" });
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, owner_whatsapp) VALUES ('w','סטודיו טל','he','business',0,'+972501111111'), ('f','חינם','he','free',0,'')").run();
db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u','t@x.co','טל כהן','x',0)").run();
db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('w','u','owner')").run();

const placed: Record<string, string>[] = [];
e.setErrandTwilio((async (_p: string, init?: { form?: Record<string, string> }) => {
  placed.push(init!.form!);
  return { sid: `CA${placed.length}` };
}) as never);
e.errandTiming.waitMs = 300;
e.errandTiming.pollMs = 20;

const tue11 = Date.UTC(2026, 11, 8, 9, 0); // Tuesday 11:00 in Israel
const sat11 = Date.UTC(2026, 11, 12, 9, 0);
const flush = () => new Promise((r) => setTimeout(r, 30));

describe("Nirit: the owner's personal details", () => {
  it("are stored sealed, shown masked, and cleared field by field or all at once", async () => {
    await e.saveProfile("w", { fullName: "טל כהן", idNumber: "123456789", carNumber: "12-345-67", notAField: "x" });
    const raw = (db().prepare("SELECT sealed FROM owner_profiles WHERE workspace_id = 'w'").get() as { sealed: string }).sealed;
    expect(raw).not.toContain("123456789");
    const view = await e.profileView("w");
    expect(view.find((f) => f.key === "idNumber")!.value).toBe(maskValue("123456789"));
    expect(view.find((f) => f.key === "fullName")!.value).toBe("טל כהן");
    expect(view.some((f) => f.key === "notAField")).toBe(false);
    await e.saveProfile("w", { carNumber: null });
    expect((await e.readProfile("w")).carNumber).toBeUndefined();
  });

  it("a detail is masked wherever it would be stored, however it was spoken", () => {
    const p = { idNumber: "123456789" };
    expect(e.maskIn("תעודת זהות 123-456-789, נכון", p)).not.toMatch(/123.?456.?789/);
    expect(e.maskIn("12345 6789", p)).not.toContain("6789 ");
  });
});

describe("Nirit: calls for the owner", () => {
  it("only with the add-on, the owner's yes, a real number, and never the owner's own", async () => {
    const tool = e.errandTools("w")[0] as unknown as { schema: { safeParse: (x: object) => { success: boolean } } };
    expect(tool.schema.safeParse({ toName: "דני", toPhone: "0521234567", goal: "לקבוע תספורת", ownerConfirmed: false }).success).toBe(false);
    await expect(e.requestErrand("f", { toName: "x", toPhone: "0521234567", goal: "לקבוע תור" })).rejects.toThrow();
    await expect(e.requestErrand("w", { toName: "x", toPhone: "050-111-1111", goal: "לקבוע תור" }, tue11)).rejects.toThrow();
  });

  it("calls now in calling hours, from the platform line, and waits for Sunday on Shabbat", async () => {
    const later = await e.requestErrand("w", { toName: "מספרת דני", toPhone: "052-999-8888", goal: "לקבוע תספורת" }, sat11);
    expect(later.later).toBe(true);
    db().prepare("DELETE FROM errands").run();
    const r = await e.requestErrand("w", { toName: "מספרת דני", toPhone: "052-123-4567", goal: "לקבוע תספורת ביום חמישי אחרי חמש", limits: "חמישי או שישי בבוקר", share: ["fullName", "idNumber"] }, tue11);
    await flush();
    expect(r.later).toBe(false);
    expect(placed.at(-1)).toMatchObject({ To: "+972521234567", From: "+97230000000" });
    expect(placed.at(-1)!.Url).toBe(`https://app.example/hooks/errand/${r.id}`);
    // A second call while she is on the line waits its turn.
    await expect(e.requestErrand("w", { toName: "מוסך", toPhone: "0527777777", goal: "לברר מחיר טיפול" }, tue11)).rejects.toThrow();
  });

  it("opens by saying she is an AI calling for the owner, and the call is transcribed", async () => {
    const id = (db().prepare("SELECT id FROM errands WHERE status = 'calling'").get() as { id: string }).id;
    const a = (await e.errandAnswered(id))!;
    expect(a.opener).toContain("נירית");
    expect(a.opener).toContain("AI");
    expect(a.opener).toContain("טל כהן");
    expect(a.opener).toContain("מתומללת");
  });

  it("asks the owner mid-call; the owner's WhatsApp reply reaches her, not the CEO", async () => {
    const row = e.errandRow((db().prepare("SELECT id FROM errands WHERE status = 'calling'").get() as { id: string }).id)!;
    const tools = e.callTools(row, await e.readProfile("w"), {}) as unknown as { name: string; run: (x: object) => Promise<string> }[];
    const t = (n: string) => tools.find((x) => x.name === n)!;
    await t("ask_owner").run({ question: "חמישי מלא. שישי ב-10 או ראשון ב-17?" });
    expect(told.at(-1)).toContain("שישי ב-10");
    const waiting = t("wait_for_owner").run({});
    expect(e.takeOwnerAnswer("w", "שישי ב-10")).toBe(true);
    expect(await waiting).toContain("שישי ב-10");
    // With no open question, the owner's next message goes to the CEO as usual.
    expect(e.takeOwnerAnswer("w", "תודה")).toBe(false);
  });

  it("without an answer she waits about a minute, then doesn't decide for the owner", async () => {
    const row = e.errandRow((db().prepare("SELECT id FROM errands WHERE status = 'calling'").get() as { id: string }).id)!;
    const tools = e.callTools(row, await e.readProfile("w"), {}) as unknown as { name: string; run: (x: object) => Promise<string> }[];
    const t = (n: string) => tools.find((x) => x.name === n)!;
    await t("ask_owner").run({ question: "מקדמה של 50 שקל?" });
    await t("wait_for_owner").run({});
    await t("wait_for_owner").run({});
    expect(await t("wait_for_owner").run({})).toMatch(/Don't decide/);
  });

  it("gives only a detail the owner allowed for this call", async () => {
    const row = e.errandRow((db().prepare("SELECT id FROM errands WHERE status = 'calling'").get() as { id: string }).id)!;
    await e.saveProfile("w", { carNumber: "1234567" });
    const tools = e.callTools(row, await e.readProfile("w"), {}) as unknown as { name: string; run: (x: object) => Promise<string> }[];
    const detail = tools.find((x) => x.name === "personal_detail")!;
    expect(await detail.run({ field: "idNumber" })).toBe("123456789");
    expect(await detail.run({ field: "carNumber" })).toMatch(/^Not allowed/);
  });

  it("reports to the owner when the call ends, masked, and counts the call", async () => {
    const row = e.errandRow((db().prepare("SELECT id FROM errands WHERE status = 'calling'").get() as { id: string }).id)!;
    const tools = e.callTools(row, await e.readProfile("w"), {}) as unknown as { name: string; run: (x: object) => Promise<string> }[];
    await tools.find((x) => x.name === "finish_call")!.run({ outcome: "done", summary: "נקבע תור לשישי ב-10:00 על שם טל, ת.ז. 123456789" });
    await e.errandEnded(row.id, "completed");
    const report = told.at(-1)!;
    expect(report).toContain("שישי ב-10:00");
    expect(report).not.toContain("123456789");
    expect(e.errandRow(row.id)!.status).toBe("done");
    expect(e.errandsThisMonth("w")).toBe(1);
    expect(meters("w").find((m) => m.key === "assistantCalls")).toMatchObject({ used: 1, limit: 10 });
  });

  it("no answer: one more try later, then the owner is told", async () => {
    db().prepare("DELETE FROM errands").run();
    const r = await e.requestErrand("w", { toName: "מרפאה", toPhone: "0526666666", goal: "לברר תור" }, tue11);
    await flush();
    await e.errandEnded(r.id, "no-answer", tue11);
    expect(e.errandRow(r.id)!.status).toBe("queued");
    db().prepare("UPDATE errands SET status = 'calling', attempts = 2 WHERE id = ?").run(r.id);
    await e.errandEnded(r.id, "no-answer", tue11);
    expect(e.errandRow(r.id)!.status).toBe("no_answer");
    expect(told.at(-1)).toContain("מרפאה");
    expect(e.errandsThisMonth("w")).toBe(0); // unanswered calls aren't counted
  });

  it("deleting the details removes them entirely", async () => {
    e.deleteProfile("w");
    expect(await e.readProfile("w")).toEqual({});
  });
});

describe("Nirit's own line", () => {
  it("is bought only when switched on, once, and a call back rings the owner whose assistant called", async () => {
    expect(await e.ensurePlatformLine()).toBe("+97230000000"); // ERRAND_FROM set: nothing bought
    db().prepare("INSERT INTO errands (id, workspace_id, to_phone, goal, status, answered, due_at, created_at) VALUES ('x1','w','+972529990000','g','done',1,0,?)").run(Date.now());
    expect(e.ownerForCallback("+972529990000")).toEqual({ ws: "w", owner: "+972501111111" });
    expect(e.ownerForCallback("+972520000000")).toBeNull();
  });
});
