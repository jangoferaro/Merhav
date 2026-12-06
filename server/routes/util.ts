import type { Request, Response, NextFunction, RequestHandler } from "express";
import { ZodError } from "zod";
import { NotFoundError, ValidationError } from "../modules/apps";
import { friendlyError } from "../llm";

/** Wraps an async handler so thrown errors become JSON responses. */
export const h =
  (fn: (req: Request, res: Response) => Promise<unknown> | unknown): RequestHandler =>
  async (req: Request, res: Response, _next: NextFunction) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (res.headersSent) return;
      if (e instanceof ValidationError) return res.status(400).json({ error: e.message, errors: e.errors });
      if (e instanceof NotFoundError) return res.status(404).json({ error: e.message });
      if (e instanceof ZodError) return res.status(400).json({ error: "קלט לא תקין", issues: e.issues });
      console.error(e);
      res.status(500).json({ error: friendlyError(e) });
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
