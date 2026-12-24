import { beforeEach, describe, expect, it, vi } from "vitest";

/** What the model answers next, and what it was asked. */
const model = vi.hoisted(() => ({ next: {} as Record<string, unknown>, asked: [] as { feature: string; prompt: string; system: string }[] }));
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: { feature: string; prompt: string; system: string }) => (model.asked.push(o), o.feature === "placeholders" ? { values: [] } : model.next)),
}));

const { openDb, setDb, db } = await import("./db");
const { completeness, emptyProfile, givenNote, profilePrompt } = await import("../shared/profile");
const { nextQuestion, profileSummary, quickAnswer, tellBusiness } = await import("./modules/profileTalk");
const { getProfile } = await import("./modules/profile");
const { givenLine } = await import("./modules/given");
const { nextNudge, setOwnerNeeds } = await import("./modules/nudges");
const { companyMapPrompt } = await import("./modules/companyMap");
const { beyondTold } = await import("./modules/facts");

const told = { about: "", services: [], removeServices: [], given: "unsaid", hours: "", address: "", serviceArea: "", phone: "", email: "", website: "", bookingInfo: "", paymentMethods: "", depositPolicy: "", cancellationPolicy: "", otherPolicies: "", faq: [], changed: [] };
/** Every question that is asked, one after another, when each is left for later. */
const asked = (ws: string) => { const out: string[] = []; for (let q; (q = nextQuestion(ws, out)); ) out.push(q.key); return out; };

beforeEach(() => {
  setDb(openDb(":memory:"));
  model.asked = [];
  for (const locale of ["he", "it"])
    db().prepare("INSERT INTO workspaces (id, name, locale, created_at, trial_ends_at, business_description, profile) VALUES (?,?,?,0,9e15,?,?)")
      .run(locale, "פסנתר", locale, "שיעורי פסנתר לילדים ולמבוגרים שתמיד רצו לנגן. [מחירים] [metodi di pagamento] [קהל_יעד]", JSON.stringify({ services: [{ name: "שיעור פסנתר", price: "120 ₪" }] }));
});

describe("not everyone sells, and not everyone has hours", () => {
  it("one press says that nobody pays: no price stays, and nothing about money is asked again", () => {
    expect(asked("he")).toEqual(["hours", "where", "contact", "booking", "payment", "cancel", "blank:מחירים", "blank:metodi di pagamento", "blank:קהל_יעד"]);
    const r = quickAnswer("he", "payment", "free");
    expect(r.changed).toEqual(["זה בלי תשלום"]);
    expect(profileSummary("he")).toMatchObject({ given: "free", services: [{ name: "שיעור פסנתר", price: "" }] });
    expect(asked("he")).toEqual(["hours", "where", "contact", "booking", "blank:קהל_יעד"]);
    expect(model.asked).toEqual([]);
  });

  it("one press says that there are no fixed hours, in the business's language", () => {
    quickAnswer("he", "hours", "arrange");
    quickAnswer("it", "hours", "arrange");
    quickAnswer("it", "where", "online");
    expect(getProfile("he").profile.hours).toBe("לפי תיאום, בלי שעות קבועות");
    expect(getProfile("it").profile).toMatchObject({ hours: "Su appuntamento, senza orari fissi", serviceArea: "Online, da qualsiasi posto" });
    expect(asked("it")).not.toContain("hours");
  });

  it("what has no place with them is not asked again, and does not count as missing", () => {
    const before = getProfile("he").completeness;
    quickAnswer("he", "booking", "none");
    expect(asked("he")).not.toContain("booking");
    expect(getProfile("he").completeness).toMatchObject({ done: before.done, total: before.total - 1 });
  });

  it("the profile of a volunteer can be whole", () => {
    const p = { ...emptyProfile(), given: "free" as const, services: [{ name: "שיעור", price: "", duration: "", notes: "" }], hours: "לפי תיאום", serviceArea: "חיפה", phone: "050", bookingInfo: "בוואטסאפ", faq: [1, 2, 3].map((n) => ({ q: `${n}`, a: "a" })), escalation: "x" };
    expect(completeness(p, "שיעורי פסנתר בהתנדבות לילדים מהשכונה").percent).toBe(100);
    expect(completeness({ ...p, given: "" }, "שיעורי פסנתר בהתנדבות לילדים מהשכונה").percent).toBe(70);
  });

  it("said in their own words, it reaches the same place; a price told later stands", async () => {
    model.next = { ...told, given: "free", hours: "לפי תיאום" };
    await tellBusiness("he", "אני מלמד פסנתר בהתנדבות, אין לי שעות פעילות");
    expect(getProfile("he").profile).toMatchObject({ given: "free", hours: "לפי תיאום", services: [{ price: "" }] });
    model.next = { ...told, given: "paid", services: [{ name: "שיעור פסנתר", price: "100 ₪", duration: "", notes: "" }] };
    await tellBusiness("he", "מעכשיו שיעור עולה 100");
    expect(getProfile("he").profile).toMatchObject({ given: "paid", hours: "לפי תיאום", services: [{ price: "100 ₪" }] });
  });

  it("the team and the writers hear it, and only of such a business", () => {
    expect(givenLine("he")).toBe("");
    expect(profilePrompt(getProfile("he").profile)).toContain("Services and prices (quote these exactly");
    quickAnswer("he", "payment", "free");
    const p = profilePrompt(getProfile("he").profile);
    expect(p).toContain("nobody pays");
    expect(p).not.toContain("Services and prices");
    expect(givenLine("he")).toBe(`\n${givenNote({ given: "free" })}`);
    quickAnswer("it", "prices", "donation");
    expect(givenLine("it")).toContain("lives on donations");
  });

  it("a page that says it costs nothing says nothing new", () => {
    const w = () => ({ name: "פסנתר", about: getProfile("he").about, profile: getProfile("he").profile, content: { brief: { story: "", praise: "", different: "", detail: "" }, testimonials: [] } as never, locale: "he" as const, joined: 1 });
    expect(beyondTold(w())("השיעור עולה 0 ₪")).toHaveLength(1);
    quickAnswer("he", "payment", "free");
    expect(beyondTold(w())("השיעור עולה 0 ₪")).toHaveLength(0);
  });

  it("Maya knows such owners, and what she offers them is not money", async () => {
    for (const ws of ["he", "it"]) expect(companyMapPrompt(ws)).toMatch(/volunteer, run an association[\s\S]*no fixed hours[\s\S]*don't ask again/);
    setOwnerNeeds("he", ["customers"]);
    db().prepare("INSERT INTO owner_nudges (workspace_id, key, sent_at) VALUES ('he','profile',1)").run();
    expect(await nextNudge("he")).toMatchObject({ key: "customers", says: undefined });
    quickAnswer("he", "payment", "free");
    expect(await nextNudge("he")).toMatchObject({ key: "customers", says: "reach" });
  });
});
