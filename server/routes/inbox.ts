import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { getCustomerConversation, inboxThread, listInbox, setMode, teamReply } from "../modules/handoff";
import { h, serial, ws } from "./util";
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
