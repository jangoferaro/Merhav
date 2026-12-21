import crypto from "node:crypto";
import { hideAccessSecrets } from "../modules/accessSecrets";
const ACCESS_TAIL = /(?:קוד|סיסמ|\b(?:code|codice|pin|password|passcode)\b)[^\d\n]{0,30}$/iu;
import express, { Router, type Request } from "express";
import { db } from "../db";
import { ENV } from "../env";
import { validTwilioRequest } from "../channels";
import { appendMessages, findOrCreateConversation, getAgentByToken, loadHistory, runAgentTurn } from "../modules/agents";
import { conversationMode } from "../modules/handoff";
import { ownerPhones } from "../modules/ownerline";
import { workspaceLocale, wsText } from "../locale";
import { canUsePhone } from "../plans";
import { friendlyError } from "../llm";
import type { Locale } from "../../shared/locale";
import { soundsLikeEmergency } from "../../shared/emergency";
import { speakHebrewNumbers } from "../../shared/heNumbers";
import { h, isOwnerUser, serial } from "./util";
import { rateLimit, requireAuth } from "../auth";
import { frontDeskOf } from "../upgrades/frontDesk";

/**
 * The phone receptionist (Twilio Voice). Point a Twilio number's "A call comes in" webhook to
 * POST {PUBLIC_URL}/hooks/voice/<agent public token>. The caller hears who they are talking to
 * (an AI assistant, calls are transcribed), speaks, and the front-desk agent answers aloud with the
 * same tools as in chat (prices, free times, bookings). When the agent hands off to a person, the
 * call is put through to the owner's number.
 *
 * Twilio waits 15 seconds for an answer, so each turn runs in the background: Twilio is redirected
 * to /wait, which holds up to ~9 seconds for the answer and otherwise asks again.
 */
export const voice = Router();

const SPEECH_LANG: Record<Locale, string> = { he: "he-IL", it: "it-IT" } as Record<Locale, string>;
const SAY_VOICE: Record<Locale, string> = { he: "Google.he-IL-Wavenet-A", it: "Google.it-IT-Wavenet-A" } as Record<Locale, string>;
const MAX_WAITS = 6;

type Turn = { text: string; transfer: boolean; done: boolean };
const pending = new Map<string, { job: Promise<Turn>; at: number }>();
/** Answers for callers who hung up are never collected: drop them after a few minutes. */
function sweep() {
  for (const [k, v] of pending) if (v.at < Date.now() - 3 * 60e3) pending.delete(k);
}

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);
const origin = (req: Request) => ENV.publicUrl || `${(req.get("x-forwarded-proto") ?? req.protocol).split(",")[0]}://${req.get("host")}`;
const twiml = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`;

/** The business's own voice (OpenAI) when available, else Twilio's built-in voice. */
async function speech(ws: string, text: string, base: string, fixed = false, timeoutMs = 8000, context?: string) {
  const locale = workspaceLocale(ws);
  try {
    const { ttsReady, speak, saveClip, cachedClip } = await import("../modules/tts");
    if (ttsReady()) {
      const make = fixed ? cachedClip(ws, text, locale) : speak(text, locale, { workspaceId: ws, context }).then((a) => saveClip(ws, a));
      const id = await Promise.race([make, new Promise<never>((_, no) => setTimeout(() => no(new Error("tts timeout")), timeoutMs))]);
      return `<Play>${esc(`${base}/api/public/voice/${id}.mp3`)}</Play>`;
    }
  } catch (e) {
    console.warn("phone tts:", (e as Error).message);
  }
  const { speakable } = await import("../modules/tts");
  return `<Say language="${SPEECH_LANG[locale] ?? "he-IL"}" voice="${SAY_VOICE[locale] ?? SAY_VOICE.he}">${esc(speakable(text, locale))}</Say>`;
}

function gather(ws: string, path: string, inner = "") {
  const lang = SPEECH_LANG[workspaceLocale(ws)] ?? "he-IL";
  return `<Gather input="speech" language="${lang}" speechTimeout="auto" action="${esc(path)}" method="POST">${inner}</Gather>`;
}

function checked(req: Request) {
  const agent = getAgentByToken(req.params.token);
  if (!agent) return null;
  const url = (ENV.publicUrl || `${req.protocol}://${req.get("host")}`) + req.originalUrl;
  if (!validTwilioRequest(url, req.body as Record<string, string>, req.get("X-Twilio-Signature"))) return null;
  // Minutes for the plan: from the call's first webhook to its latest one.
  const call = String(req.body.CallSid ?? "");
  if (call) {
    db()
      .prepare("INSERT INTO phone_calls (call_sid, workspace_id, started_at, last_at) VALUES (?,?,?,?) ON CONFLICT(call_sid) DO UPDATE SET last_at = excluded.last_at")
      .run(call, agent.workspace_id, Date.now(), Date.now());
  }
  return agent;
}

const form = express.urlencoded({ extended: false });

// A call comes in.
voice.post(
  "/hooks/voice/:token",
  form,
  h(async (req, res) => {
    const agent = checked(req);
    if (!agent) return res.status(403).end();
    const ws = agent.workspace_id;
    // Whether the carrier tells us which line forwarded the call: if it does, one shared number could
    // serve many businesses. Logged (last digits only) to find out on real calls.
    const fwd = String(req.body.ForwardedFrom ?? "");
    console.log(`voice call: forwarded=${fwd ? `…${fwd.slice(-4)}` : "none"} caller=${String(req.body.From ?? "").slice(-4)}`);
    const base = origin(req);
    const path = `/hooks/voice/${req.params.token}`;
    if (!canUsePhone(ws)) {
      return res.type("text/xml").send(twiml(`${await speech(ws, wsText(ws, "phone.unavailable"), base, true)}<Hangup/>`));
    }
    // Real-time conversation (ElevenLabs) when it is set up; the turn-by-turn flow below otherwise.
    const { realtimeReady, registerCall } = await import("../modules/realtime");
    if (realtimeReady()) {
      try {
        const call = { sid: String(req.body.CallSid ?? ""), from: String(req.body.From ?? ""), to: String(req.body.To ?? "") };
        db().prepare("UPDATE phone_calls SET to_number = ? WHERE call_sid = ?").run(call.to, call.sid);
        return res.type("text/xml").send(await registerCall(agent, call));
      } catch (e) {
        console.error("realtime call:", (e as Error).message);
      }
    }
    const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string };
    const hello = wsText(ws, "phone.opener", { business: w.name });
    res.type("text/xml").send(twiml(`${gather(ws, `${path}/turn`, await speech(ws, hello, base, true))}<Redirect method="POST">${esc(`${path}/silence`)}</Redirect>`));
  })
);

// The caller said something: start the answer and send Twilio to wait for it.
voice.post(
  "/hooks/voice/:token/turn",
  form,
  h(async (req, res) => {
    const agent = checked(req);
    if (!agent) return res.status(403).end();
    const ws = agent.workspace_id;
    const path = `/hooks/voice/${req.params.token}`;
    const said = String(req.body.SpeechResult ?? "").trim();
    const call = String(req.body.CallSid ?? "");
    const caller = String(req.body.From ?? "");
    if (!said || !call) return res.type("text/xml").send(twiml(`<Redirect method="POST">${esc(`${path}/silence?again=1`)}</Redirect>`));
    sweep();
    // Out of minutes in the middle of a call: say so kindly and end it.
    if (!(await callAllowed(ws, call))) return res.type("text/xml").send(twiml(`${await speech(ws, wsText(ws, "phone.unavailable"), origin(req), true, 4000)}<Hangup/>`));
    const base = origin(req);
    // Danger to life or property: the emergency numbers first, always, then the call goes on.
    if (soundsLikeEmergency(said, workspaceLocale(ws))) {
      const sos = await speech(ws, wsText(ws, "phone.emergency"), base, true);
      const convE = findOrCreateConversation(ws, agent.id, "agent", "phone", call, said);
      appendMessages(convE, [
        { role: "user", content: said },
        { role: "assistant", content: [{ type: "text", text: wsText(ws, "phone.emergency") }] },
      ]);
      return res.type("text/xml").send(twiml(`${gather(ws, `${path}/turn`, sos)}<Redirect method="POST">${esc(`${path}/silence`)}</Redirect>`));
    }
    const convId = findOrCreateConversation(ws, agent.id, "agent", "phone", call, said);
    noteCaller(convId, caller);
    pending.set(call, {
      at: Date.now(),
      job: serial(convId, async () => {
        try {
          if (conversationMode(convId) !== "ai") return { text: wsText(ws, "phone.transferring"), transfer: true, done: false };
          const r = await runAgentTurn({ agent, channel: "phone", history: loadHistory(convId), userText: said, conversationId: convId, customerContact: caller });
          appendMessages(convId, r.appended);
          const transfer = conversationMode(convId) !== "ai";
          return { text: r.text, transfer, done: false };
        } catch (e) {
          console.error("phone turn:", friendlyError(e));
          return { text: wsText(ws, "phone.problem"), transfer: true, done: false };
        }
      }).then(async (t) => ({ ...t, text: await speech(ws, t.text, base, false, 15000, customerLines(convId)), done: true })),
    });
    res.type("text/xml").send(twiml(`<Redirect method="POST">${esc(`${path}/wait?n=0`)}</Redirect>`));
  })
);

/** A lead-callback call has its own minutes (the add-on's); every other call uses the receptionist's. */
async function callAllowed(ws: string, call: string) {
  const kind = (db().prepare("SELECT kind FROM phone_calls WHERE call_sid = ?").get(call) as { kind: string } | undefined)?.kind;
  if (kind !== "callback") return canUsePhone(ws);
  const { callbackMinutesThisMonth } = await import("../modules/leadCallback");
  const { workspacePlan } = await import("../plans");
  return callbackMinutesThisMonth(ws) < workspacePlan(ws).addons.leadCallback.quota;
}

// A lead who asked to be called back picked up: say who we are and why we call, then talk as usual.
voice.post(
  "/hooks/voice/:token/callback/:id",
  form,
  h(async (req, res) => {
    const agent = checked(req);
    if (!agent) return res.status(403).end();
    const ws = agent.workspace_id;
    const { callbackRow, callbackOpener } = await import("../modules/leadCallback");
    const lead = callbackRow(req.params.id);
    if (!lead || lead.workspace_id !== ws) return res.type("text/xml").send(twiml("<Hangup/>"));
    const call = String(req.body.CallSid ?? "");
    db().prepare("UPDATE phone_calls SET kind = 'callback' WHERE call_sid = ?").run(call);
    const path = `/hooks/voice/${req.params.token}`;
    const hello = callbackOpener(lead);
    // The agent sees the opening line as its own, so the conversation picks up from it.
    const convId = findOrCreateConversation(ws, agent.id, "agent", "phone", call, lead.note || hello);
    noteCaller(convId, lead.phone);
    appendMessages(convId, [{ role: "assistant", content: [{ type: "text", text: hello }] }]);
    res.type("text/xml").send(twiml(`${gather(ws, `${path}/turn`, await speech(ws, hello, origin(req), false, 8000))}<Redirect method="POST">${esc(`${path}/silence`)}</Redirect>`));
  })
);

// How the callback ended (Twilio's status callback): retry once if nobody answered, else tell the owner.
voice.post(
  "/hooks/voice/:token/callback/:id/status",
  form,
  h(async (req, res) => {
    const agent = getAgentByToken(req.params.token);
    const url = (ENV.publicUrl || `${req.protocol}://${req.get("host")}`) + req.originalUrl;
    if (!agent || !validTwilioRequest(url, req.body as Record<string, string>, req.get("X-Twilio-Signature"))) return res.status(403).end();
    const { callbackRow, callEnded } = await import("../modules/leadCallback");
    const lead = callbackRow(req.params.id);
    if (lead && lead.workspace_id === agent.workspace_id) callEnded(lead.id, String(req.body.CallStatus ?? ""));
    res.status(204).end();
  })
);

// Holding for the answer.
voice.post(
  "/hooks/voice/:token/wait",
  form,
  h(async (req, res) => {
    const agent = checked(req);
    if (!agent) return res.status(403).end();
    const ws = agent.workspace_id;
    const path = `/hooks/voice/${req.params.token}`;
    const call = String(req.body.CallSid ?? "");
    const n = Number(req.query.n ?? 0);
    const job = pending.get(call)?.job;
    const base = origin(req);
    if (!job) return res.type("text/xml").send(twiml(gather(ws, `${path}/turn`)));
    const turn = await Promise.race([job, new Promise<null>((r) => setTimeout(() => r(null), 6000))]);
    if (!turn) {
      if (n >= MAX_WAITS) {
        pending.delete(call);
        return res.type("text/xml").send(twiml(`${await speech(ws, wsText(ws, "phone.problem"), base, true, 4000)}${transfer(ws, req)}`));
      }
      // A short word so the caller knows we're still here, then keep waiting.
      const filler = n === 0 ? await speech(ws, wsText(ws, "phone.moment"), base, true, 4000) : `<Pause length="1"/>`;
      return res.type("text/xml").send(twiml(`${filler}<Redirect method="POST">${esc(`${path}/wait?n=${n + 1}`)}</Redirect>`));
    }
    pending.delete(call);
    if (turn.transfer) return res.type("text/xml").send(twiml(`${turn.text}${transfer(ws, req)}`));
    res.type("text/xml").send(twiml(`${gather(ws, `${path}/turn`, turn.text)}<Redirect method="POST">${esc(`${path}/silence`)}</Redirect>`));
  })
);

// Nothing heard: ask once more, then say goodbye.
voice.post(
  "/hooks/voice/:token/silence",
  form,
  h(async (req, res) => {
    const agent = checked(req);
    if (!agent) return res.status(403).end();
    const ws = agent.workspace_id;
    const path = `/hooks/voice/${req.params.token}`;
    const base = origin(req);
    if (req.query.again) return res.type("text/xml").send(twiml(`${await speech(ws, wsText(ws, "phone.goodbye"), base, true)}<Hangup/>`));
    res.type("text/xml").send(twiml(`${gather(ws, `${path}/turn`, await speech(ws, wsText(ws, "phone.stillThere"), base, true))}<Redirect method="POST">${esc(`${path}/silence?again=1`)}</Redirect>`));
  })
);

/** Who the call is with (verified by Twilio), so it joins that customer's card. */
function noteCaller(convId: string, phone: string) {
  if (/^\+\d{7,15}$/.test(phone)) db().prepare("UPDATE conversations SET contact = ? WHERE id = ? AND contact = ''").run(phone, convId);
}

/** What the caller said so far, so Hebrew niqqud knows whether we are speaking to a man or a woman. */
function customerLines(convId: string) {
  return loadHistory(convId)
    .filter((m) => m.role === "user" && typeof m.content === "string")
    .slice(-6)
    .map((m) => `Customer: ${m.content as string}`)
    .join("\n");
}

/** Put the call through to the owner, or promise a call back when there is no number to ring. */
function transfer(ws: string, req: Request) {
  const owner = ownerPhones(ws)[0];
  const to = String(req.body.To ?? "");
  if (!owner) return `<Hangup/>`;
  return `<Dial timeout="25"${to ? ` callerId="${esc(to)}"` : ""}>${esc(owner)}</Dial>`;
}

/**
 * The "custom LLM" ElevenLabs calls for each reply in a real-time call (OpenAI Chat Completions, SSE).
 * ElevenLabs may append /chat/completions to the URL we gave it, so any sub-path is accepted.
 */
voice.post(
  /^\/api\/voice-llm\/([^/]+)(?:\/.*)?$/,
  express.json({ limit: "2mb" }),
  h(async (req, res) => {
    const { llmSecret, callFromMessages, lastUserText, transferToOwner } = await import("../modules/realtime");
    const given = (req.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const secret = llmSecret();
    if (!given || given.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return res.status(401).end();
    const agent = getAgentByToken((req.params as Record<string, string>)[0]);
    if (!agent) return res.status(404).end();
    const ws = agent.workspace_id;
    const messages = (req.body?.messages ?? []) as { role: string; content?: unknown }[];
    // The call id and caller come from the conversation's opening line, which a browser preview can
    // set itself: they count only for a real call this business is on (we recorded it when it rang).
    const claimed = callFromMessages(messages);
    const call = claimed && db().prepare("SELECT 1 FROM phone_calls WHERE call_sid = ? AND workspace_id = ?").get(claimed.sid, ws) ? claimed : null;
    const said = lastUserText(messages).trim();

    res.setHeader("content-type", "text/event-stream");
    res.setHeader("cache-control", "no-cache");
    const id = `chatcmpl-${Date.now()}`;
    // Hebrew digits are rewritten as spoken words; text is held back to the last space so a number
    // or time is never split between two pieces.
    const he = workspaceLocale(ws) === "he";
    let pending = "";
    const say = (delta: string, flush = false) => {
      pending += delta;
      const cut = flush ? pending.length : pending.search(/\s(?=\S*$)/) + 1;
      if (cut <= 0) return;
      // 7D.15 release: an entry code never goes out on a call. A keyword near the end of the piece ("the code is")
      // waits for the next piece, so the value after it is hidden together with it (accessSecrets.ts).
      if (!flush && ACCESS_TAIL.test(pending.slice(0, cut))) return;
      const out = hideAccessSecrets(ws, pending.slice(0, cut));
      pending = pending.slice(cut);
      chunk(he ? speakHebrewNumbers(out) : out);
    };
    const chunk = (content: string, finish: string | null = null) =>
      res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model: "beesness", choices: [{ index: 0, delta: content ? { content } : {}, finish_reason: finish }] })}\n\n`);
    const finish = () => {
      if (pending) say("", true);
      chunk("", "stop");
      res.write("data: [DONE]\n\n");
      res.end();
    };
    if (!said) return finish();

    if (call) db().prepare("UPDATE phone_calls SET last_at = ? WHERE call_sid = ? AND workspace_id = ?").run(Date.now(), call.sid, ws);
    // Danger to life or property: the emergency numbers first, by a fixed rule.
    if (soundsLikeEmergency(said, workspaceLocale(ws))) {
      say(wsText(ws, "phone.emergency"), true);
      return finish();
    }
    // Not a real phone call (the browser preview, or a link someone shared): it isn't metered as phone
    // minutes, so it is capped per business per day, and stops when the phone allowance is used up.
    if (!call) {
      const { canUsePhone } = await import("../plans");
      if (!canUsePhone(ws) || !rateLimit(`voice-preview:${ws}`, Number(process.env.VOICE_PREVIEW_TURNS_PER_DAY) || 120, 864e5)) {
        say(wsText(ws, "phone.previewLimit"), true);
        return finish();
      }
    }
    const convId = findOrCreateConversation(ws, agent.id, "agent", "phone", call?.conversation ?? `el-${Date.now()}`, said);
    if (call) noteCaller(convId, call.caller);
    let answered = false;
    const t0 = Date.now();
    let firstAt = 0;
    let text = "";
    let streamed = false;
    let transfer = false;
    try {
      text = await serial(convId, async () => {
        if (conversationMode(convId) !== "ai") {
          transfer = true;
          return wsText(ws, "phone.transferring");
        }
        const r = await runAgentTurn({
          agent,
          channel: "phone",
          history: loadHistory(convId),
          userText: said,
          conversationId: convId,
          customerContact: call?.caller,
          // Stream each piece of the answer to ElevenLabs as it is written.
          onEvent: (e) => {
            if (e.type === "text" && e.delta) {
              answered = true;
              streamed = true;
              if (!firstAt) firstAt = Date.now();
              say(e.delta);
            }
          },
        });
        appendMessages(convId, r.appended);
        transfer = conversationMode(convId) !== "ai";
        return r.text;
      });
    } catch (e) {
      console.error("voice llm:", friendlyError(e));
      text = wsText(ws, "phone.problem");
      transfer = true;
    } finally {
      answered = true;
    }
    if (!streamed) say(text, true);
    finish();
    console.log(`voice-llm ${call?.conversation ?? "-"} first ${firstAt ? firstAt - t0 : -1}ms total ${Date.now() - t0}ms model ${process.env.PHONE_MODEL || ENV.customerModel}`);
    // Put the caller through to the owner once the line above has been spoken.
    const owner = ownerPhones(ws)[0];
    if (transfer && owner && call && call.sid.startsWith("CA")) {
      const to = (db().prepare("SELECT to_number FROM phone_calls WHERE call_sid = ?").get(call.sid) as { to_number: string } | undefined)?.to_number ?? "";
      setTimeout(() => transferToOwner(call.sid, owner, to).catch((e) => console.error("transfer:", (e as Error).message)), Math.min(12000, 2500 + text.length * 60));
    }
  })
);

/**
 * The "custom LLM" Tavus calls in the owner's meeting with the CEO (OpenAI Chat Completions, SSE).
 * Answered only for an open meeting of this business (meeting.ts), as the CEO talking to the owner.
 */
voice.post(
  /^\/api\/meeting-llm\/([^/]+)(?:\/.*)?$/,
  express.json({ limit: "2mb" }),
  h(async (req, res) => {
    const { llmSecret, lastUserText } = await import("../modules/realtime");
    const given = (req.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const secret = llmSecret();
    if (!given || given.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return res.status(401).end();
    const agent = getAgentByToken((req.params as Record<string, string>)[0]);
    if (!agent) return res.status(404).end();
    const ws = agent.workspace_id;
    const { openMeeting, meetingConversation } = await import("../modules/meeting");
    const { teamLead } = await import("../modules/ownerline");
    const messages = (req.body?.messages ?? []) as { role: string; content?: unknown }[];
    const meeting = openMeeting(ws, messages);
    if (!meeting || teamLead(ws)?.id !== agent.id) return res.status(404).end();
    const said = lastUserText(messages).trim();

    res.setHeader("content-type", "text/event-stream");
    res.setHeader("cache-control", "no-cache");
    const id = `chatcmpl-${Date.now()}`;
    const he = workspaceLocale(ws) === "he";
    let pending = "";
    const chunk = (content: string, finish: string | null = null) =>
      res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model: "beesness", choices: [{ index: 0, delta: content ? { content } : {}, finish_reason: finish }] })}\n\n`);
    // Held back to the last space, so a number is never split; Hebrew numbers are spoken as words.
    const say = (delta: string, flush = false) => {
      pending += delta;
      const cut = flush ? pending.length : pending.search(/\s(?=\S*$)/) + 1;
      if (cut <= 0) return;
      // 7D.15 release: an entry code never goes out on a call. A keyword near the end of the piece ("the code is")
      // waits for the next piece, so the value after it is hidden together with it (accessSecrets.ts).
      if (!flush && ACCESS_TAIL.test(pending.slice(0, cut))) return;
      const out = hideAccessSecrets(ws, pending.slice(0, cut));
      pending = pending.slice(cut);
      chunk(he ? speakHebrewNumbers(out) : out);
    };
    const finish = () => {
      if (pending) say("", true);
      chunk("", "stop");
      res.write("data: [DONE]\n\n");
      res.end();
    };
    if (!said) return finish();
    const convId = meetingConversation(ws, agent.id, meeting);
    let streamed = false;
    let text = "";
    try {
      text = await serial(convId, async () => {
        const r = await runAgentTurn({
          agent,
          channel: "owner_meeting",
          history: loadHistory(convId),
          userText: said,
          conversationId: convId,
          byOwner: true,
          onEvent: (e) => {
            if (e.type === "text" && e.delta) {
              streamed = true;
              say(e.delta);
            }
          },
        });
        appendMessages(convId, r.appended);
        return r.text;
      });
    } catch (e) {
      console.error("meeting llm:", friendlyError(e));
      text = wsText(ws, "phone.problem");
    }
    if (!streamed) say(text, true);
    finish();
  })
);

/**
 * Nirit's calls (errands.ts). Twilio rings the number; when someone picks up, the call goes to her
 * ElevenLabs agent, which asks /api/errand-llm for every reply.
 */
const twilioOk = (req: Request) => {
  const url = (ENV.publicUrl || `${req.protocol}://${req.get("host")}`) + req.originalUrl;
  return validTwilioRequest(url, req.body as Record<string, string>, req.get("X-Twilio-Signature"));
};

voice.post(
  "/hooks/errand/:id",
  form,
  h(async (req, res) => {
    if (!twilioOk(req)) return res.status(403).end();
    const { errandAnswered } = await import("../modules/errands");
    const { registerErrandCall } = await import("../modules/realtime");
    const a = await errandAnswered(req.params.id);
    if (!a || a.errand.status !== "calling") return res.type("text/xml").send(twiml("<Hangup/>"));
    try {
      const xml = await registerErrandCall(workspaceLocale(a.errand.workspace_id), { from: String(req.body.From ?? ""), to: String(req.body.To ?? "") }, { errand_id: a.errand.id, opener: a.opener });
      res.type("text/xml").send(xml);
    } catch (e) {
      console.error("errand register:", (e as Error).message);
      res.type("text/xml").send(twiml("<Hangup/>"));
    }
  })
);

// A call back to Nirit's line: put through to the owner whose assistant called this number.
voice.post(
  "/hooks/errand-line",
  form,
  h(async (req, res) => {
    if (!twilioOk(req)) return res.status(403).end();
    const { ownerForCallback } = await import("../modules/errands");
    const from = String(req.body.From ?? "");
    const to = String(req.body.To ?? "");
    const hit = ownerForCallback(from);
    const lang = ENV.market === "it" ? "it-IT" : "he-IL";
    const voiceName = ENV.market === "it" ? SAY_VOICE.it : SAY_VOICE.he;
    if (!hit?.owner) {
      const text = ENV.market === "it" ? "Questo è il numero dell'assistente virtuale. Al momento non è possibile richiamare. Grazie." : "זה המספר של העוזרת הדיגיטלית. אי אפשר לחזור למספר הזה כרגע. תודה ולהתראות.";
      return res.type("text/xml").send(twiml(`<Say language="${lang}" voice="${voiceName}">${esc(text)}</Say><Hangup/>`));
    }
    const text = wsText(hit.ws, "errand.callback");
    res.type("text/xml").send(twiml(`<Say language="${lang}" voice="${voiceName}">${esc(text)}</Say><Dial timeout="25" callerId="${esc(to)}">${esc(hit.owner)}</Dial>`));
  })
);

voice.post(
  "/hooks/errand/:id/status",
  form,
  h(async (req, res) => {
    if (!twilioOk(req)) return res.status(403).end();
    const { errandEnded } = await import("../modules/errands");
    await errandEnded(req.params.id, String(req.body.CallStatus ?? "")).catch((e) => console.error("errand status:", (e as Error).message));
    res.status(204).end();
  })
);

voice.post(
  /^\/api\/errand-llm(?:\/.*)?$/,
  express.json({ limit: "2mb" }),
  h(async (req, res) => {
    const { llmSecret, lastUserText, hangUp } = await import("../modules/realtime");
    const given = (req.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const secret = llmSecret();
    if (!given || given.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return res.status(401).end();
    const messages = (req.body?.messages ?? []) as { role: string; content?: unknown }[];
    const system = messages.filter((m) => m.role === "system").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
    const id = system.match(/Errand call (\S+)\./)?.[1]?.replace(/\.$/, "") ?? "";
    const { errandRow, errandTurn } = await import("../modules/errands");
    const errand = errandRow(id);
    if (!errand || errand.status !== "calling") return res.status(404).end();
    const ws = errand.workspace_id;
    const said = lastUserText(messages).trim();
    res.setHeader("content-type", "text/event-stream");
    res.setHeader("cache-control", "no-cache");
    const cid = `chatcmpl-${Date.now()}`;
    const he = workspaceLocale(ws) === "he";
    let pending = "";
    const chunk = (content: string, finish: string | null = null) =>
      res.write(`data: ${JSON.stringify({ id: cid, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model: "beesness", choices: [{ index: 0, delta: content ? { content } : {}, finish_reason: finish }] })}\n\n`);
    const say = (delta: string, flush = false) => {
      pending += delta;
      const cut = flush ? pending.length : pending.search(/\s(?=\S*$)/) + 1;
      if (cut <= 0) return;
      // 7D.15 release: an entry code never goes out on a call. A keyword near the end of the piece ("the code is")
      // waits for the next piece, so the value after it is hidden together with it (accessSecrets.ts).
      if (!flush && ACCESS_TAIL.test(pending.slice(0, cut))) return;
      const out = hideAccessSecrets(ws, pending.slice(0, cut));
      pending = pending.slice(cut);
      chunk(he ? speakHebrewNumbers(out) : out);
    };
    const finish = () => {
      if (pending) say("", true);
      chunk("", "stop");
      res.write("data: [DONE]\n\n");
      res.end();
    };
    if (!said) return finish();
    let streamed = false;
    let text = "";
    let done = false;
    try {
      const r = await errandTurn(errand, said, (e) => {
        if (e.type === "text" && e.delta) {
          streamed = true;
          say(e.delta);
        }
      });
      text = r.text;
      done = r.finished;
    } catch (e) {
      console.error("errand llm:", friendlyError(e));
      text = wsText(ws, "phone.problem");
    }
    if (!streamed) say(text, true);
    finish();
    // She said goodbye: end the call once the line has been spoken.
    if (done && errand.call_sid) setTimeout(() => hangUp(errand.call_sid).catch(() => {}), Math.min(12000, 3000 + text.length * 70));
  })
);

/** Owners: create (or update) the real-time phone agent now and get a link to talk to it in the browser. */
voice.post(
  "/api/voice/realtime/prepare",
  express.json(),
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: "owner only" });
    const { realtimeReady, ensureVoiceAgent } = await import("../modules/realtime");
    if (!realtimeReady()) return res.status(400).json({ error: "realtime voice not configured" });
    const front = frontDeskOf(req.auth!.workspaceId);
    const agent = front ? getAgentByToken(front.public_token) : null;
    if (!agent) return res.status(404).json({ error: "no front-desk agent" });
    const id = await ensureVoiceAgent(agent, true);
    res.json({ agentId: id, url: `https://elevenlabs.io/app/talk-to?agent_id=${encodeURIComponent(id)}` });
  })
);
