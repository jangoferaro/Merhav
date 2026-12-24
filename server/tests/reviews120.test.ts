/**
 * Release 2026-12-21, owner decision: the 120 days between review requests count from the last request that
 * was really sent. A visit, a failed attempt or a request still waiting for approval does not restart them,
 * and nothing is asked twice. Before: every visit moved the anchor, so a monthly customer was asked once, ever.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("../modules/gbp", async (orig) => ({
  ...((await orig()) as object),
  gbpConnected: () => true,
  gbpChosen: () => ({ account: "accounts/1", location: "locations/2", title: "x" }),
  gbpReviewLink: async () => "https://g.page/r/review-me",
}));

const { openDb, setDb, db } = await import("../db");
const { dueReviewRequests, lastReviewRequest } = await import("../modules/reviews");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('r','מספרת דנה','he','business',0), ('i','Salone Anna','it','business',0)").run();
const DAY = 86400e3;
const noon = (d: number) => Date.UTC(2027, 0, 4, 10, 0) + d * DAY; // midday in Israel and Italy
let n = 0;
/** A visit that ended 3 hours before midday of day d; returns how many requests that run queued. */
const visit = async (ws: string, phone: string, d: number) => {
  const end = noon(d) - 3 * 3600e3 - ++n * 60e3; // one booking per start time
  db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, starts_at, ends_at, status, source, created_at) VALUES (?,?,?,?,?, '', ?, ?, 'confirmed', 'manual', 0)").run(`v${n}`, ws, "x", "Maya Cohen", phone, end - 3600e3, end);
  return dueReviewRequests(noon(d));
};
const requests = (phone: string) => db().prepare("SELECT id, status FROM outbox WHERE recipient = ? AND ref LIKE 'review:%' ORDER BY id").all(phone) as { id: number; status: string }[];
const mark = (id: number, status: "sent" | "failed", d: number) => db().prepare("UPDATE outbox SET status = ?, sent_at = ? WHERE id = ?").run(status, status === "sent" ? noon(d) : null, id);

describe("review requests: 120 days from the last successful send", () => {
  it("a monthly customer is asked again once 120 days passed since the request was sent (he)", async () => {
    const p = "+972541000001";
    expect(await visit("r", p, 0)).toBe(1);
    mark(requests(p)[0].id, "sent", 0);
    for (const d of [30, 60, 90, 119]) expect(await visit("r", p, d)).toBe(0); // visits do not restart the count
    expect(await visit("r", p, 121)).toBe(1);
    expect(requests(p)).toHaveLength(2);
  });

  it("a failed attempt does not count: the next visit asks again (it)", async () => {
    const p = "+393331000002";
    expect(await visit("i", p, 0)).toBe(1);
    mark(requests(p)[0].id, "failed", 0);
    expect(await visit("i", p, 30)).toBe(1);
  });

  it("a request waiting for approval is not doubled and does not start the count; its send does", async () => {
    const p = "+972541000003";
    expect(await visit("r", p, 0)).toBe(1);
    expect(await visit("r", p, 20)).toBe(0); // still waiting: not asked twice
    expect(requests(p)).toHaveLength(1);
    mark(requests(p)[0].id, "sent", 35); // the owner approved it on day 35
    expect(await visit("r", p, 140)).toBe(0); // 105 days after the send
    expect(await visit("r", p, 160)).toBe(1); // 125 days after the send
  });

  it("the same visit is never asked twice, even across runs", async () => {
    const p = "+972541000004";
    expect(await visit("r", p, 0)).toBe(1);
    expect(await dueReviewRequests(noon(0) + 60e3)).toBe(0);
    expect(requests(p)).toHaveLength(1);
  });

  it("existing businesses: a request from before this release counts only if it was really sent", async () => {
    const sent = "+972541000005", never = "+972541000006";
    for (const [p, wasSent] of [[sent, true], [never, false]] as const) {
      const end = noon(-10) - 3 * 3600e3 - ++n * 60e3;
      db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, starts_at, ends_at, status, source, created_at, review_asked_at) VALUES (?,?,?,?,?, '', ?, ?, 'confirmed', 'manual', 0, ?)").run(`legacy-${p}`, "r", "x", "Old", p, end - 3600e3, end, noon(-10));
      if (wasSent) db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, body, status, created_at, sent_at, ref) VALUES ('r','whatsapp',?,'old review ask','sent',?,?, '')").run(p, noon(-10), noon(-10) + 3600e3);
    }
    expect(lastReviewRequest("r", [sent]).sentAt).toBe(noon(-10) + 3600e3);
    expect(lastReviewRequest("r", [never]).sentAt).toBe(0);
    expect(await visit("r", sent, 30)).toBe(0);
    expect(await visit("r", never, 30)).toBe(1);
  });
});
