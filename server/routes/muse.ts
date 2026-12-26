import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { actorFromRequest, assertCanApprove } from "../authority";
import { ipBucket, rateLimit, requireAuth } from "../auth";
import { tr } from "../locale";
import { needVerified } from "../modules/emailVerify";
import { handOver, museConnect, museDisconnect, museKey, museManual, museMcp, museOn, museStatus, outcome, parseOutcome, readyPost, readyPosts } from "../modules/muse";
import { h, isOwnerUser, ws } from "./util";

/** Muse at our door (its own key, posts only), and the owner's side of it (signed in). */
export const muse = Router();

// ---- The owner -------------------------------------------------------------------------------------------------------

/** The connection is the owner's, from the screen: a key cannot make a key. */
const owner = (req: Request, res: Response, next: NextFunction) => (req.auth!.via === "session" && isOwnerUser(req) ? next() : res.status(403).json({ error: tr(req, "err.forbidden") }));

muse.get("/muse/connection", requireAuth, h((req, res) => res.json({ ...museStatus(ws(req)), owner: isOwnerUser(req) })));
muse.post("/muse/connection", requireAuth, owner, h(async (req, res) => {
  if (!(await needVerified(req, res))) return;
  res.json({ ...museConnect(ws(req), req.auth!.user!.id), owner: true });
}));
muse.delete("/muse/connection", requireAuth, owner, h((req, res) => {
  museDisconnect(ws(req));
  res.json({ ...museStatus(ws(req)), owner: true });
}));
muse.post("/muse/hand-over", requireAuth, h((req, res) => {
  const x = z.object({ mediaId: z.string().max(60), caption: z.string().max(2200), at: z.number().int().optional() }).parse(req.body);
  // The same right as publishing: what is handed over goes up in the business's name.
  assertCanApprove(ws(req), actorFromRequest(req), "studio", `publish ${x.mediaId}`);
  res.json(handOver(ws(req), x));
}));
/** It is up and Muse did not tell: the owner says so. */
muse.post("/muse/handed/:id/up", requireAuth, h((req, res) => {
  assertCanApprove(ws(req), actorFromRequest(req), "studio", `publish ${req.params.id}`);
  const r = museOn(ws(req)) ? outcome(ws(req), req.params.id, { published: true }, "owner") : null;
  r ? res.json(r) : res.status(404).json({ error: tr(req, "err.notFound") });
}));

// ---- Muse ------------------------------------------------------------------------------------------------------------

/** Whoever comes with a good key, and not more than sixty times a minute; whoever guesses, ten times. */
const guest = (run: (ws: string, req: Request, res: Response) => unknown) => h(async (req, res) => {
  const id = museKey(req);
  if (!id) {
    const slow = !rateLimit(`muse-no:${ipBucket(req.ip)}`, 10, 60_000);
    return void res.status(slow ? 429 : 401).set("WWW-Authenticate", "Bearer").json({ error: slow ? "Too many requests" : "Unauthorized: send Authorization: Bearer <key>" });
  }
  if (!rateLimit(`muse:${id}`, 60, 60_000)) return void res.status(429).set("Retry-After", "60").json({ error: "Too many requests" });
  await run(id, req, res);
});
const gone = (res: Response) => res.status(404).json({ error: "This post is not waiting to be published." });

muse.get("/muse", (_req, res) => void res.type("text/markdown").send(museManual()));
muse.get("/muse/posts", guest((id, _req, res) => res.json({ posts: readyPosts(id) })));
muse.get("/muse/posts/:id", guest(async (id, req, res) => {
  const p = await readyPost(id, req.params.id);
  p ? res.json(p) : gone(res);
}));
muse.post("/muse/posts/:id/result", guest((id, req, res) => {
  const r = outcome(id, req.params.id, parseOutcome(req.body));
  r ? res.json(r) : gone(res);
}));
muse.post("/muse/mcp", guest(museMcp));
muse.all("/muse/mcp", (_req, res) => void res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null }));
