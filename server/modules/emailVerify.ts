import crypto from "node:crypto";
import type { Request, Response } from "express";
import { db, now } from "../db";
import { giveOwnWorkspace, rateLimit, sha256 } from "../auth";
import { ENV } from "../env";
import { DEFAULT_LOCALE, type Locale } from "../../shared/locale";
import { linkBase, sendMail } from "../mailer";
import { brandFor } from "../../shared/brand";
import { translate } from "../../shared/i18n";
import { tr, workspaceLocale } from "../locale";
import { onEmailVerified } from "./trial";
import { noLinks } from "../../shared/noLinks";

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
  return sendMail({ to: u.email, subject: translate(loc, "mail.verifySubject", { brand: brandFor(loc).name }), text: translate(loc, "mail.verifyBody", { name: noLinks(u.name, 60), link }) });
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

type LinkRow = { user_id: string; expires_at: number; used_at: number | null };
const linkRow = (token: string) => db().prepare("SELECT user_id, expires_at, used_at FROM email_verify WHERE token_hash = ?").get(sha256(token)) as LinkRow | undefined;
/** A password nobody knows any more: only a reset link opens the account. */
const LOCKED = "!taken:";
const lockPassword = (userId: string) => db().prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(`${LOCKED}${crypto.randomBytes(16).toString("hex")}`, userId);

/**
 * Where a link from the mail stands, so its page can say it in plain words: "open" can still be pressed, "done" the
 * address is proven, "disowned" its owner said it wasn't them, "old" three days have passed, "bad" no such link.
 */
export function verificationState(token: string) {
  const row = linkRow(token);
  if (!row) return { state: "bad" as const };
  const u = db()
    .prepare(
      `SELECT u.email, u.name, u.email_verified AS proven, u.password_hash LIKE '${LOCKED}%' AS locked,
         (SELECT w.name FROM members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = u.id AND w.kind <> 'personal' ORDER BY w.primary_owner = u.id DESC LIMIT 1) AS business
       FROM users u WHERE u.id = ?`
    )
    .get(row.user_id) as { email: string; name: string; proven: number; locked: number; business: string | null };
  const state = u.proven ? ("done" as const) : row.used_at && u.locked ? ("disowned" as const) : row.used_at || row.expires_at < now() ? ("old" as const) : ("open" as const);
  return { state, userId: row.user_id, email: u.email, name: noLinks(u.name, 60), business: noLinks(u.business ?? "", 80) };
}

/**
 * "It wasn't me": whoever registered this address loses every way in and nothing they set up acts any more (takeBack).
 * The address stays unproven, and the person who pressed is asked for nothing: they never wanted an account here
 * (should they want this one after all, "forgot password" gives it to them).
 */
export function disown(token: string) {
  const row = linkRow(token);
  if (!row || row.used_at || row.expires_at < now() || emailVerified(row.user_id)) return false;
  db().prepare("UPDATE email_verify SET used_at = ? WHERE token_hash = ?").run(now(), sha256(token));
  takeBack(row.user_id);
  lockPassword(row.user_id);
  return true;
}

/**
 * The link from the mail: the address is theirs. Pressed in the account's own session, or by someone who read whose
 * registration it is and said it is theirs (`sameUser`; the usual case: registered on the computer, the mail opened on
 * the phone), that's all. Pressed anywhere else without a word, whoever holds the mailbox may not be whoever chose the
 * password (someone can register another person's address), so the mailbox wins: everyone else is signed out, what they
 * set up stops (takeBack), and the person who pressed chooses a new password. Returns where to send them.
 */
export function useVerification(token: string, sameUser = false): false | { userId: string; resetToken?: string } {
  const row = linkRow(token);
  if (!row || row.used_at || row.expires_at < now()) return false;
  db().prepare("UPDATE email_verify SET used_at = ? WHERE token_hash = ?").run(now(), sha256(token));
  const was = (db().prepare("SELECT email_verified FROM users WHERE id = ?").get(row.user_id) as { email_verified: number } | undefined)?.email_verified;
  db().prepare("UPDATE users SET email_verified = 1 WHERE id = ?").run(row.user_id);
  onEmailVerified(row.user_id);
  if (sameUser || was) return { userId: row.user_id };
  takeBack(row.user_id);
  // The old password is someone else's guess at best: it stops working; a reset link picks a new one.
  lockPassword(row.user_id);
  const resetToken = crypto.randomBytes(32).toString("base64url");
  db().prepare("INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?,?,?)").run(sha256(resetToken), row.user_id, now() + 3600e3);
  return { userId: row.user_id, resetToken };
}

/**
 * The real owner of an e-mail takes the account back (the verify button pressed outside the account's
 * own session, Google sign-in or a reset link, while it was unverified). Whoever registered the address
 * before them loses every way in, and nothing they set up acts for the business any more: sessions,
 * keys, invites, the owner WhatsApp line, connected Google / Facebook / invoicing accounts, calls and
 * messages waiting to go out. What the business made is kept: routines are paused (not deleted) and
 * preferences stay, both on view in the app for the owner to keep or delete.
 */
export function takeBack(userId: string, keepSession?: string) {
  const d = db();
  const owned = (d.prepare("SELECT workspace_id FROM members WHERE user_id = ? AND role = 'owner'").all(userId) as { workspace_id: string }[]).map((r) => r.workspace_id);
  const run = (sql: string, ...args: (string | number)[]) => {
    try {
      d.prepare(sql).run(...args);
    } catch (e) {
      // A table this deployment doesn't have yet must not stop the rest.
      if (!/no such table/.test(String(e))) throw e;
    }
  };
  // 7D.14-T1A: approval grants of members who leave here are revoked (kept as history, with an audit line).
  const revokeGrants = (where: string, ...args: string[]) => {
    const at = Date.now();
    run(
      `INSERT INTO approval_audit (workspace_id, actor, action, kind, detail, by_user, created_at) SELECT workspace_id, 'staff:' || user_id, 'revoke', kind, 'account take-back', '', ? FROM approval_grants WHERE revoked_at IS NULL AND ${where}`,
      at,
      ...args
    );
    run(`UPDATE approval_grants SET revoked_at = ?, revoked_by = 'account-take-back' WHERE revoked_at IS NULL AND ${where}`, at, ...args);
  };
  for (const ws of owned) {
    // A business with another owner isn't this account's alone: its other owner set it up, and nothing
    // there is undone (the user's own sessions still end, below).
    if ((d.prepare("SELECT count(*) AS n FROM members WHERE workspace_id = ? AND role = 'owner'").get(ws) as { n: number }).n > 1) continue;
    run("DELETE FROM owner_phone_verified WHERE workspace_id = ?", ws);
    run("DELETE FROM owner_line_codes WHERE workspace_id = ?", ws);
    run("UPDATE workspaces SET owner_whatsapp = '' WHERE id = ?", ws);
    run("DELETE FROM api_keys WHERE workspace_id = ?", ws);
    run("DELETE FROM invites WHERE workspace_id = ? AND accepted_at IS NULL", ws);
    // Anyone the earlier registrant let in goes too (the real owner can invite them again), and with them any
    // approval right the earlier registrant gave them (7D.14-T1A): invited again, they start with none.
    revokeGrants("workspace_id = ? AND user_id <> ?", ws, userId);
    run("DELETE FROM members WHERE workspace_id = ? AND user_id <> ?", ws, userId);
    run("DELETE FROM google_accounts WHERE workspace_id = ?", ws);
    run("DELETE FROM meta_accounts WHERE workspace_id = ?", ws);
    run("DELETE FROM invoice_accounts WHERE workspace_id = ?", ws);
    run("DELETE FROM owner_profiles WHERE workspace_id = ?", ws);
    run("UPDATE errands SET status = 'off' WHERE workspace_id = ? AND status = 'queued'", ws);
    run("UPDATE broadcasts SET status = 'cancelled' WHERE workspace_id = ? AND status = 'pending'", ws);
    run("UPDATE outbox SET status = 'discarded' WHERE workspace_id = ? AND status = 'pending'", ws);
    run("UPDATE routines SET enabled = 0 WHERE workspace_id = ?", ws);
    run("DELETE FROM sessions WHERE workspace_id = ?", ws);
  }
  // Businesses someone else let this account into before the address was proven: whoever invited it
  // couldn't know who reads that mailbox (an invite link can be accepted under any address). The real
  // owner of the address leaves them; the business can invite them again. Left with none, they get their own.
  const locale = (d.prepare("SELECT w.locale FROM members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = ? LIMIT 1").get(userId) as { locale: Locale } | undefined)?.locale;
  revokeGrants("user_id = ? AND workspace_id IN (SELECT id FROM workspaces WHERE primary_owner <> ?)", userId, userId);
  run("DELETE FROM members WHERE user_id = ? AND workspace_id IN (SELECT id FROM workspaces WHERE primary_owner <> ?)", userId, userId);
  if (!d.prepare("SELECT 1 FROM members WHERE user_id = ?").get(userId)) giveOwnWorkspace(userId, ENV.market ?? locale ?? DEFAULT_LOCALE);
  // Every session of this user, anywhere, except the one the real owner is in now.
  run("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", userId, keepSession ?? "");
}
