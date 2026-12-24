import { describe, expect, it, vi } from "vitest";

const brief = (format: "chat" | "words") => ({
  customer: "c", moment: "m", tension: "t", truth: "tr", promise: "p",
  concepts: [{ idea: "first", how: "", onlyUs: "" }, { idea: "the chosen idea", how: "", onlyUs: "" }, { idea: "third", how: "", onlyUs: "" }],
  chosen: 1, format, why: "", avoid: [],
});
const crack = vi.fn();
vi.mock("./modules/studio/brief", () => ({ crackBrief: (...a: unknown[]) => crack(...a) }));
const chat = vi.fn(async () => ({ id: "c1", caption: "", title: "chat" }));
const words = vi.fn(async () => ({ id: "w1", caption: "", title: "words", idea: "own idea" }));
vi.mock("./modules/studio/chatFilm", () => ({ makeChatFilm: chat }));
vi.mock("./modules/studio/wordFilm", () => ({ makeWordFilm: words }));

const { openDb, setDb, db } = await import("./db");
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','x','he','business',0)").run();
const { makeVideoAd } = await import("./modules/studio/ad");

describe("Video ad: the idea picks the format", () => {
  it("a conversation idea becomes a chat film, with the brief handed on", async () => {
    crack.mockResolvedValueOnce(brief("chat"));
    const r = await makeVideoAd("w", "x");
    expect(r).toMatchObject({ format: "chat", idea: "the chosen idea" });
    expect(chat).toHaveBeenCalledWith("w", "x", expect.objectContaining({ format: "chat" }));
  });

  it("a rhythm idea becomes a word film; without a brief, words carry their own idea", async () => {
    crack.mockResolvedValueOnce(brief("words"));
    expect(await makeVideoAd("w", "x")).toMatchObject({ format: "words", idea: "the chosen idea" });
    crack.mockRejectedValueOnce(new Error("down"));
    expect(await makeVideoAd("w", "x")).toMatchObject({ format: "words", idea: "own idea" });
  });
});
