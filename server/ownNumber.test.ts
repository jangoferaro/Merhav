import { describe, expect, it, vi } from "vitest";

vi.mock("./modules/ownerline", async (orig) => ({ ...((await orig()) as object), notifyOwner: vi.fn(async () => true) }));

const { openDb, setDb, db } = await import("./db");
const o = await import("./modules/ownNumber");
const { whatsappSender } = await import("./channels");
const { notifyOwner } = await import("./modules/ownerline");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','מספרת דנה','he','business',0), ('f','חינם','he','free',0)").run();
db().prepare("INSERT INTO agents (id, workspace_id, name, role, public_token, widget_enabled, created_at) VALUES ('a','w','נועה','manager','tok-w',1,0)").run();

describe("own WhatsApp number", () => {
  it("takes the owner's request, and the platform team sees it with the webhook to set", () => {
    expect(() => o.requestOwnNumber("f", { displayName: "חינם", source: "new", number: "" })).toThrow();
    expect(() => o.requestOwnNumber("w", { displayName: "מספרת דנה", source: "phone", number: "" })).toThrow(); // no receptionist number yet
    expect(() => o.requestOwnNumber("w", { displayName: "מספרת דנה", source: "mine", number: "12" })).toThrow();
    expect(() => o.requestOwnNumber("w", { displayName: "מספרת דנה", source: "new", number: "" })).toThrow(); // no registration to buy numbers
    const s = o.requestOwnNumber("w", { displayName: "מספרת דנה", source: "mine", number: "03-123-4567" });
    expect(s.request).toMatchObject({ status: "requested", number: "+97231234567" });
    expect(o.openRequests()).toEqual([expect.objectContaining({ business: "מספרת דנה", webhook: expect.stringMatching(/\/hooks\/whatsapp\/tok-w$/) })]);
  });

  it("goes live when the sender is set: messages go out from it and the owner is told", () => {
    db().prepare("UPDATE workspaces SET whatsapp_from = '+97231234567' WHERE id = 'w'").run();
    o.senderSet("w", "+97231234567");
    expect(whatsappSender("w")).toBe("+97231234567");
    expect(o.ownNumberStatus("w").request?.status).toBe("live");
    expect(o.openRequests()).toEqual([]);
    expect(notifyOwner).toHaveBeenCalledOnce();
    o.senderSet("w", "+97231234567"); // only once
    expect(notifyOwner).toHaveBeenCalledOnce();
  });
});
