import { Router } from "express";
import { requireAuth } from "../auth";
import { workspaceResults } from "../modules/results";
import { meters, renewsAt } from "../modules/meters";
import { h, ws } from "./util";

export const results = Router();
results.get(
  "/results",
  requireAuth,
  h((req, res) => {
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    res.json(workspaceResults(ws(req), days));
  })
);

/** Every monthly allowance, used and left, in plain units. */
results.get(
  "/meters",
  requireAuth,
  h((req, res) => {
    res.json({ meters: meters(ws(req)), renewsAt: renewsAt(ws(req)) });
  })
);

