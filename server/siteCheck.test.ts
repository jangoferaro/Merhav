import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

const prompts: string[] = [];
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  llm: () => ({
    messages: {
      parse: vi.fn(async (o: { messages: { content: string }[] }) => {
        prompts.push(o.messages[0].content);
        return {
          usage: { input_tokens: 100, output_tokens: 50 },
          parsed_output: { businessName: "סטודיו נועה", about: "סטודיו לפילאטיס בחיפה.", area: "חיפה", questions: ["כמה עולה שיעור ניסיון?", "יש חניה?"] },
        };
      }),
    },
  }),
}));

const { db, openDb, setDb } = await import("./db");
setDb(openDb(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sc-")), "app.db")));
const { setSiteFetcher } = await import("./modules/siteImport");
const { checkSite, clearSiteCheckCache, findSignals } = await import("./modules/siteCheck");

const SITES: Record<string, string> = {
  "https://noa.example": `<html><head><title>סטודיו נועה</title><meta name="viewport" content="width=device-width"></head><body><h1>פילאטיס בחיפה</h1><p>שיעורים קטנים.</p><a href="tel:04-1234567">04-1234567</a><a href="https://wa.me/972500000000">וואטסאפ</a><a href="/about">אודות</a></body></html>`,
  "https://noa.example/about": `<html><head><title>אודות</title></head><body><h2>מי אנחנו</h2><p>שעות פתיחה: א-ה 8-20</p><p>${"סטודיו קטן ואישי. ".repeat(20)}</p></body></html>`,
  "https://full.example": `<html><head><title>Full</title><meta name="viewport" content="width=device-width"><script src="https://embed.tawk.to/x"></script></head><body><h2>מחירון</h2><p>שיעור 80 ₪</p><a href="https://calendly.com/full">קביעת תור</a><h2>שאלות נפוצות</h2><h2>המלצות</h2><p>שעות פעילות: א-ה</p><a href="tel:0501234567">050-1234567</a><a href="https://wa.me/1">wa</a></body></html>`,
};
setSiteFetcher(async (url) => {
  const body = SITES[url.replace(/\/$/, "")];
  if (body === undefined) return { url, status: 404, type: "text/html", body: Buffer.from("") };
  return { url, status: 200, type: "text/html; charset=utf-8", body: Buffer.from(body) };
});

describe("the free business check", () => {
  it("says what we understood and where customers go unanswered", async () => {
    const r = await checkSite("noa.example", "he");
    expect(r.url).toBe("https://noa.example/");
    expect(r.pages).toBe(2);
    expect(r.business).toEqual({ name: "סטודיו נועה", about: "סטודיו לפילאטיס בחיפה.", area: "חיפה" });
    const ok = Object.fromEntries(r.checks.map((c) => [c.key, c.ok]));
    // No WhatsApp sender on this server: we don't point out a gap we can't fill yet.
    expect("whatsapp" in ok).toBe(false);
    expect(findSignals("https://noa.example/", [SITES["https://noa.example"]], []).whatsapp).toBe(true);
    expect(ok).toMatchObject({ chat: false, booking: false, prices: false, hours: true, faq: false, reviews: false, phone: true, mobile: true, https: true });
    expect(r.questions).toEqual(["כמה עולה שיעור ניסיון?", "יש חניה?"]);
    expect(prompts.at(-1)).toContain("פילאטיס בחיפה");
    // The AI call is counted in the platform's costs, under no business.
    expect((db().prepare("SELECT count(*) AS n FROM usage WHERE workspace_id = '_public' AND feature = 'site-check'").get() as { n: number }).n).toBe(1);
  });

  it("finds a site that already has it all", async () => {
    const r = await checkSite("https://full.example", "he");
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
  });

  it("reads the same site once in a while, not on every visit", async () => {
    const before = prompts.length;
    await checkSite("https://www.noa.example/", "he");
    expect(prompts.length).toBe(before);
    clearSiteCheckCache();
    await checkSite("noa.example", "he");
    expect(prompts.length).toBe(before + 1);
  });

  it("never opens private addresses, and limits each visitor", async () => {
    const { createApp } = await import("./index");
    const server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}`;
    const post = (url: string) => fetch(`${base}/api/public/site-check`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) });
    try {
      expect((await post("http://169.254.169.254/latest")).status).toBe(400);
      const ok = await post("noa.example");
      expect(ok.status).toBe(200);
      expect((await ok.json()).business.name).toBe("סטודיו נועה");
      expect((await post("noa.example")).status).toBe(200);
      expect((await post("noa.example")).status).toBe(200);
      expect((await post("noa.example")).status).toBe(429);
    } finally {
      server.close();
    }
  });
});
