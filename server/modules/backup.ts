/**
 * A clean copy of the database every day, checked by opening it as a restore would.
 *
 * The hosting platform snapshots the whole volume, but a snapshot taken mid-write can catch the live
 * file between its main file and its write-ahead log. VACUUM INTO writes one consistent file, so every
 * volume snapshot also holds copies that open cleanly. Each copy is opened read-only and checked
 * (integrity, and the main tables hold rows) before it counts: a backup nobody restored is a hope.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { db } from "../db";
import { ENV } from "../env";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

const KEEP = 3;
const EVERY_MS = 20 * 3600e3;
const TABLES = ["workspaces", "users", "conversations", "messages"];

type Last = { at: number; ok: boolean; file: string; bytes: number; error: string };

export const backupDir = () => path.join(ENV.dataDir, "backups");

export function lastBackup(): Last | null {
  const r = db().prepare("SELECT value FROM settings_kv WHERE key = 'backup_last'").get() as { value: string } | undefined;
  return r ? (JSON.parse(r.value) as Last) : null;
}

const save = (l: Last) => db().prepare("INSERT OR REPLACE INTO settings_kv (key, value) VALUES ('backup_last', ?)").run(JSON.stringify(l));

/** For the health check: fresh and verified, stale (older than two days), or failed. */
export function backupHealth(at = Date.now()): "ok" | "stale" | "failed" | "none" {
  const l = lastBackup();
  if (!l) return "none";
  if (!l.ok) return "failed";
  return at - l.at > 48 * 3600e3 ? "stale" : "ok";
}

/** Opens a copy the way a restore would, and says what is wrong with it, or "" if nothing. */
export function verifyCopy(file: string): string {
  const copy = new DatabaseSync(file, { readOnly: true });
  try {
    const check = copy.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[];
    if (check.length !== 1 || check[0].integrity_check !== "ok") return `integrity: ${check.map((c) => c.integrity_check).join("; ").slice(0, 300)}`;
    for (const t of TABLES) {
      const live = (db().prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n;
      const got = (copy.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n;
      // Rows can be added or removed between the copy and this count, but never most of a table.
      if (live > 10 ? got < live / 2 : live > 0 && got === 0) return `${t}: ${got} rows in the copy, ${live} live`;
    }
    return "";
  } finally {
    copy.close();
  }
}

export async function dueBackup(at = Date.now()) {
  const l = lastBackup();
  if (l?.ok && at - l.at < EVERY_MS) return;
  // A failure is tried again an hour later, not every minute.
  if (l && !l.ok && at - l.at < 3600e3) return;
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `platform-${new Date(at).toISOString().slice(0, 10)}.db`);
  try {
    fs.rmSync(file, { force: true });
    db().prepare("VACUUM INTO ?").run(file);
    const error = verifyCopy(file);
    if (error) throw new Error(error);
    const bytes = fs.statSync(file).size;
    save({ at, ok: true, file: path.basename(file), bytes, error: "" });
    // Older copies go only once a new one has passed its check.
    const old = fs.readdirSync(dir).filter((f) => /^platform-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().reverse().slice(KEEP);
    for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
    console.log(`[backup] ok ${path.basename(file)} ${Math.round(bytes / 1024)}KB, verified`);
  } catch (e) {
    const error = (e as Error).message;
    save({ at, ok: false, file: path.basename(file), bytes: 0, error });
    console.error(`[backup] FAILED: ${error}`);
  }
}
