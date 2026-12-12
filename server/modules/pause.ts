import { db, now, logActivity } from "../db";
import { wsText } from "../locale";

/**
 * The owner's one switch: everything back to people. While paused, no customer gets an AI reply
 * (each conversation behaves as handed to the team: messages are kept, calls go to the owner),
 * and nothing goes out on its own: what the team prepares waits in the outbox. Nothing is lost,
 * and switching back on resumes where it stopped.
 */
export function pausedAt(workspaceId: string): number | null {
  return (db().prepare("SELECT paused_at FROM workspaces WHERE id = ?").get(workspaceId) as { paused_at: number | null } | undefined)?.paused_at ?? null;
}

export const isPaused = (workspaceId: string) => pausedAt(workspaceId) !== null;

export function setPaused(workspaceId: string, paused: boolean, by: string) {
  db().prepare("UPDATE workspaces SET paused_at = ? WHERE id = ?").run(paused ? now() : null, workspaceId);
  logActivity(workspaceId, "pause", wsText(workspaceId, paused ? "pause.activity.on" : "pause.activity.off", { by: by || "—" }), {});
  return { paused, pausedAt: pausedAt(workspaceId) };
}
