/**
 * F07 (tool side): a film delivered with shortfalls (no brief, no review, plain scenes, no music) was
 * reported as "Made the video ... the idea behind it" like a full one. Now the agent is told what is
 * missing, the action is PARTIAL_SUCCESS, and the owner's WhatsApp note says it is a draft to check.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const film = vi.hoisted(() => ({ gaps: ["the director's review did not run (overloaded)", "2 of 3 picture scenes became plain type (HTTP 429)"] }));
const sent = vi.hoisted(() => [] as string[]);
vi.mock("../modules/studio/wordFilm", () => ({ makeWordFilm: async () => ({ id: "v1", title: "Fresh · Fast", caption: "cap", idea: "fast and fresh", gaps: film.gaps }) }));
vi.mock("../modules/studio/ad", () => ({ makeVideoAd: async () => ({ id: "v2", title: "Ad", caption: "cap", idea: "an idea", gaps: film.gaps, format: "words" }) }));
vi.mock("../modules/ownerline", async (orig) => ({ ...((await orig()) as object), ownerPhones: (ws: string) => [`+39${ws}`], ownerOf: (p: string) => p.slice(3) }));
vi.mock("../modules/social", async (orig) => ({ ...((await orig()) as object), publicMediaUrl: async () => "https://app.example/m/v" }));
vi.mock("../channels", async (orig) => ({
  ...((await orig()) as object),
  whatsappConfigured: () => true,
  sendWhatsAppDetailed: async (_to: string, body: string) => (sent.push(body), { sid: "SM1", template: false, mediaHeld: false, textHeld: false }),
}));

const { freshDb } = await import("./errands.setup");
const { ownerTools } = await import("../modules/ownerTools");
const { listActions } = await import("../actionResults");
const { ownerProductionTools } = await import("../modules/studio/productionTools");
const { db } = await import("../db");
const run = (ws: string, name: string, a: object) => ([...ownerTools(ws), ...ownerProductionTools(ws)].find((t) => t.name === name)! as unknown as { run: (a: object) => Promise<string> }).run(a);
const media = (ws: string, id: string) => db().prepare("INSERT OR IGNORE INTO media (id, workspace_id, kind, file, mime, size, caption, created_at) VALUES (?,?,'video','f','video/mp4',1,'cap',0)").run(id, ws);
const pieceOf = (out: string) => out.match(/piece (pr_[\w-]+)/)![1];

beforeEach(() => {
  freshDb();
  sent.length = 0;
});

describe("F07 a film with shortfalls is never delivered as the full brief", () => {
  // 7D.2: make_* makes a draft and sends nothing; the limits note goes with the file when the owner's yes sends it.
  it("make_word_video says what is missing (he); the note goes with the file once approved and sent", async () => {
    media("he1", "v1");
    const out = await run("he1", "make_word_video", { topic: "מבצע חורף" });
    expect(out).toMatch(/NOTE, not everything in the brief was made/);
    expect(out).toMatch(/review did not run/);
    expect(sent).toHaveLength(0);
    const id = pieceOf(out);
    await run("he1", "approve_piece", { id });
    await run("he1", "send_piece_to_my_whatsapp", { id });
    expect(sent[0]).toMatch(/טיוטה/);
    expect(listActions("he1").find((r) => r.kind === "studio.video")).toMatchObject({ status: "PARTIAL_SUCCESS", proof: { media: "v1" } });
  });
  it("make_video_ad says what is missing (it)", async () => {
    media("it1", "v2");
    const out = await run("it1", "make_video_ad", { topic: "promo inverno" });
    expect(out).toMatch(/plain type/);
    expect(sent).toHaveLength(0);
    const id = pieceOf(out);
    await run("it1", "approve_piece", { id });
    await run("it1", "send_piece_to_my_whatsapp", { id });
    expect(sent[0]).toMatch(/bozza/);
  });
});
