/**
 * 7D.5 fix: contact channels. A channel that exists, a verified detail, and the ability to send are three
 * separate answers; no contact is invented and no sending is inferred from text. No model, no money.
 */
import { beforeAll, describe, expect, it } from "vitest";
const { openDb, setDb, db } = await import("./db");
const { contactChannels, channelText, buildDelivery, deliveryText } = await import("./modules/design/delivery");
const { contactGuard } = await import("./modules/design/blindCritic");
const { ProfileSchema } = await import("../shared/profile");

const P = (x: Record<string, unknown> = {}) => ProfileSchema.parse(x);

beforeAll(() => setDb(openDb(":memory:")));

describe("contactChannels", () => {
  it("the stopped run's business: WhatsApp named by the owner exists, with no number and no sending", () => {
    const c = contactChannels(P(), "instagram_feed", { about: "מעבירים קלטות VHS לדיגיטל. אפשר לשלוח לנו בוואטסאפ תמונה של הקלטת ונגיד מה יש עליה." });
    const wa = c.find((x) => x.channel === "whatsapp")!;
    expect(wa).toEqual({ channel: "whatsapp", exists: true, source: "owner_description", verifiedDetail: null, canSend: false });
    expect(channelText(wa)).toMatch(/write no digits/);
    expect(channelText(wa)).not.toMatch(/\d/);
    expect(c.map((x) => x.channel)).toEqual(["whatsapp", "instagram"]);
  });

  it("a phone in the details is a verified phone, never assumed to be the WhatsApp number", () => {
    const c = contactChannels(P({ phone: "050-1234567" }), "instagram_feed", { about: "Scrivici su WhatsApp" });
    expect(c.find((x) => x.channel === "phone")).toMatchObject({ verifiedDetail: "050-1234567", canSend: false });
    expect(c.find((x) => x.channel === "whatsapp")).toMatchObject({ verifiedDetail: null, canSend: false });
  });

  it("only a connected WhatsApp line is verified and can send", () => {
    const c = contactChannels(P(), "instagram_feed", { about: "", whatsappFrom: "whatsapp:+972500000000" });
    expect(c.find((x) => x.channel === "whatsapp")).toEqual({ channel: "whatsapp", exists: true, source: "connected_integration", verifiedDetail: "+972500000000", canSend: true });
  });

  it("no mention, no line: no WhatsApp at all; a malformed phone is not a verified phone", () => {
    const c = contactChannels(P({ phone: "call me" }), "instagram_feed", { about: "צילום חתונות" });
    expect(c.map((x) => x.channel)).toEqual(["instagram"]);
  });

  it("the owner's words elsewhere in the details count too (booking info, FAQ answers)", () => {
    expect(contactChannels(P({ bookingInfo: "הזמנות בוואטסאפ בלבד" }), "facebook_feed").map((x) => x.channel)).toEqual(["whatsapp", "facebook"]);
    expect(contactChannels(P({ faq: [{ q: "how", a: "message us on WhatsApp" }] }), "instagram_feed")[0].channel).toBe("whatsapp");
  });
});

describe("in the job's delivery and the critic", () => {
  it("the delivery tells the designer the WhatsApp channel exists, without a number", () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, business_description, profile) VALUES (?,?,?,?,0,?,?)").run("vhs", "פריים חוזר", "he", "pro", "אפשר לשלוח לנו בוואטסאפ תמונה של הקלטת", "{}");
    const d = buildDelivery("vhs", { request: "פוסט לאינסטגרם", orderFormat: "portrait" });
    expect(d.business.channels?.map((c) => c.channel)).toEqual(["whatsapp", "instagram"]);
    expect(deliveryText(d)).toMatch(/WhatsApp \(the owner says/);
    expect(deliveryText(d)).toMatch(/never invent a number/);
  });

  it("the critic may not ask to add a WhatsApp number when none is verified; it may when one is connected", () => {
    const j = { topFixes: ["Add the WhatsApp number under the CTA", "Make the headline larger"], dimensions: [], ad: null } as never;
    const stated = contactGuard(j, [channelText({ channel: "whatsapp", exists: true, source: "owner_description", verifiedDetail: null, canSend: false })]);
    expect(stated.removed).toEqual(["Add the WhatsApp number under the CTA"]);
    const withPhone = contactGuard(j, ["phone 050-1234567", channelText({ channel: "whatsapp", exists: true, source: "owner_description", verifiedDetail: null, canSend: false })]);
    expect(withPhone.removed).toHaveLength(1);
    const connected = contactGuard(j, [channelText({ channel: "whatsapp", exists: true, source: "connected_integration", verifiedDetail: "+972500000000", canSend: true })]);
    expect(connected.removed).toEqual([]);
  });
});
