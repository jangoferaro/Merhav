import { db, now, logActivity } from "../db";
import { localeInfo } from "../../shared/locale";
import { utcToZoned } from "../../shared/booking";
import { parseProfile, safeLink } from "../../shared/profile";
import { workspaceLocale, wsText } from "../locale";
import { queueMessage } from "../approvals";
import { listServiceCases } from "./serviceCases";
import { hasAddon } from "./addons";
import { draftReviewReply, gbpChosen, gbpConnected, gbpReply, gbpReviewLink, gbpReviews } from "./gbp";
import { notifyOwner } from "./ownerline";
import { recordAction } from "../actionResults";

/**
 * The "reviews" add-on.
 *  1. After a visit, every customer gets one short thank-you with the link to leave a Google review.
 *     Everyone is asked the same way: Google forbids asking only happy customers ("review gating").
 *     Once per customer in 120 days, only in daytime hours, through the outbox (the owner's approval rules).
 *  2. Every new Google review gets a reply drafted in the owner's voice; the owner sees it on WhatsApp
 *     and says "publish" (or writes their own). Nothing is posted without them.
 */

const ASK_AFTER = 2 * 3600e3;
const ASK_WINDOW = 3 * 24 * 3600e3;
const ONCE_IN = 120 * 24 * 3600e3;
const POLL_EVERY = 3 * 3600e3;

const zone = (ws: string) => localeInfo(workspaceLocale(ws)).timeZone;

/** Where customers leave a review: the owner's own link, else the one Google gives for their listing. */
export async function reviewLink(ws: string) {
  const w = db().prepare("SELECT profile FROM workspaces WHERE id = ?").get(ws) as { profile: string } | undefined;
  const own = safeLink(parseProfile(w?.profile ?? "{}").reviewLink);
  if (own) return own;
  if (!gbpConnected(ws) || !gbpChosen(ws)) return "";
  return (await gbpReviewLink(ws).catch(() => "")) || "";
}

type Due = { id: string; workspace_id: string; customer_name: string; phone: string; email: string; business: string };

/** Review requests for visits that ended a couple of hours ago. Runs from the scheduler. */
export async function dueReviewRequests(at = now()) {
  const rows = db()
    .prepare(
      `SELECT b.id, b.workspace_id, b.customer_name, b.phone, b.email, w.name AS business FROM bookings b JOIN workspaces w ON w.id = b.workspace_id
       WHERE b.review_asked_at IS NULL AND b.status IN ('confirmed','completed') AND b.ends_at BETWEEN ? AND ? AND (b.phone != '' OR b.email != '')`
    )
    .all(at - ASK_WINDOW, at - ASK_AFTER) as Due[];
  const links = new Map<string, string>();
  let sent = 0;
  for (const b of rows) {
    if (!hasAddon(b.workspace_id, "reviews")) continue;
    const hour = Number(utcToZoned(at, zone(b.workspace_id)).time.slice(0, 2));
    if (hour < 9 || hour >= 20) continue; // tried again on a later run, inside the window
    // 7D.13: never ask for a review while the customer has an open complaint (a case with a person, or closed
    // with their message unanswered); not marked, so a later run inside the window asks once the case is over.
    if ([b.phone, b.email].some((c) => c && listServiceCases(b.workspace_id, { state: "open", contact: c }).length)) continue;
    if (!links.has(b.workspace_id)) links.set(b.workspace_id, await reviewLink(b.workspace_id));
    const link = links.get(b.workspace_id)!;
    // Marked first, so a slow send never asks twice for this visit; a business with no link yet just skips.
    db().prepare("UPDATE bookings SET review_asked_at = ? WHERE id = ?").run(link ? at : -1, b.id);
    if (!link) continue;
    // Release 2026-12-21 (owner decision): the 120 days count from the last request that was really SENT to
    // this customer. A visit, a failed attempt or a request still waiting for approval does not restart them;
    // one still waiting (or being sent) is not doubled either.
    const last = lastReviewRequest(b.workspace_id, [b.phone, b.email]);
    if (last.waiting || (last.sentAt && last.sentAt > at - ONCE_IN)) continue;
    const channel = b.phone ? "whatsapp" : "email";
    await queueMessage(b.workspace_id, "reminders", {
      channel,
      recipient: b.phone || b.email,
      subject: channel === "email" ? wsText(b.workspace_id, "reviews.askSubject", { business: b.business }) : "",
      body: wsText(b.workspace_id, "reviews.askText", { name: b.customer_name.split(" ")[0], business: b.business, link }),
      // 7D.13: an invitation (a review, a come-back) is marketing: never to someone who opted out.
      purpose: "marketing",
      ref: `review:${b.id}`,
      dedupeKey: `review:${b.id}`,
    });
    sent++;
  }
  return sent;
}

/**
 * The last review request to this customer (by phone or e-mail): when one was really sent, and whether one is
 * still waiting (for the owner's approval, or being sent). Requests from before release 2026-12-21 carry no
 * ref: such a visit counts only when a message to the same customer was really sent within a week of it.
 */
export function lastReviewRequest(ws: string, contacts: string[]): { sentAt: number; waiting: boolean } {
  const cs = contacts.filter(Boolean).map((c) => c.toLowerCase());
  if (!cs.length) return { sentAt: 0, waiting: false };
  const marks = cs.map(() => "?").join(",");
  const tagged = db()
    .prepare(`SELECT max(CASE WHEN status = 'sent' THEN sent_at END) AS sentAt, max(status IN ('pending','sending')) AS waiting FROM outbox WHERE workspace_id = ? AND ref LIKE 'review:%' AND lower(recipient) IN (${marks})`)
    .get(ws, ...cs) as { sentAt: number | null; waiting: number | null };
  const legacy = db()
    .prepare(
      `SELECT max(o.sent_at) AS sentAt FROM bookings b JOIN outbox o ON o.workspace_id = b.workspace_id AND o.status = 'sent' AND o.ref = ''
         AND lower(o.recipient) IN (${marks}) AND o.sent_at BETWEEN b.review_asked_at AND b.review_asked_at + 7 * 86400000
       WHERE b.workspace_id = ? AND b.review_asked_at > 0 AND ((b.phone != '' AND lower(b.phone) IN (${marks})) OR (b.email != '' AND lower(b.email) IN (${marks})))`
    )
    .get(...cs, ws, ...cs, ...cs) as { sentAt: number | null };
  return { sentAt: Math.max(tagged.sentAt ?? 0, legacy.sentAt ?? 0), waiting: Boolean(tagged.waiting) };
}

export type Draft = { review_id: string; author: string; stars: number; comment: string; draft: string; status: "drafted" | "posted" | "skipped"; created_at: number };

/** New Google reviews: a reply drafted for each, and the owner told on WhatsApp. Runs from the scheduler. */
export async function dueReviewReplies(at = now()) {
  const wss = (db().prepare("SELECT workspace_id FROM gbp_location").all() as { workspace_id: string }[]).map((r) => r.workspace_id);
  let drafted = 0;
  for (const ws of wss) {
    if (!hasAddon(ws, "reviews") || !gbpConnected(ws)) continue;
    const poll = db().prepare("SELECT at, seeded FROM review_poll WHERE workspace_id = ?").get(ws) as { at: number; seeded: number } | undefined;
    const last = poll?.at ?? 0;
    if (at - last < POLL_EVERY) continue;
    db().prepare("INSERT INTO review_poll (workspace_id, at, seeded) VALUES (?,?,0) ON CONFLICT(workspace_id) DO UPDATE SET at = excluded.at").run(ws, at);
    // F20: the first look counts only once it worked (a failed one must not turn old reviews into new ones).
    const first = !poll?.seeded;
    let reviews;
    try {
      reviews = await gbpReviews(ws);
    } catch (e) {
      console.warn("reviews fetch:", (e as Error).message);
      recordAction({ workspaceId: ws, kind: "reviews.poll", status: "FAILED", failure: "temporary", reason: `Google reviews could not be read: ${(e as Error).message.slice(0, 120)}`, recovery: "read again on the next run", needsHuman: false, idemKey: `reviews:poll:${new Date(at).toISOString().slice(0, 10)}` });
      continue;
    }
    if (first) db().prepare("UPDATE review_poll SET seeded = 1 WHERE workspace_id = ?").run(ws);
    for (const r of reviews) {
      if (r.reply || db().prepare("SELECT 1 FROM review_drafts WHERE workspace_id = ? AND review_id = ?").get(ws, r.id)) continue;
      // The first look only records what is already there: the owner isn't flooded with old reviews.
      if (first) {
        db().prepare("INSERT INTO review_drafts (workspace_id, review_id, author, stars, comment, draft, status, created_at) VALUES (?,?,?,?,?, '', 'skipped', ?)").run(ws, r.id, r.author, r.stars, r.comment, at);
        continue;
      }
      const draft = await draftReviewReply(ws, r).catch((e) => {
        // Not saved: tried again on the next run (the review is still new then). Recorded once per review.
        console.warn("review draft:", (e as Error).message);
        recordAction({ workspaceId: ws, kind: "reviews.draft", status: "FAILED", failure: "temporary", reason: `a reply to a new review could not be drafted: ${(e as Error).message.slice(0, 120)}`, recovery: "tried again on the next run", proof: { review: r.id }, needsHuman: false, idemKey: `reviews:draft:${r.id}` });
        return "";
      });
      if (!draft) continue;
      db().prepare("INSERT INTO review_drafts (workspace_id, review_id, author, stars, comment, draft, status, created_at) VALUES (?,?,?,?,?,?, 'drafted', ?)").run(ws, r.id, r.author, r.stars, r.comment, draft, at);
      drafted++;
      const told = await notifyOwner(ws, wsText(ws, "reviews.newReview", { author: r.author || "—", stars: "★".repeat(r.stars), comment: r.comment.slice(0, 500) || "—", draft }), { recorded: true }).catch(() => false);
      if (!told) recordAction({ workspaceId: ws, kind: "reviews.notice", status: "FAILED", failure: "not_connected", reason: "the owner could not be told about a new review on WhatsApp", recovery: "the drafted reply waits in the reviews list", proof: { review: r.id }, needsHuman: true, idemKey: `reviews:notice:${r.id}` });
    }
  }
  return drafted;
}

export function pendingDrafts(ws: string): Draft[] {
  return db().prepare("SELECT review_id, author, stars, comment, draft, status, created_at FROM review_drafts WHERE workspace_id = ? AND status = 'drafted' ORDER BY created_at DESC LIMIT 20").all(ws) as Draft[];
}

/** Posts the reply (the draft, or the owner's own words) on Google. */
export async function publishReply(ws: string, reviewId: string, text?: string) {
  const d = db().prepare("SELECT draft, author FROM review_drafts WHERE workspace_id = ? AND review_id = ?").get(ws, reviewId) as { draft: string; author: string } | undefined;
  const body = (text ?? "").trim() || d?.draft || "";
  if (!body) throw new Error("No reply text");
  await gbpReply(ws, reviewId, body);
  db().prepare("UPDATE review_drafts SET status = 'posted', draft = ? WHERE workspace_id = ? AND review_id = ?").run(body, ws, reviewId);
  logActivity(ws, "review", wsText(ws, "reviews.activityReplied", { author: d?.author || "—" }));
  return body;
}

export function skipReply(ws: string, reviewId: string) {
  db().prepare("UPDATE review_drafts SET status = 'skipped' WHERE workspace_id = ? AND review_id = ?").run(ws, reviewId);
}
