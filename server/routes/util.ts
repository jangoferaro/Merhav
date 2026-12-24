import { db } from "../db";
import type { Request, Response, NextFunction, RequestHandler } from "express";
import { ZodError } from "zod";
import { heard } from "../atWork";
import { ValidationError } from "../modules/apps";
import { errorForPerson } from "../llm";
import { UserError } from "../errors";
import { reqLocale, tr } from "../locale";
import { hasKey } from "../../shared/i18n";
import type { NowKind } from "../../shared/now";
import { answered, asks, begin, notAnswered, type Begin, type OnBoard } from "../modules/now";

/** What went wrong, as whoever asked is told it. */
function told(req: Request, e: unknown): { status: number; body: { error: string; errors?: string[]; issues?: unknown[] }; ours?: boolean } {
  if (e instanceof ValidationError) return { status: 400, body: { error: e.message, errors: e.errors } };
  if (e instanceof UserError) return { status: e.status, body: { error: tr(req, e.key, e.vars) } };
  if (e instanceof ZodError) {
    // A schema message can be a translation key (e.g. err.passwordShort): show it as the error.
    const key = e.issues.find((i) => hasKey(i.message))?.message;
    return { status: 400, body: { error: key && hasKey(key) ? tr(req, key) : tr(req, "err.invalidInput"), issues: e.issues } };
  }
  return { status: 500, body: { error: errorForPerson(e, reqLocale(req)) }, ours: true };
}

const SLOW = 5e3;
/** Wraps an async handler so thrown errors become JSON responses. */
export const h =
  (fn: (req: Request, res: Response) => Promise<unknown> | unknown): RequestHandler =>
  async (req: Request, res: Response, _next: NextFunction) => {
    const began = Date.now();
    try {
      await fn(req, res);
    } catch (e) {
      if (res.headersSent) return;
      const { status, body, ours } = told(req, e);
      if (ours) console.error(e);
      res.status(status).json(body);
    } finally {
      // Whoever waits this long is to find it on the board of what is happening: such a route belongs in `long`, below.
      const s = (Date.now() - began) / 1e3;
      // A video on its way from a phone has a line of its own at the top.
      if (s * 1e3 > SLOW && req.method !== "GET" && !/^video\//.test(String(req.headers["content-type"])) && !res.getHeader("X-Work") && !/event-stream/.test(String(res.getHeader("Content-Type")))) console.warn(`[slow] ${req.method} ${req.baseUrl}${(req.route as { path?: string } | undefined)?.path ?? ""} took ${s.toFixed(1)} s and was not on the board`);
    }
  };

export const ws = (req: Request) => req.auth!.workspaceId;

/** What a request brought, before anyone looked at it: nothing in it is certain. */
type Sent = Record<string, unknown> & { copy?: { headline?: unknown } };
/**
 * The same for work that takes a while: from its start to its end it is on the board of what is happening (modules/now.ts),
 * so the bar at the top of every page shows it, also when whoever asked has gone on to another page, and the page it was
 * asked on gets the answer when they are back (client/src/lib/now.ts useWork). `about` picks out of what was sent the
 * person's own words for it.
 */
export const long = (
  kind: NowKind,
  /** Who does what about it is said where it is done (atWork.ts). `seen`: for a talk with an agent. */
  fn: (req: Request, res: Response, seen: OnBoard) => Promise<unknown> | unknown,
  about: (sent: Sent, req: Request) => Partial<Omit<Begin, "title">> & { title?: unknown } = () => ({}),
  /** Out of the answer: the library id of what was made, or the page it is on. "It is ready" then leads right to it. */
  made?: (answer: never) => string | undefined
): RequestHandler =>
  h(async (req, res) => {
    const { title, ...more } = about((req.body ?? {}) as Sent, req);
    const seen = begin(ws(req), { kind, ...more, by: req.auth!.user?.id, title: typeof title === "string" ? title : "", path: req.originalUrl });
    res.setHeader("X-Work", seen.id);
    let answer: unknown;
    const json = res.json.bind(res);
    res.json = (x: unknown) => json((answer = x));
    try {
      await heard(seen.hear, async () => fn(req, res, seen));
      if (res.statusCode >= 400) return seen.end(false, { error: (answer as { error?: string } | undefined)?.error });
      const id = made?.(answer as never);
      seen.end(true, { href: id && (id.startsWith("/") ? id : `/gallery?see=media:${id}`), answer: JSON.stringify(answer) });
    } catch (e) {
      seen.end(false, { error: told(req, e).body.error });
      throw e;
    }
  });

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

/**
 * A question in a talk on the screen, until its answer. It is written down before anything else, so whoever leaves the
 * page finds it on the way back (modules/now.ts lastTalk): being answered, answered, or with what went wrong. The work
 * goes on when the page is gone.
 */
export async function answerOnScreen(req: Request, res: Response, conversation: string, words: string, work: (send: (event: unknown) => void) => Promise<void>) {
  const out = sse(res);
  out.send({ type: "conversation", id: conversation });
  asks(ws(req), conversation, req.auth!.user?.id ?? "", words);
  try {
    await serial(conversation, () => work(out.send));
    answered(conversation, words);
    out.send({ type: "done" });
  } catch (e) {
    // Its message and place only: the error itself may carry the person's words, which are not the log's.
    if (!(e instanceof UserError)) console.error("talk:", (e as Error)?.stack ?? String(e));
    const error = errorForPerson(e, reqLocale(req));
    notAnswered(conversation, words, error);
    out.send({ type: "error", error });
  }
  out.end();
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
