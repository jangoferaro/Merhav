/**
 * 7D.13-R: a person the team wrote to who answers with the opt-out word is recorded, whatever form of
 * their number the message was written with (an agent often writes the local form, 052-..., 333 ...):
 * their WhatsApp reply always comes from the international form.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { freshDb } = await import("../silent7b/errands.setup");
const { queueMessageDetailed } = await import("../approvals");
const { recordMarketingOptOut } = await import("../modules/broadcast");
const { marketingOptedOut } = await import("../channels");

beforeEach(() => freshDb());

describe.each([
  ["he1", "052-123 4567", "whatsapp:+972521234567", "+972521234999"],
  ["it1", "333 123 4567", "whatsapp:+393331234567", "+393331234999"],
])("opt-out of a contact written in local form (%s)", (ws, local, from, stranger) => {
  it("the reply's international number matches the local form the team wrote to: recorded, and no marketing after", async () => {
    await queueMessageDetailed(ws, "messages", { channel: "whatsapp", recipient: local, body: "Offer: 10% off this week", purpose: "marketing" });
    expect(recordMarketingOptOut(ws, from)).toBe(true);
    expect(marketingOptedOut(ws, local)).toBe(true);
    const again = await queueMessageDetailed(ws, "messages", { channel: "whatsapp", recipient: local, body: "Another offer", purpose: "marketing" });
    expect(again.optedOut).toBe(true);
  });

  it("a stranger the business never wrote to (another number) is still not recorded", async () => {
    await queueMessageDetailed(ws, "messages", { channel: "whatsapp", recipient: local, body: "Offer", purpose: "marketing" });
    expect(recordMarketingOptOut(ws, `whatsapp:${stranger}`)).toBe(false);
  });
});
