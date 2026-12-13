import { describe, expect, it, vi } from "vitest";

vi.mock("./modules/studio/render", () => ({ renderPng: vi.fn(async () => Buffer.from("89504E470D0A1A0A0000000D4948445200000001000000010806000000", "hex")) }));
vi.mock("./writing", () => ({
  writeContent: vi.fn(async () => ({
    cover: { title: "3 טיפים לשיער בריא", sub: "בלי מוצרים יקרים" },
    points: [
      { title: "מים פושרים", text: "מים חמים מדי מייבשים." },
      { title: "מגבת רכה", text: "לוחצים, לא משפשפים." },
      { title: "תספורת קבועה", text: "כל 8 שבועות." },
    ],
    end: { title: "רוצים עוד?", text: "שמרו את הפוסט." },
    caption: "שיער בריא מתחיל בהרגלים קטנים.\n#שיער",
  })),
}));

const { openDb, setDb, db } = await import("./db");
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו דנה','he','business',0)").run();
const { slideHtml, makeCarousel } = await import("./modules/carousel");

describe("Instagram carousel", () => {
  it("is made in the brand: a cover, a slide per point and an ending, numbered, with the caption kept", async () => {
    const c = await makeCarousel("w", { title: "שיער", body: "מאמר על שיער" });
    expect(c.slides).toHaveLength(5);
    const first = db().prepare("SELECT caption, meta FROM media WHERE id = ?").get(c.slides[0].id) as { caption: string; meta: string };
    expect(first.caption).toContain("#שיער");
    expect(JSON.parse(first.meta)).toMatchObject({ index: 0, of: 5 });
  });

  it("escapes the words and numbers each slide", async () => {
    const t = { cover: { title: "<b>x</b>", sub: "" }, points: [{ title: "a", text: "b" }, { title: "c", text: "d" }, { title: "e", text: "f" }], end: { title: "g", text: "h" }, caption: "", coverImage: "" };
    const html = slideHtml("w", t, 0);
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).toContain("1/5");
    expect(slideHtml("w", t, 2)).toContain("02");
    // Key words in the running text are set heavier; the stars never show, and headlines carry no coloured word.
    const em = slideHtml("w", { ...t, cover: { title: "a *key* b", sub: "x *y* z" } }, 0);
    expect(em).toContain('<span style="font-weight:600">y</span>');
    expect(em).toContain("a key b");
    expect(em).not.toMatch(/\*(key|y)\*/);
    // With a drawn photo, the cover carries it above the hook.
    expect(slideHtml("w", t, 0, "data:image/png;base64,AA")).toContain("data:image/png;base64,AA");
  });
});
