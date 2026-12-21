/**
 * T12: the dry run of a release for one business, in full: exactly what would change, field by field, and what would
 * not. It changes nothing (planUpgrade runs the pending platform migrations inside a savepoint that is rolled back;
 * here they run once more the same way, to show each row they would write).
 *
 * For every agent: each field that would take the new text (before and after), each field kept as the owner has it,
 * each CONFLICT (the owner changed a field the release also changes: never overwritten, put to the owner), tools
 * granted, waiting for the owner's yes, or taken away. Then the agents that would be added, the platform migrations
 * (with the exact values they would write), and what arrives with the code itself for every business.
 * `owner` holds the conflict lines in the business's own language (he or it), as the owner will be asked.
 */
import { db } from "../db";
import type { Locale } from "../../shared/locale";
import { catalogContent, MERGED_FIELDS, type MergedField } from "./catalog";
import { planUpgrade, type Release, type UpgradePlan } from "./engine";
import { identifyAgents, workspaceLocaleOf } from "./identify";
import { pendingMigrations, type Change } from "./migrations";

export type FieldChange = { field: MergedField; before: unknown; after: unknown };
export type AgentPreview = {
  agentId: string;
  key: string;
  name: string;
  from: number;
  to: number;
  adopt: boolean;
  changes: FieldChange[];
  kept: string[];
  conflicts: MergedField[];
  grantsWaiting: string[];
  toolsRemoved: string[];
};
export type Preview = {
  workspaceId: string;
  locale: Locale;
  releaseId: string;
  agents: AgentPreview[];
  adds: UpgradePlan["adds"];
  migrations: { id: string; summary: string; changes: Change[] }[];
  code: NonNullable<Release["code"]>;
  blocked: string[];
  /** The conflicts as the owner will read them, in the business's language. */
  owner: string[];
  /** Nothing in this business would change (stored state); `code` may still list what the code brings. */
  nothing: boolean;
};

const LABEL: Record<MergedField, Record<Locale, string>> = {
  name: { he: "השם", it: "il nome" },
  description: { he: "תיאור התפקיד", it: "la descrizione del ruolo" },
  instructions: { he: "הנחיות העבודה", it: "le istruzioni di lavoro" },
  rules: { he: "הכללים", it: "le regole" },
  greeting: { he: "הודעת הפתיחה", it: "il messaggio di benvenuto" },
  tools: { he: "ההרשאות", it: "i permessi" },
  avatar: { he: "התמונה", it: "l'immagine" },
};
const first = (name: string) => name.split(" · ")[0].trim();

/** The owner's line for one conflict, in the business's language. */
export function conflictLine(locale: Locale, agentName: string, field: MergedField) {
  const who = first(agentName);
  return locale === "it"
    ? `${who}: avevi modificato ${LABEL[field].it}. L'aggiornamento cambia lo stesso punto: il tuo testo resta com'è e non viene sovrascritto. Decidi tu se aggiungere la novità.`
    : `${who}: שיניתם בעצמכם את ${LABEL[field].he}. העדכון משנה את אותו מקום: הנוסח שלכם נשאר ולא נדרס. אתם מחליטים אם להוסיף את החדש.`;
}

function migrationDetails(workspaceId: string, releaseId: string) {
  const d = db();
  const out: Preview["migrations"] = [];
  d.exec("SAVEPOINT preview_migrations");
  try {
    const locale = workspaceLocaleOf(workspaceId);
    for (const m of pendingMigrations(workspaceId, releaseId)) out.push({ id: m.id, summary: m.summary, changes: m.run(workspaceId, locale, identifyAgents(workspaceId)) });
  } finally {
    d.exec("ROLLBACK TO preview_migrations");
    d.exec("RELEASE preview_migrations");
  }
  return out;
}

export function previewUpgrade(workspaceId: string, release: Release): Preview {
  const plan = planUpgrade(workspaceId, release);
  const locale = plan.locale;
  const rows = new Map((db().prepare("SELECT * FROM agents WHERE workspace_id = ?").all(workspaceId) as Record<string, unknown>[]).map((r) => [r.id as string, r]));
  const agents: AgentPreview[] = plan.agents.map((a) => {
    const row = rows.get(a.agentId)!;
    const incoming = catalogContent(a.key, locale, a.to);
    const changes: FieldChange[] = [];
    for (const f of MERGED_FIELDS) {
      if (f === "tools") continue;
      if (a.changes.includes(f) && incoming && row[f] !== incoming[f]) changes.push({ field: f, before: row[f], after: incoming[f] });
    }
    const added = a.decisions.flatMap((d) => (d.field === "tools" && d.action === "take_new" ? ["?"] : []));
    if (added.length && incoming) {
      const cur = JSON.parse(row.tools as string) as string[];
      const gained = incoming.tools.filter((t) => !cur.includes(t) && !a.grantsWaiting.includes(t) && !a.kept.includes(`tools:${t}`));
      if (gained.length) changes.push({ field: "tools", before: cur, after: [...cur, ...gained] });
    }
    return { agentId: a.agentId, key: a.key, name: a.name, from: a.from, to: a.to, adopt: a.adopt, changes, kept: a.kept, conflicts: a.conflicts as MergedField[], grantsWaiting: a.grantsWaiting, toolsRemoved: a.toolsRemoved };
  });
  const migrations = migrationDetails(workspaceId, release.id);
  const owner = agents.flatMap((a) => a.conflicts.map((f) => conflictLine(locale, a.name, f)));
  const code = (release.code ?? []).filter((c) => c.markets.includes(locale));
  const nothing =
    agents.every((a) => !a.changes.length && !a.conflicts.length && !a.grantsWaiting.length && !a.toolsRemoved.length && a.from === a.to && !a.adopt) &&
    !plan.adds.some((x) => x.status === "add") &&
    migrations.every((m) => !m.changes.length) &&
    !plan.frontDesk.issue;
  return { workspaceId, locale, releaseId: plan.releaseId, agents, adds: plan.adds, migrations, code, blocked: plan.blocked, owner, nothing };
}

const clip = (v: unknown, n = 140) => {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > n ? `${s.slice(0, n)}… (${s.length} chars)` : s;
};

/** The preview as plain text for the person who starts the rollout. */
export function renderPreview(p: Preview): string {
  const out = [`Business ${p.workspaceId} (${p.locale}), release ${p.releaseId}${p.nothing ? ": nothing stored would change" : ""}`];
  for (const a of p.agents) {
    if (!a.changes.length && !a.conflicts.length && !a.grantsWaiting.length && !a.toolsRemoved.length && a.from === a.to && !a.adopt) continue;
    out.push(`  agent ${a.key} "${a.name}" v${a.from} -> v${a.to}${a.adopt ? " (adopted)" : ""}`);
    for (const c of a.changes) out.push(`    change ${c.field}: ${clip(c.before)}  =>  ${clip(c.after)}`);
    if (a.kept.length) out.push(`    kept as the owner has it: ${a.kept.join(", ")}`);
    for (const c of a.conflicts) out.push(`    CONFLICT ${c}: the owner's text stays; the owner decides`);
    if (a.grantsWaiting.length) out.push(`    waits for the owner's yes: ${a.grantsWaiting.join(", ")}`);
    if (a.toolsRemoved.length) out.push(`    tools removed: ${a.toolsRemoved.join(", ")}`);
  }
  for (const x of p.adds) out.push(`  add ${x.key}: ${x.status}${x.toolsGranted.length ? `, tools ${x.toolsGranted.join(", ")}` : ""}${x.grantsWaiting.length ? `, waits for the owner's yes: ${x.grantsWaiting.join(", ")}` : ""}`);
  for (const m of p.migrations) {
    if (!m.changes.length) continue;
    out.push(`  migration ${m.id}: ${m.changes.length} row(s)`);
    for (const c of m.changes) out.push(`    ${c.table} ${c.id}: ${clip(c.before)} => ${clip(c.after)}`);
  }
  for (const b of p.blocked) out.push(`  BLOCKED ${b}`);
  for (const l of p.owner) out.push(`  owner (${p.locale}): ${l}`);
  for (const c of p.code) out.push(`  with the code, every business of the market: ${c.id}: ${c.summary}`);
  return out.join("\n");
}
