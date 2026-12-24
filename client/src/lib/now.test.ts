/**
 * The bar at the top of every page (components/NowBar.tsx) reads this board. The owner asked for it twice: whatever is
 * begun on a page goes on after the page is left, and whoever left is told how it ended.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The board is read as a page reads it, without drawing a page.
vi.mock("react", () => ({ useEffect: (f: () => void) => void f(), useRef: (v: unknown) => ({ current: v }), useSyncExternalStore: (watch: (f: () => void) => unknown, get: () => unknown) => (watch(() => {}), get()) }));

type Lib = typeof import("./now");
const T0 = Date.UTC(2026, 11, 24, 12), WRITE = "/api/blog/write", VIDEOS = "/api/studio/videos";
let lib: Lib, at: { pathname: string; search: string; hash: string }, kept: Record<string, string>, listens: string[], up: boolean;
/** What the server says is going on, and what it says is over. */
let server: { running: { path: string; since: number }[]; done: { id: string; path: string; at: number }[] };
const goTo = (pathname: string) => void (at = { pathname, search: "", hash: "" });
const later = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const board = () => lib.useNow();

beforeEach(async () => {
  vi.useFakeTimers({ now: T0 });
  vi.resetModules();
  (at = { pathname: "/blog", search: "", hash: "" }), (kept = {}), (listens = []), (up = true), (server = { running: [], done: [] });
  vi.stubGlobal("window", {
    get location() { return at; },
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: NodeJS.Timeout) => clearTimeout(t),
    addEventListener: (e: string) => void listens.push(e), removeEventListener: (e: string) => void (listens = listens.filter((x) => x !== e)),
  });
  vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => void (kept[k] = v) });
  vi.stubGlobal("fetch", vi.fn(async () => { if (!up) throw new TypeError("Failed to fetch"); return Response.json({ at: Date.now(), ...server }); }));
  lib = await import("./now");
  board();
  await later(10);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("what was asked for on a page", () => {
  it("shows after a moment, and goes on showing on every other page", async () => {
    lib.asked(WRITE);
    await later(500);
    expect(lib.inAir(board())).toEqual([]);
    await later(1000);
    expect(lib.inAir(board())).toMatchObject([{ path: WRITE, page: "/blog" }]);
    for (const page of ["/gallery", "/inbox", "/settings"]) {
      goTo(page);
      await later(5000);
      expect(lib.inAir(board())).toMatchObject([{ path: WRITE, page: "/blog" }]);
    }
  });
  it("is told once and not twice when the server's own board has it", async () => {
    lib.asked(WRITE);
    server.running = [{ path: WRITE, since: T0 }];
    await later(4000);
    expect(board().now?.running).toHaveLength(1);
    expect(lib.inAir(board())).toEqual([]);
  });
  it("is told when it is over and the person is elsewhere, with the way back to the very place", async () => {
    at = { pathname: "/social", search: "?day=3", hash: "#message" };
    const answer = lib.asked("/api/broadcast/copy");
    await later(3000);
    goTo("/inbox");
    answer({ ok: true });
    expect(board().asks).toMatchObject([{ ok: true, page: "/social", href: "/social?day=3#message", ended: expect.any(Number) }]);
    lib.drop(board().asks[0].id);
    expect(board().asks).toEqual([]);
  });
  it("is told also when it failed, and why", async () => {
    const answer = lib.asked(WRITE);
    await later(300);
    goTo("/inbox");
    answer({ ok: false, error: "אין מספיק מקום" });
    expect(board().asks).toMatchObject([{ ok: false, error: "אין מספיק מקום", page: "/blog" }]);
  });
  it("is left to the page itself while the person is still on it", async () => {
    const answer = lib.asked(WRITE);
    await later(3000);
    answer({ ok: true });
    expect(board().asks).toEqual([]);
  });
  it("is another visit of the page after leaving and coming back: told there too", async () => {
    const answer = lib.asked(WRITE);
    await later(3000);
    goTo("/inbox");
    lib.asked("/api/x")({ ok: true });
    goTo("/blog");
    answer({ ok: true });
    expect(board().asks).toMatchObject([{ ok: true, page: "/blog" }]);
  });
  it("only the connection broke, and the server still works on it: nothing is told as failed", async () => {
    const answer = lib.asked(WRITE);
    server.running = [{ path: WRITE, since: T0 }];
    await later(4000);
    goTo("/inbox");
    answer({ ok: false, error: "אין חיבור", broken: true });
    expect(board().asks).toEqual([]);
    expect(board().now?.running).toHaveLength(1);
  });
});

describe("a file on its way from this device", () => {
  it("goes on while the person walks through the pages, and the browser asks before the window is closed", async () => {
    goTo("/studio");
    const film = lib.sending("film.mp4", VIDEOS);
    expect(listens).toContain("beforeunload");
    film.at(0.42);
    goTo("/gallery");
    expect(lib.inAir(board())).toMatchObject([{ path: VIDEOS, page: "/studio", file: { name: "film.mp4", part: 0.42 } }]);
    film.end({ ok: true });
    expect(listens).not.toContain("beforeunload");
    const [there] = board().asks;
    expect(there).toMatchObject({ ok: true, ended: expect.any(Number) });
    // From here on the server says more than "it is up".
    expect(lib.goesOn(board(), there)).toBe(false);
    server.running = [{ path: VIDEOS, since: Date.now() }];
    await later(4000);
    expect(lib.goesOn(board(), there)).toBe(true);
  });
  it("a failed one is told on its own page too", () => {
    lib.sending("film.mp4", VIDEOS).end({ ok: false, error: "x" });
    expect(board().asks).toMatchObject([{ ok: false, error: "x" }]);
  });
});

describe("what is over", () => {
  it("stands at the top for three minutes from the moment it is first seen, also after the page is loaded anew", async () => {
    expect(lib.told.fresh("w1")).toBe(true);
    await later(2 * 60e3);
    vi.resetModules();
    lib = await import("./now");
    expect(lib.told.fresh("w1")).toBe(true);
    await later(lib.NEWS);
    expect(lib.told.fresh("w1")).toBe(false);
  });
  it("is off the bar once it was closed, or its page has it", () => {
    lib.told.fresh("w1"), lib.told.enough("w1");
    expect(lib.told.fresh("w1")).toBe(false);
    lib.told.take("w2");
    expect([lib.told.has("w2"), lib.told.has("w1")]).toEqual([true, false]);
  });
});

describe("the server does not answer", () => {
  it("is said after the second try, and taken back when it answers again; what was going on stays", async () => {
    server.running = [{ path: WRITE, since: T0 }];
    await lib.look();
    up = false;
    await lib.look();
    expect(board()).toMatchObject({ lost: false, now: { running: [{ path: WRITE }] } });
    await later(6500);
    expect(board()).toMatchObject({ lost: true, now: { running: [{ path: WRITE }] } });
    up = true;
    await later(6500);
    expect(board().lost).toBe(false);
  });
});
