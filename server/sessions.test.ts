import { describe, expect, it } from "vitest";
import type { Request, Response } from "express";
import { openDb, setDb, db, now } from "./db";
import { createUserWithWorkspace, endAllSessions, resolveAuth, sha256, startSession, touchSession } from "./auth";

setDb(openDb(":memory:"));

/** A response that only records the cookie it was given. */
const fakeRes = () => {
  const r = { token: "", cleared: false } as { token: string; cleared: boolean };
  const res = {
    cookie: (_n: string, v: string) => ((r.token = v), res),
    clearCookie: () => ((r.cleared = true), res),
  } as unknown as Response;
  return { res, r };
};

describe("sessions", () => {
  const { userId, workspaceId } = createUserWithWorkspace("s@example.com", "טל", "secret-pass-123", "העסק של טל");
  const cookieName = () => {
    const { res, r } = fakeRes();
    let name = "";
    (res as unknown as { cookie: (n: string, v: string) => unknown }).cookie = (n: string, v: string) => ((name = n), (r.token = v), res);
    startSession(res, userId, workspaceId);
    return { name, token: r.token };
  };

  it("stays signed in while used, and ends after 30 quiet days", () => {
    const { name, token } = cookieName();
    const req = { headers: { cookie: `${name}=${token}` } } as unknown as Request;
    // Ten days later the session is renewed for another 30.
    db().prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").run(now() + 20 * 864e5, sha256(token));
    const { res, r } = fakeRes();
    touchSession(res, resolveAuth(req));
    expect(r.token).toBe(token);
    const exp = (db().prepare("SELECT expires_at FROM sessions WHERE token_hash = ?").get(sha256(token)) as { expires_at: number }).expires_at;
    expect(exp).toBeGreaterThan(now() + 29.9 * 864e5);
    // A second visit the same day changes nothing.
    const again = fakeRes();
    touchSession(again.res, resolveAuth(req));
    expect(again.r.token).toBe("");
    // Thirty days with no visit: signed out.
    db().prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").run(now() - 1, sha256(token));
    expect(resolveAuth(req)).toBeNull();
  });

  it("signs out every device at once", () => {
    const a = cookieName();
    const b = cookieName();
    const ra = { headers: { cookie: `${a.name}=${a.token}` } } as unknown as Request;
    const rb = { headers: { cookie: `${b.name}=${b.token}` } } as unknown as Request;
    expect(resolveAuth(ra)).not.toBeNull();
    const { res, r } = fakeRes();
    endAllSessions(ra, res, userId);
    expect(r.cleared).toBe(true);
    expect(resolveAuth(ra)).toBeNull();
    expect(resolveAuth(rb)).toBeNull();
  });
});
