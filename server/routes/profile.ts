import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { ProfileSchema, QUICK } from "../../shared/profile";
import { autoFillPlaceholders, compileAgentBriefs, fillPlaceholders, getProfile, listPlaceholders, saveProfile } from "../modules/profile";
import { buildSystemPrompt, getAgent, specialistsOf } from "../modules/agents";
import { h, long, ws } from "./util";
import { tr } from "../locale";
import { db } from "../db";
import { ApplyInput, applyImport, dismissImport, importStatus, startImport } from "../modules/siteImport";
import { nextQuestion, profileSummary, quickAnswer, tellBusiness } from "../modules/profileTalk";
import { ownerCode, ownerOf, ownerPhones, setOwnerPhones } from "../modules/ownerline";
import { whatsappConfigured, whatsappSender } from "../channels";
import { checkAnswer, finishStatus, guessFirstName, retryFinish, saveOwnerName, skipOnboarding, startFinish } from "../modules/onboarding";
import { retryStarter, starterStatus } from "../modules/starter";

export const profile = Router();
profile.use(["/profile", "/agents/:id/prompt", "/onboarding", "/site-import"], requireAuth);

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
// The owner's WhatsApp, verified during the questions: they send Maya one ready-made message with the code,
// so she can write to them when the business is ready (a typed number alone may be someone else's).
const verifiedHere = (w: string) => ownerPhones(w).some((p) => ownerOf(p) === w);
profile.post(
  "/onboarding/phone",
  h((req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { phone } = z.object({ phone: z.string().min(3).max(30) }).parse(req.body);
    setOwnerPhones(ws(req), [phone]);
    if (!whatsappConfigured()) return res.json({ verify: false, verified: false });
    res.json({ verify: true, verified: verifiedHere(ws(req)), code: ownerCode(ws(req)), line: whatsappSender(ws(req)).replace(/\D/g, "") });
  })
);
profile.get(
  "/onboarding/phone",
  h((req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json({ verified: verifiedHere(ws(req)) });
  })
);

// Starts building and answers at once: the work goes on in the background, the screen asks how it's going.
profile.post(
  "/onboarding/finish",
  h(async (req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const b = z.object({ answers: z.array(QA).min(1).max(12), phone: z.string().max(30).default(""), website: z.string().max(300).default(""), fromZero: z.boolean().optional(), story: z.string().max(1000).optional(), publicPhone: z.string().max(30).optional() }).parse(req.body);
    res.json(startFinish(ws(req), b));
  })
);
profile.post(
  "/onboarding/finish/retry",
  h((req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json(retryFinish(ws(req)));
  })
);
profile.get(
  "/onboarding/finish",
  h((req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json(finishStatus(ws(req)));
  })
);
// Starting from nothing: how the page draft, the Google kit and the first-customers plan are coming along.
profile.get(
  "/onboarding/starter",
  h((req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json(starterStatus(ws(req)));
  })
);
profile.post(
  "/onboarding/starter/retry",
  h((req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json(retryStarter(ws(req)));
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

// The profile goes into every agent's instructions (the owner's own team too): the owner's to change.
profile.put(
  "/profile",
  h((req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { about, profile: p } = z.object({ about: z.string().max(4000), profile: ProfileSchema }).parse(req.body);
    const saved = saveProfile(ws(req), about, p);
    // New details may fill some of the template's blanks: done in the background, seen on the next visit.
    if (listPlaceholders(ws(req)).length) autoFillPlaceholders(ws(req)).catch(() => {});
    res.json({ ...saved, placeholders: listPlaceholders(ws(req)) });
  })
);

profile.post(
  "/profile/placeholders",
  h((req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { values } = z.object({ values: z.record(z.string().max(100), z.string().max(4000)) }).parse(req.body);
    res.json({ ...fillPlaceholders(ws(req), values), placeholders: listPlaceholders(ws(req)) });
  })
);

// The profile as a conversation: what the team knows, the next question, and "just tell us what changed".
const skips = (req: import("express").Request) => String(req.query.skip ?? "").split(",").filter(Boolean).slice(0, 40);
profile.get("/profile/simple", h((req, res) => res.json({ summary: profileSummary(ws(req)), question: nextQuestion(ws(req), skips(req)) })));
profile.post(
  "/profile/tell",
  long("profile", async (req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const b = z.object({ text: z.string().max(3000).default(""), quick: z.enum(QUICK).optional(), key: z.string().max(120).default(""), skip: z.array(z.string().max(120)).max(40).default([]) }).refine((x) => x.quick || x.text.trim()).parse(req.body);
    const { changed, now } = b.quick ? quickAnswer(ws(req), b.key, b.quick) : await tellBusiness(ws(req), b.text, b.key);
    res.json({ changed, same: !now.length, summary: profileSummary(ws(req)), question: nextQuestion(ws(req), b.skip) });
  }, (sent) => ({ title: sent.text, private: true }))
);

profile.post(
  "/profile/placeholders/auto",
  long("profile", async (req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json({ ...(await autoFillPlaceholders(ws(req))), placeholders: listPlaceholders(ws(req)) });
  })
);

profile.post(
  "/profile/compile",
  long("profile", async (req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json(await compileAgentBriefs(ws(req)));
  })
);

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

/** The owner's existing website: start reading it, see what we learned, apply what they approve. */
profile.get("/site-import", h((req, res) => res.json(importStatus(ws(req)))));
profile.post(
  "/site-import",
  h((req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { url } = z.object({ url: z.string().min(3).max(300) }).parse(req.body);
    res.json(startImport(ws(req), url, { notify: false }));
  })
);
profile.post(
  "/site-import/apply",
  long("profile", async (req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json(await applyImport(ws(req), ApplyInput.parse(req.body ?? {})));
  })
);
profile.delete(
  "/site-import",
  h((req, res) => {
    if (!ownerOnly(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    dismissImport(ws(req));
    res.json({ ok: true });
  })
);
