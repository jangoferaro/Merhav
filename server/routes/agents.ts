import { actorFromRequest } from "../authority";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db, newId, now } from "../db";
import { requireAuth } from "../auth";
import {
  AgentInput,
  emailHookKey,
  appendMessages,
  findOrCreateConversation,
  getAgent,
  listAgents,
  loadHistory,
  runAgentTurn,
  saveAgent,
  toChatView,
} from "../modules/agents";
import { TOOL_CATALOG } from "../modules/tools";
import { installTemplate, listTemplates } from "../modules/templates";
import { installTeam, orgChart } from "../modules/team";
import { assertRoom } from "../plans";
import { agentLimitState, chooseActiveAgents, pauseAgent, resumeAgent } from "../modules/agentLimit";
import { teamLead } from "../modules/ownerline";
import { generateStructured } from "../llm";
import { runRoutine } from "../scheduler";
import { brandFor } from "../../shared/brand";
import { languageName } from "../../shared/locale";
import { noteAbout } from "../modules/gallery";
import { lastTalk } from "../modules/now";
import type { LastTalk } from "../../shared/now";
import { answerOnScreen, h, isOwnerUser, long, ownerOnly, ws } from "./util";
import { tr } from "../locale";

export const agents = Router();
agents.use(requireAuth);

agents.get("/agents/tools", (_req, res) => res.json(TOOL_CATALOG));
agents.get("/agents", h((req, res) => res.json(listAgents(ws(req)))));

agents.get(
  "/agents/:id",
  h((req, res) => {
    const a = getAgent(ws(req), req.params.id);
    if (!a) return res.status(404).json({ error: tr(req, "err.notFound") });
    // 7D.16-M4: the page explains what stops before the team lead is paused, so it is told which agent she is.
    res.json({ ...a, email_key: isOwnerUser(req) ? emailHookKey(a.id) : "", team_lead: teamLead(ws(req))?.id === a.id });
  })
);

agents.post("/agents", ownerOnly, h((req, res) => res.json(saveAgent(ws(req), AgentInput.parse(req.body)))));

// 7D.13-P: active agents within the plan. Paused agents are kept; the owner chooses who works.
agents.get("/agents-limit", h((req, res) => res.json(agentLimitState(ws(req)))));
/**
 * 7D.16-M4, owner decision: "אפשר לבעל העסק להשהות את המנכ"לית לאחר הסבר ברור על ההשלכות ואישורו."
 * The team lead answers the owner's WhatsApp and the owner's chat, and hands the owner's requests to the team:
 * pausing her stops all of that, so the server asks for the owner's explicit confirmation (the word the screen
 * sends after the owner read what stops and ticked "I understand"). Staff never reach this (ownerOnly).
 */
const LEAD_CONFIRM = "pause_team_lead";
const leadConfirmNeeded = (req: Request, res: Response, leadId: string) => {
  const lead = teamLead(ws(req));
  if (!lead || lead.id !== leadId || (req.body as { confirm?: unknown } | undefined)?.confirm === LEAD_CONFIRM) return false;
  res.status(409).json({ error: tr(req, "agent.lead.confirmNeeded", { name: lead.name }), code: "confirm_team_lead", lead: { id: lead.id, name: lead.name, widget_enabled: lead.widget_enabled } });
  return true;
};
agents.post(
  "/agents-limit/choose",
  ownerOnly,
  h((req, res) => {
    const { keep } = z.object({ keep: z.array(z.string()).max(500), confirm: z.string().max(40).optional() }).parse(req.body);
    const lead = teamLead(ws(req));
    if (lead && !lead.paused && !keep.includes(lead.id) && leadConfirmNeeded(req, res, lead.id)) return;
    res.json(chooseActiveAgents(ws(req), keep));
  })
);
agents.post(
  "/agents/:id/pause",
  ownerOnly,
  h((req, res) => {
    if (!getAgent(ws(req), req.params.id)) return res.status(404).json({ error: tr(req, "err.notFound") });
    if (leadConfirmNeeded(req, res, req.params.id)) return;
    res.json(pauseAgent(ws(req), req.params.id));
  })
);
agents.post("/agents/:id/resume", ownerOnly, h((req, res) => res.json(resumeAgent(ws(req), req.params.id))));

agents.put(
  "/agents/:id",
  ownerOnly,
  h((req, res) => {
    if (!getAgent(ws(req), req.params.id)) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json(saveAgent(ws(req), AgentInput.parse(req.body), req.params.id));
  })
);

agents.delete(
  "/agents/:id",
  ownerOnly,
  h((req, res) => {
    db().prepare("DELETE FROM agents WHERE id = ? AND workspace_id = ?").run(req.params.id, ws(req));
    res.json({ ok: true });
  })
);

const toolKeys = TOOL_CATALOG.map((t) => t.key) as [string, ...string[]];
const AgentDraft = z.object({
  name: z.string(),
  description: z.string().describe("one sentence: what this agent is responsible for"),
  instructions: z.string().describe("detailed working instructions, tone, steps, what to do in common situations"),
  rules: z.string().describe("hard rules / boundaries, one per line"),
  tools: z.array(z.enum(toolKeys)),
  greeting: z.string().describe("first message for customers if this agent talks to customers, else empty"),
});
const TeamDraft = z.object({ manager: AgentDraft, specialists: z.array(AgentDraft) });

/** Builds a whole agent team (a manager and specialists) from a description. */
agents.post(
  "/agents/generate-team",
  ownerOnly,
  long("team", async (req, res) => {
    const { description } = z.object({ description: z.string().min(3).max(6000) }).parse(req.body);
    const w = ws(req);
    const { business_description: biz, locale } = db().prepare("SELECT business_description, locale FROM workspaces WHERE id = ?").get(w) as {
      business_description: string;
      locale: string;
    };
    assertRoom(w, "agents", 2); // at least a manager and one specialist
    const team = await generateStructured({
      workspaceId: w,
      feature: "team_builder",
      schema: TeamDraft,
      system: `You design AI agent teams for small businesses on ${brandFor(locale).nameEn}. A team has one manager agent, which talks to people and delegates, and 1-5 specialists with focused jobs.
Available tools (give each agent only what its job needs): ${TOOL_CATALOG.map((t) => `${t.key} = ${t.description}`).join("; ")}.
Write names, instructions and rules in the language of the request; if that is unclear, in ${languageName(locale)}. The agents will answer customers in that language by default. Instructions should be concrete and practical.`,
      prompt: `${biz ? `About the business: ${biz}\n\n` : ""}Team request:\n${description}`,
    });
    // 7D.13-P: room for the whole drafted team, before the first one is saved (never half a team).
    assertRoom(w, "agents", 1 + team.specialists.length);
    const manager = saveAgent(w, { ...team.manager, role: "manager", widget_enabled: false, parent_id: null });
    const specialists = team.specialists.map((s) =>
      saveAgent(w, { ...s, role: "specialist", parent_id: manager.id, widget_enabled: false })
    );
    res.json({ manager, specialists });
  }, (sent) => ({ title: sent.description }), (team: { manager: { id: string } }) => `/agents/${team.manager.id}`)
);

/** Owner-only conversations, hidden from other members (and API keys). */
const PRIVATE_HIDDEN = "AND c.owner_private = 0 AND c.channel NOT IN ('owner_whatsapp','owner_meeting','errand','routine')";

agents.get(
  "/agents/:id/conversations",
  h((req, res) => {
    res.json(
      db()
        .prepare(
          `SELECT c.id, c.channel, c.external_id, c.title, c.updated_at,
           (SELECT count(*) FROM messages m WHERE m.conversation_id = c.id) AS messages
           FROM conversations c WHERE c.workspace_id = ? AND c.agent_id = ? ${isOwnerUser(req) ? "" : PRIVATE_HIDDEN} ORDER BY c.updated_at DESC LIMIT 100`
        )
        .all(ws(req), req.params.id)
    );
  })
);

agents.get(
  "/conversations/:id",
  h((req, res) => {
    const c = db().prepare(`SELECT id, channel, title FROM conversations c WHERE id = ? AND workspace_id = ? ${isOwnerUser(req) ? "" : PRIVATE_HIDDEN}`).get(req.params.id, ws(req));
    if (!c) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json({ ...c, messages: toChatView(loadHistory(req.params.id)) });
  })
);

/** The last talk with this agent on the screen, as it stands: whoever left the page and comes back goes on from there. */
agents.get(
  "/agents/:id/talk",
  h((req, res) => {
    const user = req.auth!.user?.id;
    const t = user && getAgent(ws(req), req.params.id) ? lastTalk(ws(req), req.params.id, user, isOwnerUser(req)) : null;
    res.json(t && ({ ...t, messages: toChatView(loadHistory(t.id)) } satisfies LastTalk));
  })
);

agents.post(
  "/agents/:id/chat",
  h(async (req, res) => {
    const { message, conversationId, image, about } = z
      .object({ message: z.string().min(1).max(8000), conversationId: z.string().optional(), image: z.object({ base64: z.string().min(1).max(11_000_000) }).optional(), /** The piece in the gallery the message is about. */ about: z.string().max(100).optional() })
      .parse(req.body);
    // 7D.4 part 6: the owner can attach a photo (resized to JPEG in the browser); it is kept for the team.
    const images = image && isOwnerUser(req) ? [{ mime: "image/jpeg", base64: image.base64 }] : undefined;
    const agent = getAgent(ws(req), req.params.id);
    if (!agent) return res.status(404).json({ error: tr(req, "err.notFound") });
    let convId = conversationId;
    if (convId) {
      const ok = db().prepare(`SELECT 1 FROM conversations c WHERE id = ? AND workspace_id = ? AND agent_id = ? ${isOwnerUser(req) ? "" : PRIVATE_HIDDEN}`).get(convId, ws(req), agent.id);
      if (!ok) return res.status(404).json({ error: tr(req, "err.conversationNotFound") });
    } else convId = findOrCreateConversation(ws(req), agent.id, "agent", "web", "", message);
    // What the owner says to the team (and what the team reads for them, their mail too) stays theirs.
    if (isOwnerUser(req)) db().prepare("UPDATE conversations SET owner_private = 1 WHERE id = ?").run(convId);

    const conv = convId;
    await answerOnScreen(req, res, conv, message, async (send) => {
      const result = await runAgentTurn({ agent, channel: "web", history: loadHistory(conv), userText: about && isOwnerUser(req) ? message + noteAbout(ws(req), about) : message, images, byOwner: isOwnerUser(req), actor: actorFromRequest(req), board: { conversation: conv, by: req.auth!.user?.id }, onEvent: send });
      appendMessages(conv, result.appended);
    });
  })
);

// Routines: an agent runs a prompt on a schedule.
agents.get(
  "/routines",
  h((req, res) => {
    // Routines run as the owner (their prompts often say what the owner wants done): owner eyes only.
    if (!isOwnerUser(req)) return res.json([]);
    res.json(db().prepare("SELECT * FROM routines WHERE workspace_id = ? ORDER BY created_at DESC").all(ws(req)));
  })
);
agents.post(
  "/routines",
  ownerOnly,
  h(async (req, res) => {
    const input = z
      .object({ agent_id: z.string(), name: z.string().min(1).max(100), prompt: z.string().min(3).max(5000), every_minutes: z.number().int().min(15).max(60 * 24 * 31) })
      .parse(req.body);
    if (!getAgent(ws(req), input.agent_id)) return res.status(400).json({ error: tr(req, "err.agentNotFound") });
    // Each run is an AI request: a handful of routines a business (more on bigger plans).
    const { workspacePlan } = await import("../plans");
    const cap = { free: 2, starter: 10, pro: 25, business: 50, personal: 0 }[workspacePlan(ws(req)).plan];
    if ((db().prepare("SELECT count(*) AS n FROM routines WHERE workspace_id = ?").get(ws(req)) as { n: number }).n >= cap) return res.status(402).json({ error: tr(req, "err.routineLimit", { n: cap }) });
    const id = newId();
    db()
      .prepare("INSERT INTO routines (id, workspace_id, agent_id, name, prompt, every_minutes, enabled, next_run_at, created_at) VALUES (?,?,?,?,?,?,1,?,?)")
      .run(id, ws(req), input.agent_id, input.name, input.prompt, input.every_minutes, now() + input.every_minutes * 60e3, now());
    res.json({ id });
  })
);
agents.patch(
  "/routines/:id",
  ownerOnly,
  h((req, res) => {
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    db().prepare("UPDATE routines SET enabled = ? WHERE id = ? AND workspace_id = ?").run(enabled ? 1 : 0, req.params.id, ws(req));
    res.json({ ok: true });
  })
);
agents.delete(
  "/routines/:id",
  ownerOnly,
  h((req, res) => {
    db().prepare("DELETE FROM routines WHERE id = ? AND workspace_id = ?").run(req.params.id, ws(req));
    res.json({ ok: true });
  })
);
agents.post(
  "/routines/:id/run",
  ownerOnly,
  long("routine", async (req, res, seen) => {
    const r = db().prepare("SELECT id FROM routines WHERE id = ? AND workspace_id = ?").get(req.params.id, ws(req));
    if (!r) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json({ result: await runRoutine(req.params.id, seen) });
  }, (_, req) => {
    const r = db().prepare("SELECT agent_id, name FROM routines WHERE id = ? AND workspace_id = ?").get(req.params.id, ws(req)) as { agent_id: string; name: string } | undefined;
    return { private: true, agent: r?.agent_id, title: r?.name, href: r && `/agents/${r.agent_id}#routines` };
  })
);

// Ready-made templates for the workspace's market.
// The full team: the org chart, and setting it up in one step.
agents.get("/aiteam", h((req, res) => res.json(orgChart(ws(req)))));
agents.post(
  "/aiteam/install",
  h((req, res) => {
    const role = db().prepare("SELECT role FROM members WHERE workspace_id = ? AND user_id = ?").get(ws(req), req.auth!.user?.id ?? "") as { role: string } | undefined;
    if (req.auth!.user && role?.role !== "owner") return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json(installTeam(ws(req)));
  })
);

agents.get("/templates", h((req, res) => res.json(listTemplates(ws(req)))));
agents.post(
  "/templates/:key/install",
  h((req, res) => {
    const user = req.auth!.user;
    const role = user
      ? (db().prepare("SELECT role FROM members WHERE user_id = ? AND workspace_id = ?").get(user.id, ws(req)) as { role: string } | undefined)?.role
      : null;
    if (role !== "owner") return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json(installTemplate(ws(req), req.params.key));
  })
);
