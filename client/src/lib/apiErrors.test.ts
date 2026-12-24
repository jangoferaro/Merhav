/** 7D.14-T5: a failed request reads as a sentence in the owner's language, never "Failed to fetch" or a proxy page. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, failureText } from "./api";
import { he } from "../../../shared/i18n/he";

// What is asked for also shows in the bar at the top of the page (now.ts): it stands on a page.
beforeEach(() => void vi.stubGlobal("window", { location: { pathname: "/payments", search: "", hash: "" }, setTimeout, clearTimeout }));
afterEach(() => vi.unstubAllGlobals());

describe("api() failures", () => {
  it("no connection: the offline sentence (the browser's TypeError is not shown)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(api("/api/payments", { body: {} })).rejects.toMatchObject({ message: he["common.offline"], status: 0 });
  });
  it("a proxy's 502 page (server down): 'the server is not answering', not 'error 502'", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>Bad Gateway</html>", { status: 502, headers: { "content-type": "text/html" } })));
    await expect(api("/api/payments", { body: {} })).rejects.toMatchObject({ message: he["common.unavailable"], status: 502 });
  });
  it("the server's own refusal is kept as written", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "אין הרשאה" }), { status: 403 })));
    await expect(api("/api/x")).rejects.toMatchObject({ message: "אין הרשאה", status: 403 });
  });
  it("other statuses keep the numbered message", () => {
    expect(failureText(418)).toContain("418");
  });
});
