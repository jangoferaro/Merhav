import { starterStatus } from "../modules/starter";
import { bizPaymentsOn } from "../modules/bizPaymentsSwitch";
import crypto from "node:crypto";
import { isDisposableEmail } from "../../shared/disposableEmail";
import { noteSignupNetwork } from "../modules/trial";
import { usageReport } from "../llm";
import { Router } from "express";
import { z } from "zod";
import type { NextFunction, Request, Response } from "express";
import { decide, decisionsEnabled, listDecisions } from "../decisions";
import { PRIVACY_FIELDS } from "../privacy";
import { completeness, parseProfile } from "../../shared/profile";
import { hasBrandKit } from "../modules/brandkit";
import { db, now } from "../db";
import { ENV } from "../env";
import {
  createApiKey,
  createUserWithWorkspace,
  endSession,
  endAllSessions,
  touchSession,
  ipBucket, rateLimit, sha256,
  requireAdmin,
  requireAuth,
  resolveAuth,
  startSession,
  verifyPassword,
  hashPassword,
  passwordContext,
  setPassword,
} from "../auth";
import { passwordProblem } from "../../shared/password";
import { h, isOwnerUser, long, ownerOnly, ws } from "./util";
import { channelsStatus } from "../channels";
import { approveOutboxItem, decideOutboxItem, getApprovals, saveApprovals } from "../approvals";
import { actorFromRequest } from "../authority";
import { isPaused, pausedAt, setPaused } from "../modules/pause";
import { siteForHost } from "../modules/site";
import { PLAN_KEYS } from "../../shared/plans";
import { readCameFrom } from "../../shared/cameFrom";
import { DEFAULT_LOCALE, LOCALE_CODES } from "../../shared/locale";
import { reqLocale, tr, workspaceLocale, wsText } from "../locale";
import { fmtWhen } from "../../shared/i18n";

const LocaleInput = z.enum(LOCALE_CODES);

export const core = Router();

const RegisterInput = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email(),
  password: z.string(),
  workspaceName: z.string().min(1).max(80),
  locale: LocaleInput.default(DEFAULT_LOCALE),
  /** "personal": the assistant alone, for a person (Israel only). */
  kind: z.enum(["business", "personal"]).default("business"),
  /** What led them here (shared/cameFrom.ts); whatever is not one of ours is dropped, never a reason to refuse a sign-up. */
  cameFrom: z.unknown().transform(readCameFrom).optional(),
}).superRefine((v, ctx) => {
  const problem = passwordProblem(v.password, { email: v.email, name: v.name, business: v.workspaceName });
  if (problem) ctx.addIssue({ code: "custom", path: ["password"], message: problem });
});

const DUMMY_HASH = hashPassword(String(Math.random()) + Date.now());

core.post(
  "/auth/register",
  h(async (req, res) => {
    if (!ENV.allowSignup) return res.status(403).json({ error: tr(req, "err.signupClosed") });
    if (!rateLimit(`reg:${ipBucket(req.ip)}`, 10, 3600e3)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    const input = RegisterInput.parse(req.body);
    if (isDisposableEmail(input.email)) return res.status(400).json({ error: tr(req, "err.realEmail") });
    const exists = db().prepare("SELECT 1 FROM users WHERE email = ?").get(input.email.toLowerCase().trim());
    if (exists) return res.status(409).json({ error: tr(req, "err.emailTaken") });
    const locale = ENV.market ?? input.locale;
    if (input.kind === "personal" && locale !== "he") return res.status(400).json({ error: tr(req, "err.forbidden") });
    const { userId, workspaceId } = createUserWithWorkspace(input.email, input.name, input.password, input.workspaceName, locale, { cameFrom: input.cameFrom });
    if (input.kind === "personal") (await import("../modules/personal")).setupPersonal(workspaceId);
    noteSignupNetwork(workspaceId, ipBucket(req.ip));
    startSession(res, userId, workspaceId, req);
    // The link that turns the short trial into the full one (and proves the e-mail).
    void import("../modules/emailVerify").then((m) => m.sendVerification(req, userId, workspaceId)).catch((e) => console.error("verify mail:", (e as Error).message));
    res.json({ ok: true });
  })
);

core.post(
  "/auth/login",
  h((req, res) => {
    if (!rateLimit(`login:${ipBucket(req.ip)}`, 20, 900e3)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    const { email, password } = z.object({ email: z.string(), password: z.string() }).parse(req.body);
    // Per account too: from one address a few tries (so a stranger can't lock the owner out from theirs),
    // and from all addresses together a ceiling that still stops guessing from many machines.
    const acct = email.toLowerCase().trim();
    if (!rateLimit(`login-acct:${acct}:${ipBucket(req.ip)}`, 10, 900e3) || !rateLimit(`login-acct:${acct}`, 60, 900e3)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    const user = db().prepare("SELECT id, password_hash, password_was, password_at FROM users WHERE email = ?").get(email.toLowerCase().trim()) as
      | { id: string; password_hash: string; password_was: string; password_at: number }
      | undefined;
    // An unknown e-mail costs the same time as a wrong password, so timing doesn't tell which e-mails exist.
    if (!verifyPassword(password, user?.password_hash ?? DUMMY_HASH) || !user) {
      // The password from before the last change is told apart from a wrong one (tried for every address, for the same reason).
      const former = verifyPassword(password, user?.password_was || DUMMY_HASH) && user;
      return res.status(401).json({ error: former ? tr(req, "err.formerPassword", { when: fmtWhen(reqLocale(req), former.password_at) }) : tr(req, "err.badLogin") });
    }
    const m = db().prepare("SELECT workspace_id FROM members WHERE user_id = ? LIMIT 1").get(user.id) as { workspace_id: string } | undefined;
    if (!m) return res.status(409).json({ error: tr(req, "err.noWorkspace") });
    // A password from before today's check: the app asks for a stronger one, without locking anyone out.
    db().prepare("UPDATE users SET weak_password = ? WHERE id = ?").run(passwordProblem(password, passwordContext(user.id, m.workspace_id)) ? 1 : 0, user.id);
    startSession(res, user.id, m.workspace_id, req);
    res.json({ ok: true });
  })
);

/** The owner changes their own password, with the current one. */
core.post(
  "/auth/password",
  requireAuth,
  h((req, res) => {
    if (!rateLimit(`pw:${ipBucket(req.ip)}`, 10, 900e3)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    const { current, password } = z.object({ current: z.string(), password: z.string() }).parse(req.body);
    if (!req.auth!.user) return res.status(403).json({ error: tr(req, "err.uiOnly") });
    const userId = req.auth!.user.id;
    const row = db().prepare("SELECT password_hash FROM users WHERE id = ?").get(userId) as { password_hash: string };
    if (!verifyPassword(current, row.password_hash)) return res.status(400).json({ error: tr(req, "err.badCurrentPassword") });
    const problem = passwordProblem(password, passwordContext(userId, ws(req)));
    if (problem) return res.status(400).json({ error: tr(req, problem) });
    setPassword(userId, password);
    db().prepare("DELETE FROM password_resets WHERE user_id = ?").run(userId);
    // Everywhere else this account was signed in is signed out (this browser stays in).
    if (req.auth?.session) db().prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").run(userId, sha256(req.auth.session.token));
    res.json({ ok: true });
  })
);

core.post("/auth/logout", (req, res) => {
  endSession(req, res);
  res.json({ ok: true });
});

/** "Sign me out everywhere": a lost phone, a shared computer. */
core.post("/auth/logout-all", (req, res) => {
  const auth = resolveAuth(req);
  if (!auth?.user) return res.status(401).json({ error: tr(req, "err.loginRequired") });
  endAllSessions(req, res, auth.user.id);
  res.json({ ok: true });
});

core.get(
  "/me",
  h((req, res) => {
    const auth = resolveAuth(req);
    const site = siteForHost(req.get("host") ?? "");
    if (!site) touchSession(res, auth);
    if (!auth || site) return res.json({ user: auth?.user && !site ? auth.user : null, market: ENV.market, site });
    const workspace = db().prepare("SELECT id, name, kind, business_description, plan, locale, legal_name, vat_id, address, privacy_email, privacy_url, marketing_consent, whatsapp_from FROM workspaces WHERE id = ?").get(auth.workspaceId);
    const owner = isOwnerUser(Object.assign(req, { auth }));
    // The decisions and the business's money are the owner's only (the APIs refuse staff too; 7D.13-C2 hides the menu item).
    res.json({ user: auth.user, workspace, publicUrl: ENV.publicUrl, market: ENV.market, features: { decisions: decisionsEnabled() && owner, payments: owner && bizPaymentsOn() }, isOwner: owner }); // isOwner: 7D.13-H (calendar set-up controls)
  })
);

/** 7D.1-C: the owner's decisions about the team's upgrades. Off unless OWNER_DECISIONS=on. */
const decisionsOn = (_req: Request, res: Response, next: NextFunction) => (decisionsEnabled() ? next() : res.status(404).json({ error: "not found" }));
core.get("/decisions", requireAuth, ownerOnly, decisionsOn, h((req, res) => res.json({ items: listDecisions(ws(req)) })));
core.post(
  "/decisions/:key",
  requireAuth,
  ownerOnly,
  decisionsOn,
  h((req, res) => {
    const input = z.object({ action: z.enum(["approve", "decline", "later", "choose"]), value: z.string().max(80).optional() }).parse(req.body);
    const r = decide(ws(req), String(req.params.key), input.action, input.value);
    if (!r.ok) return res.status(409).json({ error: tr(req, "decisions.stale") });
    res.json({ ok: true, items: listDecisions(ws(req)) });
  })
);

core.patch(
  "/workspace",
  requireAuth,
  h((req, res) => {
    const text = (max: number) => z.string().trim().max(max).optional();
    const input = z
      .object({
        name: z.string().min(1).max(80),
        business_description: z.string().max(4000),
        locale: LocaleInput.optional(),
        // Privacy details (the business as data controller): owners only.
        legal_name: text(160),
        vat_id: text(40),
        address: text(300),
        privacy_email: z.string().trim().email().or(z.literal("")).optional(),
        privacy_url: z.string().trim().url().max(500).refine((u) => /^https?:/i.test(u)).or(z.literal("")).optional(),
        marketing_consent: z.boolean().optional(),
      })
      .parse(req.body);
    const privacy = PRIVACY_FIELDS.filter((k) => input[k] !== undefined);
    if ((privacy.length || input.marketing_consent !== undefined) && memberRole(req) !== "owner")
      return res.status(403).json({ error: tr(req, "settings.privacy.ownerOnly") });
    const d = db();
    // The name and description go into every agent's instructions, the owner's own included: the owner's.
    const cur = d.prepare("SELECT name, business_description FROM workspaces WHERE id = ?").get(ws(req)) as { name: string; business_description: string };
    if ((input.name !== cur.name || input.business_description !== cur.business_description) && !isOwnerUser(req))
      return res.status(403).json({ error: tr(req, "settings.privacy.ownerOnly") });
    d.prepare("UPDATE workspaces SET name = ?, business_description = ?, locale = coalesce(?, locale) WHERE id = ?").run(
      input.name,
      input.business_description,
      ENV.market ?? input.locale ?? null,
      ws(req)
    );
    for (const k of privacy) d.prepare(`UPDATE workspaces SET ${k} = ? WHERE id = ?`).run(input[k]!, ws(req));
    if (input.marketing_consent !== undefined) d.prepare("UPDATE workspaces SET marketing_consent = ? WHERE id = ?").run(input.marketing_consent ? 1 : 0, ws(req));
    res.json({ ok: true });
  })
);

/** The first steps a new business takes, each done or not, for the dashboard's checklist. */
function onboarding(w: string) {
  const row = db().prepare("SELECT business_description, profile, owner_whatsapp, site_enabled, onboarded_at FROM workspaces WHERE id = ?").get(w) as
    | { business_description: string; profile: string; owner_whatsapp: string; site_enabled: number; onboarded_at: number | null }
    | undefined;
  if (!row) return null;
  const has = (sql: string) => !!db().prepare(sql).get(w);
  return {
    welcomed: row.onboarded_at !== null,
    profile: completeness(parseProfile(row.profile), row.business_description).percent >= 50,
    brand: hasBrandKit(w),
    whatsapp: row.owner_whatsapp !== "",
    team: has("SELECT 1 FROM agents WHERE workspace_id = ? LIMIT 1"),
    site: row.site_enabled === 1,
    google: has("SELECT 1 FROM google_accounts WHERE workspace_id = ? LIMIT 1"),
    customers: has("SELECT 1 FROM conversations WHERE workspace_id = ? AND channel != 'owner_whatsapp' LIMIT 1"),
    // Prepared for a business that started from nothing (starter.ts): the step says the draft is waiting.
    drafts: starterStatus(w).parts,
  };
}

core.get(
  "/overview",
  requireAuth,
  h((req, res) => {
    const w = ws(req);
    const count = (sql: string) => (db().prepare(sql).get(w) as { n: number }).n;
    const since = now() - 30 * 864e5;
    const usage = db()
      .prepare("SELECT coalesce(sum(input_tokens),0) AS input, coalesce(sum(output_tokens),0) AS output, count(*) AS calls FROM usage WHERE workspace_id = ? AND created_at > ?")
      .get(w, since);
    res.json({
      counts: {
        apps: count("SELECT count(*) AS n FROM apps WHERE workspace_id = ?"),
        records: count("SELECT count(*) AS n FROM records WHERE workspace_id = ?"),
        agents: count("SELECT count(*) AS n FROM agents WHERE workspace_id = ?"),
        docs: count("SELECT count(*) AS n FROM docs WHERE workspace_id = ?"),
        conversations: count("SELECT count(*) AS n FROM conversations WHERE workspace_id = ?"),
        outbox: count("SELECT count(*) AS n FROM outbox WHERE workspace_id = ? AND status IN ('pending','failed')"),
        needsHuman: count("SELECT count(*) AS n FROM conversations WHERE workspace_id = ? AND mode = 'human'"),
      },
      usage,
      onboarding: onboarding(w),
      activity: db().prepare("SELECT id, kind, summary, created_at FROM activity WHERE workspace_id = ? ORDER BY id DESC LIMIT 15").all(w),
    });
  })
);

core.get(
  "/activity",
  requireAuth,
  h((req, res) => {
    res.json(db().prepare("SELECT id, kind, summary, agent_id, created_at FROM activity WHERE workspace_id = ? ORDER BY id DESC LIMIT 200").all(ws(req)));
  })
);

// Outbox: messages agents prepared for customers, reviewed by the business.
core.get(
  "/outbox",
  requireAuth,
  h((req, res) => {
    res.json(db().prepare("SELECT * FROM outbox WHERE workspace_id = ? ORDER BY id DESC LIMIT 200").all(ws(req)));
  })
);
core.patch(
  "/outbox/:id",
  requireAuth,
  h((req, res) => {
    const input = z.object({ status: z.enum(["pending", "sent", "discarded", "failed"]), body: z.string().optional() }).parse(req.body);
    // 7D.13: deciding about a waiting message is the owner's (or a granted staff member's), never an API key's.
    res.json(decideOutboxItem(ws(req), Number(req.params.id), actorFromRequest(req), input.status, input.body));
  })
);

/** Sends an approved outbox message through the connected provider (WhatsApp via Twilio, e-mail via Resend). */
core.post(
  "/outbox/:id/send",
  requireAuth,
  h(async (req, res) => {
    const { body } = z.object({ body: z.string().min(1).max(5000).optional() }).parse(req.body ?? {});
    res.json(await approveOutboxItem(ws(req), Number(req.params.id), actorFromRequest(req), body));
  })
);

/**
 * What the AI cost a business: tokens and an estimate in US dollars, by feature.
 * 7D.16-M4, owner decision: "עלויות ה-AI הפנימיות בדולרים יוצגו למנהל המערכת בלבד בשלב זה." Our internal AI
 * cost in dollars is the platform admin's only (it was the owner's): owners, staff and API keys get 403.
 * The admin reads their own business, or another one with ?ws=.
 */
core.get(
  "/usage",
  requireAdmin,
  h((req, res) => {
    const target = typeof req.query.ws === "string" && req.query.ws ? req.query.ws : ws(req);
    res.json(usageReport(target, Math.min(365, Math.max(1, Number(req.query.days) || 30))));
  })
);

/** Grades a conversation against a rubric (our quality evals; counts against the workspace's AI quota). */
core.post(
  "/eval/judge",
  requireAuth,
  h(async (req, res) => {
    const input = z
      .object({ businessFacts: z.string().max(20000), transcript: z.string().min(1).max(40000), must: z.array(z.string().max(500)).max(20), mustNot: z.array(z.string().max(500)).max(20) })
      .parse(req.body);
    const { judge } = await import("../modules/evaljudge");
    res.json(await judge(ws(req), input));
  })
);

/** The owner's WhatsApp line to the team: which of the owner's numbers the team answers as the owner. */
core.get(
  "/owner-line",
  requireAuth,
  h(async (req, res) => {
    const { ownerPhones } = await import("../modules/ownerline");
    const { whatsappSender } = await import("../channels");
    const whatsapp = channelsStatus().whatsapp;
    // The number the owner writes to, so the card can open the chat with Noa in one tap.
    const line = whatsapp ? whatsappSender(ws(req)).replace(/^whatsapp:/, "").replace(/\D/g, "") : "";
    const { ownerCode, ownerOf } = await import("../modules/ownerline");
    const phones = ownerPhones(ws(req));
    // Connected once the owner sent the code from that phone. The code is the owner's alone.
    res.json({ phones, whatsapp, line, code: isOwnerUser(req) ? ownerCode(ws(req)) : "", connected: phones.some((p) => ownerOf(p) === ws(req)) });
  })
);
core.put(
  "/owner-line",
  requireAuth,
  h(async (req, res) => {
    if (memberRole(req) !== "owner") return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { phones } = z.object({ phones: z.array(z.string().max(30)).max(3) }).parse(req.body);
    const { setOwnerPhones } = await import("../modules/ownerline");
    res.json({ phones: setOwnerPhones(ws(req), phones) });
  })
);

/**
 * The owner's personal details for Nirit's calls. Owner only. Sensitive values come back masked: the
 * full values are read only inside a call, never sent to the browser again.
 */
core.get(
  "/owner-profile",
  requireAuth,
  h(async (req, res) => {
    if (memberRole(req) !== "owner") return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { profileView, errandStatus } = await import("../modules/errands");
    res.json({ fields: await profileView(ws(req)), calls: errandStatus(ws(req)) });
  })
);
core.put(
  "/owner-profile",
  requireAuth,
  h(async (req, res) => {
    if (memberRole(req) !== "owner") return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { values } = z.object({ values: z.record(z.string().max(40), z.string().max(600).nullable()) }).parse(req.body);
    const { saveProfile, profileView } = await import("../modules/errands");
    await saveProfile(ws(req), values);
    res.json({ fields: await profileView(ws(req)) });
  })
);
core.delete(
  "/owner-profile",
  requireAuth,
  h(async (req, res) => {
    if (memberRole(req) !== "owner") return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { deleteProfile, profileView } = await import("../modules/errands");
    deleteProfile(ws(req));
    res.json({ fields: await profileView(ws(req)) });
  })
);

/** The morning brief: today's, the on/off setting, and "send it now". */
core.get(
  "/brief",
  requireAuth,
  h(async (req, res) => {
    const { todaysBrief } = await import("../modules/brief");
    const w = db().prepare("SELECT morning_brief FROM workspaces WHERE id = ?").get(ws(req)) as { morning_brief: number };
    res.json({ enabled: !!w.morning_brief, today: todaysBrief(ws(req)) });
  })
);
core.put(
  "/brief",
  requireAuth,
  h((req, res) => {
    if (memberRole(req) !== "owner") return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    db().prepare("UPDATE workspaces SET morning_brief = ? WHERE id = ?").run(enabled ? 1 : 0, ws(req));
    res.json({ enabled });
  })
);
core.post(
  "/brief/now",
  requireAuth,
  long("brief", async (req, res) => {
    if (memberRole(req) !== "owner") return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { sendBrief } = await import("../modules/brief");
    res.json(await sendBrief(ws(req)));
  })
);

/** Speech to text for the microphone in the dashboard chats. */
core.post(
  "/transcribe",
  requireAuth,
  h(async (req, res) => {
    const { base64, mime } = z.object({ base64: z.string().min(1), mime: z.string().max(100) }).parse(req.body);
    // Paid per minute: within the team's allowance and a fair number a day.
    const { canUseTeam, voicePerDay } = await import("../plans");
    if (!canUseTeam(ws(req))) return res.status(402).json({ error: tr(req, "err.planTeamLimit") });
    if (!rateLimit(`stt:${ws(req)}`, 60, 3600e3) || !rateLimit(`stt-day:${ws(req)}`, voicePerDay(ws(req)), 864e5)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    const { transcribe } = await import("../modules/transcribe");
    res.json({ text: await transcribe(Buffer.from(base64, "base64"), mime, workspaceLocale(ws(req)), ws(req)) });
  })
);

/** The team reads its answer aloud (live office). */
core.post(
  "/tts",
  requireAuth,
  h(async (req, res) => {
    const { text, engine, voice, context, niqqud, stability, speed, model, tag } = z
      .object({
        text: z.string().min(1).max(8000),
        engine: z.enum(["openai-tts", "openai-audio", "elevenlabs"]).optional(),
        voice: z.string().max(64).optional(),
        context: z.string().max(2000).optional(),
        niqqud: z.boolean().optional(),
        stability: z.number().min(0).max(1).optional(),
        speed: z.number().min(0.7).max(1.2).optional(),
        model: z.enum(["eleven_v3", "eleven_multilingual_v2", "eleven_flash_v2_5", "eleven_turbo_v2_5"]).optional(),
        tag: z.string().max(60).optional(),
      })
      .parse(req.body);
    // Paid per character: within the team's allowance, a fair amount an hour and a day, and answers
    // read aloud are short (the voice lab may test longer texts).
    const { canUseTeam, voicePerDay } = await import("../plans");
    if (!canUseTeam(ws(req))) return res.status(402).json({ error: tr(req, "err.planTeamLimit") });
    if (!req.auth!.user?.isAdmin && text.length > 2500) return res.status(400).json({ error: tr(req, "err.invalidInput") });
    if (!rateLimit(`tts:${ws(req)}`, 120, 3600e3) || !rateLimit(`tts-day:${ws(req)}`, voicePerDay(ws(req)), 864e5)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    const { speak } = await import("../modules/tts");
    // The voice account is shared by every business: choosing engine, voice or model is for the
    // platform's own voice lab (admins); everyone else hears the default voice.
    const lab = req.auth!.user?.isAdmin ? { engine, voice, context, niqqud, stability, speed, model, tag } : {};
    // The owner's cloned voice says only what the owner asks for: the rest of the team hears the default voice.
    res.type("audio/mpeg").send(await speak(text, workspaceLocale(ws(req)), { ...lab, workspaceId: isOwnerUser(req) ? ws(req) : undefined }));
  })
);

/** Voices to choose from (ElevenLabs library and cloned voices, when connected). */
core.get(
  "/tts/voices",
  requireAdmin,
  h(async (_req, res) => {
    const { elevenlabsVoices, OPENAI_VOICES } = await import("../modules/tts");
    res.json({ openai: OPENAI_VOICES, elevenlabs: await elevenlabsVoices() });
  })
);

/** The ElevenLabs public library (owners only): find native voices and add one to the account. */
core.get(
  "/tts/library",
  requireAuth,
  h(async (req, res) => {
    if (!req.auth!.user?.isAdmin) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { elevenlabsLibrary } = await import("../modules/tts");
    res.json(await elevenlabsLibrary(String(req.query.language ?? workspaceLocale(ws(req))).slice(0, 5), req.query.gender ? String(req.query.gender).slice(0, 10) : undefined));
  })
);
core.post(
  "/tts/library/add",
  requireAuth,
  h(async (req, res) => {
    if (!req.auth!.user?.isAdmin) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { ownerId, voiceId, name } = z.object({ ownerId: z.string().max(100), voiceId: z.string().max(100), name: z.string().max(80) }).parse(req.body);
    const { elevenlabsAdd } = await import("../modules/tts");
    res.json({ id: await elevenlabsAdd(ownerId, voiceId, name) });
  })
);

/** Phone answering: the business's own number, bought and connected in one click (owners). */
core.get(
  "/phone",
  requireAuth,
  h(async (req, res) => res.json((await import("../modules/phoneNumbers")).phoneStatus(ws(req))))
);
core.post(
  "/phone/activate",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const m = await import("../modules/phoneNumbers");
    await m.activatePhone(ws(req));
    res.json(m.phoneStatus(ws(req)));
  })
);
core.delete(
  "/phone",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const m = await import("../modules/phoneNumbers");
    await m.deactivatePhone(ws(req));
    res.json(m.phoneStatus(ws(req)));
  })
);

/** Owners: delete the business and all its data. The business name must be typed to confirm. */
core.post(
  "/account/delete",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    // Deleting the business is the primary owner's alone.
    const { isPrimaryOwner } = await import("./team");
    if (!isPrimaryOwner(req)) return res.status(403).json({ error: tr(req, "err.primaryOnly") });
    const { confirm } = z.object({ confirm: z.string().max(200) }).parse(req.body);
    const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws(req)) as { name: string };
    if (confirm.trim() !== w.name.trim()) return res.status(400).json({ error: tr(req, "account.deleteMismatch") });
    // Charges stop first. If the payment provider can't be reached, nothing is deleted: the owner tries
    // again rather than keep paying for a business that is gone.
    try {
      await (await import("../modules/deleteAccount")).closeBusiness(ws(req), req.auth!.user!.id);
    } catch (e) {
      console.error("delete: stop charges", (e as Error).message);
      return res.status(502).json({ error: tr(req, "err.tryAgainLater") });
    }
    endSession(req, res);
    res.json({ ok: true });
  })
);

/** What the team remembers about the owner's preferences. */
core.get(
  "/memories",
  requireAuth,
  h(async (req, res) => {
    const { listMemories } = await import("../modules/memory");
    // The owner's own notes: staff see none.
    res.json(isOwnerUser(req) ? listMemories(ws(req)) : []);
  })
);
core.post(
  "/memories",
  requireAuth,
  ownerOnly,
  h(async (req, res) => {
    const { text } = z.object({ text: z.string().min(3).max(300) }).parse(req.body);
    const { addMemory, listMemories } = await import("../modules/memory");
    addMemory(ws(req), text);
    res.json(listMemories(ws(req)));
  })
);
core.delete(
  "/memories/:id",
  requireAuth,
  ownerOnly,
  h(async (req, res) => {
    const { deleteMemory, listMemories } = await import("../modules/memory");
    deleteMemory(ws(req), Number(req.params.id));
    res.json(listMemories(ws(req)));
  })
);

core.get("/channels", requireAuth, (_req, res) => res.json(channelsStatus()));

core.get("/approvals", requireAuth, h((req, res) => res.json(getApprovals(ws(req)))));

// The pause switch: everything back to people, and on again. Any team member may pause (it only
// stops things); switching back on is the owner's.
core.get("/pause", requireAuth, h((req, res) => res.json({ paused: isPaused(ws(req)), pausedAt: pausedAt(ws(req)) })));
core.post(
  "/pause",
  requireAuth,
  h((req, res) => {
    const { paused } = z.object({ paused: z.boolean() }).parse(req.body);
    if (!paused && !isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json(setPaused(ws(req), paused, req.auth?.user?.name || ""));
  })
);
core.put(
  "/approvals",
  requireAuth,
  ownerOnly,
  h((req, res) => {
    const rules = z
      .object({ messages: z.enum(["approve", "auto"]), bookings: z.enum(["auto", "approve"]), reminders: z.enum(["approve", "auto"]) })
      .parse(req.body);
    res.json(saveApprovals(ws(req), rules));
  })
);

// API keys for the REST API (Authorization: Bearer <key>).
core.get(
  "/keys",
  requireAuth,
  h((req, res) => {
    if (!isOwnerUser(req)) return res.json([]);
    res.json(db().prepare("SELECT id, name, prefix, created_at FROM api_keys WHERE workspace_id = ? ORDER BY created_at DESC").all(ws(req)));
  })
);
core.post(
  "/keys",
  requireAuth,
  h(async (req, res) => {
    if (req.auth!.via !== "session") return res.status(403).json({ error: tr(req, "err.uiOnly") });
    // A key outlives a member's removal, so only an owner makes them.
    const role = (db().prepare("SELECT role FROM members WHERE workspace_id = ? AND user_id = ?").get(ws(req), req.auth!.user!.id) as { role: string } | undefined)?.role;
    if (role !== "owner") return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { needVerified } = await import("../modules/emailVerify");
    if (!(await needVerified(req, res))) return;
    const { name } = z.object({ name: z.string().min(1).max(60) }).parse(req.body);
    res.json(createApiKey(ws(req), name, req.auth!.user!.id));
  })
);
core.delete(
  "/keys/:id",
  requireAuth,
  h((req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    db().prepare("DELETE FROM api_keys WHERE id = ? AND workspace_id = ?").run(req.params.id, ws(req));
    res.json({ ok: true });
  })
);

// Platform admin: the numbers at a glance (this market).
core.get(
  "/admin/stats",
  requireAdmin,
  h(async (_req, res) => res.json((await import("../modules/adminStats")).adminStats()))
);
/** A fault on a customer's page that came to us because nothing was left for it there: the designer puts it right, on us. */
core.post(
  "/admin/site-fault/:id/fix",
  requireAdmin,
  h(async (req, res) => {
    (await import("../modules/atelier/job")).putRightOnUs(Number(req.params.id) || 0);
    res.json((await import("../modules/adminStats")).adminStats());
  })
);
// 7D.13 E: model cost per business, agent and task type for a month (UTC), measured vs estimated. Admin: every
// business. 7D.16-M4 (owner decision, see /usage): /costs is the admin's too (one business: their own, or ?ws=);
// owners and staff no longer get our dollar cost. What the owner sees is the quota usage (/meters, /plan).
const costMonth = (q: unknown) => (typeof q === "string" && /^\d{4}-\d{2}$/.test(q) ? q : new Date().toISOString().slice(0, 7));
core.get(
  "/admin/costs",
  requireAdmin,
  h(async (req, res) => res.json((await import("../modules/economy/costReport")).costReport({ month: costMonth(req.query.month) })))
);
core.get(
  "/costs",
  requireAdmin,
  h(async (req, res) =>
    res.json((await import("../modules/economy/costReport")).costReport({ month: costMonth(req.query.month), ws: typeof req.query.ws === "string" && req.query.ws ? req.query.ws : ws(req) }))
  )
);
// The other market's numbers on the same admin page: each server asks the other with a shared secret
// (ADMIN_PEER_URL, ADMIN_PEER_TOKEN, the same token on both). Only the numbers and business names cross, no e-mails or customer data.
const peerToken = () => {
  const t = process.env.ADMIN_PEER_TOKEN ?? "";
  return t.length >= 32 ? t : "";
};
function peerAuthorized(req: Request) {
  if (!rateLimit(`peer:${ipBucket(req.ip)}`, 30, 600e3)) return false;
  const given = (req.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const want = peerToken();
  return Boolean(want) && given.length === want.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want));
}
core.get(
  "/admin/stats/peer",
  requireAdmin,
  h(async (_req, res) => {
    const url = (process.env.ADMIN_PEER_URL ?? "").replace(/\/+$/, "");
    if (!url.startsWith("https://") || !peerToken()) return res.json({ available: false });
    try {
      const r = await fetch(`${url}/api/peer/stats`, { headers: { authorization: `Bearer ${peerToken()}` }, signal: AbortSignal.timeout(8000), redirect: "error" });
      if (!r.ok) return res.json({ available: true, error: `HTTP ${r.status}` });
      res.json({ available: true, stats: await r.json() });
    } catch (e) {
      res.json({ available: true, error: (e as Error).name === "TimeoutError" ? "timeout" : "unreachable" });
    }
  })
);
core.get(
  "/peer/stats",
  h(async (req, res) => {
    if (!peerAuthorized(req)) return res.status(401).end();
    res.json((await import("../modules/adminStats")).adminStats());
  })
);
// 7D.14-T6: read only. What each pending product decision would change for each business (or ?ws=one).
core.get(
  "/admin/decisions/preview",
  requireAdmin,
  h(async (req, res) => {
    const p = await import("../decisionPreview");
    const one = typeof req.query.ws === "string" ? req.query.ws : "";
    if (one && !db().prepare("SELECT 1 FROM workspaces WHERE id = ?").get(one)) return res.status(404).json({ error: "not found" });
    res.json(one ? p.previewBusiness(one) : p.previewAll());
  })
);
// Platform admin: our own test accounts (addresses @example.com), which skew the numbers.
core.get(
  "/admin/test-accounts",
  requireAdmin,
  h(async (_req, res) => res.json((await import("../modules/deleteAccount")).testBusinesses().map((b) => b.name)))
);
core.post(
  "/admin/test-accounts/delete",
  requireAdmin,
  h(async (_req, res) => res.json(await (await import("../modules/deleteAccount")).deleteTestAccounts()))
);
core.post(
  "/admin/test-accounts/delete-peer",
  requireAdmin,
  h(async (_req, res) => {
    const url = (process.env.ADMIN_PEER_URL ?? "").replace(/\/+$/, "");
    if (!url.startsWith("https://") || !peerToken()) return res.json({ available: false });
    const r = await fetch(`${url}/api/peer/test-accounts/delete`, { method: "POST", headers: { authorization: `Bearer ${peerToken()}` }, signal: AbortSignal.timeout(60000), redirect: "error" }).catch(() => null);
    res.json(r?.ok ? { available: true, ...(await r.json()) } : { available: true, error: r ? `HTTP ${r.status}` : "unreachable" });
  })
);
core.post(
  "/peer/test-accounts/delete",
  h(async (req, res) => {
    if (!peerAuthorized(req)) return res.status(401).end();
    res.json(await (await import("../modules/deleteAccount")).deleteTestAccounts());
  })
);
// Platform admin: all client workspaces.
core.get(
  "/admin/workspaces",
  requireAdmin,
  h((_req, res) => {
    res.json(
      db()
        .prepare(
          `SELECT w.id, w.name, w.plan, w.locale, w.whatsapp_from, w.trial_ends_at, w.created_at, w.site_owned,
            EXISTS (SELECT 1 FROM site_pages p WHERE p.workspace_id = w.id AND p.status = 'live') AS site,
            (SELECT group_concat(u.email) FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = w.id) AS emails,
            (SELECT count(*) FROM apps a WHERE a.workspace_id = w.id) AS apps,
            (SELECT count(*) FROM agents g WHERE g.workspace_id = w.id) AS agents,
            (SELECT coalesce(sum(input_tokens + output_tokens),0) FROM usage x WHERE x.workspace_id = w.id) AS tokens
           FROM workspaces w WHERE w.kind != 'bench' ORDER BY w.created_at DESC`
        )
        .all()
    );
  })
);
// Platform admin: what the providers we pay for have left (ElevenLabs), and the domains' places.
core.get(
  "/admin/providers",
  requireAdmin,
  h(async (_req, res) => {
    let eleven: Record<string, unknown> | null = null;
    if (process.env.ELEVENLABS_API_KEY) {
      try {
        const r = await fetch("https://api.elevenlabs.io/v1/user/subscription", { headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY }, signal: AbortSignal.timeout(8000) });
        const s = (await r.json()) as Record<string, unknown>;
        eleven = r.ok
          ? { tier: s.tier, status: s.status, used: s.character_count, limit: s.character_limit, resetsAt: typeof s.next_character_count_reset_unix === "number" ? s.next_character_count_reset_unix * 1000 : null }
          : { error: r.status };
      } catch (e) {
        eleven = { error: (e as Error).message };
      }
    }
    const { railwayReady } = await import("../modules/domains");
    const domains = db().prepare("SELECT w.name AS business, d.host, d.status, d.started_at FROM site_domains d JOIN workspaces w ON w.id = d.workspace_id ORDER BY d.started_at DESC").all();
    // Provider models with a shutdown date that today's settings still use: warned from 30 days before (settings only, no call).
    const continuity = (await import("../modules/continuity/retirements")).continuityReport().filter((r) => r.inUse && r.status !== "ok");
    res.json({ elevenlabs: eleven, domains: { auto: railwayReady(), limit: Number(process.env.DOMAIN_LIMIT || 18), list: domains }, continuity });
  })
);
core.get(
  "/admin/own-numbers",
  requireAdmin,
  h(async (_req, res) => res.json((await import("../modules/ownNumber")).openRequests()))
);
core.patch(
  "/admin/workspaces/:id",
  requireAdmin,
  h(async (req, res) => {
    const input = z
      .object({ plan: z.enum(PLAN_KEYS).optional(), whatsapp_from: z.string().regex(/^(\+\d{7,15})?$/).optional(), trial_days: z.number().int().min(0).max(365).optional(), site_owned: z.boolean().optional() })
      .parse(req.body);
    if (input.plan) db().prepare("UPDATE workspaces SET plan = ? WHERE id = ?").run(input.plan, req.params.id);
    if (input.whatsapp_from !== undefined) db().prepare("UPDATE workspaces SET whatsapp_from = ? WHERE id = ?").run(input.whatsapp_from, req.params.id);
    if (input.whatsapp_from) (await import("../modules/ownNumber")).senderSet(req.params.id, input.whatsapp_from);
    // Pilot businesses get a longer trial: set its end N days from now.
    if (input.trial_days !== undefined) db().prepare("UPDATE workspaces SET trial_ends_at = ? WHERE id = ?").run(now() + input.trial_days * 864e5, req.params.id);
    // The files of their site were paid for: from now on they are theirs to take.
    if (input.site_owned !== undefined) await (await import("../modules/siteFiles")).giveFiles(req.params.id, input.site_owned);
    res.json({ ok: true });
  })
);

/** The caller's role in the current workspace (API keys act as the workspace: no role). */
function memberRole(req: Request) {
  const user = req.auth?.user;
  if (!user) return null;
  return (db().prepare("SELECT role FROM members WHERE user_id = ? AND workspace_id = ?").get(user.id, ws(req)) as { role: string } | undefined)?.role ?? null;
}

// The business's own WhatsApp number (the "ownNumber" add-on).
core.get(
  "/own-number",
  requireAuth,
  h(async (req, res) => res.json((await import("../modules/ownNumber")).ownNumberStatus(ws(req))))
);
core.post(
  "/own-number",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: "owner only" });
    const { OwnNumberInput, requestOwnNumber } = await import("../modules/ownNumber");
    res.json(requestOwnNumber(ws(req), OwnNumberInput.parse(req.body)));
  })
);
core.delete(
  "/own-number",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { cancelOwnNumber, ownNumberStatus } = await import("../modules/ownNumber");
    cancelOwnNumber(ws(req));
    res.json(ownNumberStatus(ws(req)));
  })
);

// The owner's own voice (the "voiceClone" add-on).
core.get(
  "/voice-clone",
  requireAuth,
  h(async (req, res) => res.json((await import("../modules/voiceClone")).voiceCloneStatus(ws(req))))
);
core.post(
  "/voice-clone",
  requireAuth,
  long("voice", async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const b = z.object({ audio: z.string().max(15_000_000), mime: z.string().max(80), consent: z.literal(true) }).parse(req.body);
    if (!rateLimit(`clone:${ws(req)}`, 5, 24 * 3600e3)) return res.status(429).json({ error: tr(req, "err.invalidInput") });
    const { createClone } = await import("../modules/voiceClone");
    res.json(await createClone(ws(req), { audio: Buffer.from(b.audio, "base64"), mime: b.mime, consent: true, userId: req.auth?.user?.id, ip: req.ip }));
  })
);
core.post(
  "/voice-clone/preview",
  requireAuth,
  h(async (req, res) => {
    if (!rateLimit(`clonepv:${ws(req)}`, 30, 3600e3)) return res.status(429).json({ error: tr(req, "err.invalidInput") });
    const { speak } = await import("../modules/tts");
    const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws(req)) as { name: string };
    res.type("audio/mpeg").send(await speak(wsText(ws(req), "voiceClone.sample", { business: w.name }), workspaceLocale(ws(req)), { workspaceId: ws(req), niqqud: false }));
  })
);
core.delete(
  "/voice-clone",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json(await (await import("../modules/voiceClone")).deleteClone(ws(req)));
  })
);
// 7D.16 M1: model and picture calls sent with an unknown outcome (a timeout, a broken stream) keep their worst case in
// the budget until resolved. The admin lists them and closes one with what is now known: usage data ("usage"), a
// provider bill ("provider_bill", also recorded as the verified amount) or a decision ("admin"). Internal dollars:
// admin only.
core.get(
  "/admin/costs/unknown",
  requireAdmin,
  h(async (_req, res) => res.json({ calls: (await import("../modules/economy/budget")).unknownCalls() }))
);
core.post(
  "/admin/costs/unknown/:id/resolve",
  requireAdmin,
  h(async (req, res) => {
    const b = (req.body ?? {}) as { costUsd?: unknown; source?: unknown; note?: unknown };
    const cost = Number(b.costUsd);
    if (typeof b.costUsd !== "number" || !Number.isFinite(cost) || cost < 0 || cost > 1000) return res.status(400).json({ error: tr(req, "err.invalidInput") });
    if (b.source !== "usage" && b.source !== "provider_bill" && b.source !== "admin") return res.status(400).json({ error: tr(req, "err.invalidInput") });
    const B = await import("../modules/economy/budget");
    try {
      B.resolveUnknown(String(req.params.id), { costUsd: cost, source: b.source, by: req.auth!.user?.email ?? "admin", note: typeof b.note === "string" ? b.note.slice(0, 120) : undefined });
    } catch {
      return res.status(409).json({ error: tr(req, "err.invalidInput") });
    }
    res.json({ ok: true });
  })
);
