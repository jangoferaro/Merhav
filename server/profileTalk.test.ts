import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

/** What the model answers next (else the first test's answer), and what it was asked. */
const model = vi.hoisted(() => ({ next: null as Record<string, unknown> | null, asked: { system: "", prompt: "" } as { system: string; prompt: string; schema?: unknown } }));

vi.mock("./llm", async (orig) => {
  const real = (await orig()) as object;
  const empty = { about: "", services: [], removeServices: [], hours: "", address: "", serviceArea: "", phone: "", email: "", website: "", bookingInfo: "", paymentMethods: "", depositPolicy: "", cancellationPolicy: "", otherPolicies: "", faq: [], changed: [] };
  return {
    ...real,
    generateStructured: vi.fn(async (o: { system: string; prompt: string; feature: string; schema: unknown }) =>
      o.feature === "placeholders"
        ? { values: [] }
        : ((model.asked = o), model.next)
        ? { ...empty, ...model.next }
        : // "a haircut is 90 now, closed on Fridays, we no longer do colour"
          { ...empty, services: [{ name: "תספורת", price: "90 ₪", duration: "", notes: "" }], removeServices: ["צבע"], hours: "א'-ה' 9-19, שישי סגור", changed: ["מחיר תספורת", "שעות"] }
    ),
  };
});

const { openDb, setDb, db } = await import("./db");
const { nextQuestion, tellBusiness, profileSummary } = await import("./modules/profileTalk");
const { getProfile } = await import("./modules/profile");
const { nudgeTools } = await import("./modules/nudges");

setDb(openDb(":memory:"));
db()
  .prepare("INSERT INTO workspaces (id, name, locale, created_at, trial_ends_at, business_description, profile) VALUES ('b','מספרת דני','he',0, 9e15, ?, ?)")
  .run("מספרה לגברים בחיפה, תספורות וזקן כבר עשרים שנה. [קהל_יעד]", JSON.stringify({ services: [{ name: "תספורת", price: "80 ₪" }, { name: "צבע", price: "200 ₪" }] }));

describe("the profile as a conversation", () => {
  it("asks the next missing thing, one at a time, and skips what the owner left for now", () => {
    expect(nextQuestion("b")?.key).toBe("hours");
    expect(nextQuestion("b", ["hours"])?.key).toBe("where");
  });

  it("puts the owner's words in the right places: a new price, a removed service, the hours", async () => {
    const r = await tellBusiness("b", "תספורת עולה עכשיו 90, בשישי סגור, וצבע כבר לא עושים");
    expect(r.changed).toContain("שעות");
    const s = profileSummary("b");
    expect(s.services).toEqual([{ name: "תספורת", price: "90 ₪", duration: "" }]);
    expect(s.hours).toBe("א'-ה' 9-19, שישי סגור");
    expect(s.about).toMatch(/^מספרה לגברים/);
  });

  it("a template blank answered directly goes in as written, without asking the model", async () => {
    const q = nextQuestion("b", ["where", "contact", "booking", "payment", "cancel"]);
    expect(q?.key).toBe("blank:קהל_יעד");
    await tellBusiness("b", "גברים מכל הגילאים", q!.key);
    expect(profileSummary("b").about).toContain("גברים מכל הגילאים");
  });

  it("an addition does not cost them what stood there: the model is asked for the whole text, and what was replaced is kept", async () => {
    model.next = { hours: "א'-ה' 9-19, שישי עד 12", changed: ["שעות"] };
    const r = await tellBusiness("b", "אני עובד גם בשישי עד 12");
    // It is told that its words take the place of what stands there, it sees what does, and each such field says so.
    expect(model.asked.system).toContain("takes the place of what stands there today");
    expect(model.asked.prompt).toContain("א'-ה' 9-19, שישי סגור");
    const fields = (z.toJSONSchema(model.asked.schema as z.ZodType) as { properties: Record<string, { description?: string }> }).properties;
    for (const k of ["hours", "serviceArea", "bookingInfo", "paymentMethods", "depositPolicy", "cancellationPolicy", "otherPolicies"]) expect(fields[k].description, k).toContain("with what stands there today and still holds");
    // What reads otherwise is said, and only that; what it replaced stays with the record.
    expect(r).toEqual({ changed: ["שעות"], now: ["hours: א'-ה' 9-19, שישי עד 12"] });
    const { detail } = db().prepare("SELECT detail FROM activity WHERE workspace_id = 'b' AND kind = 'profile' ORDER BY id DESC LIMIT 1").get() as { detail: string };
    expect(JSON.parse(detail)).toEqual({ was: { hours: "א'-ה' 9-19, שישי סגור" } });
  });

  it("whoever wrote it down says back what reads now, and nothing is called updated when nothing was", async () => {
    const tell = async (text: string) => (await nudgeTools("b").find((t) => t.name === "update_business_info")!.run({ text } as never)) as string;
    model.next = { otherPolicies: "אחריות של שנה על כל תספורת", services: [{ name: "תספורת", price: "95 ₪", duration: "", notes: "" }], changed: ["אחריות", "מחיר"] };
    const said = await tell("יש אחריות שנה, ותספורת עולה 95");
    for (const x of ["The profile reads now", "otherPolicies: אחריות של שנה על כל תספורת", "services: תספורת, 95 ₪", "Say it back"]) expect(said).toContain(x);
    expect(said).not.toContain("hours");
    // The same again: the model may say that it changed something, the profile knows better.
    expect(await tell("יש אחריות שנה, ותספורת עולה 95")).toMatch(/^Nothing was changed/);
    expect(await tellBusiness("b", "יש אחריות שנה")).toEqual({ changed: [], now: [] });
    // A service that is gone is said too.
    model.next = { removeServices: ["תספורת"], services: [{ name: "עיצוב זקן", price: "50 ₪", duration: "", notes: "" }], changed: [] };
    expect((await tellBusiness("b", "רק זקן מעכשיו, 50")).now).toEqual(["services: עיצוב זקן, 50 ₪; no longer there: תספורת"]);
  });

  it("a new answer to a question that is there takes its place", async () => {
    model.next = { faq: [{ q: "יש חניה?", a: "כן, מול הדלת" }], changed: ["חניה"] };
    await tellBusiness("b", "יש חניה מול הדלת");
    model.next = { faq: [{ q: "יש חניה? ", a: "כבר לא" }], changed: ["חניה"] };
    expect((await tellBusiness("b", "אין יותר חניה")).now).toEqual(["faq: יש חניה?, כבר לא"]);
    expect(getProfile("b").profile.faq).toEqual([{ q: "יש חניה?", a: "כבר לא" }]);
  });
});
