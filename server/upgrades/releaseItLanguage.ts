import { db, now, tx } from "../db";
import { readCoreTexts } from "./coreTexts";

/**
 * Release 2026-12-21 (owner-approved): existing Italian businesses still on language rule v1 had the Hebrew grammar
 * clause, with Hebrew words, in every agent prompt. This moves them to v2 (only the Italian clause), the version a new
 * Italian business starts on. Only workspaces.core_texts changes: the agents' own instructions, the owner's edits and
 * everything else stay as they are. Runs at start, once per business (idempotent). Each change is written down with
 * what it replaced, so RELEASE_IT_LANGUAGE=rollback puts every business back exactly as it was, unless it changed since.
 */
export const RUN_ID = "release-2026-12-21:it-language-rule";
const MIGRATION_ID = "core-text:languageRule@2";

function ensureTable() {
  db().exec("CREATE TABLE IF NOT EXISTS release_changes (workspace_id TEXT NOT NULL, run_id TEXT NOT NULL, before TEXT NOT NULL, after TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (workspace_id, run_id))");
}

export function applyItalianLanguageRule(): number {
  ensureTable();
  const rows = db().prepare("SELECT id, core_texts FROM workspaces WHERE locale = 'it'").all() as { id: string; core_texts: string }[];
  let n = 0;
  for (const r of rows) {
    const cur = readCoreTexts(r.id);
    if ((cur.languageRule ?? 1) >= 2) continue;
    const after = JSON.stringify({ ...cur, languageRule: 2 });
    const t = now();
    tx(db(), () => {
      db().prepare("UPDATE workspaces SET core_texts = ? WHERE id = ? AND core_texts = ?").run(after, r.id, r.core_texts);
      db().prepare("INSERT OR IGNORE INTO release_changes (workspace_id, run_id, before, after, at) VALUES (?,?,?,?,?)").run(r.id, RUN_ID, r.core_texts, after, t);
      db().prepare("INSERT OR IGNORE INTO platform_migrations (workspace_id, id, run_id, at) VALUES (?,?,?,?)").run(r.id, MIGRATION_ID, RUN_ID, t);
    });
    n++;
  }
  return n;
}

export function rollbackItalianLanguageRule(): { restored: number; changedAfter: number } {
  ensureTable();
  const rows = db().prepare("SELECT workspace_id, before, after FROM release_changes WHERE run_id = ?").all(RUN_ID) as { workspace_id: string; before: string; after: string }[];
  let restored = 0, changedAfter = 0;
  for (const r of rows) {
    const ok = db().prepare("UPDATE workspaces SET core_texts = ? WHERE id = ? AND core_texts = ?").run(r.before, r.workspace_id, r.after).changes;
    if (ok) {
      db().prepare("DELETE FROM platform_migrations WHERE workspace_id = ? AND id = ? AND run_id = ?").run(r.workspace_id, MIGRATION_ID, RUN_ID);
      db().prepare("DELETE FROM release_changes WHERE workspace_id = ? AND run_id = ?").run(r.workspace_id, RUN_ID);
      restored++;
    } else changedAfter++;
  }
  return { restored, changedAfter };
}

/** At start: apply, or roll back when the operator set RELEASE_IT_LANGUAGE=rollback (then nothing is applied). */
export function releaseItLanguageAtStart() {
  if (process.env.RELEASE_IT_LANGUAGE === "rollback") return { rollback: rollbackItalianLanguageRule() };
  return { applied: applyItalianLanguageRule() };
}
