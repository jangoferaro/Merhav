import { z } from "zod";
import { db, now } from "../db";
import { gapi, hasGoogleScope } from "./google";
import { writeContent } from "../writing";
import { workspaceLocale } from "../locale";
import { languageName } from "../../shared/locale";
import { givenLine } from "./given";

/**
 * Google Business Profile (the business's listing on Google Search and Maps), through the Google
 * connector with the "business.manage" consent: choose the location, publish posts with a picture,
 * read reviews and answer them (drafted by the team, sent when the owner approves).
 * Google grants API access to the Business Profile APIs on request (a short form in Google Cloud).
 */
const ACCOUNTS = "https://mybusinessaccountmanagement.googleapis.com/v1/accounts";
const INFO = "https://mybusinessbusinessinformation.googleapis.com/v1";
const V4 = "https://mybusiness.googleapis.com/v4";

export const gbpConnected = (ws: string) => hasGoogleScope(ws, "business");

export async function gbpLocations(ws: string) {
  const accounts = await gapi<{ accounts?: { name: string; accountName: string }[] }>(ws, ACCOUNTS);
  const out: { account: string; location: string; title: string }[] = [];
  for (const a of accounts.accounts ?? []) {
    const l = await gapi<{ locations?: { name: string; title: string }[] }>(ws, `${INFO}/${a.name}/locations?readMask=name,title&pageSize=100`);
    for (const loc of l.locations ?? []) out.push({ account: a.name, location: loc.name, title: loc.title });
  }
  return out;
}

type Loc = { account: string; location: string; title: string };
export function gbpChosen(ws: string) {
  return (db().prepare("SELECT account, location, title FROM gbp_location WHERE workspace_id = ?").get(ws) as Loc | undefined) ?? null;
}

export function gbpChoose(ws: string, loc: Loc) {
  db()
    .prepare("INSERT INTO gbp_location (workspace_id, account, location, title, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET account = excluded.account, location = excluded.location, title = excluded.title, updated_at = excluded.updated_at")
    .run(ws, loc.account, loc.location, loc.title, now());
  return gbpChosen(ws);
}

/** The v4 path of the chosen location: accounts/{a}/locations/{l}. */
function v4Path(ws: string) {
  const c = gbpChosen(ws);
  if (!c) throw new Error("Google Business Profile: choose a location first");
  return `${c.account}/${c.location}`;
}

/** A "What's new" post with the picture. */
export async function gbpPost(ws: string, mediaId: string, caption: string) {
  const { publicMediaUrl } = await import("./social");
  const { getMedia } = await import("./studio");
  const m = getMedia(ws, mediaId);
  const media = m && m.mime !== "video/mp4" ? [{ mediaFormat: "PHOTO", sourceUrl: await publicMediaUrl(ws, mediaId) }] : [];
  const r = await gapi<{ name?: string }>(ws, `${V4}/${v4Path(ws)}/localPosts`, {
    method: "POST",
    body: JSON.stringify({ languageCode: workspaceLocale(ws), summary: caption.slice(0, 1500), topicType: "STANDARD", media }),
  });
  return r.name ?? "";
}

export type Review = { id: string; name: string; author: string; stars: number; comment: string; createdAt: string; reply: string };
const STARS: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

export async function gbpReviews(ws: string): Promise<Review[]> {
  const r = await gapi<{ reviews?: { name: string; reviewId: string; reviewer?: { displayName?: string }; starRating?: string; comment?: string; createTime?: string; reviewReply?: { comment?: string } }[] }>(
    ws,
    `${V4}/${v4Path(ws)}/reviews?pageSize=50`
  );
  return (r.reviews ?? []).map((x) => ({
    id: x.reviewId,
    name: x.name,
    author: x.reviewer?.displayName ?? "",
    stars: STARS[x.starRating ?? ""] ?? 0,
    comment: x.comment ?? "",
    createdAt: x.createTime ?? "",
    reply: x.reviewReply?.comment ?? "",
  }));
}

/** The link Google gives for writing a review of the chosen location. */
export async function gbpReviewLink(ws: string) {
  const c = gbpChosen(ws);
  if (!c) return "";
  const r = await gapi<{ metadata?: { newReviewUri?: string; placeId?: string } }>(ws, `${INFO}/${c.location}?readMask=metadata`);
  return r.metadata?.newReviewUri || (r.metadata?.placeId ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent(r.metadata.placeId)}` : "");
}

export async function gbpReply(ws: string, reviewId: string, comment: string) {
  await gapi(ws, `${V4}/${v4Path(ws)}/reviews/${encodeURIComponent(reviewId)}/reply`, { method: "PUT", body: JSON.stringify({ comment: comment.slice(0, 4000) }) });
}

/** A warm, short public reply in the owner's voice; promises only what the business information supports. */
export async function draftReviewReply(ws: string, review: { author: string; stars: number; comment: string }) {
  const w = db().prepare("SELECT name, business_description FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string };
  // Same house style and editor pass as every other public text (clichés, emoji, slash forms).
  const r = await writeContent({
    workspaceId: ws,
    feature: "gbp:reply",
    schema: z.object({ reply: z.string() }),
    maxEmoji: 1,
    textOf: (d) => d.reply,
    system: `You write public replies to Google reviews for a small business, in ${languageName(workspaceLocale(ws))}, in the owner's own voice: warm, short (2-4 sentences), personal, mentioning one concrete detail from the review. For a negative review: calm, no arguing, no excuses, invite them to talk privately; promise nothing that is not in the business information. Never reveal private details about the customer.`,
    prompt: `Business: ${w.name}\n${w.business_description}${givenLine(ws)}\n\nReview by ${review.author || "a customer"} (${review.stars}/5):\n${review.comment || "(no text)"}`,
  });
  return r.reply;
}
