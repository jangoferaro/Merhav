/**
 * 7D.5 parts 2/3: the delivery requirements reach production and the delivered file, and the piece delivered is
 * the one selected on evidence. No model, no money: productions, pictures and critiques are written directly.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "delivery-"));
process.env.DATA_DIR = tmp;
const { db, openDb, setDb } = await import("./db");
const { ENV } = await import("./env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { saveUpload } = await import("./modules/studio");
const D = await import("./modules/design/delivery");
const J = await import("./modules/design/adJob");
const sharp = (await import("sharp")).default;

const WS = "pots";
const profile = { services: [{ name: "סדנת קדרות", price: "420 ₪" }], hours: "א-ה 10:00-13:00", phone: "", website: "" };
beforeAll(() => {
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,'חרסית','he','pro',0,?)").run(WS, JSON.stringify(profile));
});

let n = 0;
async function piece(w: number, h: number, crit?: { tech?: "block"; verdict?: string; scores?: Record<string, number> }) {
  const png = await sharp({ create: { width: w, height: h, channels: 3, background: "#a65" } }).png().toBuffer();
  const m = saveUpload(WS, "p.png", png.toString("base64"));
  const id = `pr_t${++n}`;
  db().prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, media, idem, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, WS, "designer", "post", "{}", "draft", JSON.stringify([m.id]), id, n, n);
  if (crit) {
    const tech = crit.tech ? [{ severity: "block", message: "text overlaps" }] : [];
    const judgement = crit.verdict ? { verdict: crit.verdict, scores: crit.scores ?? { composition: 4 } } : null;
    db().prepare("INSERT INTO design_critiques (id, workspace_id, subject, round, media_id, tech, judgement, created_at) VALUES (?,?,?,?,?,?,?,?)").run(`dc_${n}`, WS, "pot", n, m.id, JSON.stringify(tech), judgement ? JSON.stringify(judgement) : null, n);
  }
  return id;
}

describe("the delivery requirements", () => {
  it("are built from the owner's words, the business details and an order, and say who fixed the format", () => {
    const d = D.buildDelivery(WS, { request: "פוסט לאינסטגרם על הסדנה" });
    expect(d).toMatchObject({ platform: "instagram_feed", format: "portrait", width: 1080, height: 1350, aspect: "4:5", language: "he", direction: "rtl", lockedBy: "platform_default" });
    expect(d.facts.join(" ")).toMatch(/סדנת קדרות — 420 ₪/);
    expect(d.facts.join(" ")).toMatch(/hours: א-ה 10:00-13:00/);
    // No phone in the details: the only contact is the publishing channel, and nothing is invented.
    expect(d.business.contact).toEqual(["Instagram DM / comments on the post (the publishing channel)"]);
    expect(D.deliveryText(d)).toMatch(/never invent a number or a contact/);
    expect(D.buildDelivery(WS, { request: "סטורי לוואטסאפ" })).toMatchObject({ platform: "whatsapp_status", format: "story" });
    expect(D.buildDelivery(WS, { request: "פוסט מרובע 1:1" })).toMatchObject({ format: "post", lockedBy: "owner" });
    expect(D.buildDelivery(WS, { request: "פוסט מרובע 1:1", orderFormat: "portrait" })).toMatchObject({ format: "portrait", lockedBy: "order" });
  });

  it("proof 4: 4:5 ordered, a 1:1 render is refused before any round is spent, and a 1:1 file is not delivered", async () => {
    J.presetDelivery(WS, { platform: "instagram_feed", format: "portrait" });
    const job = J.startJob(WS, { request: "תעשי פרסומת מהתמונה", mediaId: "", brief: { goal: "", audience: "", offer: "", action: "", tone: "", constraints: "" } as never });
    expect(job.delivery).toMatchObject({ format: "portrait", lockedBy: "order" });
    expect(J.deliveryRefusal(WS, "post")).toMatch(/^Not rendered \(no round used\): this job is delivered as portrait 1080x1350 \(4:5, instagram_feed; fixed by the order\), and you asked for post/);
    expect(J.deliveryRefusal(WS, "portrait")).toBeNull();
    const square = await piece(1080, 1080, { verdict: "ready_for_owner" });
    const file = await D.checkFile(WS, square, job.delivery!);
    expect(file.ok).toBe(false);
    expect(file.problem).toBe("the file is 1080x1080 (1:1); the job is delivered as 1080x1350 (4:5, instagram_feed)");
    const right = await piece(1080, 1350, { verdict: "ready_for_owner" });
    expect((await D.checkFile(WS, right, job.delivery!)).ok).toBe(true);
    J.finishJob(WS, job.id);
  });
});

describe("proof 5: the version delivered is the one selected on evidence", () => {
  it("a later failed version never replaces a better earlier one; fix_first is never ready", async () => {
    const v1 = await piece(1080, 1350, { verdict: "ready_for_owner", scores: { composition: 4, idea: 4 } });
    const v2 = await piece(1080, 1350, { tech: "block", verdict: "fix_first", scores: { composition: 3 } });
    const v3 = await piece(1080, 1350, { verdict: "fix_first", scores: { composition: 3 } });
    const vs = await D.versionsOf(WS, [v1, v2, v3], v1, { [v1]: "approve" });
    expect(vs.map((v) => [v.tech, v.art])).toEqual([["passed", "passed"], ["blocked", "fix_first"], ["passed", "fix_first"]]);
    expect(vs[0].states).toEqual(["created", "passed_tech", "passed_art", "selected", "awaiting_owner", "approved_for_publish"]);
    expect(vs[1].states).toEqual(["created"]);

    const two = D.judgeSelection(vs, v2);
    expect(two.ok).toBe(false);
    expect(two.why).toMatch(new RegExp(`piece ${v1} .* is better on evidence`));
    expect(D.judgeSelection(vs, v3).ok).toBe(false);
    expect(D.judgeSelection(vs, v1)).toEqual({ ok: true, ready: true, why: "passed the technical check and the critic" });
    // With no passing version, the best fix_first piece is delivered as a draft, never as ready.
    expect(D.judgeSelection(vs.slice(2), v3)).toEqual({ ok: true, ready: false, why: "the critic said fix_first" });
    expect(D.judgeSelection(vs.slice(1, 2), v2)).toEqual({ ok: true, ready: false, why: "it still has blocking technical findings" });
    expect(D.VERSION_STATES).toEqual(["created", "rejected", "selected", "passed_tech", "passed_art", "awaiting_owner", "approved_for_publish"]);
  });
});
