/**
 * The device was signed out while its owner was working on it (a new password chosen on the phone): every answer of the
 * server was "sign in first", and the screen kept asking it for minutes behind a turning circle. Now the app is told once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, stream, whenSignedOut } from "./api";

const answers = (status: number) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "x" }), { status, headers: { "content-type": "application/json" } })));
const told = () => {
  const f = vi.fn();
  whenSignedOut(f);
  return f;
};
// What is asked for also shows in the bar at the top of the page (now.ts): it stands on a page.
beforeEach(() => void vi.stubGlobal("window", { location: { pathname: "/dashboard", search: "", hash: "" }, setTimeout, clearTimeout }));
afterEach(() => {
  vi.unstubAllGlobals();
  whenSignedOut(() => {});
});

describe("signed out on this device", () => {
  it("is noticed from any request, a plain one or a conversation", async () => {
    answers(401);
    const f = told();
    await expect(api("/api/onboarding/finish")).rejects.toMatchObject({ status: 401 });
    await expect(stream("/api/chat", {}, () => {})).rejects.toMatchObject({ status: 401 });
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("isn't concluded from a wrong password at the door, or from any other refusal", async () => {
    const f = told();
    answers(401);
    await expect(api("/api/auth/login", { body: {} })).rejects.toMatchObject({ status: 401 });
    answers(403);
    await expect(api("/api/site")).rejects.toMatchObject({ status: 403 });
    answers(502);
    await expect(api("/api/site")).rejects.toMatchObject({ status: 502 });
    expect(f).not.toHaveBeenCalled();
  });
});
