import { actorFromRequest, withActor } from "./authority";
import type { CameFrom } from "../shared/cameFrom";
import { DEFAULT_LOCALE, type Locale } from "../shared/locale";
import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { db, newId, now, tx } from "./db";
import { ENV } from "./env";
import { afterSignup, signupTrialEnd } from "./modules/trial";
import { initCoreTexts } from "./upgrades/coreTexts";
import { tr } from "./locale";

const SESSION_DAYS = 30;
const COOKIE = "sid";

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [alg, saltHex, hashHex] = stored.split("$");
  // A hash that isn't a password (an account taken back) costs the same time as a wrong password.
  if (alg !== "scrypt" || !saltHex || !hashHex) {
    crypto.scryptSync(password, "0000000000000000", 64);
    return false;
  }
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

/** A new password. The one before it is kept for one thing only: whoever types it (a browser offers what it once saved) is told that it was changed, and when. */
export const setPassword = (userId: string, password: string) =>
  db().prepare("UPDATE users SET password_was = password_hash, password_at = ?, password_hash = ?, weak_password = 0 WHERE id = ?").run(now(), hashPassword(password), userId);

export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export type AuthedUser = { id: string; email: string; name: string; isAdmin: boolean; weakPassword?: boolean; emailVerified?: boolean };
export type AuthContext = { user: AuthedUser | null; workspaceId: string; via: "session" | "api_key"; session?: { token: string; expiresAt: number } };

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function createUserWithWorkspace(email: string, name: string, password: string, workspaceName: string, locale: Locale = DEFAULT_LOCALE, opts: { verified?: boolean; cameFrom?: CameFrom | null } = {}) {
  const d = db();
  const userId = newId();
  const wsId = newId();
  tx(d, () => {
    d.prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?)").run(
      userId,
      email.toLowerCase().trim(),
      name.trim(),
      hashPassword(password),
      now()
    );
    // A short trial until the e-mail is verified, then the full one (modules/trial.ts).
    d.prepare("INSERT INTO workspaces (id, name, locale, trial_ends_at, trial_full, created_at) VALUES (?,?,?,?,0,?)").run(
      wsId,
      workspaceName.trim(),
      locale,
      signupTrialEnd(email, Boolean(opts.verified)),
      now()
    );
    d.prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?, 'owner')").run(wsId, userId);
    d.prepare("UPDATE workspaces SET primary_owner = ? WHERE id = ?").run(userId, wsId);
    if (opts.verified) d.prepare("UPDATE users SET email_verified = 1 WHERE id = ?").run(userId);
    if (opts.cameFrom) d.prepare("UPDATE workspaces SET came_from = ? WHERE id = ?").run(JSON.stringify(opts.cameFrom), wsId);
    initCoreTexts(wsId, locale); // T12: a new business starts on the newest core texts of its market
    afterSignup(wsId, email, Boolean(opts.verified));
  });
  return { userId, workspaceId: wsId };
}

/** A business of their own for a user who has none left (see takeBack). */
export function giveOwnWorkspace(userId: string, locale: Locale) {
  const d = db();
  const u = d.prepare("SELECT email, name FROM users WHERE id = ?").get(userId) as { email: string; name: string } | undefined;
  if (!u) return null;
  const wsId = newId();
  tx(d, () => {
    d.prepare("INSERT INTO workspaces (id, name, locale, trial_ends_at, trial_full, created_at, primary_owner) VALUES (?,?,?,?,0,?,?)").run(wsId, u.name || u.email, locale, signupTrialEnd(u.email, false), now(), userId);
    d.prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?, 'owner')").run(wsId, userId);
    initCoreTexts(wsId, locale);
    afterSignup(wsId, u.email, false);
  });
  return wsId;
}

/** A new user who joins an existing workspace (through an invite). */
export function createUserWithMembership(email: string, name: string, password: string, workspaceId: string, role: string) {
  const d = db();
  const userId = newId();
  tx(d, () => {
    d.prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?)").run(
      userId,
      email.toLowerCase().trim(),
      name.trim(),
      hashPassword(password),
      now()
    );
    d.prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?,?)").run(workspaceId, userId, role);
  });
  return userId;
}

const MAX_SESSION_DAYS = 90;

export function startSession(res: Response, userId: string, workspaceId: string, req?: Request, keepAge = false) {
  // The session this browser had (another business, or before an invite) ends: one cookie, one session.
  const old = req && readCookie(req, COOKIE);
  // Moving to another business (or accepting an invite) in the same session keeps its age: the 90-day
  // limit can't be renewed by switching.
  const prev = old ? (db().prepare("SELECT user_id, created_at FROM sessions WHERE token_hash = ?").get(sha256(old)) as { user_id: string; created_at: number } | undefined) : undefined;
  const born = keepAge && prev && prev.user_id === userId && prev.created_at ? prev.created_at : now();
  if (old) db().prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(old));
  const token = crypto.randomBytes(32).toString("base64url");
  db()
    .prepare("INSERT INTO sessions (token_hash, user_id, workspace_id, expires_at, created_at) VALUES (?,?,?,?,?)")
    .run(sha256(token), userId, workspaceId, now() + SESSION_DAYS * 864e5, born);
  // Old, expired sessions of this user go while we are here.
  db().prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at < ?").run(userId, now());
  setSessionCookie(res, token);
}

const setSessionCookie = (res: Response, token: string) =>
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: ENV.isProd,
    maxAge: SESSION_DAYS * 864e5,
    path: "/",
  });

/**
 * Someone who uses the system stays signed in: each day they come back, the 30 days start again.
 * Thirty days without a visit, and the session ends.
 */
export function touchSession(res: Response, auth: AuthContext | null) {
  if (!auth?.session || auth.session.expiresAt - now() > (SESSION_DAYS - 1) * 864e5) return;
  db().prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").run(now() + SESSION_DAYS * 864e5, sha256(auth.session.token));
  setSessionCookie(res, auth.session.token);
}

/** Signs the user out everywhere: every browser and phone, this one included. */
export function endAllSessions(req: Request, res: Response, userId: string) {
  db().prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  res.clearCookie(COOKIE, { path: "/" });
}

export function endSession(req: Request, res: Response) {
  const token = readCookie(req, COOKIE);
  if (token) db().prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
  res.clearCookie(COOKIE, { path: "/" });
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

/** Resolves the caller from the session cookie or an `Authorization: Bearer <api key>` header. */
export function resolveAuth(req: Request): AuthContext | null {
  const bearer = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (bearer) {
    const row = db().prepare("SELECT workspace_id FROM api_keys WHERE key_hash = ? AND scope = ''").get(sha256(bearer)) as
      | { workspace_id: string }
      | undefined;
    return row ? { user: null, workspaceId: row.workspace_id, via: "api_key" } : null;
  }
  // On a business's own domain nobody is signed in: the app and its sessions live on the platform's
  // address only (a domain's owner could point it elsewhere and collect the cookie).
  if ((req as Request & { businessDomain?: boolean }).businessDomain) return null;
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const row = db()
    .prepare(
      `SELECT u.id, u.email, u.name, u.email_verified, u.weak_password, s.workspace_id, s.expires_at, s.created_at FROM sessions s
       JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
    )
    .get(sha256(token)) as
    | { id: string; email: string; name: string; email_verified: number; weak_password: number; workspace_id: string; expires_at: number; created_at: number }
    | undefined;
  // Kept alive by use, but never past 90 days from sign-in: then the password (or Google) again.
  if (!row || row.expires_at < now() || (row.created_at && now() - row.created_at > MAX_SESSION_DAYS * 864e5)) return null;
  return {
    user: { id: row.id, email: row.email, name: row.name, isAdmin: Boolean(row.email_verified) && ENV.adminEmails.includes(row.email), weakPassword: Boolean(row.weak_password), emailVerified: Boolean(row.email_verified) },
    workspaceId: row.workspace_id,
    via: "session",
    session: { token, expiresAt: row.expires_at },
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const auth = resolveAuth(req);
  if (!auth) return res.status(401).json({ error: tr(req, "err.loginRequired") });
  req.auth = auth;
  touchSession(res, auth);
  // 7D.13-S: everything the request does runs as its caller (authority.ts): an API key's REST call only
  // prepares, like its MCP calls (a message it causes waits for the owner, whatever the rule says).
  withActor(actorFromRequest(req), next);
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const auth = resolveAuth(req);
  if (!auth?.user?.isAdmin) return res.status(403).json({ error: tr(req, "err.forbidden") });
  req.auth = auth;
  next();
}

/** A key that opens one thing only. `resolveAuth` does not know it, so it opens nothing else anywhere. */
export function limitedKey(req: Request, scope: string) {
  const bearer = req.headers.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const row = bearer && scope ? (db().prepare("SELECT id, workspace_id FROM api_keys WHERE key_hash = ? AND scope = ?").get(sha256(bearer), scope) as { id: string; workspace_id: string } | undefined) : undefined;
  return row ? { id: row.id, workspaceId: row.workspace_id } : null;
}

export function createApiKey(workspaceId: string, name: string, createdBy = "", scope = "") {
  const raw = `mv_${crypto.randomBytes(24).toString("base64url")}`;
  const id = newId();
  db()
    .prepare("INSERT INTO api_keys (id, workspace_id, name, key_hash, prefix, created_at, created_by, scope) VALUES (?,?,?,?,?,?,?,?)")
    .run(id, workspaceId, name, sha256(raw), raw.slice(0, 7), now(), createdBy, scope);
  return { id, key: raw };
}

/**
 * The address a limit counts by: IPv4 as is, IPv6 by its /64 (one home or server gets a whole /64,
 * so counting single addresses would let it rotate past any limit).
 */
export function ipBucket(ip: string | undefined) {
  const a = (ip ?? "").replace(/^::ffff:/, "");
  if (!a.includes(":")) return a;
  // Expanded in full first, so every way of writing the same address lands in the same /64.
  const [head, tail = ""] = a.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const groups = a.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return `${groups.slice(0, 4).map((g) => (g || "0").toLowerCase().replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/** Very small in-memory rate limiter keyed by an arbitrary string. */
const buckets = new Map<string, { count: number; reset: number }>();
let calls = 0;
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const t = now();
  // Every so often, drop the windows that are over, so the map does not grow for ever.
  if (++calls % 1000 === 0) for (const [k, v] of buckets) if (v.reset < t) buckets.delete(k);
  const b = buckets.get(key);
  if (!b || b.reset < t) {
    buckets.set(key, { count: 1, reset: t + windowMs });
    return true;
  }
  b.count += 1;
  return b.count <= limit;
}

/** What the person and the business are called, so a password cannot be built from them. */
export function passwordContext(userId: string, workspaceId?: string) {
  const u = db().prepare("SELECT email, name FROM users WHERE id = ?").get(userId) as { email: string; name: string } | undefined;
  const w = workspaceId ? (db().prepare("SELECT name FROM workspaces WHERE id = ?").get(workspaceId) as { name: string } | undefined) : undefined;
  return { email: u?.email, name: u?.name, business: w?.name };
}
