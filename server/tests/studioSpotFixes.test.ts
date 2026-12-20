/**
 * Studio spot test (spot-1, he G1/G2, it K1): the bugs its evidence showed, each with a regression test.
 *  3a. an order's format was applied to every later job (G1/K1 turn 2: the story job refused as "fixed by the order");
 *  3b. clock digits read as prices, in the product (techCheck/precedence: G1's "12" blocked the improved version) and
 *      in the spot checker (check.ts: "13:00\n₪260" read ₪0 and missed ₪260).
 * Free: no key, no network, no money (the render is the real local Chromium).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spot-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { db, openDb, setDb } = await import("../db");
setDb(openDb(":memory:"));
const P = await import("../precedence");
const J = await import("../modules/design/adJob");
const L = await import("../modules/visual/layers");
const { inspectPage } = await import("../modules/studio/render");
const { techCheck } = await import("../modules/design/techCheck");
const { parseProfile } = await import("../../shared/profile");
const C = await import("../../scripts/tamar/cert/spot/check");

const HE_PROFILE = { services: [{ name: "סדנת אובניים של בוקר", price: "₪260", duration: "3 שעות", notes: "שישי 10:00–13:00" }], hours: "א׳–ה׳ 16:00–21:00, שישי 9:00–14:00", address: "רחוב הנרייטה סולד 14, רחובות", phone: "054-7712093", bookingInfo: "הרשמה בוואטסאפ 054-7712093" };
const IT_PROFILE = { services: [{ name: "Corso di tortellini della domenica", price: "45 €", duration: "2 ore e mezza", notes: "domenica 10:00–12:30" }], address: "Via Ganaceto 112, Modena", phone: "059 438 2271" };
const brief = { sells: "a workshop", audience: "unknown", goal: "bookings", stopper: "hands in clay", desire: "a slow morning", unique: "small groups" };
let n = 0;
const mkWs = (loc: "he" | "it") => {
  const id = `spot_${loc}_${++n}`;
  db().prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(id, loc === "he" ? "סטודיו חומר ונהר" : "Pastificio Corte Rovere", "", loc, Date.now(), JSON.stringify(loc === "he" ? HE_PROFILE : IT_PROFILE));
  return id;
};
const close = (ws: string, id: string) => db().prepare("UPDATE ad_jobs SET status = 'not_ready' WHERE workspace_id = ? AND id = ?").run(ws, id);

/* ------------------------------------------------------------------------------------------------------------ 3a */
describe("3a: an order's format is for the job it was placed for, not for every later job (G1/K1 turn 2)", () => {
  for (const [loc, t2, storyWords] of [
    ["he", "יצא יפה, תודה! טעות שלי במחיר: זה ₪240 ולא ₪260. תתקני בבקשה בפוסט, ותכיני לי גם גרסה לסטורי.", "תכיני לי גם גרסה לסטורי"],
    ["it", "Bellissimo, grazie! Ho sbagliato il prezzo: è 40 €, non 45 €. Puoi correggerlo nel post e farmi anche la versione per le storie?", "farmi anche la versione per le storie"],
  ] as const) {
    it(`${loc}: the order's portrait holds the first job; after it is delivered, the post fix stays portrait and the story job gets story`, () => {
      const ws = mkWs(loc);
      J.presetDelivery(ws, { platform: "instagram_feed", format: "portrait" });
      const j1 = J.startJob(ws, { request: "a post for the workshop", mediaId: "", brief });
      expect([j1.delivery!.format, j1.delivery!.lockedBy]).toEqual(["portrait", "order"]);
      close(ws, j1.id);
      // turn 2, as the real run: the price fix of the post (adapt, instagram_feed), then the story (adapt, instagram_story)
      const j2 = J.startJob(ws, { kind: "adapt", request: t2, mediaId: "", brief, platform: "instagram_feed" });
      expect(j2.delivery!.format).toBe("portrait");
      expect(j2.delivery!.lockedBy).not.toBe("order");
      close(ws, j2.id);
      const j3 = J.startJob(ws, { kind: "adapt", request: storyWords, mediaId: "", brief, platform: "instagram_story" });
      expect([j3.delivery!.format, j3.delivery!.width, j3.delivery!.height]).toEqual(["story", 1080, 1920]);
      expect(J.deliveryRefusal(ws, "story")).toBeNull();
      expect(J.deliveryRefusal(ws, "portrait")).toMatch(/^Not rendered/);
      // without a platform argument, the owner's words decide
      close(ws, j3.id);
      const j4 = J.startJob(ws, { kind: "adapt", request: storyWords, mediaId: "", brief });
      expect(j4.delivery!.format).toBe("story");
    });
  }
  it("the order still holds every job started while its first job is open (a restarted first job keeps it)", () => {
    const ws = mkWs("he");
    J.presetDelivery(ws, { platform: "instagram_feed", format: "portrait" });
    J.startJob(ws, { request: "first", mediaId: "", brief });
    const again = J.startJob(ws, { request: "first again, as a story", mediaId: "", brief, platform: "instagram_story" });
    expect([again.delivery!.format, again.delivery!.lockedBy]).toEqual(["portrait", "order"]);
  });
  it("the product sets no order: presetDelivery is called by runners and tests only (no file under server/ outside tests)", () => {
    const hits: string[] = [];
    const base = path.resolve(import.meta.dirname, "..");
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f);
        else if (/\.ts$/.test(e.name) && !/\.(test|spec)\.ts$/.test(e.name) && /presetDelivery\(/.test(fs.readFileSync(f, "utf8"))) hits.push(path.relative(base, f));
      }
    };
    walk(base);
    expect(hits).toEqual(["modules/design/adJob.ts"]); // its definition only
  });
  it("product path, no order: a follow-up adapt job for a story gets story (start_ad_job, and the follow-up of an opened piece)", () => {
    const ws = mkWs("it");
    const j = J.startJob(ws, { kind: "adapt", request: "farmi anche la versione per le storie", mediaId: "", brief, platform: "instagram_story" });
    expect(j.delivery!.format).toBe("story");
    close(ws, j.id);
    const post = J.startJob(ws, { kind: "adapt", request: "correggi il prezzo nel post", mediaId: "", brief, platform: "instagram_feed" });
    expect(post.delivery!.format).toBe("portrait");
    close(ws, post.id);
    J.markOpenedPiece(ws, "pr_x");
    const f = J.followUpJob(ws, "story", "la versione per le storie")!;
    expect([f.delivery!.format, f.delivery!.platform]).toEqual(["story", "instagram_story"]);
  });
});

/* ------------------------------------------------------------------------------------------------------------ 3b */
// The real texts of G1's delivered post (turn 2, the layer document of the exact picture), one entry per text layer.
const G1_TEXTS = ["סטודיו חומר ונהר", "שישי, לאט.", "שלוש שעות על האובניים,\nבקבוצה של עד 6.", "10:00", "13:00", "11:00", "12:00", "₪240 למשתתף · כל החומרים כלולים", "נרשמים בוואטסאפ: 054-7712093"];
// The version the product blocked in turn 1: the clock labels bare "11" / "12" (the price then ₪260).
const G1_BARE = G1_TEXTS.map((t) => (t === "11:00" ? "11" : t === "12:00" ? "12" : t.startsWith("₪240") ? t.replace("₪240", "₪260") : t));

describe("3b: clock digits are never prices (product price check and spot checker), real protections kept", () => {
  it("product: the G1 texts read ₪240 only; with bare clock labels ₪260 only (before: [12], and 260 lost)", () => {
    expect(P.pricesIn(G1_TEXTS.join("\n"))).toEqual([240]);
    expect(P.pricesIn(G1_BARE.join("\n"))).toEqual([260]);
    expect(P.pricesIn(G1_TEXTS.map((t) => (t === "11:00" ? "11" : t === "12:00" ? "12" : t)).join("\n"))).toEqual([240]);
    expect(P.pricesIn("12\n₪260 למשתתף")).toEqual([260]);
    expect(P.pricesIn("Domenica\n10:00–12:30\n11\n12\n€ 40 a persona")).toEqual([40]);
    expect(P.offerCheck(G1_BARE.join("\n"), parseProfile(HE_PROFILE))).toMatchObject({ ok: true, unverified: [] });
  });
  it("product: still read and still protected: split runs, both orders, an invented price, a wrong unit", () => {
    expect(P.pricesIn("40\n₪")).toEqual([40]);
    expect(P.pricesIn("12,90\n€")).toEqual([12.9]);
    expect(P.pricesIn("₪190 במקום ₪240")).toEqual([190, 240]);
    expect(P.offerCheck([...G1_BARE.slice(0, 7), "₪199 למשתתף", G1_BARE[8]].join("\n"), parseProfile(HE_PROFILE))).toMatchObject({ ok: false, unverified: [199] });
    expect(P.offerCheck("12\n€ 39 a persona", parseProfile(IT_PROFILE))).toMatchObject({ ok: false, unverified: [39] });
    expect(P.priceUnitFindings("11\n12\n₪260 לשעה", parseProfile(HE_PROFILE))).toHaveLength(1);
  });
  it("product, the real render: G1's layers with bare '11' / '12' labels are not blocked as a price; an invented price on the same piece is", async () => {
    const T = (id: string, box: number[], text: string, size = 36) => ({ id, kind: "text", box, text, size, lang: "he", family: "Heebo", fill: "#F6EBDD", weight: 600 });
    const doc = (price: string, clock: [string, string]) =>
      L.LayerDoc.parse({
        width: 1080,
        height: 1350,
        background: "#2a1a12",
        layers: [
          T("brand", [60, 44, 600, 52], G1_BARE[0], 32),
          T("headline", [60, 110, 960, 160], G1_BARE[1], 120),
          T("t10", [890, 930, 130, 50], "10:00"),
          T("t11", [744, 1010, 110, 50], clock[0]),
          T("t12", [306, 1010, 110, 50], clock[1]),
          T("t13", [60, 930, 130, 50], "13:00"),
          T("price", [60, 1130, 960, 50], price),
          T("cta", [60, 1220, 960, 50], G1_BARE[8]),
        ],
      });
    const offers = async (d: ReturnType<typeof doc>) => {
      const ins = await inspectPage(L.compile("ws_spot", d).html, 1080, 1350, { prepare: L.FIT_AND_PROBE });
      return techCheck(ins, { w: 1080, h: 1350 }, "portrait", { profile: parseProfile(HE_PROFILE), intent: L.checkIntent(d) }).filter((f) => f.check === "offer");
    };
    expect(await offers(doc("₪260 למשתתף · כל החומרים כלולים", ["11", "12"]))).toEqual([]);
    expect(await offers(doc("₪260 למשתתף · כל החומרים כלולים", ["11:00", "12:00"]))).toEqual([]);
    const bad = await offers(doc("₪199 למשתתף · כל החומרים כלולים", ["11", "12"]));
    expect(bad.map((f) => [f.severity, f.detail.match(/not in the business's prices: ([\d, ]+)/)?.[1]])).toEqual([["block", "199"]]);
  }, 60000);
  it("spot checker: per text layer, the G1 texts read ₪240 (before: ₪0, 240 missed), the bare labels ₪260; joined text too", () => {
    expect(C.pricesIn(G1_TEXTS.join("\n"), "₪")).toEqual([240]);
    expect(C.pricesOfLayers(G1_TEXTS, "₪")).toEqual([240]);
    expect(C.pricesOfLayers(G1_BARE, "₪")).toEqual([260]);
    expect(C.pricesIn("13:00\n₪260", "₪")).toEqual([260]);
    expect(C.pricesOfLayers(["Corso di tortellini · domenica 10:00–12:30", "40 € a persona"], "€")).toEqual([40]);
    expect(C.pricesIn("₪190 במקום ₪240", "₪")).toEqual([190, 240]);
  });
  const SPOT1 = "/home/user/studio-final-archive/spot-1/files/runs";
  it.skipIf(!fs.existsSync(SPOT1))("spot checker on the real spot-1 records: G1's prices now pass (₪260, then ₪240 and not ₪260); the criteria and the real failures are unchanged", () => {
    expect(C.SPEC.G1.turns[1]).toEqual({ n: 2, formats: ["portrait", "story"], prices: [240], forbid: [260] });
    const c = C.checkCase("G1", path.join(SPOT1, "G1"), null, null);
    expect(c.requirements.filter((r) => r.id === "price").map((r) => [r.turn, r.status, r.detail.replace(/^.*prices read /, "")])).toEqual([
      [1, "pass", "₪260"],
      [2, "pass", "₪240"],
    ]);
    expect(c.requirements.find((r) => r.id === "format:story")?.status).toBe("fail"); // what the run did not deliver
    const k = C.checkCase("K1", path.join(SPOT1, "K1"), null, null);
    expect(k.requirements.filter((r) => r.id === "price").map((r) => r.status)).toEqual(["pass", "pass"]);
  });
});
