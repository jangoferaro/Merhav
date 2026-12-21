import { describe, expect, it, vi } from "vitest";

const sentWa = vi.hoisted(() => [] as { to: string; body: string; media?: string }[]);
vi.mock("./channels", async (orig) => ({
  ...((await orig()) as object),
  whatsappConfigured: () => true,
  sendWhatsApp: vi.fn(async (to: string, body: string, _from: string, media?: string) => {
    sentWa.push({ to, body, media });
    return "SM1";
  }),
  // 7B: owner sends go through the detailed send (what really went out), same fake Twilio.
  sendWhatsAppDetailed: vi.fn(async (to: string, body: string, _from: string, media?: string) => {
    sentWa.push({ to, body, media });
    return { sid: "SM1", template: false, mediaHeld: false, textHeld: false };
  }),
}));

const { openDb, setDb, db } = await import("./db");
const { ownerTools } = await import("./modules/ownerTools");
const { channelsPrompt } = await import("./modules/social");
const { ENV } = await import("./env");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו','he','business',0), ('f','חינם','he','free',0)").run();
const tool = (name: string) => ownerTools("w").find((t) => t.name === name)! as unknown as { run: (a: object) => Promise<string>; schema: { safeParse: (a: object) => { success: boolean } } };

describe("owner tools (Noa on WhatsApp)", () => {
  it("business_snapshot gives real numbers: this month against the last, what waits now, what is left of the plan", async () => {
    const s = JSON.parse(await tool("business_snapshot").run({}));
    expect(s.last30Days).toHaveProperty("inquiries");
    expect(s.previous30Days).toHaveProperty("bookings");
    expect(s.now).toHaveProperty("waitingForYou");
    expect(Array.isArray(s.planLeft)).toBe(true);
    expect(s.planRenews).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("a broadcast goes out only with the owner's explicit yes, and a missing add-on comes back as a plain reason", async () => {
    expect(tool("send_customer_broadcast").schema.safeParse({ text: "שלום לכולם", ownerApproved: false }).success).toBe(false);
    const draft = ownerTools("f").find((t) => t.name === "draft_customer_broadcast")! as unknown as { run: (a: object) => Promise<string> };
    const out = await draft.run({ occasion: "חנוכה" });
    expect(out).toMatch(/^Not possible: /);
  });

  it("without Instagram the team doesn't push it, and sends a picture to the owner's WhatsApp for their Status", async () => {
    const line = await channelsPrompt("w");
    expect(line).toContain("Instagram no");
    expect(line).toContain("send_to_my_whatsapp");
    // Asked once where they advertise; once answered, not again.
    expect(line).toMatch(/ask once.*save_owner_channels/);
    db().prepare("UPDATE workspaces SET owner_channels = 'רק וואטסאפ, רוצה אינסטגרם' WHERE id = 'w'").run();
    const after = await channelsPrompt("w");
    expect(after).toContain("רוצה אינסטגרם");
    expect(after).not.toMatch(/ask once/);
    Object.assign(ENV, { publicUrl: "https://app.example" });
    const send = ownerTools("w").find((t) => t.name === "send_to_my_whatsapp")! as unknown as { run: (a: object) => Promise<string> };
    expect(await send.run({ mediaId: "p1" })).toMatch(/^Not possible/); // no owner number yet
    db().prepare("UPDATE workspaces SET owner_whatsapp = '+972501234567' WHERE id = 'w'").run();
    db().prepare("INSERT OR REPLACE INTO owner_phone_verified (phone, workspace_id, at) VALUES ('+972501234567','w',1)").run();
    db().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES ('p1','w','video','p1.mp4','video/mp4',5,'t','שבוע טוב מהסטודיו','{}',0)").run();
    expect(await send.run({ mediaId: "nope" })).toMatch(/No such/);
    expect(await send.run({ mediaId: "p1" })).toMatch(/^Sent/);
    expect(sentWa[0]).toMatchObject({ to: "+972501234567" });
    expect(sentWa[0].body).toContain("שבוע טוב מהסטודיו");
    expect(sentWa[0].body).toContain("סטטוס");
    expect(sentWa[0].media).toMatch(/^https:\/\/app\.example\/api\/public\/share\/.+\.mp4$/);
  });
});
