import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { ProfileSchema } from "../../shared/profile";
import { compileAgentBriefs, fillPlaceholders, getProfile, listPlaceholders, saveProfile } from "../modules/profile";
import { buildSystemPrompt, getAgent, specialistsOf } from "../modules/agents";
import { h, ws } from "./util";
import { tr } from "../locale";

export const profile = Router();
profile.use(["/profile", "/agents/:id/prompt"], requireAuth);

profile.get("/profile", h((req, res) => res.json({ ...getProfile(ws(req)), placeholders: listPlaceholders(ws(req)) })));

profile.put(
  "/profile",
  h((req, res) => {
    const { about, profile: p } = z.object({ about: z.string().max(4000), profile: ProfileSchema }).parse(req.body);
    res.json({ ...saveProfile(ws(req), about, p), placeholders: listPlaceholders(ws(req)) });
  })
);

profile.post(
  "/profile/placeholders",
  h((req, res) => {
    const { values } = z.object({ values: z.record(z.string().max(100), z.string().max(4000)) }).parse(req.body);
    res.json({ ...fillPlaceholders(ws(req), values), placeholders: listPlaceholders(ws(req)) });
  })
);

profile.post("/profile/compile", h(async (req, res) => res.json(await compileAgentBriefs(ws(req)))));

/** The exact instructions an agent receives in a website conversation. */
profile.get(
  "/agents/:id/prompt",
  h((req, res) => {
    const a = getAgent(ws(req), req.params.id);
    if (!a) return res.status(404).json({ error: tr(req, "err.agentNotFound") });
    const specialists = a.role === "manager" ? specialistsOf(ws(req), a.id) : [];
    res.json({ prompt: buildSystemPrompt(a, a.role === "manager" ? "widget" : "web", specialists) });
  })
);
