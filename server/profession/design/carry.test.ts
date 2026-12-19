/**
 * T11: the gaps T10 measured on the owner-chat path, closed behind TAMAR_GUIDANCE=apply, in both markets
 * (docs/agents-audit/tamar/T11/RESULTS.md):
 *  1. the owner's verified photo at make and fix (never another business's, never a generated or teammate picture);
 *  2. a compact digest of the business's own brand at make;
 *  3. the price-only card: fires from the structured source (the business details changed between two jobs, the
 *     second an adapt job), stays dormant when the new price exists only in the owner's words;
 *  4. P10: the real order (render, source, measurements, her own look, then the critique) in the fix card.
 * Off: chatCard returns "" in both markets. Scripted, no model: wiring only, never design quality.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t11-carry-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../../db");
const { chatCard } = await import("./chat");
const { ownerPhoto, brandDigest, BRAND_DIGEST_MAX, REAL_ORDER } = await import("./carry");
const { priceOnly } = await import("./signals");
const { LOCALES } = await import("./locale");
const { saveUpload } = await import("../../modules/studio");
const { saveProfile, getProfile } = await import("../../modules/profile");
const { updateVisualLanguage } = await import("../../modules/design/visualLanguage");
const { saveBrandKit } = await import("../../modules/brandkit");
const J = await import("../../modules/design/adJob");
const sharp = (await import("sharp")).default;

afterEach(() => {
  delete process.env.TAMAR_GUIDANCE;
});

const BIZ = {
  he: { ws: "he_c", other: "he_o", name: "סדנת בדיקה", svc: "סדנה זוגית", p1: "380 ₪ לזוג", p2: "400 ₪ לזוג" },
  it: { ws: "it_c", other: "it_o", name: "Officina Prova", svc: "Tagliando bici", p1: "45 €", p2: "49 €" },
} as const;
const brief = { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "u" };
const png = (r: number) => sharp({ create: { width: 600, height: 750, channels: 3, background: { r, g: 90, b: 60 } } }).jpeg().toBuffer();
const photos: Record<string, { owner: string; other: string; generated: string; render: string }> = {};

beforeAll(async () => {
  setDb(openDb(":memory:"));
  const ins = db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)");
  for (const [loc, b] of Object.entries(BIZ)) {
    ins.run(b.ws, b.name, loc, JSON.stringify({ services: [{ name: b.svc, price: b.p1 }] }));
    ins.run(b.other, `${b.name} 2`, loc, JSON.stringify({ services: [{ name: b.svc, price: b.p1 }] }));
    updateVisualLanguage(b.ws, { materiality: `OWN-VL-${loc}: clay and linen`, rules: [`OWN-RULE-${loc}: one accent colour`] }, "owner agreed");
    updateVisualLanguage(b.other, { materiality: `OTHER-VL-${loc}: chrome` }, "owner agreed");
    saveBrandKit(b.ws, { palette: { primary: "#123456", secondary: "#654321", accent: "#abcdef", ink: "#111111", paper: "#fafafa" } as never });
    photos[loc] = {
      owner: saveUpload(b.ws, "owner photo", (await png(140)).toString("base64"), { from: "owner" }).id,
      other: saveUpload(b.other, "owner photo", (await png(30)).toString("base64"), { from: "owner" }).id,
      generated: saveUpload(b.ws, "generated", (await png(200)).toString("base64"), { generated: true }).id,
      render: saveUpload(b.ws, "render", (await png(90)).toString("base64"), {}).id,
    };
  }
});

describe.each(Object.keys(BIZ) as ("he" | "it")[])("market %s", (loc) => {
  const b = BIZ[loc];
  it("1. the owner photo is carried only when it is verifiably this business's owner's", () => {
    expect(ownerPhoto(b.ws, photos[loc].owner)).toBe(photos[loc].owner);
    expect(ownerPhoto(b.ws, photos[loc].other)).toBeNull(); // another business's photo, even an owner's
    expect(ownerPhoto(b.ws, photos[loc].generated)).toBeNull();
    expect(ownerPhoto(b.ws, photos[loc].render)).toBeNull();
    expect(ownerPhoto(b.ws, "")).toBeNull();
  });

  it("off: the make and fix cards add nothing", async () => {
    const j = J.startJob(b.ws, { request: "ad", mediaId: photos[loc].owner, brief });
    expect(await chatCard(b.ws, j, "make")).toBe("");
    expect(await chatCard(b.ws, j, "fix")).toBe("");
    J.finishJob(b.ws, j.id);
  });

  it("1+2+P10. apply: the make card carries the owner photo (a see mark), this business's brand digest and the real order", async () => {
    process.env.TAMAR_GUIDANCE = "apply";
    const j = J.startJob(b.ws, { request: "ad", mediaId: photos[loc].owner, brief });
    const card = await chatCard(b.ws, j, "make");
    expect(card).toContain(`⟦see:media:${photos[loc].owner}⟧`);
    expect(card).toContain(`OWN-VL-${loc}`);
    expect(card).toContain(`OWN-RULE-${loc}`);
    expect(card).toContain("#123456");
    expect(card).not.toMatch(/OTHER-VL/);
    expect(card).toContain(REAL_ORDER);
    J.finishJob(b.ws, j.id);
    // A job whose photo is another business's carries no picture.
    const j2 = J.startJob(b.ws, { request: "ad", mediaId: photos[loc].other, brief });
    expect(await chatCard(b.ws, j2, "make")).not.toContain("⟦see:");
    J.finishJob(b.ws, j2.id);
  });

  it("2. the brand digest is compact and built only from this business's records", async () => {
    const d = await brandDigest(b.ws);
    expect(d.length).toBeLessThanOrEqual(BRAND_DIGEST_MAX);
    expect(d).not.toMatch(/OTHER-VL/);
    expect(await brandDigest(b.other)).not.toMatch(/OWN-VL|#123456/);
    updateVisualLanguage(b.other, { rules: Array.from({ length: 12 }, (_, i) => `rule ${i} ${"x".repeat(200)}`), colorRules: "c".repeat(400), composition: "k".repeat(400), photographic: "p".repeat(400), voice: "v".repeat(400) }, "owner agreed");
    expect((await brandDigest(b.other)).length).toBeLessThanOrEqual(BRAND_DIGEST_MAX);
  });

  it("P10 + 1. apply: the fix card shows render, source and her own look BEFORE the critique", async () => {
    process.env.TAMAR_GUIDANCE = "apply";
    const j = J.startJob(b.ws, { request: "ad", mediaId: photos[loc].owner, brief });
    db().prepare("INSERT INTO design_critiques (id, workspace_id, subject, round, media_id, tech, blind, judgement, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(
      `dc_${loc}`, b.ws, "ad", 1, photos[loc].render, "[]", null,
      JSON.stringify({ verdict: "fix_first", intentGap: "GAP-TEXT", topFixes: ["FIX-ONE"], dimensions: [], commercial: null }), Date.now() + 1,
    );
    const card = await chatCard(b.ws, j, "fix");
    const at = (s: string) => card.indexOf(s);
    expect(at(`⟦see:media:${photos[loc].render}⟧`)).toBeGreaterThan(-1);
    expect(at(`⟦see:media:${photos[loc].owner}⟧`)).toBeGreaterThan(at(`⟦see:media:${photos[loc].render}⟧`));
    expect(at("Your own look, before you read the critique below")).toBeGreaterThan(at(`⟦see:media:${photos[loc].owner}⟧`));
    expect(at("THE CRITIQUE")).toBeGreaterThan(at("Your own look, before you read the critique below"));
    J.finishJob(b.ws, j.id);
  });

  it("3. price-only: fires when the business details changed only a price and the job is an adapt; dormant otherwise", async () => {
    process.env.TAMAR_GUIDANCE = "apply";
    const head = LOCALES[loc].cards["design.compose.price_only"].slice(0, 25);
    const ws = `${b.ws}_p`;
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)").run(ws, b.name, loc, JSON.stringify({ services: [{ name: b.svc, price: b.p1 }] }));
    const first = J.startJob(ws, { request: "ad", mediaId: "", brief });
    J.finishJob(ws, first.id);
    // The owner only wrote the new price in the chat: the business details still say p1. Dormant (no guess).
    const said = J.startJob(ws, { kind: "adapt", request: `price ${b.p2}`, mediaId: "", brief });
    expect(priceOnly(ws, said)).toBe(false);
    expect(await chatCard(ws, said, "make")).not.toContain(head);
    J.finishJob(ws, said.id);
    // The owner changed the price in the business details (structured): the next adapt job fires the card.
    const p = getProfile(ws);
    saveProfile(ws, p.about, { ...p.profile, services: [{ ...p.profile.services[0], price: b.p2 }] });
    const adapt = J.startJob(ws, { kind: "adapt", request: `price ${b.p2}`, mediaId: "", brief });
    expect(priceOnly(ws, adapt)).toBe(true);
    expect(await chatCard(ws, adapt, "make")).toContain(head);
    J.finishJob(ws, adapt.id);
    // A new job (not adapt) after another price change: not price-only.
    saveProfile(ws, p.about, { ...p.profile, services: [{ ...p.profile.services[0], price: b.p1 }] });
    const fresh = J.startJob(ws, { request: "new ad", mediaId: "", brief });
    expect(priceOnly(ws, fresh)).toBe(false);
    J.finishJob(ws, fresh.id);
  });
});
