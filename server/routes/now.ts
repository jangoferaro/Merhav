import { Router } from "express";
import { requireAuth } from "../auth";
import { decisionsEnabled, listDecisions } from "../decisions";
import { answerFor, markSeen, whatsNow } from "../modules/now";
import { tr } from "../locale";
import { h, isOwnerUser, ownerOnly, ws } from "./util";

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
/** They have looked at what waited for them (a logo to choose from, a site to approve). */
nowRoutes.post(
  "/now/seen/:kind/:id",
  requireAuth,
  ownerOnly,
  h((req, res) => {
    const kind = req.params.kind;
    res.json({ ok: (kind === "logo" || kind === "site") && markSeen(ws(req), kind, req.params.id) });
  })
);
/** What came of something this person asked for, when they were on another page (or device) as it ended. */
nowRoutes.get(
  "/now/:id",
  requireAuth,
  h((req, res) => {
    const answer = answerFor(ws(req), req.params.id, req.auth!.user?.id ?? "");
    if (answer === undefined) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.setHeader("Cache-Control", "no-store");
    res.json(answer);
  })
);
