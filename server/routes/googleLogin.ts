import { noteSignupNetwork, shortenIfCrowded } from "../modules/trial";
import crypto from "node:crypto";
import { Router, type Request } from "express";
import { db } from "../db";
import { ENV } from "../env";
import { createUserWithWorkspace, ipBucket, rateLimit, readCookie, startSession } from "../auth";
import { readCameFrom, type CameFrom } from "../../shared/cameFrom";
import { DEFAULT_LOCALE } from "../../shared/locale";
import { tr } from "../locale";
import { h } from "./util";

/**
 * Sign in / sign up with Google (OpenID Connect): the same GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET as the
 * Calendar connector, with only the "openid email profile" scopes. An existing account with the same
 * (Google-verified) e-mail signs in; a new one gets a business with a trial, named after the person.
 * Authorised redirect URI in Google Cloud: {PUBLIC_URL}/api/auth/google/callback
 */
export const googleLogin = Router();
const STATE_COOKIE = "g_login";
/** Google has just proved, in this browser, whose address it is: the link's token this browser may answer and be let in. */
export const GOOGLE_PROOF = "g_proof";
const ready = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const callbackUrl = (req: Request) => `${ENV.publicUrl || `${(req.get("x-forwarded-proto") ?? req.protocol).split(",")[0]}://${req.get("host")}`}/api/auth/google/callback`;

/** What led them here waits for the way back from Google with us, not in their browser: ten minutes, and only for a new account. */
const LED = new Map<string, { from: CameFrom; until: number }>();
function remember(state: string, from: CameFrom | null) {
  const t = Date.now();
  for (const [k, x] of LED) if (x.until < t || LED.size > 500) LED.delete(k);
  if (from) LED.set(state, { from, until: t + 10 * 60e3 });
}

googleLogin.get("/auth/google/available", (_req, res) => res.json({ available: ready() }));

googleLogin.get(
  "/auth/google",
  h((req, res) => {
    if (!ready()) return res.redirect("/login?google=unavailable");
    const state = crypto.randomBytes(18).toString("base64url");
    res.cookie(STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: ENV.isProd, maxAge: 10 * 60e3, path: "/api/auth/google" });
    remember(state, readCameFrom(req.query.from));
    const q = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      redirect_uri: callbackUrl(req),
      response_type: "code",
      scope: "openid email profile",
      state,
      prompt: "select_account",
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
  })
);

googleLogin.get(
  "/auth/google/callback",
  h(async (req, res) => {
    const { code, state, error } = req.query as Record<string, string>;
    const expected = readCookie(req, STATE_COOKIE);
    res.clearCookie(STATE_COOKIE, { path: "/api/auth/google" });
    if (error || !code || !state || !expected || state !== expected) return res.redirect("/login?google=cancelled");
    const led = LED.get(state);
    LED.delete(state);
    if (!rateLimit(`glogin:${ipBucket(req.ip)}`, 20, 900e3)) return res.status(429).send(tr(req, "err.tooManyAttempts"));
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, redirect_uri: callbackUrl(req), grant_type: "authorization_code" }),
    });
    const t = (await r.json().catch(() => ({}))) as { id_token?: string };
    if (!r.ok || !t.id_token) return res.redirect("/login?google=failed");
    // The token comes straight from Google over TLS; still check it is for us and the e-mail is verified.
    const claims = JSON.parse(Buffer.from(t.id_token.split(".")[1], "base64url").toString()) as { aud?: string; email?: string; email_verified?: boolean; name?: string; given_name?: string; exp?: number };
    if (claims.aud !== process.env.GOOGLE_CLIENT_ID || !claims.email || !claims.email_verified || (claims.exp ?? 0) * 1000 < Date.now()) return res.redirect("/login?google=failed");
    const email = claims.email.toLowerCase();
    const user = db().prepare("SELECT id, email_verified FROM users WHERE email = ?").get(email) as { id: string; email_verified: number } | undefined;
    if (user) {
      // Registered with a password, and the address was never confirmed. Google has just proved whose address it is; whose
      // registration, only they can say: asked on the page of the mail's link, before any password or connection is cancelled.
      if (!user.email_verified) {
        const token = (await import("../modules/emailVerify")).verificationToken(user.id, 3600e3);
        res.cookie(GOOGLE_PROOF, token, { httpOnly: true, sameSite: "lax", secure: ENV.isProd, maxAge: 3600e3, path: "/api/auth/verify" });
        return res.redirect(`/api/auth/verify/${token}`);
      }
      const m = db().prepare("SELECT workspace_id FROM members WHERE user_id = ? LIMIT 1").get(user.id) as { workspace_id: string } | undefined;
      if (!m) return res.redirect("/login?google=failed");
      db().prepare("DELETE FROM password_resets WHERE user_id = ?").run(user.id);
      startSession(res, user.id, m.workspace_id, req);
      return res.redirect("/dashboard");
    }
    if (!ENV.allowSignup) return res.redirect("/login?google=closed");
    const name = claims.name || claims.given_name || email.split("@")[0];
    const locale = ENV.market ?? DEFAULT_LOCALE;
    const business = locale === "it" ? `L'attività di ${claims.given_name || name}` : `העסק של ${claims.given_name || name}`;
    // A random password: they sign in with Google, and can set one later with "forgot password".
    const { userId, workspaceId } = createUserWithWorkspace(email, name, crypto.randomBytes(24).toString("base64url"), business, locale, { verified: true, cameFrom: led && led.until > Date.now() ? led.from : null });
    noteSignupNetwork(workspaceId, ipBucket(req.ip));
    shortenIfCrowded(workspaceId);
    startSession(res, userId, workspaceId, req);
    res.redirect("/welcome");
  })
);
