import { Router } from "express";
import { requireAuth } from "../auth";
import { workspaceResults } from "../modules/results";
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
