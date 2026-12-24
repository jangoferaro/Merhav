import { backupHealth } from "../modules/backup";
import { Router, type Request } from "express";
import { noLinks as stripLinks } from "../../shared/noLinks";
import crypto from "node:crypto";
import { z } from "zod";
import { actorFromRequest, APPROVAL_KINDS, canApprove, grantApproval, listGrants, revokeApproval } from "../authority";
import { db, now } from "../db";
import { ENV } from "../env";
import { createUserWithMembership, passwordContext, ipBucket, rateLimit, readCookie, requireAdmin, requireAuth, resolveAuth, setPassword, sha256, startSession } from "../auth";
import { linkBase, mailConfigured, sendMail } from "../mailer";
import { brandFor } from "../../shared/brand";
import { translate } from "../../shared/i18n";
import {reqLocale, tr, workspaceLocale } from "../locale";
import { h, ws } from "./util";
import { passwordProblem } from "../../shared/password";
import { disown, needVerified, proveEmail, registration, takeOver, useVerification, verificationState } from "../modules/emailVerify";
import { GOOGLE_PROOF } from "./googleLogin";

export const team = Router();

const origin = (req: Request) => linkBase(`${req.protocol}://${req.get("host")}`);
const newToken = () => crypto.randomBytes(32).toString("base64url");
// Names typed by a user go into mail we send: as names, never as links someone could be sent to.
const noLinks = (s: string) => stripLinks(s, 80) || "—";

function createResetLink(req: Request, userId: string) {
  const token = newToken();
  db().prepare("INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?,?,?)").run(sha256(token), userId, now() + 3600e3);
  return `${origin(req)}/reset/${token}`;
}

// ---- E-mail verification (modules/emailVerify.ts) -------------------------
// Opening the link shows a page; only a press on it does anything. Mail scanners that open every link (Safe
// Links and the like) don't press buttons, so they can't verify an address for someone else.
const LOOK = {
  he: { logo: "/brand/beesness/logo-horizontal.svg", paper: "#f7f4ee", ink: "#0f261f", main: "#193d33" },
  it: { logo: "/brand/aiuto/aigenti/AIGENTI-logo-dark.svg", paper: "#fefaf3", ink: "#213e32", main: "#c93f12" },
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** A small page in the brand's look for someone who comes from their mail, perhaps on another device than the one they work on. */
const mailPage = (loc: "he" | "it", title: string, text: string, actions: string) => {
  const l = LOOK[loc];
  return (
    `<!doctype html><html lang="${loc}" dir="${loc === "he" ? "rtl" : "ltr"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="referrer" content="same-origin"><title>${title}</title>` +
    `<style>body{margin:0;background:${l.paper};color:${l.ink};font:1.06rem/1.55 system-ui,sans-serif}main{max-width:26rem;margin:0 auto;padding:clamp(2.5rem,12vh,7rem) 1.4rem 3rem;text-align:center}img{height:2rem;width:auto}h1{font-size:1.6rem;line-height:1.25;margin:2.2rem 0 .8rem}p{margin:0 0 1.8rem;overflow-wrap:anywhere}form{margin:0 0 .8rem}button,.b{display:block;box-sizing:border-box;width:100%;padding:.95rem 1.2rem;border:2px solid ${l.main};border-radius:14px;background:${l.main};color:#fff;font:700 1.1rem/1.3 system-ui,sans-serif;text-decoration:none;cursor:pointer}.q{background:none;color:${l.ink};border-color:${l.ink}33;font-weight:500}:focus-visible{outline:3px solid ${l.ink};outline-offset:3px}</style>` +
    `<main><img src="${l.logo}" alt="${brandFor(loc).name}"><h1>${title}</h1><p>${text}</p>${actions}</main></html>`
  );
};
const signedInAs = (req: Request, userId?: string) => {
  const auth = resolveAuth(req);
  return Boolean(userId && auth?.via === "session" && auth.user?.id === userId);
};
team.get("/auth/verify/:token", (req, res) => {
  const loc = reqLocale(req);
  const say = (key: Parameters<typeof translate>[1], vars?: Record<string, string>) => translate(loc, key, vars);
  const v = verificationState(req.params.token);
  const here = signedInAs(req, v.userId);
  const press = (label: string, who = "", cls = "") => `<form method="post"${who && ` action="?who=${who}"`}><button${cls && ` class="${cls}"`}>${label}</button></form>`;
  const go = (href: string, label: string) => `<a class="b" href="${href}">${label}</a>`;
  const enter = here ? go("/dashboard", say("verify.go")) : go("/login", say("verify.enter"));
  const page = () => {
    if (v.state === "done") return mailPage(loc, say("verify.doneTitle"), say(here ? "verify.doneHere" : "verify.doneText"), enter);
    if (v.state === "disowned") return mailPage(loc, say("verify.notTitle"), say("verify.notText"), `<a class="b q" href="/forgot">${say("verify.notUse")}</a>`);
    if (v.state === "old") return mailPage(loc, say("verify.oldTitle"), say("verify.oldText"), enter);
    if (v.state === "bad") return mailPage(loc, say("verify.badTitle"), say("verify.badText"), enter);
    const email = `<bdi dir="ltr">${esc(v.email)}</bdi>`;
    if (here) return mailPage(loc, say("verify.title"), email, press(say("verify.button")));
    // Another device than the one they registered on, or somebody else's registration: they are told whose it is, and say.
    const who = `<b>${esc([v.name, v.business].filter(Boolean).join(", "))}</b>`;
    return mailPage(loc, say("verify.askTitle"), say("verify.askText", { email, who }), press(say("verify.mine"), "mine") + press(say("verify.notMine"), "not", "q"));
  };
  res.type("html").set("Cache-Control", "no-store").send(page());
});
team.post("/auth/verify/:token", (req, res) => {
  // Only the buttons on our own page: a form on another site can't press them for a visitor (and so sign
  // them out and into an account it controls).
  const site = req.get("sec-fetch-site");
  const origin = req.get("origin");
  if ((site && site !== "same-origin" && site !== "none") || (origin && origin !== "null" && new URL(origin).host !== req.get("host"))) return res.status(403).type("text").send("Forbidden");
  const token = req.params.token, { userId } = verificationState(token), here = signedInAs(req, userId);
  // The page again, which now says how things stand.
  const told = () => res.redirect(303, `/api/auth/verify/${encodeURIComponent(token)}`);
  // Outside the account's own session they say whose registration it is; a press without that word (the page was open
  // since before they signed out) is asked, never guessed: a guess cancelled an owner's password on their first evening.
  if (!here && req.query.who !== "mine" && req.query.who !== "not") return told();
  const mine = here || req.query.who === "mine";
  if (!(mine ? useVerification(token) : disown(token))) return told();
  if (here) return res.redirect(303, "/dashboard?verified=1");
  // From the mail they go back to where they were. From Google, in this same browser, the answer is also the way in.
  if (readCookie(req, GOOGLE_PROOF) !== token) return told();
  res.clearCookie(GOOGLE_PROOF, { path: "/api/auth/verify" });
  if (!mine) proveEmail(userId!);
  const m = db().prepare("SELECT workspace_id FROM members WHERE user_id = ? LIMIT 1").get(userId!) as { workspace_id: string } | undefined;
  if (!m) return res.redirect(303, "/login?google=failed");
  startSession(res, userId!, m.workspace_id, req);
  res.redirect(303, "/dashboard?verified=1");
});
team.post(
  "/auth/verify/resend",
  requireAuth,
  h(async (req, res) => {
    if (!req.auth!.user) return res.status(403).json({ error: tr(req, "err.uiOnly") });
    const { sendVerification } = await import("../modules/emailVerify");
    res.json({ sent: await sendVerification(req, req.auth!.user.id, req.auth!.workspaceId) });
  })
);

// ---- Password reset -------------------------------------------------------

team.post(
  "/auth/forgot",
  h(async (req, res) => {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    if (!rateLimit(`forgot:${ipBucket(req.ip)}`, 5, 3600e3)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    const user = db().prepare("SELECT id, name FROM users WHERE email = ?").get(email.toLowerCase().trim()) as { id: string; name: string } | undefined;
    // A few reset mails an hour per address, whoever asks from wherever (the answer stays the same).
    if (user && rateLimit(`forgot-acct:${user.id}`, 3, 3600e3)) {
      const link = createResetLink(req, user.id);
      const m = db().prepare("SELECT workspace_id FROM members WHERE user_id = ? LIMIT 1").get(user.id) as { workspace_id: string } | undefined;
      const loc = m ? workspaceLocale(m.workspace_id) : "he";
      // Not awaited: the answer comes as fast whether or not the e-mail is registered.
      sendMail({
        to: email,
        subject: translate(loc, "mail.resetSubject", { brand: brandFor(loc).name }),
        text: translate(loc, "mail.resetBody", { name: noLinks(user.name), link }),
      }).catch((e) => console.error("reset mail:", (e as Error).message));
    }
    // Same answer either way, so the form doesn't reveal which e-mails are registered.
    res.json({ ok: true, mailConfigured: mailConfigured() });
  })
);

/**
 * Whose new password this is, before anything is typed: the browser then keeps it under the right name, and an old link says
 * so at once. While the address is unproven, also what was typed when the account was opened: they say whether that was them.
 */
team.get(
  "/auth/reset/:token",
  h((req, res) => {
    res.set("Cache-Control", "no-store");
    const row = db().prepare("SELECT user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at >= ?").get(sha256(req.params.token), now()) as { user_id: string } | undefined;
    if (!row) return res.status(400).json({ error: tr(req, "err.resetInvalid") });
    const { email, name, business, proven } = registration(row.user_id);
    res.json(proven || signedInAs(req, row.user_id) ? { email } : { email, opened: [name, business].filter(Boolean).join(", ") });
  })
);
team.post(
  "/auth/reset",
  h((req, res) => {
    const { token, password, mine } = z.object({ token: z.string().min(10), password: z.string(), mine: z.boolean().default(false) }).parse(req.body);
    const row = db().prepare("SELECT user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?").get(sha256(token)) as
      | { user_id: string; expires_at: number; used_at: number | null }
      | undefined;
    if (!row || row.used_at || row.expires_at < now()) return res.status(400).json({ error: tr(req, "err.resetInvalid") });
    const ws0 = db().prepare("SELECT workspace_id FROM members WHERE user_id = ? LIMIT 1").get(row.user_id) as { workspace_id: string } | undefined;
    if (!ws0) return res.status(409).json({ error: tr(req, "err.noWorkspace") });
    const problem = passwordProblem(password, passwordContext(row.user_id, ws0?.workspace_id));
    if (problem) return res.status(400).json({ error: tr(req, problem) });
    // The link reached their inbox, so the e-mail is theirs. The account too, once it was proven or they say they opened it;
    // otherwise whoever did loses it.
    if (!registration(row.user_id).proven && !mine && !signedInAs(req, row.user_id)) takeOver(row.user_id);
    setPassword(row.user_id, password);
    proveEmail(row.user_id);
    db().prepare("UPDATE password_resets SET used_at = ? WHERE token_hash = ?").run(now(), sha256(token));
    // Log out every existing session of this user, then start a fresh one.
    db().prepare("DELETE FROM sessions WHERE user_id = ?").run(row.user_id);
    db().prepare("DELETE FROM password_resets WHERE user_id = ?").run(row.user_id);
    // Taking the account back may have moved them out of a business someone else let them into.
    const ws1 = db().prepare("SELECT workspace_id FROM members WHERE user_id = ? AND workspace_id = ?").get(row.user_id, ws0.workspace_id)
      ? ws0
      : (db().prepare("SELECT workspace_id FROM members WHERE user_id = ? LIMIT 1").get(row.user_id) as { workspace_id: string });
    startSession(res, row.user_id, ws1.workspace_id, req);
    res.json({ ok: true });
  })
);

/** For the platform admin, when e-mail isn't configured: a reset link to hand to a client. */
team.post(
  "/admin/users/reset-link",
  requireAdmin,
  h((req, res) => {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const user = db().prepare("SELECT id FROM users WHERE email = ?").get(email.toLowerCase().trim()) as { id: string } | undefined;
    if (!user) return res.status(404).json({ error: tr(req, "err.userNotFound") });
    res.json({ link: createResetLink(req, user.id) });
  })
);

// ---- Workspaces a user belongs to -----------------------------------------

team.get(
  "/workspaces",
  requireAuth,
  h((req, res) => {
    if (!req.auth!.user) return res.json([]);
    res.json(
      db()
        .prepare("SELECT w.id, w.name, m.role FROM members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = ? ORDER BY w.name")
        .all(req.auth!.user.id)
    );
  })
);

team.post(
  "/workspaces/switch",
  requireAuth,
  h((req, res) => {
    const { id } = z.object({ id: z.string() }).parse(req.body);
    const user = req.auth!.user;
    if (!user) return res.status(403).json({ error: tr(req, "err.uiOnly") });
    const m = db().prepare("SELECT 1 FROM members WHERE user_id = ? AND workspace_id = ?").get(user.id, id);
    if (!m) return res.status(404).json({ error: tr(req, "err.notFound") });
    startSession(res, user.id, id, req, true);
    res.json({ ok: true });
  })
);

// ---- Team members & invites -------------------------------------------------

/** The business's primary owner: the one who opened it (see db.ts). */
const primaryOf = (ws: string) => (db().prepare("SELECT primary_owner FROM workspaces WHERE id = ?").get(ws) as { primary_owner: string } | undefined)?.primary_owner ?? "";
export const isPrimaryOwner = (req: Request) => req.auth?.via === "session" && Boolean(req.auth.user) && primaryOf(ws(req)) === req.auth!.user!.id;

const roleOf = (req: Request) =>
  req.auth!.user
    ? ((db().prepare("SELECT role FROM members WHERE user_id = ? AND workspace_id = ?").get(req.auth!.user.id, ws(req)) as { role: string } | undefined)?.role ?? null)
    : null;

team.get(
  "/team",
  requireAuth,
  h((req, res) => {
    res.json({
      myRole: roleOf(req),
      members: db()
        .prepare("SELECT u.id, u.name, u.email, m.role, (u.id = w.primary_owner) AS primary_owner FROM members m JOIN users u ON u.id = m.user_id JOIN workspaces w ON w.id = m.workspace_id WHERE m.workspace_id = ? ORDER BY (u.id = w.primary_owner) DESC, m.role DESC, u.name")
        .all(ws(req)),
      invites: db()
        .prepare("SELECT substr(token_hash, 1, 12) AS id, email, role, expires_at, created_at FROM invites WHERE workspace_id = ? AND accepted_at IS NULL AND expires_at > ? ORDER BY created_at DESC")
        .all(ws(req), now()),
    });
  })
);

team.post(
  "/team/invites",
  requireAuth,
  h(async (req, res) => {
    if (roleOf(req) !== "owner") return res.status(403).json({ error: tr(req, "err.ownerOnlyInvite") });
    if (!(await needVerified(req, res))) return;
    if (!rateLimit(`invite:${ws(req)}`, 20, 864e5) || !rateLimit(`invite-ip:${ipBucket(req.ip)}`, 30, 864e5)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    const { email, role } = z.object({ email: z.string().email().or(z.literal("")).default(""), role: z.enum(["owner", "member"]).default("member") }).parse(req.body);
    // Another owner is the primary owner's decision alone.
    if (role === "owner" && !isPrimaryOwner(req)) return res.status(403).json({ error: tr(req, "err.primaryOnly") });
    const token = newToken();
    db()
      .prepare("INSERT INTO invites (token_hash, workspace_id, email, role, created_by, expires_at, created_at) VALUES (?,?,?,?,?,?,?)")
      .run(sha256(token), ws(req), email.toLowerCase(), role, req.auth!.user!.id, now() + 7 * 864e5, now());
    const link = `${origin(req)}/invite/${token}`;
    let mailed = false;
    if (email) {
      const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws(req)) as { name: string };
      const loc = workspaceLocale(ws(req));
      mailed = await sendMail({
        to: email,
        subject: translate(loc, "mail.inviteSubject", { workspace: noLinks(w.name), brand: brandFor(loc).name }),
        text: translate(loc, "mail.inviteBody", { inviter: noLinks(req.auth!.user!.name), workspace: noLinks(w.name), link }),
      });
    }
    res.json({ link, mailed });
  })
);

team.delete(
  "/team/invites/:id",
  requireAuth,
  h((req, res) => {
    if (roleOf(req) !== "owner") return res.status(403).json({ error: tr(req, "err.forbidden") });
    db().prepare("DELETE FROM invites WHERE workspace_id = ? AND substr(token_hash, 1, 12) = ?").run(ws(req), req.params.id);
    res.json({ ok: true });
  })
);

team.delete(
  "/team/members/:userId",
  requireAuth,
  h((req, res) => {
    const me = req.auth!.user;
    if (!me) return res.status(403).json({ error: tr(req, "err.uiOnly") });
    const leaving = req.params.userId === me.id;
    // Leaving one's only business would leave an account that can't sign in: delete the account instead.
    if (leaving && (db().prepare("SELECT count(*) AS n FROM members WHERE user_id = ?").get(me.id) as { n: number }).n <= 1) return res.status(400).json({ error: tr(req, "err.lastWorkspace") });
    if (!leaving && roleOf(req) !== "owner") return res.status(403).json({ error: tr(req, "err.forbidden") });
    const owners = (db().prepare("SELECT count(*) AS n FROM members WHERE workspace_id = ? AND role = 'owner'").get(ws(req)) as { n: number }).n;
    const target = db().prepare("SELECT role FROM members WHERE workspace_id = ? AND user_id = ?").get(ws(req), req.params.userId) as { role: string } | undefined;
    if (!target) return res.status(404).json({ error: tr(req, "err.notFound") });
    if (target.role === "owner" && owners <= 1) return res.status(400).json({ error: tr(req, "err.lastOwner") });
    // One master: the primary owner can't be removed (nor leave; they delete the business instead),
    // and only they remove another owner.
    if (req.params.userId === primaryOf(ws(req))) return res.status(400).json({ error: tr(req, "err.primaryOwner") });
    if (target.role === "owner" && !leaving && !isPrimaryOwner(req)) return res.status(403).json({ error: tr(req, "err.primaryOnly") });
    db().prepare("DELETE FROM members WHERE workspace_id = ? AND user_id = ?").run(ws(req), req.params.userId);
    db().prepare("DELETE FROM sessions WHERE user_id = ? AND workspace_id = ?").run(req.params.userId, ws(req));
    // What they made to get back in goes with them: their API keys and invites nobody used yet.
    db().prepare("DELETE FROM api_keys WHERE workspace_id = ? AND created_by = ?").run(ws(req), req.params.userId);
    db().prepare("DELETE FROM invites WHERE workspace_id = ? AND created_by = ? AND accepted_at IS NULL").run(ws(req), req.params.userId);
    // 7D.13: and their approval grants: someone who comes back later starts with none.
    db().prepare("UPDATE approval_grants SET revoked_at = ?, revoked_by = ? WHERE workspace_id = ? AND user_id = ? AND revoked_at IS NULL").run(now(), me.id, ws(req), req.params.userId);
    res.json({ ok: true });
  })
);

// ---- 7D.13: approval grants (authority.ts) ------------------------------------------------------
// Approving is the owner's. The owner may grant a staff member approval of chosen kinds, revoke it any
// time; every change is kept. Only a signed-in owner (never staff, never an API key) changes them.
const GrantInput = z.object({ userId: z.string().min(1).max(80), kinds: z.array(z.enum(APPROVAL_KINDS)).min(1).max(APPROVAL_KINDS.length) });
const ownerSession = (req: Request) => req.auth?.via === "session" && Boolean(req.auth.user) && roleOf(req) === "owner";
/** What the signed-in person may approve (the owner: everything; staff: what the owner granted; a key: nothing). */
team.get(
  "/team/my-approvals",
  requireAuth,
  h((req, res) => {
    const actor = actorFromRequest(req);
    res.json({ kinds: APPROVAL_KINDS.filter((k) => canApprove(ws(req), actor, k)) });
  })
);
team.get(
  "/team/approval-grants",
  requireAuth,
  h((req, res) => {
    if (!ownerSession(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json(listGrants(ws(req)));
  })
);
team.post(
  "/team/approval-grants",
  requireAuth,
  h((req, res) => {
    if (!ownerSession(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const input = GrantInput.parse(req.body);
    res.json({ added: grantApproval(ws(req), input.userId, input.kinds, req.auth!.user!.id), ...listGrants(ws(req)) });
  })
);
team.delete(
  "/team/approval-grants",
  requireAuth,
  h((req, res) => {
    if (!ownerSession(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const input = GrantInput.parse(req.body);
    res.json({ revoked: revokeApproval(ws(req), input.userId, input.kinds, req.auth!.user!.id), ...listGrants(ws(req)) });
  })
);

function findInvite(token: string) {
  return db()
    .prepare(
      `SELECT i.token_hash, i.workspace_id, i.email, i.role, w.name AS workspace FROM invites i JOIN workspaces w ON w.id = i.workspace_id
       WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.expires_at > ?`
    )
    .get(sha256(token), now()) as { token_hash: string; workspace_id: string; email: string; role: string; workspace: string } | undefined;
}

team.get(
  "/invites/:token",
  h((req, res) => {
    const inv = findInvite(req.params.token);
    if (!inv) return res.status(404).json({ error: tr(req, "err.inviteInvalid") });
    res.json({ workspace: inv.workspace, email: inv.email, loggedIn: !!resolveAuth(req)?.user });
  })
);

/** Accepts an invite: as the logged-in user, or by creating a new account (works even when sign-up is closed). */
team.post(
  "/invites/:token/accept",
  h((req, res) => {
    if (!rateLimit(`accept:${ipBucket(req.ip)}`, 10, 3600e3)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    const inv = findInvite(req.params.token);
    if (!inv) return res.status(404).json({ error: tr(req, "err.inviteInvalid") });
    const signedIn = resolveAuth(req)?.user;
    // An invite addressed to someone is for them only, also when another account opens the link.
    if (signedIn && inv.email && inv.email !== signedIn.email.toLowerCase().trim()) return res.status(400).json({ error: tr(req, "err.inviteOtherEmail", { email: inv.email }) });
    let userId = signedIn?.id;
    if (!userId) {
      const input = z
        .object({ name: z.string().min(1).max(80), email: z.string().email(), password: z.string() })
        .parse(req.body);
      const business = (db().prepare("SELECT name FROM workspaces WHERE id = ?").get(inv.workspace_id) as { name: string } | undefined)?.name;
      const problem = passwordProblem(input.password, { email: input.email, name: input.name, business });
      if (problem) return res.status(400).json({ error: tr(req, problem) });
      if (inv.email && inv.email !== input.email.toLowerCase().trim()) return res.status(400).json({ error: tr(req, "err.inviteOtherEmail", { email: inv.email }) });
      if (db().prepare("SELECT 1 FROM users WHERE email = ?").get(input.email.toLowerCase().trim()))
        return res.status(409).json({ error: tr(req, "err.inviteEmailTaken") });
      userId = createUserWithMembership(input.email, input.name, input.password, inv.workspace_id, inv.role);
    } else {
      db().prepare("INSERT OR IGNORE INTO members (workspace_id, user_id, role) VALUES (?,?,?)").run(inv.workspace_id, userId, inv.role);
    }
    db().prepare("UPDATE invites SET accepted_at = ? WHERE token_hash = ?").run(now(), inv.token_hash);
    startSession(res, userId, inv.workspace_id, req, true);
    res.json({ ok: true });
  })
);

/** Health check for the hosting platform. */
team.get("/healthz", (_req, res) => {
  db().prepare("SELECT 1").get();
  res.json({ ok: true, ai: Boolean(process.env.ANTHROPIC_API_KEY), mail: mailConfigured(), signup: ENV.allowSignup, backup: backupHealth() });
});
