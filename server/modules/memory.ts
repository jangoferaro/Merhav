import { z } from "zod";
import { db, now } from "../db";
import type { ToolImpl } from "../llm";
import { workspaceLocale } from "../locale";
import { normalizePhone } from "../../shared/phone";
import { wsStamp } from "./localTime";

/**
 * Two kinds of memory.
 * 1. The owner's standing preferences ("never post on Shabbat", "drafts in the evening"): the CEO saves
 *    them when the owner says so, and every agent sees them.
 * 2. What the business already knows about a returning customer: their bookings and records, found by
 *    phone or e-mail, shown to the agent who is talking with them.
 */

export type Memory = { id: number; text: string; created_at: number };

export const listMemories = (workspaceId: string) =>
  db().prepare("SELECT id, text, created_at FROM memories WHERE workspace_id = ? ORDER BY id DESC LIMIT 50").all(workspaceId) as Memory[];

export function addMemory(workspaceId: string, text: string) {
  const t = text.trim().slice(0, 300);
  if (!t) return null;
  const dup = db().prepare("SELECT id FROM memories WHERE workspace_id = ? AND text = ?").get(workspaceId, t) as { id: number } | undefined;
  if (dup) return dup.id;
  return Number(db().prepare("INSERT INTO memories (workspace_id, text, created_at) VALUES (?,?,?)").run(workspaceId, t, now()).lastInsertRowid);
}

export const deleteMemory = (workspaceId: string, id: number) => db().prepare("DELETE FROM memories WHERE id = ? AND workspace_id = ?").run(id, workspaceId);

/** For every agent's prompt: the owner's preferences, newest first. */
export function memoriesPrompt(workspaceId: string) {
  const m = listMemories(workspaceId).slice(0, 25);
  return m.length ? `The owner's standing preferences (always follow them):\n${m.map((x) => `- ${x.text}`).join("\n")}` : "";
}

/** For the owner-facing agent: remember or forget a preference when the owner asks. */
export function memoryTools(workspaceId: string): ToolImpl[] {
  return [
    {
      name: "remember_preference",
      description:
        "Save a standing preference or fact the owner wants the whole team to keep in mind from now on (e.g. 'no posts on Saturday', 'always mention free parking'). Only when the owner states it as lasting.",
      schema: z.object({ text: z.string().min(3).max(300) }),
      inputSchema: { type: "object", properties: { text: { type: "string", description: "The preference, as one clear sentence in the owner's language" } }, required: ["text"] },
      run: async ({ text }: { text: string }) => `Saved (#${addMemory(workspaceId, text)}).`,
    },
    {
      name: "forget_preference",
      description: "Remove a saved preference when the owner says it no longer applies. List them first with the ids shown in your instructions.",
      schema: z.object({ id: z.number().int() }),
      inputSchema: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
      run: async ({ id }: { id: number }) => (deleteMemory(workspaceId, id).changes ? `Removed #${id}.` : `No preference #${id}.`),
    },
  ] as unknown as ToolImpl[];
}

/** Ids for the owner-facing agent, so it can forget the right one. */
export const memoriesWithIds = (workspaceId: string) =>
  listMemories(workspaceId)
    .slice(0, 25)
    .map((m) => `#${m.id} ${m.text}`)
    .join("\n");

/** What the business knows about the customer behind this phone number or e-mail address. */
export function customerContext(workspaceId: string, contact: string): string {
  const raw = contact.replace(/^whatsapp:/, "").trim();
  if (!raw) return "";
  const isMail = raw.includes("@");
  const phone = isMail ? "" : normalizePhone(raw, workspaceLocale(workspaceId));
  const local = phone.startsWith("+972") ? `0${phone.slice(4)}` : phone.startsWith("+39") ? phone.slice(3) : "";
  const bookings = db()
    .prepare(
      `SELECT customer_name, service, starts_at, status FROM bookings WHERE workspace_id = ? AND ${isMail ? "lower(email) = lower(?)" : "(phone = ? OR phone = ?)"}
       ORDER BY starts_at DESC LIMIT 5`
    )
    .all(workspaceId, ...(isMail ? [raw] : [phone, local])) as { customer_name: string; service: string; starts_at: number; status: string }[];
  // An e-mail must match a whole field value ("x@y.com" in the record's JSON), a phone at least 7
  // characters; LIKE wildcards in the contact are escaped, so "%@%" matches nothing.
  const like = (x: string) => x.replace(/[\\%_]/g, (c) => `\\${c}`);
  const needles = isMail ? (/^[^\s@"%]+@[^\s@"%]+\.[^\s@"%]+$/.test(raw) ? [`%"${like(raw.toLowerCase())}"%`] : []) : [phone, local].filter((x) => x.length >= 7).map((x) => `%${like(x.toLowerCase())}%`);
  const records = needles.length
    ? (db()
        .prepare(`SELECT r.entity, r.data, r.created_at FROM records r WHERE r.workspace_id = ? AND (${needles.map(() => "lower(r.data) LIKE ? ESCAPE '\\'").join(" OR ")}) ORDER BY r.created_at DESC LIMIT 5`)
        .all(workspaceId, ...needles) as { entity: string; data: string; created_at: number }[])
    : [];
  if (!bookings.length && !records.length) return "";
  const lines: string[] = [];
  const name = bookings[0]?.customer_name || (records.map((r) => JSON.parse(r.data) as Record<string, unknown>).find((d) => d.full_name || d.name)?.full_name as string | undefined);
  if (name) lines.push(`Name: ${name}`);
  for (const b of bookings) lines.push(`Booking: ${wsStamp(workspaceId, b.starts_at)} ${b.service} (${b.status})`);
  for (const r of records) {
    const d = JSON.parse(r.data) as Record<string, unknown>;
    const brief = Object.entries(d)
      .filter(([, v]) => v !== "" && v !== null && v !== false)
      .slice(0, 8)
      .map(([k, v]) => `${k}: ${String(v).slice(0, 80)}`)
      .join(", ");
    lines.push(`Record (${r.entity}): ${brief}`);
  }
  return `This is a returning customer. What the business already knows (use it naturally, do not recite it, never ask again for what is here):\n${lines.join("\n").slice(0, 1500)}`;
}
