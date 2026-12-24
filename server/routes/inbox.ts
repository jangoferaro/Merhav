import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { getCustomerConversation, inboxThread, listInbox, markHandoffSeen, setMode, teamReply } from "../modules/handoff";
import { h, isOwnerUser, serial, ws } from "./util";
import { tr } from "../locale";

/** Conversations with customers, and the team's side of a hand-off. */
export const inbox = Router();
inbox.use("/inbox", requireAuth);
// Only customer conversations, so the owner's own chats with the team stay private.
inbox.use("/inbox/:id", (req, res, next) =>
  getCustomerConversation(ws(req), req.params.id) ? next() : res.status(404).json({ error: tr(req, "err.conversationNotFound") })
);

inbox.get(
  "/inbox",
  h((req, res) => {
    res.json(listInbox(ws(req), req.query.filter === "all" ? "all" : "human"));
  })
);

inbox.get(
  "/inbox/:id",
  h((req, res) => {
    const c = getCustomerConversation(ws(req), req.params.id);
    if (!c) return res.status(404).json({ error: tr(req, "err.conversationNotFound") });
    // 7D.17 N2: a person of the team opened the case (the evidence behind "seen"; an API key is not a person).
    markHandoffSeen(ws(req), c.id, req.auth?.via ?? "");
    res.json({
      id: c.id,
      channel: c.channel,
      external_id: c.external_id,
      title: c.title,
      mode: c.mode,
      handoff_summary: c.handoff_summary,
      handoff_at: c.handoff_at,
      thread: inboxThread(c.id),
    });
  })
);

inbox.post(
  "/inbox/:id/reply",
  h(async (req, res) => {
    const { text } = z.object({ text: z.string().min(1).max(4000) }).parse(req.body);
    // 7D.13: a person of the team answers in the inbox (their own words); an API key (an automation) does
    // not write to customers in the business's name: it is not the owner and never approves a send.
    if (req.auth!.via === "api_key") return res.status(403).json({ error: tr(req, "err.approvalOwnerOnly") });
    const author = req.auth!.user?.name ?? "team";
    const result = await serial(req.params.id, () => teamReply(ws(req), req.params.id, text, author));
    res.json(result);
  })
);

inbox.post(
  "/inbox/:id/mode",
  h((req, res) => {
    const { mode } = z.object({ mode: z.enum(["ai", "human", "closed"]) }).parse(req.body);
    setMode(ws(req), req.params.id, mode);
    res.json({ ok: true });
  })
);

/** The customer asked to be forgotten: everything the business holds about them goes (owners only). */
inbox.post(
  "/inbox/:id/forget",
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { forgetCustomer } = await import("../modules/forget");
    res.json(await forgetCustomer(ws(req), { conversationId: req.params.id }));
  })
);
