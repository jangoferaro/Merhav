/**
 * V2 run 3 (final round): the line under the owner's answer that says, from the records, what this turn delivered.
 *
 * Seen in run 3: the designer rendered an updated post and a story, the job was never opened, nothing was
 * delivered, and her answer said the work was done. The model's words stay as they are; this line is written by
 * code from ad_jobs and productions, so a piece is never "ready" or "updated" in the owner's eyes unless a job
 * delivered it. No line when the turn made no design work.
 */
import { db } from "../../db";
import { workspaceLocale } from "../../locale";
import { pieceDoc } from "./pieceDoc";

const NAMES: Record<string, Record<string, string>> = {
  he: { post: "פוסט ריבועי", portrait: "פוסט לפיד (4:5)", story: "סטורי (9:16)", reel_frame: "פריים לריל (9:16)" },
  it: { post: "post quadrato", portrait: "post per il feed (4:5)", story: "storia (9:16)", reel_frame: "fotogramma per reel (9:16)" },
};
const WORDS = {
  he: { head: "סטטוס מהמערכת:", ready: "נמסר לאישורך", draft: "נמסר כטיוטה, עוד לא מוכן לפרסום", none: "לא נמסר", notDelivered: (n: number) => (n === 1 ? "נוצרה גרסה שלא נמסרה" : `נוצרו ${n} גרסאות שלא נמסרו`), nothing: "שום עבודה לא נמסרה בהודעה הזו." },
  it: { head: "Stato dal sistema:", ready: "consegnato per la tua approvazione", draft: "consegnato come bozza, non ancora pronto da pubblicare", none: "non consegnato", notDelivered: (n: number) => (n === 1 ? "una versione creata ma non consegnata" : `${n} versioni create ma non consegnate`), nothing: "Nessun lavoro è stato consegnato in questo messaggio." },
};

type Job = { id: string; status: string; selected: string; pieces: string; delivery: string };

/** The line for the work done since `since` (the turn's start), or "" when the turn made no design work. */
export function deliveryLine(ws: string, since: number): string {
  const has = db().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ad_jobs'").get();
  const made = db().prepare("SELECT id, format FROM productions WHERE workspace_id = ? AND created_at >= ? ORDER BY created_at, rowid").all(ws, since) as { id: string; format: string }[];
  if (!made.length) return "";
  const loc = workspaceLocale(ws) === "it" ? "it" : "he";
  const w = WORDS[loc];
  const name = (f: string) => NAMES[loc][f] ?? f;
  const jobs = has ? (db().prepare("SELECT id, status, selected, pieces, delivery FROM ad_jobs WHERE workspace_id = ? AND updated_at >= ? ORDER BY created_at, rowid").all(ws, since) as Job[]) : [];
  const lines: string[] = [];
  const delivered = new Set<string>();
  for (const j of jobs) {
    if (!j.selected || (j.status !== "ready" && j.status !== "not_ready")) continue;
    delivered.add(j.selected);
    const f = (JSON.parse(j.delivery || "{}") as { format?: string }).format ?? "";
    lines.push(`- ${name(f)}: ${j.status === "ready" ? w.ready : w.draft}.`);
  }
  // Pieces made in this turn that no job delivered (earlier rounds of a delivered piece are not counted: they are its versions).
  const inDelivered = new Set(jobs.filter((j) => j.selected && delivered.has(j.selected)).flatMap((j) => JSON.parse(j.pieces || "[]") as string[]));
  const left = made.filter((p) => !delivered.has(p.id) && !inDelivered.has(p.id));
  const byFormat = new Map<string, number>();
  for (const p of left) {
    let f = p.format;
    try {
      f = pieceDoc(ws, p.id)?.format || p.format;
    } catch {
      // no layer documents kept in this database: the studio's own format
    }
    byFormat.set(f, (byFormat.get(f) ?? 0) + 1);
  }
  for (const [f, n] of byFormat) lines.push(`- ${name(f)}: ${w.none} (${w.notDelivered(n)}).`);
  if (!delivered.size) lines.push(w.nothing);
  return `${w.head}\n${lines.join("\n")}`;
}
