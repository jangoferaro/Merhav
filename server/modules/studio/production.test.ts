/** 7D.1-D: the production status flow, its guards and the professional brief, with a stub engine (no model, no cost). */
import { describe, expect, it } from "vitest";
import { db, openDb, setDb } from "../../db";
import { ENV } from "../../env";
import { approve, buildBrief, claim, exportProduction, getProduction, produce, review, revise, sendable, setStatus, type Engines } from "./production";
import { ownerProductionTools } from "./productionTools";

(ENV as { market?: unknown }).market = null;
const stub = (text: string): Engines => ({
  async copyPiece(ws) {
    const id = `m${Math.random().toString(36).slice(2, 8)}`;
    db().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,0)").run(id, ws, "image", `${id}.png`, "image/png", 1, "t", "c", "{}");
    return { mediaIds: [id], text };
  },
});
function setup(loc: "he" | "it") {
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES ('w','x',?,'pro',0,?)").run(loc, JSON.stringify({ services: [{ name: loc === "he" ? "תספורת" : "Taglio", price: loc === "he" ? "220 ₪" : "€45" }] }));
}

describe("production flow", () => {
  for (const loc of ["he", "it"] as const) {
    it(`[${loc}] one owner sentence -> a full brief: verified offer, constraints, method and budget are the code's`, async () => {
      setup(loc);
      const b = await buildBrief("w", { request: loc === "he" ? "תעשה לי משהו על התספורת לחורף" : "Fammi qualcosa sul taglio per l'inverno", format: "carousel", verifiedOffer: [{ service: "fake", price: "1 ₪" }] } as never);
      expect(b.verifiedOffer).toEqual([{ service: loc === "he" ? "תספורת" : "Taglio", price: loc === "he" ? "220 ₪" : "€45" }]);
      expect(b.constraints[0]).toMatch(/No AI-generated video/);
      expect(b.method).toMatch(/slides/);
      expect(b.budget!.estimateUsd).toBeLessThanOrEqual(b.budget!.capUsd);
    });
  }

  it("draft -> review -> approve -> export; nothing leaves before approval; the maker cannot approve", async () => {
    setup("he");
    const b = await buildBrief("w", { request: "פוסט על תספורת", format: "post" });
    const { row } = await produce("w", "Alon", b, stub("תספורת ב-220 ₪"));
    expect(row.status).toBe("draft");
    expect(sendable("w", row.id)).toBe(false);
    const send = ownerProductionTools("w").find((t) => t.name === "send_piece_to_my_whatsapp")!;
    expect(await (send.run as (i: unknown) => Promise<string>)({ id: row.id })).toMatch(/^Not sent: only an approved piece/);
    expect(() => approve("w", row.id, "owner")).toThrow(/cannot be approved/); // a draft not yet reviewed
    expect(review("w", row.id).status).toBe("in_review");
    expect(approve("w", row.id, "owner").status).toBe("approved");
    expect(sendable("w", row.id)).toBe(true);
    expect(exportProduction("w", row.id).status).toBe("exported");
    expect(() => setStatus("w", row.id, "draft")).toThrow(); // never backwards
  });

  it("a price the business does not have sends the draft back; a revision is a new linked version", async () => {
    setup("he");
    const b = await buildBrief("w", { request: "פוסט על תספורת", format: "post" });
    const { row } = await produce("w", "Alon", b, stub("תספורת ב-150 ₪ בלבד"));
    const r = review("w", row.id);
    expect(r.status).toBe("needs_changes");
    expect(JSON.parse(r.review).problems).toEqual(["unverified_offer"]);
    expect(() => approve("w", row.id, "owner")).toThrow(/open problems/);
    const v2 = await revise("w", "Alon", row.id, "המחיר הוא 220 ₪", stub("תספורת ב-220 ₪"));
    expect(v2.row.parent_id).toBe(row.id);
    expect(v2.row.version).toBe(2);
    expect(review("w", v2.row.id).status).toBe("in_review");
  });

  it("the same piece twice is made once (claimed before anything is made), a failed one can be made again", async () => {
    setup("it");
    const b = await buildBrief("w", { request: "Post sul taglio", format: "post" });
    let n = 0;
    const counting: Engines = { copyPiece: async (ws, x) => (n++, stub("Taglio a €45").copyPiece(ws, x)) };
    const [a, c] = await Promise.all([produce("w", "Luca", b, counting), produce("w", "Giulia", b, counting)]);
    expect(n).toBe(1);
    expect(a.row.id).toBe(c.row.id);
    const b2 = await buildBrief("w", { request: "Storia sul taglio", format: "story" });
    await expect(produce("w", "Luca", b2, { copyPiece: async () => Promise.reject(new Error("render failed")) })).rejects.toThrow();
    expect(claim("w", "Luca", b2).fresh).toBe(true);
    expect(getProduction("w", a.row.id)!.status).toBe("draft");
  });
});
