/**
 * 7D.1: platform migrations, run once per business inside an upgrade (engine.ts applyUpgrade), in the same
 * transaction, recorded like every other change (agent_upgrades, action "migration:<id>") and undone by the
 * same rollback. They replace changes that used to run on every server start (db.ts) or that would have
 * needed a merge into every agent.
 *
 *   shared-rules-runtime  an agent whose `rules` end with a word-for-word copy of the team's shared rules
 *                         (any version) keeps only its own part and reads the shared rules at run time.
 *                         A copy that is not word for word (the owner edited it) is left where it is.
 *   legacy-names          the old renames (Rona/Noa -> Maya, Marco -> Chiara, Chiara -> Noemi,
 *                         Giorgia -> Ilaria, the director's feminine wording and the weekly routine's name).
 *                         On boot they matched names only, so they would also rename an agent the owner
 *                         chose to call that. Here they apply only to an agent identified by content as that
 *                         kind (recorded, exact or strong), whose name is still exactly the old one.
 *   routines-adopt        routines of identified agents learn their catalog key and version when their text
 *                         is exactly the catalog's (so later routine versions can merge safely). Nothing
 *                         else about a routine changes: not on/off, not its schedule.
 *   core-text:<key>@<v>   T12: the business moves to version v of a runtime core text (coreTexts.ts), only in the
 *                         version's markets; a business already on it gets no change. T19: a version not yet
 *                         released is carried only by its own release (`onlyIn`).
 */
import { db } from "../db";
import type { Locale } from "../../shared/locale";
import { catalogEntry, catalogRoutines } from "./catalog";
import { splitInlineShared } from "./coreRules";
import { CORE_TEXTS, readCoreTexts, type CoreTextKey } from "./coreTexts";
import { workspaceLocale } from "../locale";
import type { Identified } from "./identify";

export type Change = { table: "agents" | "routines" | "workspaces"; id: string; key: string; before: Record<string, unknown>; after: Record<string, unknown> };
/** `markets`: the migration exists only for businesses of these markets (absent: every market). */
/** `onlyIn` (T19): the migration is carried only by the release with this id (a version not yet released). */
export type Migration = { id: string; summary: string; markets?: Locale[]; onlyIn?: string; run: (ws: string, locale: Locale, ids: Identified[]) => Change[] };

const sure = (i: Identified) => !!i.key && (i.evidence === "recorded" || i.evidence === "exact" || i.evidence === "strong");

function agentCols(id: string, cols: string[]) {
  return db().prepare(`SELECT ${cols.join(", ")} FROM agents WHERE id = ?`).get(id) as Record<string, unknown>;
}
function setCols(table: Change["table"], id: string, vals: Record<string, unknown>) {
  const keys = Object.keys(vals);
  db().prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).run(...(keys.map((k) => vals[k]) as never[]), id);
}

const sharedRulesRuntime: Migration = {
  id: "shared-rules-runtime",
  summary: "Shared team rules move from each agent's copy to one versioned source read at run time",
  run(ws, locale) {
    const out: Change[] = [];
    const rows = db().prepare("SELECT id, rules, catalog_key FROM agents WHERE workspace_id = ? AND shared_rules = 'inline'").all(ws) as { id: string; rules: string; catalog_key: string }[];
    for (const r of rows) {
      const split = splitInlineShared(r.rules, locale);
      if (!split) continue;
      const before = { rules: r.rules, shared_rules: "inline" };
      const after = { rules: split.own, shared_rules: "runtime" };
      setCols("agents", r.id, after);
      out.push({ table: "agents", id: r.id, key: r.catalog_key, before, after });
    }
    return out;
  },
};

/** Old name -> new name per kind, and the text fixes that went with it. */
const RENAMES: { key: string; from: string; to: string; instructions?: [string, string][] }[] = [
  { key: "ceo", from: 'רונה · מנכ"לית', to: 'מאיה · מנכ"לית' },
  { key: "ceo", from: 'נועה · מנכ"לית', to: 'מאיה · מנכ"לית' },
  {
    key: "ceo",
    from: "Marco · Direttore",
    to: "Chiara · Direttrice",
    instructions: [
      ["Sei il direttore del team", "Sei Chiara, la direttrice del team"],
      ["sai rispondere da solo", "sai rispondere da sola"],
    ],
  },
  { key: "copywriter", from: "Chiara · Copywriter", to: "Noemi · Copywriter" },
  { key: "reminders", from: "Giorgia · Promemoria e conferme", to: "Ilaria · Promemoria e conferme" },
];
const DIRECTOR_WORDING: [string, string][] = [
  ["Ricevi dal direttore", "Ricevi dalla direttrice"],
  ["al direttore un riepilogo", "alla direttrice un riepilogo"],
];
const ROUTINE_RENAMES: { key: string; from: string; to: string }[] = [{ key: "ceo", from: "Il punto settimanale del direttore", to: "Il punto settimanale della direttrice" }];

const replaceAll = (s: string, pairs: [string, string][]) => pairs.reduce((acc, [a, b]) => acc.split(a).join(b), s);

const legacyNames: Migration = {
  id: "legacy-names",
  summary: "Old agent names and wording, only on agents identified by content",
  run(ws, locale, ids) {
    const out: Change[] = [];
    const hasCeoChiara = locale === "it";
    for (const i of ids.filter(sure)) {
      const cur = agentCols(i.agentId, ["name", "instructions"]) as { name: string; instructions: string };
      const next = { ...cur };
      const ren = RENAMES.find((r) => r.key === i.key && r.from === cur.name);
      if (ren) {
        next.name = ren.to;
        if (ren.instructions) next.instructions = replaceAll(next.instructions, ren.instructions);
      }
      // The Italian team reports to a director who is now a woman; only team members, only these exact phrases.
      if (hasCeoChiara && catalogEntry(i.key!)?.layer === "team") next.instructions = replaceAll(next.instructions, DIRECTOR_WORDING);
      if (next.name === cur.name && next.instructions === cur.instructions) continue;
      setCols("agents", i.agentId, next);
      out.push({ table: "agents", id: i.agentId, key: i.key!, before: cur, after: next });
    }
    for (const rr of ROUTINE_RENAMES) {
      const agent = ids.find((i) => sure(i) && i.key === rr.key);
      if (!agent) continue;
      const rows = db().prepare("SELECT id, name FROM routines WHERE workspace_id = ? AND agent_id = ? AND name = ?").all(ws, agent.agentId, rr.from) as { id: string; name: string }[];
      for (const r of rows) {
        setCols("routines", r.id, { name: rr.to });
        out.push({ table: "routines", id: r.id, key: rr.key, before: { name: r.name }, after: { name: rr.to } });
      }
    }
    return out;
  },
};

const routinesAdopt: Migration = {
  id: "routines-adopt",
  summary: "Routines of identified agents record their catalog kind when their text is exactly the catalog's",
  run(ws, locale, ids) {
    const out: Change[] = [];
    for (const i of ids.filter(sure)) {
      const cat = catalogRoutines(i.key!, locale);
      if (!cat.length) continue;
      const rows = db().prepare("SELECT id, name, prompt, catalog_key FROM routines WHERE workspace_id = ? AND agent_id = ? AND catalog_key = ''").all(ws, i.agentId) as { id: string; name: string; prompt: string; catalog_key: string }[];
      for (const r of rows) {
        // By its task text (names were renamed in the past); the name must fit too when the text is shared.
        const matches = cat.filter((c) => c.prompt === r.prompt);
        const m = matches.length === 1 ? matches[0] : matches.find((c) => c.name === r.name);
        if (!m) continue;
        const after = { catalog_key: m.key, catalog_version: 1, base: JSON.stringify({ name: m.name, prompt: m.prompt, every_minutes: m.every_minutes }) };
        setCols("routines", r.id, after);
        out.push({ table: "routines", id: r.id, key: m.key, before: { catalog_key: "", catalog_version: 0, base: "" }, after });
      }
    }
    return out;
  },
};

/**
 * T12: one migration per version above 1 of each runtime core text (coreTexts.ts), only in that version's markets.
 * It moves the business's recorded version (workspaces.core_texts) up to it; a business already there (a new one)
 * gets no change. Recorded and undone like the others (table "workspaces").
 */
const coreTextMigrations: Migration[] = (Object.keys(CORE_TEXTS) as CoreTextKey[]).flatMap((key) =>
  CORE_TEXTS[key]
    .filter((v) => v.version > 1)
    .map((v) => ({
      id: `core-text:${key}@${v.version}`,
      summary: `Core text ${key} v${v.version}: ${v.summary}`,
      markets: v.markets,
      ...(v.unreleased ? { onlyIn: v.unreleased.release } : {}),
      run(ws: string) {
        const row = db().prepare("SELECT core_texts FROM workspaces WHERE id = ?").get(ws) as { core_texts: string } | undefined;
        if (!row) return [];
        const cur = readCoreTexts(ws);
        if ((cur[key] ?? 1) >= v.version) return [];
        const after = { core_texts: JSON.stringify({ ...cur, [key]: v.version }) };
        setCols("workspaces", ws, after);
        return [{ table: "workspaces" as const, id: ws, key: `core-text:${key}`, before: { core_texts: row.core_texts }, after }];
      },
    }))
);

export const MIGRATIONS: Migration[] = [sharedRulesRuntime, legacyNames, routinesAdopt, ...coreTextMigrations];

/** `releaseId`: the release being planned or applied; a migration with `onlyIn` is pending only for that release. */
export function pendingMigrations(ws: string, releaseId = "") {
  const done = new Set((db().prepare("SELECT id FROM platform_migrations WHERE workspace_id = ?").all(ws) as { id: string }[]).map((r) => r.id));
  const locale = workspaceLocale(ws);
  return MIGRATIONS.filter((m) => !done.has(m.id) && (!m.markets || m.markets.includes(locale)) && (!m.onlyIn || m.onlyIn === releaseId));
}

/** Rollback of one recorded change: only if the row still holds exactly what the migration wrote. */
export function undoChange(c: Change): "restored" | "changed_after" | "gone" {
  const cols = Object.keys(c.after);
  const row = db().prepare(`SELECT ${cols.join(", ")} FROM ${c.table} WHERE id = ?`).get(c.id) as Record<string, unknown> | undefined;
  if (!row) return "gone";
  if (cols.some((k) => row[k] !== c.after[k])) return "changed_after";
  setCols(c.table, c.id, c.before);
  return "restored";
}
