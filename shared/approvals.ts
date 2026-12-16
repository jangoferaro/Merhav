/**
 * What agents may do on their own and what waits for the owner. Stored per workspace.
 * Defaults are the careful ones: messages wait for approval, bookings are confirmed at once
 * (a customer expects an answer while chatting), reminders wait.
 */
export type ApprovalRules = {
  /** Messages agents write to customers (send_message): wait in the outbox, or go out at once. */
  messages: "approve" | "auto";
  /** Appointments booked by agents or the booking page: confirmed at once, or pending until the owner confirms. */
  bookings: "auto" | "approve";
  /** Day-before reminders: wait in the outbox, or go out at once. */
  reminders: "approve" | "auto";
};

export const DEFAULT_APPROVALS: ApprovalRules = { messages: "approve", bookings: "auto", reminders: "approve" };

export function parseApprovals(raw: unknown): ApprovalRules {
  try {
    const v = (typeof raw === "string" ? JSON.parse(raw || "{}") : raw ?? {}) as Partial<ApprovalRules>;
    return {
      messages: v.messages === "auto" ? "auto" : "approve",
      bookings: v.bookings === "approve" ? "approve" : "auto",
      reminders: v.reminders === "auto" ? "auto" : "approve",
    };
  } catch {
    return { ...DEFAULT_APPROVALS };
  }
}
