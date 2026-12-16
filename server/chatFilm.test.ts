import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";

// The film is "rendered" into a placeholder file: the test checks the page, the timing and what is kept.
vi.mock("./modules/studio/render", () => ({
  renderPng: vi.fn(),
  renderAnimation: vi.fn(async (_html: string, _w: number, _h: number, _s: number, out: string) => fs.writeFileSync(out, "mp4")),
}));
vi.mock("./modules/studio/music", () => ({ trackFor: vi.fn(async () => null), addMusic: vi.fn() }));
vi.mock("./writing", () => ({
  writeContent: vi.fn(async () => ({
    time: "22:15",
    messages: [
      { from: "customer", text: "יש מחר מקום <לפן>?" },
      { from: "business", text: "בטח! מחר ב-10:00 או ב-12:30." },
      { from: "customer", text: "10:00 מושלם" },
      { from: "business", text: "קבעתי לך. תזכורת תגיע בבוקר." },
    ],
    close: { heavy: "הסטודיו סגור.", light: "התשובה לא." },
    caption: "עונים גם בלילה.\n#שיער",
    music: "light acoustic guitar",
  })),
}));

const review = vi.fn();
vi.mock("./llm", () => ({ generateStructured: (...a: unknown[]) => review(...a) }));

const { openDb, setDb, db } = await import("./db");
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו נועה','he','business',0)").run();
const { filmHtml, filmText, makeChatFilm } = await import("./modules/studio/chatFilm");

describe("Conversation film", () => {
  it("types before each answer, escapes the words, and lasts long enough to read", async () => {
    const f = await filmText("w", "תור לפן");
    const { html, seconds } = filmHtml("w", f);
    expect(html.match(/class="bub out typing/g)).toHaveLength(2);
    expect(html).toContain("&lt;לפן&gt;");
    expect(html).toContain("22:16"); // later replies a minute on
    expect(seconds).toBeGreaterThan(8);
    expect(seconds).toBeLessThan(20);
  });

  it("is kept in the content studio as a video with its caption", async () => {
    const r = await makeChatFilm("w", "תור לפן");
    const m = db().prepare("SELECT kind, mime, caption, meta FROM media WHERE id = ?").get(r.id) as { kind: string; mime: string; caption: string; meta: string };
    expect(m).toMatchObject({ kind: "video", mime: "video/mp4" });
    expect(m.caption).toContain("#שיער");
    expect(JSON.parse(m.meta).format).toBe("chat-film");
  });

  it("the director reads the script and sends it back with notes until it is good", async () => {
    const { writeContent } = await import("./writing");
    const calls = vi.mocked(writeContent).mock.calls.length;
    review.mockResolvedValueOnce({ score: 5, verdict: "flat", notes: "the customer sounds like a brochure" }).mockResolvedValueOnce({ score: 9, verdict: "good", notes: "" });
    const r = await makeChatFilm("w", "תור לפן");
    expect(vi.mocked(writeContent).mock.calls.length).toBe(calls + 2);
    expect(vi.mocked(writeContent).mock.calls.at(-1)![0].prompt).toContain("the customer sounds like a brochure");
    expect(r.score).toBe(9);
    const meta = JSON.parse((db().prepare("SELECT meta FROM media WHERE id = ?").get(r.id) as { meta: string }).meta);
    expect(meta.reviews.map((x: { score: number }) => x.score)).toEqual([5, 9]);
  });
});
