/**
 * 7D.2: Maya's make_* tools go through production: one piece once, a draft, the maker's check, and no send.
 * Sending exists only after the owner's approval (approve_piece, send_piece_to_my_whatsapp). Stub engine.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { db, openDb, setDb } from "../../db";
import { ENV } from "../../env";
import { listProductions, setEngines, type Engines } from "./production";
import { ownerTools } from "../ownerTools";
import { ownerProductionTools } from "./productionTools";

(ENV as { market?: unknown }).market = null;
let made = 0;
const stub = (text: string): Engines => ({
  async copyPiece(ws, b) {
    made++;
    const id = `m${made}`;
    db().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, created_at) VALUES (?,?,?,?,?,?,0)").run(id, ws, "image", "f.png", "image/png", 1);
    return { mediaIds: [id], text, notes: b.format === "ad" ? " The idea behind it: warm hands." : "" };
  },
});
type Tool = { name: string; run: (x: object) => Promise<string> };
const tools = (ws: string) => [...ownerTools(ws), ...ownerProductionTools(ws)] as unknown as Tool[];
const run = (ws: string, name: string, a: object) => tools(ws).find((t) => t.name === name)!.run(a);

for (const loc of ["he", "it"] as const) {
  describe(`[${loc}] make_* tools make drafts, never send`, () => {
    beforeEach(() => {
      made = 0;
      setDb(openDb(":memory:"));
      db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES ('w','x',?,'pro',0,?)").run(loc, JSON.stringify({ services: [{ name: loc === "he" ? "תספורת" : "Taglio", price: loc === "he" ? "220 ₪" : "€45" }] }));
      setEngines(stub(loc === "he" ? "תספורת ב-220 ₪" : "Taglio a €45"));
    });

    for (const [name, format] of [["make_instagram_carousel", "carousel"], ["make_video_ad", "ad"], ["make_chat_video", "chat_film"], ["make_word_video", "word_film"]] as const) {
      it(`${name}: a ${format} draft in review; nothing sent; asking again does not make it again`, async () => {
        const out = await run("w", name, { topic: loc === "he" ? "מבצע חורף" : "promo inverno" });
        expect(out).toMatch(/nothing was sent/);
        expect(out).toMatch(/approve_piece/);
        const p = listProductions("w");
        expect(p).toHaveLength(1);
        expect(p[0]).toMatchObject({ format, status: "in_review" });
        const again = await run("w", name, { topic: loc === "he" ? "מבצע חורף" : "promo inverno" });
        expect(again).toMatch(/^Already made \(not made again\)/);
        expect(made).toBe(1);
        expect(await run("w", "send_piece_to_my_whatsapp", { id: p[0].id })).toMatch(/^Not sent: only an approved piece/);
      });
    }

    it("a wrong price: the check stops it; it cannot be approved or sent", async () => {
      setEngines(stub(loc === "he" ? "תספורת ב-99 ₪" : "Taglio a €19"));
      const out = await run("w", "make_instagram_carousel", { topic: "x y z" });
      expect(out).toMatch(/check found problems/);
      const id = listProductions("w")[0].id;
      expect(await run("w", "approve_piece", { id })).not.toMatch(/^Approved/);
      expect(await run("w", "send_piece_to_my_whatsapp", { id })).toMatch(/^Not sent/);
    });
  });
}
