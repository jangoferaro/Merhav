import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { ProfileSchema } from "../../shared/profile";
import { compileAgentBriefs, fillPlaceholders, getProfile, listPlaceholders, saveProfile } from "../modules/profile";
import { buildSystemPrompt, getAgent, specialistsOf } from "../modules/agents";
import { h, ws } from "./util";
import { tr } from "../locale";
import { db } from "../db";
import { checkAnswer, finishOnboarding, guessFirstName, saveOwnerName, skipOnboarding } from "../modules/onboarding";

export const profile = Router();
profile.use(["/profile", "/agents/:id/prompt", "/onboarding"], requireAuth);

/** The first questions: is an answer enough (else one follow-up), and building the business from them. */
const ownerOnly = (req: import("express").Request) =>
  !req.auth?.user || (db().prepare("SELECT role FROM members WHERE user_id = ? AND workspace_id = ?").get(req.auth.user.id, ws(req)) as { role: string } | undefined)?.role === "owner";
const QA = z.object({ q: z.string().max(300), a: z.string().max(2000) });
profile.get(
  "/onboarding/name",
  h(async (req, res) => res.json({ guess: await guessFirstName(ws(req), req.auth?.user?.name ?? "") }))
);
profile.post(
  "/onboarding/name",
  h((req, res) => {
    if (!req.auth?.user) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { name } = z.object({ name: z.string().min(1).max(60) }).parse(req.body);
    res.json({ name: saveOwnerName(req.auth.user.id, name) });
  })
);
profile.post(
  "/onboarding/check",
  h(async (req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const b = z.object({ question: z.string().max(300), answer: z.string().max(2000), before: z.array(QA).max(12).default([]) }).parse(req.body);
    res.json(await checkAnswer(ws(req), b.question, b.answer, b.before));
  })
);
profile.post(
  "/onboarding/finish",
  h(async (req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const b = z.object({ answers: z.array(QA).min(1).max(12), phone: z.string().max(30).default("") }).parse(req.body);
    res.json(await finishOnboarding(ws(req), b.answers, b.phone));
  })
);
profile.post(
  "/onboarding/skip",
  h((req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    skipOnboarding(ws(req));
    res.json({ ok: true });
  })
);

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
