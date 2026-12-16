/**
 * 7D.13: who may carry out an approval. One check, in code, for every path (owner screen routes, the
 * team's tools in a chat, the owner's WhatsApp line, MCP and the REST API, routines).
 *
 * Approving (sending what waits for approval, discarding it, confirming a booking request, publishing a
 * review reply, approving a produced piece, spending, issuing a receipt, sending a broadcast) is the
 * business owner's. A staff member approves only the kinds the owner granted them explicitly; a grant is
 * revocable and every grant and revocation is kept (audit). An API key is never the owner and never
 * approves (it may prepare drafts). A routine, a customer and an unknown caller never approve.
 *
 * The identity comes from the session (a signed-in owner, a staff member's own session) or the owner's
 * verified WhatsApp line: never from what a message says. It is checked at the moment the action is
 * carried out (not when the tools were built), so a grant revoked or a membership ended in the middle of
 * a turn stops the action.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { Request } from "express";
import { db, now } from "./db";
import { UserError } from "./errors";

export const APPROVAL_KINDS = ["messages", "bookings", "reviews", "studio", "spend", "receipts", "broadcasts"] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

export type Actor =
  /** The business owner: a signed-in owner (userId), or the owner's verified WhatsApp line / meeting. */
  | { kind: "owner"; userId?: string; via?: "session" | "owner_whatsapp" | "owner_meeting" }
  /** A team member (not owner) signed in with their own session. */
  | { kind: "staff"; userId: string }
  /** An API key (REST or MCP): an automation, never a person. */
  | { kind: "api_key"; keyId?: string }
  /** A scheduled run with nobody in the chat. */
  | { kind: "routine" }
  /** A customer conversation. */
  | { kind: "customer" }
  /** Nobody we can name: treated as the least trusted. */
  | { kind: "unknown" };

/** Tools that carry out an approval, and what kind of approval each is. */
export const APPROVAL_TOOLS: Record<string, ApprovalKind> = {
  decide_pending_message: "messages",
  publish_review_reply: "reviews",
  skip_review_reply: "reviews",
  approve_piece: "studio",
  decide_piece: "studio",
  export_piece: "studio",
  picture_spend: "spend",
  issue_receipt: "receipts",
  send_customer_broadcast: "broadcasts",
};

const store = new AsyncLocalStorage<Actor>();

/** Runs fn with `actor` as the person (or key, or routine) behind everything it does, delegations included. */
export function withActor<T>(actor: Actor, fn: () => T): T {
  return store.run(actor, fn);
}
export const currentActor = (): Actor | undefined => store.getStore();

/** The caller of an HTTP request: the owner, a staff member, or an API key (never an owner). */
export function actorFromRequest(req: Request): Actor {
  const auth = req.auth;
  if (!auth) return { kind: "unknown" };
  if (auth.via === "api_key" || !auth.user) return { kind: "api_key" };
  const m = db().prepare("SELECT role FROM members WHERE user_id = ? AND workspace_id = ?").get(auth.user.id, auth.workspaceId) as { role: string } | undefined;
  if (m?.role === "owner") return { kind: "owner", userId: auth.user.id, via: "session" };
  return { kind: "staff", userId: auth.user.id };
}

function role(workspaceId: string, userId: string) {
  return (db().prepare("SELECT role FROM members WHERE user_id = ? AND workspace_id = ?").get(userId, workspaceId) as { role: string } | undefined)?.role ?? null;
}

function granted(workspaceId: string, userId: string, kind: ApprovalKind) {
  return Boolean(db().prepare("SELECT 1 FROM approval_grants WHERE workspace_id = ? AND user_id = ? AND kind = ? AND revoked_at IS NULL").get(workspaceId, userId, kind));
}

/** May this actor carry out this kind of approval now? Read live from the database every time. */
export function canApprove(workspaceId: string, actor: Actor | undefined, kind: ApprovalKind): boolean {
  if (!actor) return false;
  if (actor.kind === "owner") return actor.userId ? role(workspaceId, actor.userId) === "owner" : true;
  if (actor.kind === "staff") {
    const r = role(workspaceId, actor.userId);
    if (r === "owner") return true;
    return r !== null && granted(workspaceId, actor.userId, kind);
  }
  return false;
}

/**
 * 7D.13-S: is this actor the business owner right now (read live)? For what is the owner's alone, with no
 * grant to staff: recording money received, refunds, credits, write-offs, cancelling or disputing a request.
 */
export function isOwnerNow(workspaceId: string, actor: Actor | undefined): boolean {
  if (actor?.kind !== "owner") return false;
  return actor.userId ? role(workspaceId, actor.userId) === "owner" : true;
}

/** The words an agent's tool returns when the person behind the turn may not approve. */
export function notAllowedText(actor: Actor | undefined, kind: ApprovalKind) {
  const who =
    actor?.kind === "api_key"
      ? "this request came through an API key (an automation), which never approves"
      : actor?.kind === "routine"
        ? "this is a scheduled run with nobody in the chat"
        : actor?.kind === "staff"
          ? `the team member asking has no permission from the owner to approve ${kind}`
          : "the person asking is not the business owner";
  return `Not done: approving this is the business owner's decision, and ${who}. Leave it waiting for the owner and say so; do not try another way.`;
}

/** Throws (403) when the actor may not approve this kind; records the refusal. */
export function assertCanApprove(workspaceId: string, actor: Actor | undefined, kind: ApprovalKind, what = "") {
  if (canApprove(workspaceId, actor, kind)) return;
  audit(workspaceId, actor, "refused", kind, what);
  throw new UserError("err.approvalOwnerOnly", undefined, 403);
}

function audit(workspaceId: string, actor: Actor | undefined, action: string, kind: string, detail: string, by = "") {
  const who = actor ? (actor.kind === "owner" || actor.kind === "staff" ? `${actor.kind}:${actor.userId ?? actor.kind}` : actor.kind) : "unknown";
  db()
    .prepare("INSERT INTO approval_audit (workspace_id, actor, action, kind, detail, by_user, created_at) VALUES (?,?,?,?,?,?,?)")
    .run(workspaceId, who, action, kind, detail.slice(0, 300), by, now());
}

/** The owner grants a staff member approval of these kinds. Returns the kinds newly granted. */
export function grantApproval(workspaceId: string, userId: string, kinds: ApprovalKind[], byUserId: string) {
  if (role(workspaceId, byUserId) !== "owner") throw new UserError("err.forbidden", undefined, 403);
  const r = role(workspaceId, userId);
  if (r === null) throw new UserError("err.notFound", undefined, 404);
  const added: ApprovalKind[] = [];
  for (const k of new Set(kinds)) {
    if (!APPROVAL_KINDS.includes(k)) continue;
    if (granted(workspaceId, userId, k)) continue;
    db().prepare("INSERT INTO approval_grants (workspace_id, user_id, kind, granted_by, granted_at) VALUES (?,?,?,?,?)").run(workspaceId, userId, k, byUserId, now());
    audit(workspaceId, { kind: "staff", userId }, "grant", k, "", byUserId);
    added.push(k);
  }
  return added;
}

/** The owner revokes. A revoked grant never comes back by itself: only a new grant by the owner. */
export function revokeApproval(workspaceId: string, userId: string, kinds: ApprovalKind[] | "all", byUserId: string) {
  if (role(workspaceId, byUserId) !== "owner") throw new UserError("err.forbidden", undefined, 403);
  const list = kinds === "all" ? [...APPROVAL_KINDS] : kinds;
  let n = 0;
  for (const k of list) {
    const c = db().prepare("UPDATE approval_grants SET revoked_at = ?, revoked_by = ? WHERE workspace_id = ? AND user_id = ? AND kind = ? AND revoked_at IS NULL").run(now(), byUserId, workspaceId, userId, k).changes;
    if (c) {
      audit(workspaceId, { kind: "staff", userId }, "revoke", k, "", byUserId);
      n += Number(c);
    }
  }
  return n;
}

/** Active grants and the audit trail (newest first), for the owner's team screen. */
export function listGrants(workspaceId: string) {
  return {
    kinds: APPROVAL_KINDS,
    grants: db()
      .prepare("SELECT g.user_id, u.name, u.email, g.kind, g.granted_by, g.granted_at FROM approval_grants g JOIN members m ON m.workspace_id = g.workspace_id AND m.user_id = g.user_id JOIN users u ON u.id = g.user_id WHERE g.workspace_id = ? AND g.revoked_at IS NULL ORDER BY u.name, g.kind")
      .all(workspaceId),
    audit: db().prepare("SELECT actor, action, kind, detail, by_user, created_at FROM approval_audit WHERE workspace_id = ? ORDER BY id DESC LIMIT 200").all(workspaceId),
  };
}

/** Records an approval that was carried out (who, what), for the audit trail. */
export function auditApproved(workspaceId: string, actor: Actor | undefined, kind: ApprovalKind, what: string) {
  audit(workspaceId, actor, "approved", kind, what);
}
