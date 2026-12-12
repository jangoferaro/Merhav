import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { h, isOwnerUser, ws } from "./util";
import type { Request, Response, NextFunction } from "express";
import { authUrl, disconnectGoogle, finishAuth, googleReady, googleStatus, offered, redirectUri, refreshGoogleBusy } from "../modules/google";

export const google = Router();
/** Only the owner connects or disconnects the business's Google account. */
const ownerOnly = (req: Request, res: Response, next: NextFunction) => (isOwnerUser(req) ? next() : res.status(403).json({ error: "owner only" }));
const uri = (req: import("express").Request) => redirectUri(req.get("host") ?? "", (req.get("x-forwarded-proto") ?? req.protocol).split(",")[0]);

google.get("/google", requireAuth, h((req, res) => res.json({ ...googleStatus(ws(req)), owner: isOwnerUser(req) })));

google.post(
  "/google/connect",
  requireAuth,
  ownerOnly,
  h((req, res) => {
    if (!googleReady() || !req.auth!.user) return res.status(400).json({ error: "google not configured" });
    const { gmail, business } = z.object({ gmail: z.boolean().default(false), business: z.boolean().default(false) }).parse(req.body ?? {});
    const want: ("calendar" | "gmail" | "business")[] = ["calendar"];
    if (gmail && offered().gmail) want.push("gmail");
    if (business && offered().business) want.push("business");
    res.json({ url: authUrl(ws(req), req.auth!.user.id, uri(req), want) });
  })
);

// Google sends the owner back here (a top-level GET, so the session cookie comes along).
google.get(
  "/google/callback",
  requireAuth,
  ownerOnly,
  h(async (req, res) => {
    const { code, state, error } = req.query as Record<string, string>;
    if (error || !code || !state) return res.redirect("/settings?google=cancelled");
    try {
      const w = await finishAuth(state, code, req.auth!.user!.id, uri(req));
      await refreshGoogleBusy(w, true).catch(() => {});
      res.redirect("/settings?google=connected");
    } catch (e) {
      console.warn("google callback", (e as Error).message);
      res.redirect("/settings?google=failed");
    }
  })
);

google.delete(
  "/google",
  requireAuth,
  ownerOnly,
  h((req, res) => {
    disconnectGoogle(ws(req));
    res.json(googleStatus(ws(req)));
  })
);
