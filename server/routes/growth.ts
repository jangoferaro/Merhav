import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { h, ws } from "./util";
import { generateLaunch, getLaunch, launchPosts, setLaunchDone } from "../modules/launch";

/** Getting customers: the first-customers plan (and, below, publishing to social networks and Google). */
export const growth = Router();

growth.get("/launch", requireAuth, h((req, res) => res.json(getLaunch(ws(req)))));

growth.post(
  "/launch/generate",
  requireAuth,
  h(async (req, res) => {
    const { goal } = z.object({ goal: z.string().max(1000).default("") }).parse(req.body ?? {});
    res.json(await generateLaunch(ws(req), goal));
  })
);

growth.put(
  "/launch/done",
  requireAuth,
  h((req, res) => {
    const { done } = z.object({ done: z.array(z.string().max(40)).max(50) }).parse(req.body);
    res.json(setLaunchDone(ws(req), done));
  })
);

growth.post(
  "/launch/posts",
  requireAuth,
  h(async (req, res) => {
    const made = await launchPosts(ws(req));
    res.json({ made: made.length });
  })
);
