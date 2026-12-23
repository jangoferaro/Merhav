/** What a ready text says beyond what the owner told us, and how it is put right before the owner sees it. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ asked: [] as { feature: string; prompt: string }[], down: false, answer: null as null | ((texts: string[]) => string[]) }));
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: { feature: string; prompt: string }) => {
    s.asked.push(o);
    if (s.down) throw new Error("down");
    const texts = [...o.prompt.matchAll(/^Text \d+:\n([\s\S]*?)\nNever told:/gm)].map((m) => m[1]);
    return { texts: s.answer ? s.answer(texts) : texts };
  }),
}));
const { openDb, setDb, db } = await import("./db");
const { beyondTold, keepToTold, slots } = await import("./modules/facts");
const { ProfileSchema } = await import("../shared/profile");
const { SiteContentSchema } = await import("../shared/site");
const { saveSiteContent, getSiteContent } = await import("./modules/site");

const JOINED = Date.UTC(2026, 11, 22);
// The two made-up owners of the real try, and what they said.
const OWNER = {
  it: {
    name: "La Sfoglia di Ines", about: "Facciamo pasta fresca a mano su ordinazione, a Bologna, zona Savena.",
    profile: ProfileSchema.parse({ hours: "Ritiro il sabato dalle 9:00 alle 12:00", serviceArea: "Bologna, zona Savena", phone: "+393515550143", services: [{ name: "Tortellini fatti a mano", price: "", duration: "", notes: "" }] }),
    story: "Ho imparato da mia nonna Ines. Ho aperto da un mese, da sola. Impasto il venerdì sera e chiudo i tortellini uno a uno.",
  },
  he: {
    name: "פרווה על גלגלים", about: "מספרת כלבים ניידת בכפר סבא וברעננה, בימים ראשון עד חמישי.",
    profile: ProfileSchema.parse({ hours: "ראשון עד חמישי, 9:00 עד 17:00", serviceArea: "כפר סבא ורעננה", phone: "+972525550143", services: [{ name: "תספורת לכלב קטן", price: "180 ₪", duration: "", notes: "" }, { name: "תספורת לכלב גדול", price: "280 ₪", duration: "", notes: "" }] }),
    story: "עבדתי 6 שנים במספרת כלבים וראיתי כמה כלבים רועדים שם. קניתי ואן ופתחתי לבד לפני שבועיים.",
  },
} as const;
const brief = (story: string) => ({ story, praise: "", different: "", detail: "" });
const reads = (locale: "he" | "it", more: { story?: string; more?: string } = {}) => {
  const o = OWNER[locale];
  const beyond = beyondTold({ ...o, profile: o.profile, content: SiteContentSchema.parse({ brief: brief(more.story ?? o.story) }), locale, joined: JOINED, more: more.more });
  return (text: string) => beyond(text).map((x) => `${x.key}:${x.what}`);
};
// What the real model wrote on 2026-12-22 for the neighbourhood's group. The owner never said where they live.
const SEEN = "Ciao a tutti, abito e lavoro in zona Savena. Da un mese ho aperto da sola La Sfoglia di Ines: faccio tortellini e tagliatelle a mano, su ordinazione, come mi ha insegnato mia nonna. Si ordina in settimana e si ritira il sabato mattina dalle 9 alle 12, pronti per la domenica.";

describe("what a text says beyond what the owner told us", () => {
  it("a line about the owner's own life they never told", () => {
    const it_ = reads("it"), he = reads("he");
    expect(it_(SEEN)).toEqual(["owner:abito e lavoro"]);
    expect(it_("Sono nata a Bologna")).toEqual(["owner:Sono nata"]);
    expect(it_("Sono diplomata alla scuola alberghiera")).toEqual(["owner:Sono diplomata"]);
    expect(it_("Con 15 anni di esperienza")).toEqual(["number:15 anni", "owner:anni di esperienza"]);
    expect(he("אני גרה בשכונה ומגיעה עד הבית")).toEqual(["owner:אני גרה"]);
    // "כפר סבא" is a town, not a grandfather: it tells nothing about a family.
    expect(he("אמא לשני ילדים")).toEqual(["owner:אמא לשני"]);
    expect(he("אני מוסמכת לטיפול בכלבים")).toEqual(["owner:אני מוסמכת"]);
    // Told: theirs to say.
    expect(it_("Come mi ha insegnato mia nonna Ines")).toEqual([]);
    expect(he("אחרי 6 שנות ניסיון במספרה")).toEqual([]);
    expect(reads("it", { story: "Abito in Savena da sempre. Ho imparato da mia nonna." })(SEEN)).toEqual([]);
    expect(reads("it", { more: "abito qui vicino" })(SEEN)).toEqual([]);
  });

  it("customers a new business does not have yet; what the owner told us they say is theirs", () => {
    // From the same real plan, the message for a shop nearby.
    const PARTNER = "Ciao! Ho aperto da poco La Sfoglia di Ines. Chi ordina da me cerca spesso anche quello che vendete voi per la domenica. Vi andrebbe di consigliarci a vicenda?";
    const it_ = reads("it"), he = reads("he");
    expect(it_(PARTNER)).toEqual(["owner:Chi ordina da me cerca spesso"]);
    expect(it_("I nostri clienti tornano sempre")).toEqual(["owner:I nostri clienti tornano sempre"]);
    expect(it_("Tanti clienti soddisfatti")).toEqual(["owner:clienti soddisfatti"]);
    expect(he("הלקוחות שלי תמיד חוזרים")).toEqual(["owner:הלקוחות שלי תמיד חוזרים"]);
    expect(he("כולם אומרים לי שהכלב נרגע")).toEqual(["owner:כולם אומרים לי"]);
    const told = beyondTold({ ...OWNER.it, content: SiteContentSchema.parse({ brief: { ...brief(OWNER.it.story), praise: "Che si sente la mano" } }), locale: "it", joined: JOINED });
    expect(told(PARTNER)).toEqual([]);
    // About what the owner will do, or about the reader.
    for (const t of ["Mi piacerebbe consigliare il vostro negozio a chi ordina da me per il brodo", "Chi ordina da me riceve sempre un assaggio", "Chi viene da me con amici"]) expect(it_(t), t).toEqual([]);
    for (const t of ["אשמח להמליץ עליכם ללקוחות", "לקוחות חדשים מקבלים היכרות עם הוואן", "אתם אומרים לי מה חשוב לכם"]) expect(he(t), t).toEqual([]);
  });

  it("the same words about something else are left alone", () => {
    const it_ = reads("it"), he = reads("he");
    for (const t of ["Un abito in lino su misura", "L'abito a fiori della vetrina", "Musica dal vivo a cena", "Il sabato vivo di Savena", "Cucina di famiglia"]) expect(it_(t), t).toEqual([]);
    for (const t of ["באיזו עיר אתם גרים?", "בעלי כלבים בכפר סבא", "גם כלב בוגר יכול להתרגל", "מוסך מוסמך", "לילדים ולמבוגרים"]) expect(he(t), t).toEqual([]);
  });

  it("a price, an hour, a figure, somebody else's number; the name of the business is not a figure", () => {
    const he = reads("he");
    expect(he("כלב קטן 180 ₪, כלב בינוני 230 ₪")).toEqual(["price:230 ₪"]);
    expect(he("גם ב-21:30")).toEqual(["time:21:30"]);
    expect(he("כבר 40 כלבים")).toEqual(["number:40 כלבים"]);
    expect(he("חייגו 054-999-8877")).toEqual(["otherPhone:054-999-8877"]);
    const studio = beyondTold({ ...OWNER.it, name: "Studio 54", content: SiteContentSchema.parse({}), locale: "it", joined: JOINED });
    expect(studio("Studio 54, a Bologna")).toEqual([]);
    // What costs nothing may stand as a nought; where everything has a price, a nought is an invention.
    const it = OWNER.it.profile, free = beyondTold({ ...OWNER.it, profile: { ...it, services: [...it.services, { name: "Preventivo", price: "gratuito", duration: "", notes: "" }] }, content: SiteContentSchema.parse({}), locale: "it", joined: JOINED });
    expect(free("Preventivo: 0 €")).toEqual([]);
    expect(reads("it")("Preventivo: 0 €")).toEqual(["price:0 €"]);
  });
});

describe("put right before the owner sees it", () => {
  beforeEach(() => {
    setDb(openDb(":memory:"));
    s.asked.length = 0;
    s.down = false;
    s.answer = null;
    for (const [locale, o] of Object.entries(OWNER)) {
      db().prepare("INSERT INTO workspaces (id, name, locale, business_description, profile, created_at) VALUES (?,?,?,?,?,?)").run(locale, o.name, locale, o.about, JSON.stringify(o.profile), JOINED);
      saveSiteContent(locale, { ...getSiteContent(locale), brief: brief(o.story) });
    }
  });

  it("texts that say only what was told cost nothing", async () => {
    const m = { a: "Ordini in settimana, ritiro sabato 9-12.", b: "" };
    expect(await keepToTold("it", "launch", slots(m, "a", "b"))).toBe(0);
    expect(s.asked).toEqual([]);
    expect(m).toEqual({ a: "Ordini in settimana, ritiro sabato 9-12.", b: "" });
  });

  it("only the text that is wrong goes back, with what is wrong in it and what the owner did say", async () => {
    s.answer = ([t]) => [t.replace("abito e lavoro in zona Savena", "lavoro in zona Savena")];
    const m = { good: "Ciao Savena!", post: SEEN };
    expect(await keepToTold("it", "launch", slots(m, "good", "post"))).toBe(1);
    expect(s.asked.map((x) => x.feature)).toEqual(["launch:facts"]);
    expect(s.asked[0].prompt).toContain('Never told: "abito e lavoro"');
    expect(s.asked[0].prompt).toContain(OWNER.it.story);
    expect(s.asked[0].prompt).not.toContain("Ciao Savena!");
    expect(m).toEqual({ good: "Ciao Savena!", post: SEEN.replace("abito e", "").replace("  ", " ") });
  });

  it.each(["the editor is not there", "the editor leaves it in", "the editor returns the wrong number of texts"])("%s: the sentence goes, the rest stays", async (how) => {
    if (how.includes("not there")) s.down = true;
    if (how.includes("wrong number")) s.answer = () => [];
    const m = { post: SEEN };
    expect(await keepToTold("it", "launch", slots(m, "post"))).toBe(1);
    expect(m.post).toBe(SEEN.slice(SEEN.indexOf("Da un mese")));
    const h = { post: "כלב אחד בכל פעם.\nכלב בינוני 230 ₪. כלב גדול 280 ₪." };
    await keepToTold("he", "launch", slots(h, "post"));
    expect(h.post).toBe("כלב אחד בכל פעם.\nכלב גדול 280 ₪.");
  });

  it("what the owner adds when asking for the plan is told too", async () => {
    const m = { post: SEEN };
    expect(await keepToTold("it", "launch", slots(m, "post"), "Abito in Savena, vorrei clienti del quartiere")).toBe(0);
  });
});
