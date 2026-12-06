import { Router } from "express";
import { z } from "zod";
import { db, now } from "../db";
import { ENV } from "../env";
import {
  createApiKey,
  createUserWithWorkspace,
  endSession,
  rateLimit,
  requireAdmin,
  requireAuth,
  resolveAuth,
  startSession,
  verifyPassword,
} from "../auth";
import { h, ws } from "./util";
import { DEFAULT_LOCALE, LOCALE_CODES } from "../../shared/locale";
import { reqLocale, tr } from "../locale";

const LocaleInput = z.enum(LOCALE_CODES);

export const core = Router();

const RegisterInput = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email(),
  password: z.string().min(8, "err.passwordShort"),
  workspaceName: z.string().min(1).max(80),
  locale: LocaleInput.default(DEFAULT_LOCALE),
});

core.post(
  "/auth/register",
  h((req, res) => {
    if (!ENV.allowSignup) return res.status(403).json({ error: tr(req, "err.signupClosed") });
    if (!rateLimit(`reg:${req.ip}`, 10, 3600e3)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    const input = RegisterInput.parse(req.body);
    const exists = db().prepare("SELECT 1 FROM users WHERE email = ?").get(input.email.toLowerCase().trim());
    if (exists) return res.status(409).json({ error: tr(req, "err.emailTaken") });
    const { userId, workspaceId } = createUserWithWorkspace(input.email, input.name, input.password, input.workspaceName, ENV.market ?? input.locale);
    startSession(res, userId, workspaceId);
    res.json({ ok: true });
  })
);

core.post(
  "/auth/login",
  h((req, res) => {
    if (!rateLimit(`login:${req.ip}`, 20, 900e3)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    const { email, password } = z.object({ email: z.string(), password: z.string() }).parse(req.body);
    const user = db().prepare("SELECT id, password_hash FROM users WHERE email = ?").get(email.toLowerCase().trim()) as
      | { id: string; password_hash: string }
      | undefined;
    if (!user || !verifyPassword(password, user.password_hash)) return res.status(401).json({ error: tr(req, "err.badLogin") });
    const m = db().prepare("SELECT workspace_id FROM members WHERE user_id = ? LIMIT 1").get(user.id) as { workspace_id: string };
    startSession(res, user.id, m.workspace_id);
    res.json({ ok: true });
  })
);

core.post("/auth/logout", (req, res) => {
  endSession(req, res);
  res.json({ ok: true });
});

core.get(
  "/me",
  h((req, res) => {
    const auth = resolveAuth(req);
    if (!auth) return res.json({ user: null, market: ENV.market });
    const workspace = db().prepare("SELECT id, name, business_description, plan, locale FROM workspaces WHERE id = ?").get(auth.workspaceId);
    res.json({ user: auth.user, workspace, publicUrl: ENV.publicUrl, market: ENV.market });
  })
);

core.patch(
  "/workspace",
  requireAuth,
  h((req, res) => {
    const input = z
      .object({ name: z.string().min(1).max(80), business_description: z.string().max(4000), locale: LocaleInput.optional() })
      .parse(req.body);
    db()
      .prepare("UPDATE workspaces SET name = ?, business_description = ?, locale = coalesce(?, locale) WHERE id = ?")
      .run(input.name, input.business_description, ENV.market ?? input.locale ?? null, ws(req));
    res.json({ ok: true });
  })
);

core.get(
  "/overview",
  requireAuth,
  h((req, res) => {
    const w = ws(req);
    const count = (sql: string) => (db().prepare(sql).get(w) as { n: number }).n;
    const since = now() - 30 * 864e5;
    const usage = db()
      .prepare("SELECT coalesce(sum(input_tokens),0) AS input, coalesce(sum(output_tokens),0) AS output, count(*) AS calls FROM usage WHERE workspace_id = ? AND created_at > ?")
      .get(w, since);
    res.json({
      counts: {
        apps: count("SELECT count(*) AS n FROM apps WHERE workspace_id = ?"),
        records: count("SELECT count(*) AS n FROM records WHERE workspace_id = ?"),
        agents: count("SELECT count(*) AS n FROM agents WHERE workspace_id = ?"),
        docs: count("SELECT count(*) AS n FROM docs WHERE workspace_id = ?"),
        conversations: count("SELECT count(*) AS n FROM conversations WHERE workspace_id = ?"),
        outbox: count("SELECT count(*) AS n FROM outbox WHERE workspace_id = ? AND status = 'pending'"),
      },
      usage,
      activity: db().prepare("SELECT id, kind, summary, created_at FROM activity WHERE workspace_id = ? ORDER BY id DESC LIMIT 15").all(w),
    });
  })
);

core.get(
  "/activity",
  requireAuth,
  h((req, res) => {
    res.json(db().prepare("SELECT id, kind, summary, agent_id, created_at FROM activity WHERE workspace_id = ? ORDER BY id DESC LIMIT 200").all(ws(req)));
  })
);

// Outbox: messages agents prepared for customers, reviewed by the business.
core.get(
  "/outbox",
  requireAuth,
  h((req, res) => {
    res.json(db().prepare("SELECT * FROM outbox WHERE workspace_id = ? ORDER BY id DESC LIMIT 200").all(ws(req)));
  })
);
core.patch(
  "/outbox/:id",
  requireAuth,
  h((req, res) => {
    const input = z.object({ status: z.enum(["pending", "sent", "discarded"]), body: z.string().optional() }).parse(req.body);
    db()
      .prepare("UPDATE outbox SET status = ?, body = coalesce(?, body) WHERE id = ? AND workspace_id = ?")
      .run(input.status, input.body ?? null, Number(req.params.id), ws(req));
    res.json({ ok: true });
  })
);

// API keys for the REST API (Authorization: Bearer <key>).
core.get(
  "/keys",
  requireAuth,
  h((req, res) => {
    res.json(db().prepare("SELECT id, name, prefix, created_at FROM api_keys WHERE workspace_id = ? ORDER BY created_at DESC").all(ws(req)));
  })
);
core.post(
  "/keys",
  requireAuth,
  h((req, res) => {
    if (req.auth!.via !== "session") return res.status(403).json({ error: tr(req, "err.uiOnly") });
    const { name } = z.object({ name: z.string().min(1).max(60) }).parse(req.body);
    res.json(createApiKey(ws(req), name));
  })
);
core.delete(
  "/keys/:id",
  requireAuth,
  h((req, res) => {
    db().prepare("DELETE FROM api_keys WHERE id = ? AND workspace_id = ?").run(req.params.id, ws(req));
    res.json({ ok: true });
  })
);

// Platform admin: all client workspaces.
core.get(
  "/admin/workspaces",
  requireAdmin,
  h((_req, res) => {
    res.json(
      db()
        .prepare(
          `SELECT w.id, w.name, w.plan, w.locale, w.created_at,
            (SELECT group_concat(u.email) FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = w.id) AS emails,
            (SELECT count(*) FROM apps a WHERE a.workspace_id = w.id) AS apps,
            (SELECT count(*) FROM agents g WHERE g.workspace_id = w.id) AS agents,
            (SELECT coalesce(sum(input_tokens + output_tokens),0) FROM usage x WHERE x.workspace_id = w.id) AS tokens
           FROM workspaces w ORDER BY w.created_at DESC`
        )
        .all()
    );
  })
);
core.patch(
  "/admin/workspaces/:id",
  requireAdmin,
  h((req, res) => {
    const { plan } = z.object({ plan: z.string().min(1).max(30) }).parse(req.body);
    db().prepare("UPDATE workspaces SET plan = ? WHERE id = ?").run(plan, req.params.id);
    res.json({ ok: true });
  })
);
