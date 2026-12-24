import { withdrawOutreach } from "../approvals";
import { AppSpecSchema, normalizeSpec, validateRecord, type AppSpec, type Entity } from "../../shared/appSpec";
import { db, newId, now, logActivity } from "../db";
import { generateStructured } from "../llm";
import { assertRoom } from "../plans";
import { brandFor } from "../../shared/brand";
import { languageName, localeInfo } from "../../shared/locale";
import { workspaceLocale, wsText } from "../locale";
import { UserError } from "../errors";
import type { MessageKey } from "../../shared/i18n";
import { appKitNote } from "../profession/designkit/agent";

export type AppRow = {
  id: string;
  workspace_id: string;
  slug: string;
  name: string;
  spec: string;
  published: number;
  created_at: number;
  updated_at: number;
};

const builderSystem = (locale: string) => `You are the app architect of ${brandFor(locale).nameEn}, a platform where small businesses get working business software from a description.
You design the data model of a business application: its entities (tables), their fields, which select field drives a kanban board, and which entities outsiders may submit through a public form.
Guidelines:
- Write every user-facing label, name, option and text in the language of the user's request; if that is unclear, in ${languageName(locale)}. Money is in ${localeInfo(locale).currency}.
- Keys are short snake_case English.
- Model what the business actually tracks: usually 2-6 entities, each with 4-12 useful fields. Prefer a 'status' select field with realistic stages where work moves through stages, and use it as boardField.
- Use specific types: email, phone, date, currency, select with sensible options. Mark only truly essential fields as required.
- Set publicForm only for entities a customer would submit (leads, bookings, orders, support requests, applications).
- Choose a fitting theme colour.`;

/** The app builder's system prompt with the toolkit's admin principles when DESIGN_TOOLKIT is on; unchanged when off. */
function withAppKit(workspaceId: string, system: string): string {
  const kit = appKitNote(workspaceId);
  return kit ? `${system}\n${kit}` : system;
}

export function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 30);
  return `${base || "app"}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function generateApp(workspaceId: string, prompt: string, businessContext: string) {
  assertRoom(workspaceId, "apps"); // before spending an AI call
  const raw = await generateStructured({
    workspaceId,
    feature: "app_builder",
    schema: AppSpecSchema,
    // Design toolkit (DESIGN_TOOLKIT, default off: nothing appended): admin-screen principles from Astryx, in our words.
    system: withAppKit(workspaceId, builderSystem(workspaceLocale(workspaceId))),
    prompt: `${businessContext ? `About the business: ${businessContext}\n\n` : ""}Build this application:\n${prompt}`,
  });
  return insertApp(workspaceId, normalizeSpec(raw, workspaceLocale(workspaceId)), prompt);
}

/** Stores a new app (from the AI builder or a template) with its first version. */
export function insertApp(workspaceId: string, spec: AppSpec, note: string) {
  assertRoom(workspaceId, "apps");
  const id = newId();
  const t = now();
  db()
    .prepare("INSERT INTO apps (id, workspace_id, slug, name, spec, published, created_at, updated_at) VALUES (?,?,?,?,?,0,?,?)")
    .run(id, workspaceId, slugify(spec.name), spec.name, JSON.stringify(spec), t, t);
  db().prepare("INSERT INTO app_versions (app_id, spec, prompt, created_at) VALUES (?,?,?,?)").run(id, JSON.stringify(spec), note, t);
  logActivity(workspaceId, "app", wsText(workspaceId, "activity.appBuilt", { name: spec.name }), { appId: id });
  return getApp(workspaceId, id)!;
}

export async function reviseApp(workspaceId: string, appId: string, instruction: string) {
  const app = getApp(workspaceId, appId);
  if (!app) throw new NotFoundError("err.appNotFound");
  const raw = await generateStructured({
    workspaceId,
    feature: "app_builder",
    schema: AppSpecSchema,
    system: `${withAppKit(workspaceId, builderSystem(workspaceLocale(workspaceId)))}
You are now changing an existing app. Return the complete updated spec. Keep every existing entity key and field key that the change does not touch, so stored data stays attached.`,
    prompt: `Current spec:\n${JSON.stringify(app.spec, null, 2)}\n\nRequested change:\n${instruction}`,
  });
  return saveSpec(workspaceId, appId, normalizeSpec(raw, workspaceLocale(workspaceId)), instruction);
}

export function saveSpec(workspaceId: string, appId: string, spec: AppSpec, note = "manual edit") {
  const clean = normalizeSpec(AppSpecSchema.parse(spec), workspaceLocale(workspaceId));
  const t = now();
  db()
    .prepare("UPDATE apps SET spec = ?, name = ?, updated_at = ? WHERE id = ? AND workspace_id = ?")
    .run(JSON.stringify(clean), clean.name, t, appId, workspaceId);
  db().prepare("INSERT INTO app_versions (app_id, spec, prompt, created_at) VALUES (?,?,?,?)").run(appId, JSON.stringify(clean), note, t);
  logActivity(workspaceId, "app", wsText(workspaceId, "activity.appUpdated", { name: clean.name }), { appId, note });
  return getApp(workspaceId, appId)!;
}

function hydrate(row: AppRow | undefined) {
  if (!row) return null;
  return { ...row, published: !!row.published, spec: JSON.parse(row.spec) as AppSpec };
}

export function getApp(workspaceId: string, appId: string) {
  return hydrate(db().prepare("SELECT * FROM apps WHERE id = ? AND workspace_id = ?").get(appId, workspaceId) as AppRow | undefined);
}

export function getAppBySlug(slug: string) {
  return hydrate(db().prepare("SELECT * FROM apps WHERE slug = ?").get(slug) as AppRow | undefined);
}

export function listApps(workspaceId: string) {
  const rows = db().prepare("SELECT * FROM apps WHERE workspace_id = ? ORDER BY updated_at DESC").all(workspaceId) as AppRow[];
  return rows.map((r) => {
    const app = hydrate(r)!;
    const count = db().prepare("SELECT count(*) AS n FROM records WHERE app_id = ?").get(r.id) as { n: number };
    return { ...app, recordCount: count.n };
  });
}

/** Finds an app by id, slug or (case-insensitive) name, for agent tools. */
export function findApp(workspaceId: string, ref: string) {
  const all = listApps(workspaceId);
  const r = ref.trim().toLowerCase();
  return all.find((a) => a.id === ref || a.slug === ref || a.name.toLowerCase() === r) ?? all.find((a) => a.name.toLowerCase().includes(r)) ?? null;
}

export function findEntity(spec: AppSpec, ref: string): Entity | null {
  const r = ref.trim().toLowerCase();
  return spec.entities.find((e) => e.key === ref || e.name.toLowerCase() === r || e.singular.toLowerCase() === r) ?? null;
}

export type RecordRow = { id: string; entity: string; data: Record<string, unknown>; created_by: string; created_at: number; updated_at: number; updated_by?: string };

export function listRecords(appId: string, entity: string, opts: { search?: string; limit?: number } = {}): RecordRow[] {
  const rows = db()
    .prepare("SELECT id, entity, data, created_by, created_at, updated_at, updated_by FROM records WHERE app_id = ? AND entity = ? ORDER BY created_at DESC")
    .all(appId, entity) as (Omit<RecordRow, "data"> & { data: string })[];
  let out = rows.map((r) => ({ ...r, data: JSON.parse(r.data) as Record<string, unknown> }));
  if (opts.search) {
    const s = opts.search.toLowerCase();
    out = out.filter((r) => JSON.stringify(r.data).toLowerCase().includes(s));
  }
  return opts.limit ? out.slice(0, opts.limit) : out;
}

export function createRecord(
  workspaceId: string,
  appId: string,
  entity: Entity,
  input: Record<string, unknown>,
  createdBy = "user",
  opts: { dedupeMs?: number } = {}
) {
  const v = validateRecord(entity, input, { locale: workspaceLocale(workspaceId) });
  if (!v.ok) throw new ValidationError(v.errors);
  const t = now();
  // 7D.12: the very same submission again (a double click, a resend, a retried tool call) from the same
  // source a moment later is the same record, never a second lead.
  if (opts.dedupeMs) {
    const same = db()
      .prepare("SELECT id, data, created_by, created_at, updated_at FROM records WHERE workspace_id = ? AND app_id = ? AND entity = ? AND created_by = ? AND data = ? AND created_at > ? ORDER BY created_at DESC LIMIT 1")
      .get(workspaceId, appId, entity.key, createdBy, JSON.stringify(v.data), t - opts.dedupeMs) as { id: string; data: string; created_by: string; created_at: number; updated_at: number } | undefined;
    if (same) return { id: same.id, entity: entity.key, data: JSON.parse(same.data) as Record<string, unknown>, created_by: same.created_by, created_at: same.created_at, updated_at: same.updated_at, duplicate: true as const };
  }
  const id = newId();
  db()
    .prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(id, appId, workspaceId, entity.key, JSON.stringify(v.data), createdBy, t, t);
  if (createdBy !== "user") {
    // System authors get a readable name; agents already arrive as "Agent <name>".
    const by = ({ public_form: "actor.publicForm", import: "actor.import", api: "actor.api" } as const)[createdBy as "public_form" | "import" | "api"];
    logActivity(workspaceId, "record", wsText(workspaceId, "activity.recordCreated", { singular: entity.singular, by: by ? wsText(workspaceId, by) : createdBy }), { appId, id });
  }
  return { id, entity: entity.key, data: v.data, created_by: createdBy, created_at: t, updated_at: t };
}

/**
 * Who changes a record's data, by kind (records.updated_by): "user" (the owner or staff in the app), "agent"
 * (a team agent; its turn can't write after outside text), "customer" (an agent in a customer conversation),
 * "api" (an API key, REST or MCP, and agent turns it started). 7D.13-S.
 */
export type EditSource = "user" | "agent" | "customer" | "api";
/** Edits that keep a record the business's own (not outside text). */
export const TRUSTED_EDIT = new Set(["", "user", "agent"]);

export function updateRecord(workspaceId: string, recordId: string, input: Record<string, unknown>, by = "user", source: EditSource = by === "user" ? "user" : "agent") {
  const row = db().prepare("SELECT * FROM records WHERE id = ? AND workspace_id = ?").get(recordId, workspaceId) as
    | { app_id: string; entity: string; data: string }
    | undefined;
  if (!row) throw new NotFoundError("err.recordNotFound");
  const app = getApp(workspaceId, row.app_id)!;
  const entity = findEntity(app.spec, row.entity);
  if (!entity) throw new UserError("err.entityGone");
  const v = validateRecord(entity, input, { partial: true, locale: workspaceLocale(workspaceId) });
  if (!v.ok) throw new ValidationError(v.errors);
  const before = JSON.parse(row.data) as Record<string, unknown>;
  const merged = { ...before, ...v.data };
  db().prepare("UPDATE records SET data = ?, updated_at = ?, updated_by = ? WHERE id = ? AND workspace_id = ?").run(JSON.stringify(merged), now(), source, recordId, workspaceId);
  // 7D.13: a lead or quote that is settled (accepted, rejected, closed, lost) needs no more chasing: the
  // follow-ups and quote messages the team drafted to that person and that still wait are withdrawn.
  const statusKey = entity.boardField || (entity.fields.some((f) => f.key === "status") ? "status" : "");
  const next = statusKey ? String(merged[statusKey] ?? "") : "";
  if (next && next !== String(before[statusKey] ?? "") && SETTLED.test(next)) {
    for (const f of entity.fields.filter((x) => x.type === "phone" || x.type === "email")) {
      const contact = String(merged[f.key] ?? "").trim();
      if (contact) withdrawOutreach(workspaceId, contact, `the ${entity.singular} is now "${next}"`);
    }
  }
  if (by !== "user") logActivity(workspaceId, "record", wsText(workspaceId, "activity.recordUpdated", { singular: entity.singular, by }), { recordId });
  return { id: recordId, entity: row.entity, data: merged };
}

/** Status words that settle a lead or a quote (he, it, en). */
const SETTLED = /(נדח|אושר|נסגר|סגור|בוטל|לא רלוונטי|rifiutat|accettat|acquisit|pers[oa]\b|chius|annullat|rejected|accepted|declined|closed|lost|won|cancel)/i;

export function deleteRecord(workspaceId: string, recordId: string) {
  db().prepare("DELETE FROM records WHERE id = ? AND workspace_id = ?").run(recordId, workspaceId);
}

export class ValidationError extends Error {
  constructor(public errors: string[]) {
    super(errors.join("; "));
  }
}

/** A compact description of all apps, for prompts. */
/** `publicOnly`: for a customer, without record counts (how big the business's tables are is not theirs to know). */
export function describeApps(workspaceId: string, opts: { publicOnly?: boolean } = {}): string {
  const apps = listApps(workspaceId);
  if (!apps.length) return "No apps yet.";
  return apps
    .map(
      (a) =>
        `App "${a.name}" (id ${a.id}):\n` +
        a.spec.entities
          .map((e) => {
            const n = opts.publicOnly ? 0 : (db().prepare("SELECT count(*) AS n FROM records WHERE app_id = ? AND entity = ?").get(a.id, e.key) as { n: number }).n;
            return `  - entity ${e.key} "${e.name}"${opts.publicOnly ? "" : ` (${n} records)`}: ${e.fields
              .map((f) => `${f.key}:${f.type}${f.type === "select" ? `[${f.options.join("|")}]` : ""}${f.required ? "*" : ""}`)
              .join(", ")}`;
          })
          .join("\n")
    )
    .join("\n");
}

/** 404 with a translated message (default: "not found"). */
export class NotFoundError extends UserError {
  constructor(key: MessageKey = "err.notFound") {
    super(key, undefined, 404);
  }
}
