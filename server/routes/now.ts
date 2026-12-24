import { Router } from "express";
import { requireAuth } from "../auth";
import { decisionsEnabled, listDecisions } from "../decisions";
import { whatsNow } from "../modules/now";
import { h, isOwnerUser, ws } from "./util";

/** What is happening right now (modules/now.ts): read by the bar at the top of every page, again and again. */
export const nowRoutes = Router();

nowRoutes.get(
  "/now",
  requireAuth,
  h((req, res) => {
    const owner = isOwnerUser(req);
    res.setHeader("Cache-Control", "no-store");
    res.json(whatsNow(ws(req), { owner, user: req.auth!.user?.id, talk: req.query.talk === "1", decisions: owner && decisionsEnabled() ? listDecisions(ws(req)).filter((d) => d.state === "open").length : 0 }));
  })
);
