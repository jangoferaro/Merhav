import crypto from "node:crypto";
import type { Request, Response } from "express";
import { db, now } from "../db";
import { rateLimit, sha256 } from "../auth";
import { linkBase, sendMail } from "../mailer";
import { brandFor } from "../../shared/brand";
import { translate } from "../../shared/i18n";
import { tr, workspaceLocale } from "../locale";
import { onEmailVerified } from "./trial";

/**
 * Proving the e-mail is yours. Signing up doesn't ask for it (nothing to slow the start), but what
 * could outlive the account's real owner arriving later does: inviting people and making API keys.
 * Someone who registered another person's address can't leave themselves a way back in.
 */
export const emailVerified = (userId: string) =>
  Boolean((db().prepare("SELECT email_verified FROM users WHERE id = ?").get(userId) as { email_verified: number } | undefined)?.email_verified);

/** Sends the link (a few an hour at most). */
export async function sendVerification(req: Request, userId: string, workspaceId: string) {
  if (!rateLimit(`verify-mail:${userId}`, 3, 3600e3)) return false;
  const u = db().prepare("SELECT email, name FROM users WHERE id = ?").get(userId) as { email: string; name: string } | undefined;
  if (!u) return false;
  const token = crypto.randomBytes(32).toString("base64url");
  db().prepare("INSERT INTO email_verify (token_hash, user_id, expires_at) VALUES (?,?,?)").run(sha256(token), userId, now() + 3 * 864e5);
  const loc = workspaceLocale(workspaceId);
  const link = `${linkBase(`${req.protocol}://${req.get("host")}`)}/api/auth/verify/${token}`;
  return sendMail({ to: u.email, subject: translate(loc, "mail.verifySubject", { brand: brandFor(loc).name }), text: translate(loc, "mail.verifyBody", { name: u.name, link }) });
}

/** For actions that need a proven e-mail: false (and the answer sent, with a fresh link mailed) when it isn't. */
export async function needVerified(req: Request, res: Response) {
  const user = req.auth?.user;
  if (!user) return true;
  if (emailVerified(user.id)) return true;
  await sendVerification(req, user.id, req.auth!.workspaceId).catch(() => false);
  res.status(403).json({ error: tr(req, "err.verifyEmailFirst", { email: user.email }) });
  return false;
}

/** The link from the mail: the address is theirs. */
export function useVerification(token: string) {
  const row = db().prepare("SELECT user_id, expires_at, used_at FROM email_verify WHERE token_hash = ?").get(sha256(token)) as
    | { user_id: string; expires_at: number; used_at: number | null }
    | undefined;
  if (!row || row.used_at || row.expires_at < now()) return false;
  db().prepare("UPDATE email_verify SET used_at = ? WHERE token_hash = ?").run(now(), sha256(token));
  db().prepare("UPDATE users SET email_verified = 1 WHERE id = ?").run(row.user_id);
  onEmailVerified(row.user_id);
  return true;
}
