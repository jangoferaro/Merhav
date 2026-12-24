import { Router } from "express";
import { z } from "zod";
import { db } from "../db";
import { rateLimit, requireAuth } from "../auth";
import { addDocument, deleteDocument, listDocuments } from "../modules/brain";
import { appendMessages, findOrCreateConversation, loadHistory, toChatView } from "../modules/agents";
import { buildTools } from "../modules/tools";
import { pdfToText, runToolLoop, type MessageParam } from "../llm";
import { begin, lastTalk } from "../modules/now";
import type { LastTalk } from "../../shared/now";
import { brandFor } from "../../shared/brand";
import { languageRuleFor } from "../upgrades/coreTexts";
import { answerOnScreen, h, isOwnerUser, long, ws } from "./util";
import { assertAi, assertRoom, countAiReply } from "../plans";
import { parseProfile, profilePrompt } from "../../shared/profile";
import { tr } from "../locale";
import { nowLine } from "../../shared/time";

export const brain = Router();
brain.use(requireAuth);

brain.get("/docs", h((req, res) => res.json(listDocuments(ws(req)))));

brain.get(
  "/docs/:id",
  h((req, res) => {
    const doc = db().prepare("SELECT id, title, source, content, created_at FROM docs WHERE id = ? AND workspace_id = ?").get(req.params.id, ws(req));
    if (!doc) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json(doc);
  })
);

brain.post(
  "/docs",
  h((req, res) => {
    const { title, content } = z.object({ title: z.string().min(1).max(200), content: z.string().min(1).max(2_000_000) }).parse(req.body);
    res.json(addDocument(ws(req), title, content, "text", isOwnerUser(req)));
  })
);

/** File upload as JSON {filename, base64}. Text formats are stored as-is, PDFs are transcribed by Claude. */
brain.post(
  "/upload",
  long("doc", async (req, res) => {
    const { filename, base64 } = z.object({ filename: z.string().min(1), base64: z.string().min(1) }).parse(req.body);
    const ext = filename.toLowerCase().split(".").pop() ?? "";
    let content: string;
    // Reading a PDF is an AI call: within the plan, room for one more document first, and a few an hour.
    assertRoom(ws(req), "docs");
    if (ext === "pdf") {
      assertAi(ws(req));
      if (!rateLimit(`pdf:${ws(req)}`, 20, 3600e3)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
      content = await pdfToText(ws(req), base64);
      countAiReply(ws(req), "pdf");
    }
    else if (["txt", "md", "csv", "json", "tsv", "html", "htm", "xml"].includes(ext)) {
      content = Buffer.from(base64, "base64").toString("utf8");
      if (ext === "html" || ext === "htm") content = content.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ");
    } else return res.status(400).json({ error: tr(req, "err.fileType") });
    if (!content.trim()) return res.status(400).json({ error: tr(req, "err.fileEmpty") });
    res.json(addDocument(ws(req), filename, content, ext, isOwnerUser(req)));
  }, (sent) => ({ title: sent.filename }))
);

/** A meeting or call recording, written up as a document (spec, minutes, proposal basis). */
brain.post(
  "/recording",
  long("doc", async (req, res) => {
    const { filename, base64, mime, kind } = z
      .object({ filename: z.string().min(1).max(300), base64: z.string().min(1), mime: z.string().max(100), kind: z.enum(["spec", "summary", "proposal"]) })
      .parse(req.body);
    const { documentFromRecording } = await import("../modules/recording");
    res.json(await documentFromRecording(ws(req), Buffer.from(base64, "base64"), mime, kind, filename));
  }, (sent) => ({ title: sent.filename }))
);

brain.delete(
  "/docs/:id",
  h((req, res) => {
    deleteDocument(ws(req), req.params.id);
    res.json({ ok: true });
  })
);

brain.get(
  "/conversations",
  h((req, res) => {
    res.json(
      db()
        .prepare("SELECT id, title, updated_at FROM conversations WHERE workspace_id = ? AND kind = 'brain' ORDER BY updated_at DESC LIMIT 50")
        .all(ws(req))
    );
  })
);

/** The last talk with the brain, as it stands: whoever left the page and comes back goes on from there. */
brain.get(
  "/talk",
  h((req, res) => {
    const user = req.auth!.user?.id, t = user ? lastTalk(ws(req), null, user, isOwnerUser(req)) : null;
    res.json(t && ({ ...t, messages: toChatView(loadHistory(t.id)) } satisfies LastTalk));
  })
);

brain.get(
  "/conversations/:id",
  h((req, res) => {
    const c = db().prepare("SELECT id FROM conversations WHERE id = ? AND workspace_id = ? AND kind = 'brain'").get(req.params.id, ws(req));
    if (!c) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json({ messages: toChatView(loadHistory(req.params.id)) });
  })
);

function brainSystem(workspaceId: string) {
  const w = db().prepare("SELECT name, business_description, locale, profile FROM workspaces WHERE id = ?").get(workspaceId) as {
    name: string;
    business_description: string;
    locale: string;
    profile: string;
  };
  return `You are the business brain of "${w.name}" on ${brandFor(w.locale).nameEn}: an analyst that answers questions about this business from its own data.
${w.business_description ? `About the business: ${w.business_description}\n` : ""}${profilePrompt(parseProfile(w.profile))}

You have two sources: the business's documents (search_knowledge) and the live records in its apps (list_apps, query_records). Look things up before you answer: search with several phrasings, and read records when the question is about numbers, customers, orders, trends or status.
Ground every claim in what you found. Cite documents as (<the word "source" in the answer language>: <title>) and say which app/entity numbers came from. When the data doesn't answer the question, say exactly what's missing instead of guessing. For decisions, give a clear recommendation with the reasons from the data.
${languageRuleFor(workspaceId, w.locale)} Be concise, with markdown lists or small tables when helpful. ${nowLine(w.locale)}`;
}

brain.post(
  "/ask",
  h(async (req, res) => {
    const { message, conversationId } = z.object({ message: z.string().min(1).max(8000), conversationId: z.string().optional() }).parse(req.body);
    const w = ws(req);
    let convId = conversationId;
    if (convId) {
      const ok = db().prepare("SELECT 1 FROM conversations WHERE id = ? AND workspace_id = ? AND kind = 'brain'").get(convId, w);
      if (!ok) return res.status(404).json({ error: tr(req, "err.conversationNotFound") });
    } else convId = findOrCreateConversation(w, null, "brain", "web", "", message);

    assertAi(w);
    const conv = convId;
    await answerOnScreen(req, res, conv, message, async (send) => {
      const seen = begin(w, { kind: "brain", by: req.auth!.user?.id, title: message, conversation: conv });
      try {
        const history = loadHistory(conv);
        const userMsg: MessageParam = { role: "user", content: message };
        const result = await runToolLoop({
          workspaceId: w,
          feature: "brain",
          system: brainSystem(w),
          history: [...history, userMsg],
          tools: buildTools(w, ["knowledge", "read_data"], tr(req, "actor.brain")),
          onEvent: (e) => (seen.event(e), send(e)),
        });
        appendMessages(conv, [userMsg, ...result.appended]);
        countAiReply(w, "brain");
        seen.end(true);
      } catch (e) {
        seen.end(false);
        throw e;
      }
    });
  })
);
