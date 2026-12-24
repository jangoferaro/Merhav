import { db } from "../db";
import type { Request, Response, NextFunction, RequestHandler } from "express";
import { ZodError } from "zod";
import { ValidationError } from "../modules/apps";
import { friendlyError } from "../llm";
import { UserError } from "../errors";
import { reqLocale, tr } from "../locale";
import { hasKey } from "../../shared/i18n";

/** Wraps an async handler so thrown errors become JSON responses. */
export const h =
  (fn: (req: Request, res: Response) => Promise<unknown> | unknown): RequestHandler =>
  async (req: Request, res: Response, _next: NextFunction) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (res.headersSent) return;
      if (e instanceof ValidationError) return res.status(400).json({ error: e.message, errors: e.errors });
      if (e instanceof UserError) return res.status(e.status).json({ error: tr(req, e.key, e.vars) });
      if (e instanceof ZodError) {
        // A schema message can be a translation key (e.g. err.passwordShort): show it as the error.
        const key = e.issues.find((i) => hasKey(i.message))?.message;
        return res.status(400).json({ error: key && hasKey(key) ? tr(req, key) : tr(req, "err.invalidInput"), issues: e.issues });
      }
      console.error(e);
      // A message we wrote for people, or a generic one: never the inside text of an unexpected error
      // (database constraints, file paths, a provider's reply).
      const msg = friendlyError(e, reqLocale(req));
      res.status(500).json({ error: e instanceof Error && msg === e.message ? tr(req, "err.unexpected") : msg });
    }
  };

export const ws = (req: Request) => req.auth!.workspaceId;

/** Server-sent events: one JSON object per event. */
export function sse(res: Response) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  return {
    send: (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`),
    end: () => res.end(),
  };
}

/** Serialises work per key (e.g. per conversation) so turns never interleave. */
const chains = new Map<string, Promise<unknown>>();
export function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = chains.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  chains.set(key, next);
  next
    .finally(() => {
      if (chains.get(key) === next) chains.delete(key);
    })
    .catch(() => {}); // the caller handles the error; this branch only cleans up

  return next;
}

/** Signed in (not an API key) as the business owner. */
export function isOwnerUser(req: Request) {
  const user = req.auth?.user;
  if (!user || req.auth?.via !== "session") return false;
  const m = db().prepare("SELECT role FROM members WHERE user_id = ? AND workspace_id = ?").get(user.id, req.auth!.workspaceId) as { role: string } | undefined;
  return m?.role === "owner";
}

/** Middleware: only the signed-in owner. What steers the owner's own team (instructions, memories,
 * approvals, routines) is the owner's; staff would otherwise reach the owner's private turns. */
export function ownerOnly(req: Request, res: Response, next: NextFunction) {
  if (isOwnerUser(req)) return next();
  res.status(403).json({ error: tr(req, "err.forbidden") });
}
