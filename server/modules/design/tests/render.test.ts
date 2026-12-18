/**
 * 7D.2: render_still for real (headless Chromium, no model): the technical check measures the rendered
 * page, a blocking fault stops the piece, a fix is a new round with before and after kept, and the critic
 * refuses to judge without a picture (no model call is made).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("../../../llm", async (orig) => {
  const real = (await orig()) as object;
  return { ...real, generateStructured: vi.fn(async () => { throw new Error("no model in this test"); }) };
});
const { db, openDb, setDb } = await import("../../../db");
const { ENV } = await import("../../../env");
const { renderStill } = await import("../tools");
const { reversedRange } = await import("../techCheck");
const { rounds, blindCritique } = await import("../blindCritic");
const { getProduction } = await import("../../studio/production");
const llm = await import("../../../llm");

(ENV as { market?: unknown }).market = null;
// These cases measure what a model wrote; the code autofix (on by default since 7D.5) is tested on its own below.
process.env.DESIGN_AUTOFIX = "0";
beforeAll(() => {
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES ('cafe','קפה שכונה','he','pro',0,?)").run(JSON.stringify({ services: [{ name: "אספרסו", price: "12 ₪" }] }));
});

const BAD = `<div style="width:1080px;height:1080px;background:#d8cfc0;position:relative">
  <h1 dir="ltr" style="position:absolute;top:300px;left:80px;font:700 90px Heebo;color:#c9bfae;margin:0">בוקר טוב בשכונה</h1>
  <p style="position:absolute;top:330px;left:80px;font:400 40px Heebo;color:#222;margin:0">אספרסו ב-9 ₪ כל הבוקר</p>
  <div style="position:absolute;top:900px;left:80px;width:300px;height:60px;overflow:hidden"><span style="font:700 70px Heebo;white-space:nowrap">טקסט ארוך מדי שנחתך בתוך הקופסה</span></div>
</div>`;
const GOOD = `<div style="width:1080px;height:1080px;background:#1d1a17;color:#f4ece0;position:relative;font-family:Heebo">
  <h1 style="position:absolute;top:220px;right:90px;left:90px;font-weight:800;font-size:120px;line-height:1.05;margin:0">בוקר טוב<br>בשכונה</h1>
  <p style="position:absolute;top:560px;right:90px;font-size:48px;margin:0">אספרסו ב-12 ₪</p>
  <div data-role="logo" style="position:absolute;bottom:80px;right:90px;width:140px;height:60px;border:3px solid #f4ece0"></div>
</div>`;

describe("render_still: measured, saved as a draft, fixed in rounds", () => {
  it("round 1 is blocked by what was measured: Hebrew LTR, low contrast, overlap, cut text, a wrong price", async () => {
    const r = await renderStill("cafe", "designer", { format: "post", html: BAD, subject: "morning post", rationale: "quiet morning", request: "פוסט בוקר" });
    const checks = new Set(r.tech.map((f) => f.check));
    for (const c of ["rtl", "contrast", "overlap", "overflow", "offer"]) expect(checks).toContain(c);
    expect(r.row.status).toBe("needs_changes");
    expect(JSON.parse(r.row.review).problems).toEqual(expect.arrayContaining(["technical", "unverified_offer"]));
  }, 60_000);

  it("round 2 (the fix) passes, waits for the owner, and both rounds are kept", async () => {
    const r = await renderStill("cafe", "designer", { format: "post", html: GOOD, subject: "morning post", rationale: "dark warm, type as hero", request: "פוסט בוקר" });
    expect(r.tech.filter((f) => f.severity === "block")).toEqual([]);
    expect(r.row.status).toBe("in_review");
    expect(getProduction("cafe", r.row.id)!.version).toBe(2);
    const rs = rounds("cafe", "morning post");
    expect(rs.map((x) => x.round)).toEqual([1, 2]);
    expect(rs[0].tech.length).toBeGreaterThan(0);
    expect(rs[0].mediaId).not.toBe(rs[1].mediaId);
  }, 60_000);

  it("the critic never judges without a picture, and makes no model call", async () => {
    const c = await blindCritique("cafe", { subject: "x", mediaId: "nope", picture: null, brief: "b", rationale: "a beautiful design", tech: [] });
    expect(c.status).toBe("not_seen");
    expect(llm.generateStructured).not.toHaveBeenCalled();
  });

  it("catches a time range that reads backwards on screen, and spares rotated tight type and product art", async () => {
    expect(reversedRange("13:00–09:00")).toBe(true);
    expect(reversedRange("09:00–13:00")).toBe(false);
    const html = `<div style="width:1080px;height:1080px;background:#111;color:#fff;position:relative;font-family:Heebo">
      <p style="position:absolute;top:120px;right:90px;font-size:48px;margin:0">שישי 09:00–13:00</p>
      <h1 style="position:absolute;top:300px;right:90px;font-weight:800;font-size:110px;line-height:.8;margin:0;transform:rotate(-6deg)">שורה<br>צפופה</h1>
      <svg data-role="art" width="300" height="300" style="position:absolute;left:90px;top:600px;direction:ltr"><rect width="300" height="300" fill="#c9b37a"/><text x="40" y="160" font-size="20" fill="#d6c48f">EAU DE PARFUM</text></svg>
    </div>`;
    const r = await renderStill("cafe", "designer", { format: "post", html, subject: "checker cases", rationale: "checker edge cases", request: "בדיקת מקרי קצה" });
    const rtl = r.tech.filter((f) => f.check === "rtl");
    expect(rtl.length).toBe(1);
    expect(rtl[0].detail).toMatch(/reversed/);
    expect(r.tech.filter((f) => f.check === "overlap")).toEqual([]);
    expect(r.tech.filter((f) => f.detail.includes("EAU DE PARFUM"))).toEqual([]);
  }, 60_000);

  it("7D.3 fault: a price from the owner's own message is allowed and named; one a model wrote is still blocked", async () => {
    const { withOwnerWords } = await import("../ownerWords");
    const html = `<div style="width:1080px;height:1080px;background:#1d1a16;position:relative"><p style="position:absolute;top:400px;right:90px;font:700 64px Heebo;color:#f4eee4;margin:0">ארגז ב-49 ₪</p></div>`;
    const byModel = await renderStill("cafe", "designer", { format: "post", html, subject: "box 49 model", rationale: "x".repeat(12), request: "ארגז ב-49 ₪" });
    expect(byModel.tech.some((f) => f.check === "offer" && f.severity === "block")).toBe(true); // the tool input is not the owner
    const owner = await withOwnerWords('ארגז של 5 ק"ג ב-49 ש"ח', () => renderStill("cafe", "designer", { format: "post", html, subject: "box 49 owner", rationale: "x".repeat(12), request: "box" }));
    expect(owner.tech.filter((f) => f.check === "offer" && f.severity === "block")).toEqual([]);
    expect(owner.tech.find((f) => f.check === "offer")?.detail).toMatch(/owner's own message/);
  }, 60_000);

  it("DESIGN_AUTOFIX: too small and too faint text is fixed in code, without a model, and said so", async () => {
    const html = `<div style="width:1080px;height:1080px;background:#f4eee4;position:relative"><p style="position:absolute;top:400px;right:90px;font:400 16px Heebo;color:#c9c2b8;margin:0">פתוח כל בוקר משבע</p></div>`;
    const before = await renderStill("cafe", "designer", { format: "post", html, subject: "autofix off", rationale: "x".repeat(12), request: "פוסט שעות" });
    expect(before.tech.some((f) => f.check === "contrast" && f.severity === "block")).toBe(true);
    process.env.DESIGN_AUTOFIX = "1";
    try {
      const after = await renderStill("cafe", "designer", { format: "post", html, subject: "autofix on", rationale: "x".repeat(12), request: "פוסט שעות" });
      expect(after.reused).toBe(false);
      if (after.reused) return;
      expect(after.tech.filter((f) => ["contrast", "legibility"].includes(f.check))).toEqual([]);
      expect(after.autofixed.join(" ")).toMatch(/font-size:32px.*color:/); // T5: raised to the 32px target
    } finally {
      process.env.DESIGN_AUTOFIX = "0";
    }
  }, 60_000);
});
