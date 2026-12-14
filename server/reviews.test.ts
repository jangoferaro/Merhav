import { describe, expect, it, vi } from "vitest";

const replies: { id: string; text: string }[] = [];
let reviews: { id: string; name: string; author: string; stars: number; comment: string; createdAt: string; reply: string }[] = [];
vi.mock("./modules/gbp", async (orig) => ({
  ...((await orig()) as object),
  gbpConnected: () => true,
  gbpChosen: () => ({ account: "accounts/1", location: "locations/2", title: "x" }),
  gbpReviews: async () => reviews,
  gbpReply: async (_ws: string, id: string, text: string) => void replies.push({ id, text }),
  gbpReviewLink: async () => "https://g.page/r/review-me",
  draftReviewReply: async (_ws: string, r: { author: string }) => `תודה רבה ${r.author}!`,
}));

const { openDb, setDb, db } = await import("./db");
const { dueReviewReplies, dueReviewRequests, pendingDrafts, publishReply } = await import("./modules/reviews");
const { buildTools } = await import("./modules/tools");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('r','מספרת דנה','he','business',0), ('f','חינם','he','free',0)").run();
db().prepare("INSERT INTO gbp_location (workspace_id, account, location, title, updated_at) VALUES ('r','accounts/1','locations/2','x',0)").run();
const noon = Date.UTC(2026, 11, 9, 10, 0); // 12:00 in Israel
const book = (id: string, ws: string, phone: string, endedAgo: number, status = "confirmed") =>
  db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, starts_at, ends_at, status, source, created_at) VALUES (?,?,?,?,?, '', ?, ?, ?, 'manual', 0)").run(id, ws, "תספורת", "מאיה כהן", phone, noon - endedAgo - 3600e3, noon - endedAgo, status);

describe("review requests", () => {
  it("asks every customer once, a couple of hours after the visit, with the review link", async () => {
    book("b1", "r", "+972541112223", 3 * 3600e3);
    book("b2", "r", "+972541112223", 4 * 3600e3); // same customer, second visit: not asked twice
    book("b3", "r", "+972541119999", 30 * 60e3); // too soon
    book("b4", "r", "+972541118888", 5 * 3600e3, "cancelled");
    book("b5", "f", "+972541117777", 3 * 3600e3); // no add-on
    expect(await dueReviewRequests(noon)).toBe(1);
    const out = db().prepare("SELECT recipient, body FROM outbox").all() as { recipient: string; body: string }[];
    expect(out).toHaveLength(1);
    expect(out[0].body).toContain("https://g.page/r/review-me");
    expect(out[0].body).toContain("מאיה");
    expect(await dueReviewRequests(noon + 60e3)).toBe(0);
  });

  it("waits for daytime", async () => {
    book("b6", "r", "+972541116666", 3 * 3600e3 + 60e3); // its own start: one booking per start time (7B F15)
    const night = Date.UTC(2026, 11, 9, 21, 0); // 23:00 in Israel
    db().prepare("UPDATE bookings SET ends_at = ? WHERE id = 'b6'").run(night - 3 * 3600e3);
    expect(await dueReviewRequests(night)).toBe(0);
    expect((db().prepare("SELECT review_asked_at FROM bookings WHERE id = 'b6'").get() as { review_asked_at: number | null }).review_asked_at).toBeNull();
  });
});

describe("replies to new reviews", () => {
  it("skips old reviews on the first look, drafts new ones, and posts only what the owner approves", async () => {
    reviews = [{ id: "old", name: "n", author: "יוסי", stars: 5, comment: "מעולה", createdAt: "", reply: "" }];
    expect(await dueReviewReplies(noon)).toBe(0);
    reviews.push({ id: "new", name: "n", author: "רותי", stars: 4, comment: "נחמד מאוד", createdAt: "", reply: "" });
    expect(await dueReviewReplies(noon + 3600e3)).toBe(0); // polled at most every 3 hours
    expect(await dueReviewReplies(noon + 4 * 3600e3)).toBe(1);
    expect(pendingDrafts("r").map((d) => d.review_id)).toEqual(["new"]);
    expect(replies).toHaveLength(0);
    await publishReply("r", "new");
    expect(replies).toEqual([{ id: "new", text: "תודה רבה רותי!" }]);
    expect(pendingDrafts("r")).toHaveLength(0);
  });

  it("gives the owner's team the publish tool, never a customer conversation", () => {
    const names = (ts: { name: string }[]) => ts.map((t) => t.name);
    expect(names(buildTools("r", ["approvals"], "agent", undefined, true))).toContain("publish_review_reply");
    expect(names(buildTools("r", ["approvals"], "agent"))).not.toContain("publish_review_reply");
    expect(names(buildTools("r", ["approvals"], "agent", { conversationId: "c" }))).not.toContain("publish_review_reply");
    expect(names(buildTools("f", ["approvals"], "agent", undefined, true))).not.toContain("publish_review_reply");
  });
});
