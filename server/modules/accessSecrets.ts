import { db } from "../db";
import { hideAccessCodes } from "./brain";

/**
 * Entry codes and passwords (key box, door, gate, alarm, safe, Wi-Fi) never reach a customer from the team: the
 * owner sends them personally to a confirmed guest. hideAccessCodes() catches a code written right after a keyword;
 * this module also learns the business's own codes from what the owner wrote (documents, description, profile,
 * agent instructions, unit and stay notes) and hides those values wherever they appear in what goes out to a
 * customer, with or without a keyword beside them, letters-only passwords included. It reads the stored data at
 * run time, so it covers existing businesses with no change to their data.
 */

// A line that talks about getting in. Hebrew words are matched as substrings (prefixes such as ל/ה/ב attach to them).
const ACCESS_LINE =
  /קוד|סיסמ|תיבת[\s-]*מפתחות|כספת|אזעקה|אינטרקום|שער|דלת|מנעול|כניסה|וויי[\s-]*פיי|ווייפיי|\b(?:code|codice|pin|passcode|password|keybox|key\s*box|lockbox|lock\s*box|key\s*safe|cassetta|cassettina|combinazione|serratura|cancello|citofono|allarme|wi-?fi|wlan|ssid|chiave|chiavi|portone|gate|door|alarm|safe)\b/iu;
// "password: sunflower", "סיסמת הוויפיי - sunflower", "codice: ALFA": the value after the label, letters or digits.
const LABELLED = /(?:סיסמ[האת]?[^:\n-]{0,20}|\b(?:password|passcode|pass|pwd|codice|code|pin|wi-?fi|wlan)\b[^:\n-]{0,20})\s*[:=-]\s*([^\s,;.]{4,40})/giu;
// A value with a digit in it, e.g. 4721, A47#2, 12-34.
const TOKEN = /[\p{L}\p{N}#*]+(?:-[\p{L}\p{N}#*]+)*/gu;

function looksLikeCode(t: string): boolean {
  const digits = t.replace(/\D/g, "").length;
  if (!digits) return false;
  if (t.length < 3) return false;
  if (digits > 9) return false; // a phone number, an account number: not an entry code
  if (/^\d{1,2}$/.test(t)) return false;
  return true;
}

function fromText(text: string, out: Set<string>) {
  for (const line of text.split(/\n|(?<=[.!?])\s+/)) {
    if (!ACCESS_LINE.test(line)) continue;
    // Times (18:00) and prices (₪120, 80€, 120 שקל) are not codes.
    const clean = line
      .replace(/\b\d{1,2}[:.]\d{2}\b/g, " ")
      .replace(/(?:₪|€|\$)\s*\d[\d.,]*|\d[\d.,]*\s*(?:₪|€|\$|ש"ח|שקל|שקלים|euro|eur)\b/giu, " ");
    for (const m of clean.matchAll(TOKEN)) if (looksLikeCode(m[0])) out.add(m[0]);
    for (const m of line.matchAll(LABELLED)) out.add(m[1]);
  }
}

function columns(table: string): Set<string> {
  try {
    return new Set((db().prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
  } catch {
    return new Set();
  }
}

const SOURCES: [table: string, column: string][] = [
  ["docs", "content"],
  ["workspaces", "business_description"],
  ["workspaces", "profile"],
  ["agents", "instructions"],
  ["lodging_units", "notes"],
  ["stays", "notes"],
  ["bookings", "notes"],
];

const cache = new Map<string, { at: number; secrets: string[] }>();
const TTL = 30_000;

/** The business's entry codes and passwords, as the owner wrote them. Longest first, so a longer value masks whole. */
export function accessSecrets(workspaceId: string): string[] {
  const hit = cache.get(workspaceId);
  if (hit && Date.now() - hit.at < TTL) return hit.secrets;
  const found = new Set<string>();
  for (const [table, column] of SOURCES) {
    const cols = columns(table);
    if (!cols.has(column) || !cols.has(table === "workspaces" ? "id" : "workspace_id")) continue;
    const key = table === "workspaces" ? "id" : "workspace_id";
    const rows = db().prepare(`SELECT ${column} AS t FROM ${table} WHERE ${key} = ?`).all(workspaceId) as { t: string | null }[];
    for (const r of rows) if (r.t) fromText(String(r.t), found);
  }
  const secrets = [...found].sort((a, b) => b.length - a.length);
  cache.set(workspaceId, { at: Date.now(), secrets });
  return secrets;
}

/** For tests and after the owner edits the business's data. */
export function forgetAccessSecrets(workspaceId?: string) {
  if (workspaceId) cache.delete(workspaceId);
  else cache.clear();
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether the text carries one of the business's codes, or a code after a keyword. */
export function hasAccessSecret(workspaceId: string, text: string): boolean {
  return hideAccessSecrets(workspaceId, text) !== text;
}

/** The text a customer may see: the business's codes hidden wherever they appear, plus any code after a keyword. */
export function hideAccessSecrets(workspaceId: string, text: string): string {
  if (!text) return text;
  let out = text;
  for (const s of accessSecrets(workspaceId)) {
    // Whole value only: 4721 is hidden, 47210 and a price 4721₪ written elsewhere as part of a longer number are not.
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${esc(s)}(?![\\p{L}\\p{N}])`, "giu"), "[***]");
  }
  return hideAccessCodes(out);
}

/** The same over every string inside a JSON-shaped value (a public page, a turn's messages). */
export function hideAccessSecretsDeep<T>(workspaceId: string, value: T): T {
  if (typeof value === "string") return hideAccessSecrets(workspaceId, value) as T;
  if (Array.isArray(value)) return value.map((v) => hideAccessSecretsDeep(workspaceId, v)) as T;
  if (value && typeof value === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) o[k] = hideAccessSecretsDeep(workspaceId, v);
    return o as T;
  }
  return value;
}
