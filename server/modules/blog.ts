import crypto from "node:crypto";
import { z } from "zod";
import { db, newId, now, logActivity } from "../db";
import { UserError } from "../errors";
import { writeContent } from "../writing";
import { workspaceLocale, wsText } from "../locale";
import { languageName } from "../../shared/locale";
import { parseProfile } from "../../shared/profile";
import { createImageFromScratch, getMedia } from "./studio";
import { imageGenReady } from "./studio/imagegen";

export type Post = { id: string; workspace_id: string; slug: string; title: string; excerpt: string; body: string; cover_id: string; status: "draft" | "published"; created_at: number; published_at: number | null };

export const PostInput = z.object({
  title: z.string().min(1).max(200),
  excerpt: z.string().max(400).default(""),
  body: z.string().max(40000).default(""),
  cover_id: z.string().max(64).default(""),
  status: z.enum(["draft", "published"]).default("draft"),
});

/** Address of an article: latin letters and digits from the title, or a short random one for Hebrew titles. */
const slugFrom = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50) || crypto.randomBytes(4).toString("hex");

export const listPosts = (workspaceId: string, onlyPublished = false) =>
  db()
    .prepare(`SELECT * FROM posts WHERE workspace_id = ? ${onlyPublished ? "AND status = 'published'" : ""} ORDER BY coalesce(published_at, created_at) DESC LIMIT 200`)
    .all(workspaceId) as Post[];

export const getPost = (workspaceId: string, idOrSlug: string) =>
  (db().prepare("SELECT * FROM posts WHERE workspace_id = ? AND (id = ? OR slug = ?)").get(workspaceId, idOrSlug, idOrSlug) as Post | undefined) ?? null;

export function savePost(workspaceId: string, input: z.input<typeof PostInput>, id?: string) {
  const p = PostInput.parse(input);
  if (p.cover_id && !getMedia(workspaceId, p.cover_id)?.mime.startsWith("image/")) p.cover_id = "";
  if (id) {
    const cur = getPost(workspaceId, id);
    if (!cur) throw new UserError("err.notFound", undefined, 404);
    const publishedAt = p.status === "published" ? cur.published_at ?? now() : null;
    db()
      .prepare("UPDATE posts SET title=?, excerpt=?, body=?, cover_id=?, status=?, published_at=? WHERE id=? AND workspace_id=?")
      .run(p.title, p.excerpt, p.body, p.cover_id, p.status, publishedAt, id, workspaceId);
    return getPost(workspaceId, id)!;
  }
  const newPostId = newId();
  let slug = slugFrom(p.title);
  if (getPost(workspaceId, slug)) slug = `${slug}-${crypto.randomBytes(2).toString("hex")}`;
  db()
    .prepare("INSERT INTO posts (id, workspace_id, slug, title, excerpt, body, cover_id, status, created_at, published_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(newPostId, workspaceId, slug, p.title, p.excerpt, p.body, p.cover_id, p.status, now(), p.status === "published" ? now() : null);
  return getPost(workspaceId, newPostId)!;
}

export function deletePost(workspaceId: string, id: string) {
  db().prepare("DELETE FROM posts WHERE id = ? AND workspace_id = ?").run(id, workspaceId);
}

const Written = z.object({
  title: z.string().describe("article title: specific and useful, what a customer would search for, under 70 characters"),
  excerpt: z.string().describe("one or two sentences that make a reader want to read it"),
  body: z.string().describe("the article in Markdown: 500-900 words, short paragraphs, 3-5 '## ' subheadings, practical advice, ending with a friendly call to action to book or contact the business"),
  imagePrompt: z.string().describe("in English: one realistic photo that fits the article, no text in it"),
});

/**
 * The business's content writer drafts an article from a topic, grounded in the profile, with a cover
 * photo drawn from scratch when an image model is connected. It stays a draft until the owner publishes.
 */
/** 7D.12: the same topic asked again within a week (a routine, a retry, two people) gets the article already written. */
const SAME_TOPIC_MS = 7 * 24 * 3600e3;
const topicKey = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
const writing = new Map<string, Promise<Post & { coverError: string | null; duplicate?: boolean }>>();

export async function writePost(workspaceId: string, topic: string, /** How far it is, for whoever waits (modules/now.ts). */ stage: (s: string) => void = () => {}): Promise<Post & { coverError: string | null; duplicate?: boolean }> {
  const key = topicKey(topic);
  const done = db().prepare("SELECT id FROM posts WHERE workspace_id = ? AND topic = ? AND created_at > ? ORDER BY created_at DESC LIMIT 1").get(workspaceId, key, now() - SAME_TOPIC_MS) as { id: string } | undefined;
  if (done) return { ...getPost(workspaceId, done.id)!, coverError: null, duplicate: true };
  const inFlight = writing.get(`${workspaceId}\u0000${key}`);
  if (inFlight) return { ...(await inFlight), duplicate: true };
  const job = writeNewPost(workspaceId, topic, key, stage);
  writing.set(`${workspaceId}\u0000${key}`, job);
  try {
    return await job;
  } finally {
    writing.delete(`${workspaceId}\u0000${key}`);
  }
}

async function writeNewPost(workspaceId: string, topic: string, key: string, stage: (s: string) => void) {
  stage("blog.stage.words");
  const locale = workspaceLocale(workspaceId);
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(workspaceId) as { name: string; business_description: string; profile: string };
  const p = parseProfile(w.profile);
  const a = await writeContent({
    workspaceId,
    feature: "blog",
    schema: Written,
    maxEmoji: 0,
    textOf: (x) => [x.title, x.excerpt, x.body].join("\n"),
    system: `You write helpful articles for a small local business's website, to bring customers from Google and build trust. Write in ${languageName(locale)}, natural and warm, in the business's tone. Give real, practical value. Never invent facts about the business, prices, results, studies, statistics or testimonials; general professional knowledge is fine. No medical, legal or financial promises.`,
    prompt: `Business: ${w.name}\n${w.business_description}\nServices: ${p.services.map((s) => `${s.name} ${s.price}`).join("; ")}\nArea: ${p.address || p.serviceArea}\nTone: ${p.tone} ${p.toneNotes}\nArticle topic: ${topic}`,
  });
  let cover = "";
  let coverError: string | null = null;
  if (imageGenReady() && a.imagePrompt) {
    stage("blog.stage.picture");
    try {
      cover = (await createImageFromScratch(workspaceId, a.imagePrompt, "landscape")).id;
    } catch (e) {
      // F10: kept and recorded, never swallowed.
      console.warn("blog cover:", (e as Error).message);
      coverError = (e as Error).message.slice(0, 160);
    }
  }
  const post = savePost(workspaceId, { title: a.title, excerpt: a.excerpt, body: a.body, cover_id: cover, status: "draft" });
  db().prepare("UPDATE posts SET topic = ? WHERE id = ?").run(key, post.id);
  logActivity(workspaceId, "blog", wsText(workspaceId, "activity.postDrafted", { title: post.title.slice(0, 80) }), { id: post.id });
  if (coverError) {
    const { recordAction } = await import("../actionResults");
    recordAction({ workspaceId, kind: "studio.image", status: "PARTIAL_SUCCESS", failure: "partial", reason: `blog cover photo could not be made: ${coverError}`, recovery: "the draft is saved without a cover; the owner can add one or ask again", proof: { post: post.id }, needsHuman: false });
  }
  return { ...post, coverError };
}
