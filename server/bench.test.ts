import { afterEach, describe, expect, it, vi } from "vitest";

const ad = vi.fn();
vi.mock("./modules/studio/ad", () => ({ makeVideoAd: (...a: unknown[]) => ad(...a) }));

const { openDb, setDb, db } = await import("./db");
setDb(openDb(":memory:"));
const { dueBench, runBench, benchRunsToday, BENCH } = await import("./modules/studio/bench");

const film = (ws: string) => {
  db().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, meta, created_at) VALUES ('m1', ?, 'video', 'f', 'video/mp4', 1, ?, 0)")
    .run(ws, JSON.stringify({ brief: { truth: "t", promise: "p", why: "" }, reviews: [{ score: 6, verdict: "flat" }, { score: 8, verdict: "good" }] }));
  return { id: "m1", caption: "", title: "word one", idea: "the idea", format: "words" };
};

afterEach(() => { delete process.env.CREATIVE_BENCH; ad.mockReset(); });

describe("Creative bench", () => {
  it("does nothing (spends nothing) unless it is switched on", async () => {
    await dueBench();
    expect(ad).not.toHaveBeenCalled();
  });

  it("runs once a day for a hidden business with its own brand, and logs idea and scores", async () => {
    process.env.CREATIVE_BENCH = "on";
    ad.mockImplementation(async (ws: string) => film(ws));
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    await dueBench();
    expect(ad).toHaveBeenCalledTimes(1);
    const ws = ad.mock.calls[0][0] as string;
    const row = db().prepare("SELECT kind, brand_kit FROM workspaces WHERE id = ?").get(ws) as { kind: string; brand_kit: string };
    expect(row.kind).toBe("bench");
    expect(JSON.parse(row.brand_kit).palette.primary).toMatch(/^#/);
    expect(log.mock.calls[0][0]).toMatch(/idea: the idea[\s\S]*scores: 6 -> 8[\s\S]*review 2: good/);
    await dueBench();
    expect(ad).toHaveBeenCalledTimes(1);
    expect(benchRunsToday()).toBe(1);
  });

  it("a failed run still counts, so it is not retried every minute", async () => {
    process.env.CREATIVE_BENCH = "on";
    process.env.CREATIVE_BENCH_PER_DAY = "2";
    ad.mockRejectedValue(new Error("down"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await dueBench();
    await dueBench();
    expect(ad).toHaveBeenCalledTimes(1);
    delete process.env.CREATIVE_BENCH_PER_DAY;
    await expect(runBench(BENCH[0].key)).rejects.toThrow("down");
  });
});
