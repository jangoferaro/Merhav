import crypto from "node:crypto";
import { sniffImage } from "../modules/studio";
import { isOwner, teamLead } from "../modules/ownerline";
import { withdrawFollowups } from "../approvals";
import express, { Router } from "express";
import { z } from "zod";
import { db, now, newId, logActivity } from "../db";
import { ipBucket, rateLimit } from "../auth";
import { createRecord, findEntity, getAppBySlug } from "../modules/apps";
import { appendMessages, findOrCreateConversation, emailHookKey, getAgent, getAgentByToken, loadHistory, runAgentTurn, toChatView } from "../modules/agents";
import { errorForPerson, friendlyError } from "../llm";
import { brandFor } from "../../shared/brand";
import { reqLocale, tr, workspaceLocale, wsText } from "../locale";
import { h, serial, sse } from "./util";
import { DOC_MIMES } from "../modules/ownerDocs";
import { UserError } from "../errors";
import { ENV } from "../env";
import { translate } from "../../shared/i18n";
import { deliverPending, markReadTyping, noteInbound, sendWhatsApp, validTwilioRequest, waCreds, whatsappFormat } from "../channels";
import { conversationMode, storeWhileHuman } from "../modules/handoff";
import { workspaceByBookingToken } from "../modules/booking";
import { workspacePlan } from "../plans";
import { checkSite } from "../modules/siteCheck";
import { askHer, roomToday, seeSite, seeTold, Told } from "../modules/seeHer";
import { marketingConsentText, privacyNotice, publicPrivacy, recordConsent, workspacePrivacy } from "../privacy";

/** Everything here is reachable without logging in. */
export const pub = Router();
pub.use("/api/public", express.json({ limit: "1mb" }));

/**
 * The free business check on the landing page: reads a few pages of the visitor's site and says what
 * we understood and where customers go unanswered. A few per visitor and a daily ceiling for everyone,
 * because each check reads a stranger's site and costs an AI call.
 */
pub.post(
  "/api/public/site-check",
  h(async (req, res) => {
    const { url } = z.object({ url: z.string().trim().min(3).max(300) }).parse(req.body);
    const ip = ipBucket(req.ip);
    if (!rateLimit(`sitecheck:${ip}`, 4, 3600e3) || !rateLimit(`sitecheck-day:${ip}`, 10, 864e5)) return res.status(429).json({ error: tr(req, "siteCheck.err.tooMany") });
    if (!rateLimit("sitecheck-all", 150, 864e5)) return res.status(429).json({ error: tr(req, "siteCheck.err.busy") });
    res.json(await checkSite(url, reqLocale(req)));
  })
);

/**
 * "See her answer" on the home page: the visitor's own business, read from its site or told in three lines, and
 * her answer to one of its customers. Limits per visitor, and a daily ceiling in dollars for everyone together.
 */
pub.post(
  "/api/public/see-her",
  h(async (req, res) => {
    const b = z.union([z.object({ url: z.string().trim().min(3).max(300) }), z.object({ told: Told })]).parse(req.body);
    const ip = ipBucket(req.ip);
    if (!rateLimit(`seeher:${ip}`, 4, 3600e3) || !rateLimit(`seeher-day:${ip}`, 8, 864e5)) return res.status(429).json({ error: tr(req, "seeHer.err.tooMany") });
    if (!rateLimit("seeher-all", 150, 864e5) || !roomToday()) return res.status(429).json({ error: tr(req, "seeHer.err.busy") });
    res.json("url" in b ? await seeSite(b.url, reqLocale(req)) : await seeTold(b.told, reqLocale(req)));
  })
);
pub.post(
  "/api/public/see-her/:id",
  h(async (req, res) => {
    const { text } = z.object({ text: z.string().trim().min(1).max(400) }).parse(req.body);
    if (!rateLimit(`seeher-say:${ipBucket(req.ip)}`, 40, 864e5)) return res.status(429).json({ error: tr(req, "seeHer.err.tooMany") });
    if (!roomToday()) return res.status(429).json({ error: tr(req, "seeHer.err.busy") });
    res.json(await askHer(req.params.id, text));
  })
);

pub.get(
  "/api/public/apps/:slug",
  h((req, res) => {
    const app = getAppBySlug(req.params.slug);
    if (!app || !app.published) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json({
      locale: workspaceLocale(app.workspace_id),
      name: app.spec.name,
      description: app.spec.description,
      color: app.spec.color,
      intro: app.spec.publicIntro,
      privacy: publicPrivacy(app.workspace_id, `/privacy/a/${app.slug}`),
      // The board/status field is internal: visitors don't see it.
      forms: app.spec.entities
        .filter((e) => e.publicForm)
        .map((e) => ({ key: e.key, name: e.name, singular: e.singular, fields: e.fields.filter((f) => f.key !== e.boardField) })),
    });
  })
);

pub.post(
  "/api/public/apps/:slug/:entity",
  h((req, res) => {
    const app = getAppBySlug(req.params.slug);
    if (!app || !app.published) return res.status(404).json({ error: "not found" });
    if (!rateLimit(`form:${ipBucket(req.ip)}`, 20, 3600e3)) return res.status(429).json({ error: wsText(app.workspace_id, "server.tooManySubmissions") });
    const entity = findEntity(app.spec, req.params.entity);
    if (!entity?.publicForm) return res.status(404).json({ error: wsText(app.workspace_id, "server.formUnavailable") });
    const data = z.record(z.string(), z.unknown()).parse(req.body);
    // The optional marketing box travels next to the fields, never into the record.
    const consent = z.object({ marketing: z.boolean().optional() }).catch({}).parse(data._consent ?? {});
    delete data._consent;
    // Visitors can't set the internal status: new submissions start at its first stage.
    const board = entity.fields.find((f) => f.key === entity.boardField);
    if (board) data[board.key] = board.options[0];
    // 7D.12: the same form sent again a moment later is the same lead (not created or announced twice);
    // a consent answer given with it is still kept as proof, on that one record.
    const rec = createRecord(app.workspace_id, app.id, entity, data, "public_form", { dedupeMs: 10 * 60e3 });
    // Proof of consent, only when the box was actually shown (it is off unless the owner turned it on).
    if (workspacePrivacy(app.workspace_id).marketing_consent)
      recordConsent({
        workspaceId: app.workspace_id,
        appId: app.id,
        recordId: rec.id,
        purpose: "marketing",
        granted: consent.marketing === true,
        text: marketingConsentText(app.workspace_id),
        ip: req.ip,
        userAgent: req.get("user-agent"),
      });
    if (!("duplicate" in rec)) logActivity(app.workspace_id, "form", wsText(app.workspace_id, "activity.formReceived", { singular: entity.singular, app: app.name }), { appId: app.id, id: rec.id });
    res.json({ ok: true });
  })
);

pub.get(
  "/api/public/agents/:token",
  h((req, res) => {
    const a = getAgentByToken(req.params.token);
    if (!a || !a.widget_enabled) return res.status(404).json({ error: tr(req, "err.notFound") });
    const w = db().prepare("SELECT name, locale FROM workspaces WHERE id = ?").get(a.workspace_id) as { name: string; locale: string };
    res.json({
      name: a.name,
      business: w.name,
      greeting: a.greeting,
      brand: brandFor(w.locale).name,
      branding: !workspacePlan(a.workspace_id).limits.removeBranding,
      locale: workspaceLocale(a.workspace_id),
      ai_disclosure: aiDisclosure(a),
      privacy_url: publicPrivacy(a.workspace_id, `/privacy/w/${a.public_token}`).url,
    });
  })
);

pub.get(
  "/api/public/agents/:token/history",
  h((req, res) => {
    const a = getAgentByToken(req.params.token);
    const visitor = String(req.query.visitor ?? "");
    if (!a || !a.widget_enabled || visitor.length < 8) return res.json({ messages: [], mode: "ai" });
    const c = db()
      .prepare("SELECT id FROM conversations WHERE agent_id = ? AND channel = 'widget' AND external_id = ? AND updated_at > ? ORDER BY updated_at DESC LIMIT 1")
      .get(a.id, visitor, now() - 864e5) as { id: string } | undefined;
    res.json({ messages: c ? toChatView(loadHistory(c.id)) : [], mode: c ? conversationMode(c.id) : "ai" });
  })
);

pub.post(
  "/api/public/agents/:token/chat",
  h(async (req, res) => {
    const { message, visitor, image } = z
      .object({ message: z.string().min(1).max(2000), visitor: z.string().min(8).max(64), image: z.object({ base64: z.string().max(1_000_000) }).optional() })
      .parse(req.body);
    // A photo from the customer (resized in the browser): only real JPEG/PNG/WebP bytes are accepted.
    const photo = image ? Buffer.from(image.base64, "base64") : null;
    const photoMime = photo ? sniffImage(photo) : null;
    const images = photo && photoMime ? [{ mime: photoMime, base64: image!.base64 }] : undefined;
    const agent = getAgentByToken(req.params.token);
    if (!agent || !agent.widget_enabled) return res.status(404).json({ error: tr(req, "err.notFound") });
    if (!rateLimit(`widget:${ipBucket(req.ip)}`, 40, 3600e3)) return res.status(429).json({ error: wsText(agent.workspace_id, "server.tooManyMessages") });
    // And per business, whoever sends: many addresses together can't use up its monthly AI allowance.
    // A day's anonymous messages are a share of the month's replies (a flood one day leaves the rest of
    // the month for real customers), and new visitors an hour are bounded too.
    const { workspacePlan } = await import("../plans");
    const monthly = workspacePlan(agent.workspace_id).limits.aiReplies;
    const perDay = Math.max(30, Math.round(monthly * 0.15));
    const perHour = Math.min(Number(process.env.WIDGET_PER_BUSINESS_HOUR || 300), Math.max(15, Math.round(perDay / 3)));
    if (!rateLimit(`widget-ws:${agent.workspace_id}`, perHour, 3600e3) || !rateLimit(`widget-ws-day:${agent.workspace_id}`, perDay, 864e5))
      return res.status(429).json({ error: wsText(agent.workspace_id, "server.tooManyMessages") });
    const known = db().prepare("SELECT 1 FROM conversations WHERE workspace_id = ? AND channel = 'widget' AND external_id = ?").get(agent.workspace_id, visitor);
    if (!known && !rateLimit(`widget-new:${agent.workspace_id}`, 60, 3600e3)) return res.status(429).json({ error: wsText(agent.workspace_id, "server.tooManyMessages") });
    const convId = findOrCreateConversation(agent.workspace_id, agent.id, "agent", "widget", visitor, message);
    const out = sse(res);
    try {
      await serial(convId, async () => {
        // A person is handling this conversation: keep the message for them, no AI reply.
        if (conversationMode(convId) !== "ai") {
          storeWhileHuman(agent.workspace_id, convId, message);
          out.send({ type: "handoff" });
          return;
        }
        const result = await runAgentTurn({
          agent,
          channel: "widget",
          history: loadHistory(convId),
          userText: message,
          images,
          conversationId: convId,
          onEvent: (e) => e.type === "text" && out.send(e),
        });
        appendMessages(convId, result.appended);
        if (conversationMode(convId) !== "ai") out.send({ type: "handoff" });
      });
      out.send({ type: "done" });
    } catch (e) {
      console.error(e);
      out.send({ type: "error", error: wsText(agent.workspace_id, "server.somethingWrong") });
    }
    out.end();
  })
);

/** Privacy notice of the business behind a public form or a chat widget. */
pub.get(
  "/api/public/privacy/:kind(app|agent|booking)/:id",
  h((req, res) => {
    let workspaceId: string | undefined;
    if (req.params.kind === "app") {
      const app = getAppBySlug(req.params.id);
      if (app?.published) workspaceId = app.workspace_id;
    } else if (req.params.kind === "booking") {
      workspaceId = workspaceByBookingToken(req.params.id) ?? undefined;
    } else {
      const a = getAgentByToken(req.params.id);
      if (a?.widget_enabled) workspaceId = a.workspace_id;
    }
    if (!workspaceId) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json(privacyNotice(workspaceId));
  })
);

/** The sentence that tells a customer they are talking with an AI assistant, in the business language. */
function aiDisclosure(agent: { workspace_id: string }) {
  const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(agent.workspace_id) as { name: string };
  return wsText(agent.workspace_id, "server.aiDisclosure", { business: w.name });
}


/** The first photo, voice note or file of an incoming WhatsApp message, downloaded from Twilio (max 15 MB). */
async function whatsappMedia(params: Record<string, string>): Promise<{ kind: "audio" | "image" | "document"; mime: string; data: Buffer } | null> {
  if (!Number(params.NumMedia) || !params.MediaUrl0) return null;
  const mime = String(params.MediaContentType0 ?? "").toLowerCase().split(";")[0].trim();
  const kind = mime.startsWith("audio/") ? "audio" : /^image\/(jpeg|png|webp|gif)$/.test(mime) ? "image" : DOC_MIMES[mime] ? "document" : null;
  if (!kind || !/^https:\/\/api\.twilio\.com\//.test(params.MediaUrl0)) return null;
  try {
    const auth = Buffer.from(`${waCreds().sid}:${waCreds().token}`).toString("base64");
    const r = await fetch(params.MediaUrl0, { headers: { authorization: `Basic ${auth}` }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) return null;
    const data = Buffer.from(await r.arrayBuffer());
    return data.length <= 15 * 1024 * 1024 ? { kind, mime, data } : null;
  } catch {
    return null;
  }
}

/**
 * WhatsApp through Twilio: set the number's "A message comes in" webhook to
 * POST {PUBLIC_URL}/hooks/whatsapp/<agent public token>.
 */
pub.post(
  "/hooks/whatsapp/:token",
  express.urlencoded({ extended: false }),
  h(async (req, res) => {
    const agent = getAgentByToken(req.params.token);
    if (!agent) return res.status(404).end();
    // With TWILIO_AUTH_TOKEN set, only requests signed by Twilio are answered.
    const fullUrl = (ENV.publicUrl || `${req.protocol}://${req.get("host")}`) + req.originalUrl;
    if (!validTwilioRequest(fullUrl, req.body as Record<string, string>, req.get("X-Twilio-Signature"), waCreds().token)) return res.status(403).end();
    const from = String(req.body.From ?? "");
    const to = String(req.body.To ?? "") || undefined;
    const params = { ...(req.body as Record<string, string>) };
    if (!from || (!params.Body && !Number(params.NumMedia))) return res.type("text/xml").send("<Response/>");
    if (!rateLimit(`wa:${from}`, 60, 3600e3)) return res.type("text/xml").send("<Response/>");
    const origin = ENV.publicUrl || `${(req.get("x-forwarded-proto") ?? req.protocol).split(",")[0]}://${req.get("host")}`;
    if (!(waCreds().sid && waCreds().token)) {
      // Without API credentials the answer can only go back in this response (text only).
      const texts: string[] = [];
      await answerWhatsApp(agent, from, to, params, origin, async (text) => void (text && texts.push(text))).catch((e) => console.error("whatsapp:", (e as Error).message));
      const body = texts.map((t) => `<Message>${xmlEsc(t.slice(0, 1500))}</Message>`).join("");
      return res.type("text/xml").send(`<Response>${body}</Response>`);
    }
    // Twilio waits 15 seconds at most, and a team answer can take longer: acknowledge now,
    // answer through the API when ready.
    res.type("text/xml").send("<Response/>");
    answerKept(agent, from, to, params, origin);
  })
);

/**
 * The platform's own WhatsApp number (the team line every owner writes to): set its "A message comes
 * in" webhook to POST {PUBLIC_URL}/hooks/whatsapp. The sender's number finds the business (the owner's
 * WhatsApp in Settings); anyone else gets a short note on how to connect.
 */
pub.post(
  "/hooks/whatsapp",
  express.urlencoded({ extended: false }),
  h(async (req, res) => {
    const fullUrl = (ENV.publicUrl || `${req.protocol}://${req.get("host")}`) + req.originalUrl;
    if (!validTwilioRequest(fullUrl, req.body as Record<string, string>, req.get("X-Twilio-Signature"), waCreds().token)) return res.status(403).end();
    const from = String(req.body.From ?? "");
    const to = String(req.body.To ?? "") || undefined;
    const params = { ...(req.body as Record<string, string>) };
    if (!from || (!params.Body && !Number(params.NumMedia))) return res.type("text/xml").send("<Response/>");
    if (!rateLimit(`wa:${from}`, 60, 3600e3)) return res.type("text/xml").send("<Response/>");
    const { ownerUnverified, teamLead, workspaceByOwnerPhone } = await import("../modules/ownerline");
    const ws = workspaceByOwnerPhone(from, String(params.Body ?? ""));
    const lead = ws ? teamLead(ws) : null;
    if (ws && !lead) {
      // The owner verified their number during the first questions, while the team is still being built:
      // a short "got it", and the window is open for "your business is ready".
      if (to) noteInbound(from, to);
      return res.type("text/xml").send(`<Response><Message>${xmlEsc(wsText(ws, "wa.verifiedBuilding", { name: ((db().prepare("SELECT u.name FROM users u JOIN members m ON m.user_id = u.id WHERE m.workspace_id = ? AND m.role = 'owner' LIMIT 1").get(ws) as { name: string } | undefined)?.name ?? "").split(" ")[0] }).replace(/ ,/, ","))}</Message></Response>`);
    }
    // A personal account's first message (the code): a hello from the assistant, instead of a reply to the code.
    if (ws && lead && /🔑\s*\d{6}/u.test(String(params.Body ?? ""))) {
      const { isPersonal, personalHello } = await import("../modules/personal");
      if (isPersonal(ws)) {
        const { findOrCreateConversation, appendMessages, OUTSIDE_NOTICE } = await import("../modules/agents");
        const phone = from.replace(/^whatsapp:/, "");
        const conv = findOrCreateConversation(ws, lead.id, "agent", "owner_whatsapp", `whatsapp:${phone}`, wsText(ws, "ownerLine.title"));
        if (!db().prepare("SELECT 1 FROM messages WHERE conversation_id = ? LIMIT 1").get(conv)) {
          const first = ((db().prepare("SELECT u.name FROM users u JOIN members m ON m.user_id = u.id WHERE m.workspace_id = ? AND m.role = 'owner' LIMIT 1").get(ws) as { name: string } | undefined)?.name ?? "").split(" ")[0];
          const hello = personalHello(ws, first);
          appendMessages(conv, [
            { role: "user", content: wsText(ws, "nudge.trigger", { key: "welcome" }) },
            { role: "assistant", content: [{ type: "text", text: hello }] },
          ], OUTSIDE_NOTICE);
          if (to) noteInbound(from, to);
          return res.type("text/xml").send(`<Response><Message>${xmlEsc(whatsappFormat(hello))}</Message></Response>`);
        }
      }
    }
    if (!lead) {
      // Not a known owner number: a short note, in the platform's language. A number typed in the
      // settings but not linked yet is asked for the code (from the button in the app).
      const key = !ws && ownerUnverified(from) ? "wa.ownerNeedsCode" : "wa.unknownOwner";
      const note = translate(ENV.market ?? "he", key, { url: ENV.publicUrl || "" });
      return res.type("text/xml").send(`<Response><Message>${xmlEsc(note)}</Message></Response>`);
    }
    res.type("text/xml").send("<Response/>");
    const origin = ENV.publicUrl || `${(req.get("x-forwarded-proto") ?? req.protocol).split(",")[0]}://${req.get("host")}`;
    answerKept(lead, from, to, params, origin);
  })
);

const xmlEsc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

/** The longest a WhatsApp answer (or reading a file) may take before the owner is told and the line is freed. */
const TURN_MS = 4 * 60e3;
class TurnTimeout extends Error {}
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, rej) => (timer = setTimeout(() => rej(new TurnTimeout(`timed out after ${ms / 1000}s`)), ms)));
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/** The owner's messages waiting for one answer, per conversation (see answerWhatsApp). */
const ownerBursts = new Map<string, { body: string; images: { mime: string; base64: string }[] }[]>();
/** How long to wait for the rest of a burst before answering. Tests set it to 0. */
export let BURST_MS = process.env.VITEST ? 0 : 3000;
export const setBurstMs = (ms: number) => (BURST_MS = ms);

/**
 * A WhatsApp message answered in the background is kept until its answer is out, so a restart in the
 * middle (a new version going live) doesn't lose it: the next start answers it (resumeWhatsApp).
 */
function answerKept(agent: NonNullable<ReturnType<typeof getAgentByToken>>, from: string, to: string | undefined, params: Record<string, string>, origin: string) {
  const id = newId();
  db().prepare("INSERT INTO wa_answering (id, workspace_id, agent_id, sender, line, params, origin, created_at) VALUES (?,?,?,?,?,?,?,?)").run(id, agent.workspace_id, agent.id, from, to ?? "", JSON.stringify(params), origin, now());
  answerWhatsApp(agent, from, to, params, origin)
    .catch((e) => console.error("whatsapp:", (e as Error).message))
    .finally(() => db().prepare("DELETE FROM wa_answering WHERE id = ?").run(id));
}

/** At start: messages a restart cut off in the last 15 minutes are answered now; older ones are dropped. */
export function resumeWhatsApp(at = now()) {
  const rows = db().prepare("SELECT * FROM wa_answering").all() as { id: string; workspace_id: string; agent_id: string; sender: string; line: string; params: string; origin: string; created_at: number }[];
  let n = 0;
  for (const r of rows) {
    // Taken off first: a message that crashes the answer is never retried in a loop.
    db().prepare("DELETE FROM wa_answering WHERE id = ?").run(r.id);
    const agent = r.created_at > at - 15 * 60e3 ? getAgent(r.workspace_id, r.agent_id) : null;
    if (!agent) continue;
    const params = JSON.parse(r.params) as Record<string, string>;
    // Answered again once at most, and never when the work had begun: a second run sends the same posts twice.
    if (params._resumed) continue;
    const begun = db().prepare("SELECT 1 FROM media WHERE workspace_id = ? AND created_at >= ? LIMIT 1").get(r.workspace_id, r.created_at);
    if (begun) {
      if (isOwner(r.workspace_id, r.sender)) void sendWhatsApp(r.sender, wsText(r.workspace_id, "wa.cutOff"), r.line || undefined).catch(() => false);
      continue;
    }
    answerKept(agent, r.sender, r.line || undefined, { ...params, _resumed: "1" }, r.origin);
    n++;
  }
  return n;
}

export async function answerWhatsApp(
  agent: NonNullable<ReturnType<typeof getAgentByToken>>,
  from: string,
  to: string | undefined,
  params: Record<string, string>,
  origin: string,
  send: (text: string, mediaUrl?: string) => Promise<unknown> = (text, mediaUrl) => sendWhatsApp(from, text, to, mediaUrl)
) {
  const ws = agent.workspace_id;
  // The owner may paste a whole document; a customer's message is cut shorter (below).
  let body = String(params.Body ?? "").slice(0, 12000);
  // The person wrote: the 24-hour window is open again, and whatever waited for them goes out first.
  // A short "ok" that only fetched those messages needs no answer of its own.
  // Blue ticks, and "typing…" while the answer is written.
  if (params.MessageSid) void markReadTyping(String(params.MessageSid));
  // 7D.13: a customer wrote in: follow-ups the team drafted before they wrote are out of date.
  const customer = !isOwner(ws, from);
  if (customer) withdrawFollowups(ws, "whatsapp", from.replace(/^whatsapp:/, ""), "the person wrote in after this follow-up was drafted");
  // "הסרה" / "STOP" after a broadcast: off the list at once, with a short confirmation. 7D.13: recorded
  // first (before what waited for their reply is delivered), and also for a lead or customer the team
  // wrote to who is not on the broadcast list.
  let optedOut = false;
  if (body && !Number(params.NumMedia)) {
    const { handleOptOut, recordMarketingOptOut, OPT_OUT } = await import("../modules/broadcast");
    optedOut = handleOptOut(ws, from, body) || (customer && OPT_OUT.test(body) && recordMarketingOptOut(ws, from));
  }
  if (to) {
    noteInbound(from, to);
    const delivered = await deliverPending(from, to).catch((e) => (console.error("whatsapp pending:", (e as Error).message), 0));
    // A tap on the template's button ("לקרוא את ההודעה") only fetches the waiting message.
    if (delivered && !optedOut && !Number(params.NumMedia) && (body.trim().length <= 12 || params.ButtonPayload)) return;
  }
  if (optedOut) return send(wsText(ws, "broadcast.optedOut"));
  // Voice notes are transcribed (and answered by voice too); photos go to the model as images.
  const images: { mime: string; base64: string }[] = [];
  let spoke = false;
  const media = await whatsappMedia(params);
  if (media?.kind === "audio") {
    try {
      const { transcribe } = await import("../modules/transcribe");
      const heard = await transcribe(media.data, media.mime, workspaceLocale(ws), ws);
      body = [body, wsText(ws, "server.voiceNote", { text: heard })].filter(Boolean).join("\n");
      spoke = true;
    } catch (e) {
      console.error("voice note:", (e as Error).message);
      // 7D.13 F: the voice note could not be heard (the model was shut down with no successor set, the
      // provider failed, an unreadable file). Say so honestly and ask them to write, never silence.
      if (!body) return send(wsText(ws, "server.voiceNoteUnavailable"));
    }
  } else if (media?.kind === "image") {
    images.push({ mime: media.mime, base64: media.data.toString("base64") });
    if (!body) body = wsText(ws, "server.photoNote");
  }
  // A file is read only for the owner (below); a customer's file waits for a person.
  const doc = media?.kind === "document" ? media : null;
  if (!body && !doc) return;
  const reply = async (text: string) => {
    if (!text) return;
    // One answer, not two: they spoke, so a short plain answer comes back by voice only. A link, a
    // list or a ready text to copy has to be read, so that goes as text only.
    if (spoke && speakable(text)) {
      try {
        const { speak, saveClip, ttsReady } = await import("../modules/tts");
        if (ttsReady()) {
          const id = saveClip(ws, await speak(text, workspaceLocale(ws), { workspaceId: ws, context: `Customer: ${body}` }));
          // In the owner's cloned voice, the note says it was made with AI (EU AI Act art. 50(4)).
          const { ownVoice } = await import("../modules/voiceClone");
          await send(ownVoice(ws) ? wsText(ws, "voiceClone.noteCaption") : "", `${origin}/api/public/voice/${id}.mp3`);
          return;
        }
      } catch (e) {
        console.error("voice reply:", (e as Error).message);
      }
    }
    await send(text.slice(0, 1500));
  };
  // The owner writing from their own number talks to the team (the CEO), not to the customer desk.
  // (A code in the message verifies the number for this business first.)
  const { ownerFromMessage } = await import("../modules/ownerline");
  if (ownerFromMessage(from, body, ws) === ws && isOwner(ws, from)) {
    // Nirit is on a call waiting for the owner's answer: this message is that answer.
    const { takeOwnerAnswer } = await import("../modules/errands");
    if (!doc && takeOwnerAnswer(ws, body)) return send(wsText(ws, "errand.relayed"));
    // A price list, a menu, a brochure: kept in the knowledge, and the business details filled from it.
    if (doc) {
      // Reading a file takes a minute or two: say at once that it arrived (not again after a restart).
      if (!params._resumed) await send(wsText(ws, "wa.doc.reading")).catch((e) => console.error("whatsapp:", (e as Error).message));
      const t0 = Date.now();
      try {
        const { takeOwnerDocument } = await import("../modules/ownerDocs");
        body = (await withTimeout(takeOwnerDocument(ws, doc.mime, doc.data, body), TURN_MS)) ?? body;
        console.log(`owner file: read in ${Math.round((Date.now() - t0) / 1000)}s`);
      } catch (e) {
        console.error("owner file:", (e as Error).message);
        return send(e instanceof TurnTimeout ? wsText(ws, "wa.slow") : e instanceof UserError ? wsText(ws, e.key, e.vars) : wsText(ws, "wa.doc.failed"));
      }
      if (!body) return;
    }
    const lead = teamLead(ws);
    if (lead) {
      const ownerConv = findOrCreateConversation(ws, lead.id, "agent", "owner_whatsapp", from, body);
      // People write in bursts: messages that arrive close together, or while she is still answering,
      // are answered together in one reply that covers all of them.
      const queue = ownerBursts.get(ownerConv) ?? [];
      queue.push({ body, images });
      ownerBursts.set(ownerConv, queue);
      let answer = "";
      try {
        answer = await serial(ownerConv, async () => {
          await new Promise((r) => setTimeout(r, BURST_MS));
          const batch = ownerBursts.get(ownerConv) ?? [];
          ownerBursts.delete(ownerConv);
          // Already answered, together with an earlier message.
          if (!batch.length) return null;
          const userText = batch.length === 1 ? batch[0].body : batch.map((b, i) => `(${i + 1}) ${b.body}`).join("\n\n");
          const t0 = Date.now();
          // Bounded: a stuck turn would otherwise hold every later message of this owner behind it.
          const r = await withTimeout(runAgentTurn({ agent: lead, channel: "owner_whatsapp", history: loadHistory(ownerConv), userText, images: batch.flatMap((b) => b.images), byOwner: true, ownerConversationId: ownerConv }), TURN_MS);
          console.log(`owner whatsapp: ${batch.length} message(s) answered in ${Math.round((Date.now() - t0) / 1000)}s`);
          // Never silence: done with nothing to say still gets a short "done".
          if (!r.text.trim()) {
            r.text = wsText(ws, "ownerLine.doneSilently");
            r.appended.push({ role: "assistant", content: [{ type: "text", text: r.text }] });
          }
          // Never a wall of words on the owner's phone: a long reply is rewritten short, and kept as sent.
          const { tightenForOwner } = await import("../modules/tighten");
          const short = await tightenForOwner(ws, r.text);
          if (short !== r.text) replaceLastText(r.appended, short);
          appendMessages(ownerConv, r.appended);
          return short;
        }) ?? "";
      } catch (e) {
        console.error("owner whatsapp:", (e as Error).message);
        answer = e instanceof TurnTimeout ? wsText(ws, "wa.slow") : errorForPerson(e, workspaceLocale(ws));
      }
      return reply(answer);
    }
  }
  body = body.slice(0, 4000);
  if (!body) return;
  const convId = findOrCreateConversation(ws, agent.id, "agent", "whatsapp", from, body);
  let text: string;
  try {
    text = await serial(convId, async () => {
      if (conversationMode(convId) !== "ai") {
        storeWhileHuman(ws, convId, body);
        return "";
      }
      const history = loadHistory(convId);
      const r = await runAgentTurn({ agent, channel: "whatsapp", history, userText: body, images, conversationId: convId, customerContact: from });
      appendMessages(convId, r.appended);
      // AI disclosure (EU AI Act art. 50): the first reply of every conversation says it's an AI.
      return history.length === 0 ? `${aiDisclosure(agent)}\n\n${r.text}` : r.text;
    });
  } catch (e) {
    console.error(friendlyError(e));
    text = wsText(ws, "server.temporaryIssue");
  }
  await reply(text);
}

// Voice answers for WhatsApp: Twilio fetches the clip by its unguessable id.
pub.get("/api/public/voice/:id.mp3", (req, res) => {
  void import("../modules/tts").then(({ clipPath }) => {
    const p = clipPath(req.params.id);
    if (!p) return res.status(404).end();
    res.type("audio/mpeg").sendFile(p);
  });
});

/**
 * Inbound e-mail (from any provider's inbound-parse webhook, or Zapier/Make):
 * POST JSON {from, subject, text} to {PUBLIC_URL}/hooks/email/<agent public token>.
 * The drafted reply is returned and also queued in the outbox for review.
 */
pub.post(
  "/hooks/email/:token",
  express.json({ limit: "2mb" }),
  h(async (req, res) => {
    const agent = getAgentByToken(req.params.token);
    if (!agent) return res.status(404).json({ error: "not found" });
    const key = String(req.query.key ?? req.get("x-hook-key") ?? "");
    const expected = emailHookKey(agent.id);
    if (key.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(expected))) return res.status(403).json({ error: "forbidden" });
    const { from, subject, text } = z.object({ from: z.string().min(3), subject: z.string().default(""), text: z.string().min(1).max(50000) }).parse(req.body);
    if (!rateLimit(`mail:${from}`, 30, 3600e3)) return res.status(429).json({ error: "rate limited" });
    // 7D.13: they wrote in: follow-ups drafted before are out of date.
    withdrawFollowups(agent.workspace_id, "email", from, "the person wrote in after this follow-up was drafted");
    // 7D.13: "unsubscribe" / "הסרה" / "cancellami" (the subject or the first line): no more marketing e-mails.
    {
      const { OPT_OUT, recordMarketingOptOut } = await import("../modules/broadcast");
      const first = text.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
      if (OPT_OUT.test(subject.replace(/^\s*(re|r|aw|sv|תגובה)\s*:\s*/i, "")) || OPT_OUT.test(first)) {
        recordMarketingOptOut(agent.workspace_id, from, { known: true });
        return res.json({ reply: null, optedOut: true });
      }
    }
    const convId = findOrCreateConversation(agent.workspace_id, agent.id, "agent", "email", from.toLowerCase(), subject);
    const reply = await serial(convId, async () => {
      if (conversationMode(convId) !== "ai") {
        storeWhileHuman(agent.workspace_id, convId, `Subject: ${subject}\n\n${text}`);
        return "";
      }
      const history = loadHistory(convId);
      const r = await runAgentTurn({ agent, channel: "email", history, userText: `Subject: ${subject}\n\n${text}`, conversationId: convId, customerContact: from });
      appendMessages(convId, r.appended);
      return history.length === 0 ? `${r.text}\n\n—\n${aiDisclosure(agent)}` : r.text;
    });
    if (!reply) return res.json({ reply: null, handedOff: true });
    db()
      .prepare("INSERT INTO outbox (workspace_id, agent_id, channel, recipient, subject, body, created_at) VALUES (?,?,?,?,?,?,?)")
      .run(agent.workspace_id, agent.id, "email", from, subject.startsWith("Re:") ? subject : `Re: ${subject}`, reply, now());
    res.json({ reply });
  })
);

/** Embeddable chat widget: <script src="{PUBLIC_URL}/widget.js" data-agent="<token>"></script> */
pub.get("/widget.js", (_req, res) => {
  res.type("application/javascript").set("Cache-Control", "public, max-age=300").send(`(function(){
  var s=document.currentScript; if(!s) return;
  var token=s.getAttribute('data-agent'); var color=s.getAttribute('data-color')||'${brandFor(ENV.market).primary}';
  var side=s.getAttribute('data-side')==='left'?'left':'right';
  var origin=new URL(s.src).origin;
  var btn=document.createElement('button');
  btn.setAttribute('aria-label','Chat');
  btn.style.cssText='position:fixed;bottom:20px;'+side+':20px;width:58px;height:58px;border-radius:50%;border:0;cursor:pointer;z-index:2147483646;box-shadow:0 6px 24px rgba(0,0,0,.2);background:'+color+';color:#fff;font-size:26px';
  btn.innerHTML='&#128172;';
  var frame=document.createElement('iframe');
  frame.src=origin+'/w/'+encodeURIComponent(token);
  frame.title='chat';
  frame.style.cssText='position:fixed;bottom:90px;'+side+':20px;width:min(380px,calc(100vw - 40px));height:min(600px,calc(100vh - 120px));border:0;border-radius:16px;box-shadow:0 12px 48px rgba(0,0,0,.25);z-index:2147483647;display:none;background:#fff';
  btn.onclick=function(){frame.style.display=frame.style.display==='none'?'block':'none';};
  document.body.appendChild(frame);document.body.appendChild(btn);
})();`);
});

/** Puts the text the owner actually got into the stored turn (the last text the assistant wrote). */
function replaceLastText(msgs: { role: string; content?: unknown }[], text: string) {
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.role !== "assistant") continue;
    if (typeof m.content === "string") {
      m.content = text;
      return;
    }
    if (Array.isArray(m.content)) {
      const blocks = m.content as { type: string; text?: string }[];
      const t = blocks.filter((b) => b.type === "text");
      if (!t.length) continue;
      t.forEach((b, j) => (b.text = j === t.length - 1 ? text : ""));
      m.content = blocks.filter((b) => b.type !== "text" || b.text);
      return;
    }
  }
}

/** A reply that works as a voice note: short, no link, no list, no text to copy. */
export function speakable(text: string) {
  return text.length <= 450 && !/https?:\/\/|www\./i.test(text) && !/^\s*(•|-|\d+[.)])\s/m.test(text) && !/["“”«»][^"“”«»]{60,}["“”«»]/.test(text);
}

