/**
 * 7D.13-R: a message about a stay goes out only while that stay still stands at those dates, like a
 * message about a booking (channels.ts assertStillSendable). A withdrawn stay reminder that the owner
 * reopens, or marks sent, after the stay was cancelled or moved is refused, never delivered.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const lodging = await import("../modules/lodging");
const { decideOutboxItem } = await import("../approvals");
const { sendOutboxItem } = await import("../channels");

const owner = { kind: "owner" as const };
const status = (id: number) => (db().prepare("SELECT status FROM outbox WHERE id = ?").get(id) as { status: string }).status;
const queue = (ws: string, ref: string) =>
  Number(db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, subject, body, ref, created_at, purpose) VALUES (?,?,?,?,?,?,?,?)").run(ws, "email", "guest@example.com", "s", "see you soon", ref, Date.now(), "service").lastInsertRowid);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  freshDb();
  vi.setSystemTime(new Date(Date.UTC(2027, 5, 1, 9)));
});
afterAll(() => vi.useRealTimers());

describe.each(["he1", "it1"])("stay messages after a cancel or a move (%s)", (ws) => {
  const stay = () => {
    lodging.saveUnit(ws, { name: "Unit A", max_adults: 2 });
    return lodging.createStay(ws, { unit: "Unit A", guest_name: "Guest", email: "guest@example.com", adults: 2, check_in: "2027-06-10", check_out: "2027-06-12", source: "manual" });
  };

  it("a reminder for a cancelled stay, reopened by the owner, is refused at send and stays withdrawn", async () => {
    const s = stay();
    const id = queue(ws, lodging.stayMessageRef(s, "reminder"));
    lodging.setStayStatus(ws, s.id, "cancelled");
    expect(status(id)).toBe("discarded");
    decideOutboxItem(ws, id, owner, "pending");
    await expect(sendOutboxItem(ws, id)).rejects.toMatchObject({ key: "err.messageStale" });
    expect(status(id)).toBe("discarded");
  });

  it("marking it sent by hand is refused the same way", () => {
    const s = stay();
    const id = queue(ws, lodging.stayMessageRef(s, "reminder"));
    lodging.setStayStatus(ws, s.id, "cancelled");
    decideOutboxItem(ws, id, owner, "pending");
    expect(() => decideOutboxItem(ws, id, owner, "sent")).toThrow(expect.objectContaining({ key: "err.messageStale" }));
    expect(status(id)).toBe("discarded");
  });

  it("a confirmation for the stay's old dates (the stay was moved) is refused", async () => {
    const s = stay();
    const id = queue(ws, `${lodging.stayRef(s)}${s.check_in}`);
    lodging.changeStay(ws, s.id, { check_in: "2027-06-20", check_out: "2027-06-22" });
    decideOutboxItem(ws, id, owner, "pending");
    await expect(sendOutboxItem(ws, id)).rejects.toMatchObject({ key: "err.messageStale" });
  });

  it("a stay that still stands at its dates is not blocked by this check (review after a completed stay too)", async () => {
    const s = stay();
    const id = queue(ws, lodging.stayMessageRef(s, "review"));
    lodging.setStayStatus(ws, s.id, "completed");
    // Passes the stay check; it then fails later only for the unconfigured channel, never as stale.
    await expect(sendOutboxItem(ws, id)).rejects.not.toMatchObject({ key: "err.messageStale" });
  });
});
