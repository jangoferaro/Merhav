import { describe, expect, it, vi } from "vitest";

vi.mock("./llm", async (orig) => {
  const real = (await orig()) as object;
  const empty = { about: "", services: [], removeServices: [], hours: "", address: "", serviceArea: "", phone: "", email: "", website: "", bookingInfo: "", paymentMethods: "", depositPolicy: "", cancellationPolicy: "", otherPolicies: "", faq: [], changed: [] };
  return {
    ...real,
    generateStructured: vi.fn(async (o: { prompt: string; feature: string }) =>
      o.feature === "placeholders"
        ? { values: [] }
        : // "a haircut is 90 now, closed on Fridays, we no longer do colour"
          { ...empty, services: [{ name: "תספורת", price: "90 ₪", duration: "", notes: "" }], removeServices: ["צבע"], hours: "א'-ה' 9-19, שישי סגור", changed: ["מחיר תספורת", "שעות"] }
    ),
  };
});

const { openDb, setDb, db } = await import("./db");
const { nextQuestion, tellBusiness, profileSummary } = await import("./modules/profileTalk");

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
});
