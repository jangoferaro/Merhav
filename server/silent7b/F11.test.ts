/**
 * F11: outside the owner's 24-hour WhatsApp window only a text template goes out, and the picture or
 * video waits until the owner replies. Before 7B the tool still said "Sent the video". Now the tool
 * says what really went (a notice; the file waits), and the action is PARTIAL_SUCCESS with the reason.
 * F12 (same path): the video was made but the WhatsApp send threw, so the whole tool errored and the
 * agent could remake an expensive video. Now: made and saved, send failed, do not remake.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../modules/ownerline", async (orig) => ({
  ...((await orig()) as object),
  ownerPhones: (ws: string) => [ws === "it1" ? "+393331111111" : "+972501111111"],
  ownerOf: (p: string) => (p.startsWith("+39") ? "it1" : "he1"),
}));
vi.mock("../modules/social", async (orig) => ({ ...((await orig()) as object), publicMediaUrl: async (_ws: string, id: string) => `https://app.example/m/${id}.mp4` }));
vi.mock("../modules/studio", async (orig) => ({
  ...((await orig()) as object),
  getMedia: (_ws: string, id: string) => ({ id, mime: "video/mp4", caption: "פוסט" }),
}));
vi.mock("../modules/studio/ad", () => ({ makeVideoAd: async () => ({ id: "vid1", title: "Spot", caption: "Didascalia", idea: "l'idea" }) }));

const { ENV } = await import("../env");
const { freshDb } = await import("./errands.setup");
const { setFetch, noteInbound } = await import("../channels");
const { ownerTools } = await import("../modules/ownerTools");
const { listActions } = await import("../actionResults");

type Tool = { name: string; run: (x: object) => Promise<string> };
const { ownerProductionTools } = await import("../modules/studio/productionTools");
const { db } = await import("../db");
const tool = (ws: string, name: string) => ([...ownerTools(ws), ...ownerProductionTools(ws)] as unknown as Tool[]).find((t) => t.name === name)!;
let fail = false;
const forms: URLSearchParams[] = [];

beforeEach(() => {
  freshDb();
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333", twilioOwnerTemplateSid: "HXNOA" });
  forms.length = 0;
  fail = false;
  setFetch((async (_u: string, init: RequestInit) => {
    forms.push(new URLSearchParams(String(init.body)));
    return fail ? new Response(JSON.stringify({ message: "Service unavailable" }), { status: 503 }) : new Response(JSON.stringify({ sid: `SM${forms.length}` }), { status: 201 });
  }) as typeof fetch);
});

describe("F11 owner WhatsApp outside the 24-hour window", () => {
  it("the video waits for the owner's reply: the tool does not say it was sent (he)", async () => {
    const out = await tool("he1", "send_to_my_whatsapp").run({ mediaId: "m1" });
    expect(forms[0].get("ContentSid")).toBe("HXNOA");
    expect(forms[0].get("MediaUrl")).toBeNull();
    expect(out).not.toMatch(/^Sent to the owner's WhatsApp/);
    expect(out).toMatch(/waits until they reply/i);
    expect(listActions("he1")[0]).toMatchObject({ kind: "owner.whatsapp", status: "PARTIAL_SUCCESS", failure: "partial", delivery: "accepted" });
  });

  it("inside the window it really goes, recorded as accepted (not delivered) with the message id", async () => {
    noteInbound("whatsapp:+972501111111", "whatsapp:+97233333333");
    const out = await tool("he1", "send_to_my_whatsapp").run({ mediaId: "m1" });
    expect(forms[0].get("MediaUrl")).toContain("m1");
    expect(out).toMatch(/^Sent to the owner's WhatsApp/);
    expect(listActions("he1")[0]).toMatchObject({ status: "SUCCESS", delivery: "accepted", proof: { sid: "SM1" } });
  });
});

describe("F12 made, then the send failed", () => {
  it("does not throw; says it is saved and must not be remade (it)", async () => {
    noteInbound("whatsapp:+393331111111", "whatsapp:+97233333333");
    db().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, created_at) VALUES ('vid1','it1','video','f','video/mp4',1,0)").run();
    // 7D.2: made as a draft (nothing sent), approved by the owner, then the send fails.
    const made = await tool("it1", "make_video_ad").run({ topic: "promo" });
    expect(forms).toHaveLength(0);
    const id = made.match(/piece (pr_[\w-]+)/)![1];
    await tool("it1", "approve_piece").run({ id });
    fail = true;
    const out = await tool("it1", "send_piece_to_my_whatsapp").run({ id });
    expect(out).toMatch(/saved in the content studio/i);
    expect(out).toMatch(/do not make it again/i);
    expect(listActions("it1")[0]).toMatchObject({ kind: "owner.whatsapp", status: "FAILED", failure: "temporary", proof: { media: "vid1" } });
  });
});
