import { z } from "zod";
import { DEFAULT_LOCALE } from "./locale";
import { translate } from "./i18n";
import { normalizePhone } from "./phone";

export const FIELD_TYPES = [
  "text",
  "longtext",
  "number",
  "currency",
  "date",
  "datetime",
  "select",
  "boolean",
  "email",
  "phone",
  "url",
] as const;

export const FieldSchema = z.object({
  key: z.string().describe("snake_case english identifier, unique in the entity"),
  label: z.string().describe("label shown to users, in the user's language"),
  type: z.enum(FIELD_TYPES),
  required: z.boolean(),
  options: z.array(z.string()).describe("choices for 'select' fields; empty array otherwise"),
  showInList: z.boolean().describe("whether this field appears as a column in the table view"),
});

export const EntitySchema = z.object({
  key: z.string().describe("snake_case english identifier, e.g. customers"),
  name: z.string().describe("plural display name in the business language, e.g. Customers"),
  singular: z.string().describe("singular display name in the business language, e.g. Customer"),
  icon: z.string().describe("one lucide icon name, e.g. users, calendar, package, file-text"),
  fields: z.array(FieldSchema),
  boardField: z
    .string()
    .describe("key of a 'select' field to group a kanban board by (e.g. status), or empty string for none"),
  publicForm: z
    .boolean()
    .describe("true if outsiders (website visitors) may submit new records through a public form, e.g. leads or bookings"),
});

export const AppSpecSchema = z.object({
  name: z.string(),
  description: z.string(),
  color: z.string().describe("hex colour for the app theme, e.g. #0ea5e9"),
  entities: z.array(EntitySchema),
  publicIntro: z
    .string()
    .describe("short welcome text shown on the app's public page above the public forms"),
});

export type FieldType = (typeof FIELD_TYPES)[number];
export type Field = z.infer<typeof FieldSchema>;
export type Entity = z.infer<typeof EntitySchema>;
export type AppSpec = z.infer<typeof AppSpecSchema>;

const KEY_RE = /^[a-z][a-z0-9_]{0,40}$/;

/** Repairs the small mistakes a generated spec can contain, so the UI can trust it. */
export function normalizeSpec(spec: AppSpec, locale: string = DEFAULT_LOCALE): AppSpec {
  const usedEntities = new Set<string>();
  const entities = spec.entities.map((e, i) => {
    let key = KEY_RE.test(e.key) ? e.key : `entity_${i + 1}`;
    while (usedEntities.has(key)) key = `${key}_${i}`;
    usedEntities.add(key);
    const usedFields = new Set<string>();
    const fields = e.fields.map((f, j) => {
      let fkey = KEY_RE.test(f.key) ? f.key : `field_${j + 1}`;
      while (usedFields.has(fkey)) fkey = `${fkey}_${j}`;
      usedFields.add(fkey);
      const type = (FIELD_TYPES as readonly string[]).includes(f.type) ? f.type : "text";
      return {
        ...f,
        key: fkey,
        type,
        options: type === "select" ? (f.options?.length ? f.options : [translate(locale, "spec.defaultOption")]) : [],
      } as Field;
    });
    if (fields.length === 0) {
      fields.push({ key: "name", label: translate(locale, "spec.defaultName"), type: "text", required: true, options: [], showInList: true });
    }
    if (!fields.some((f) => f.showInList)) fields.slice(0, 3).forEach((f) => (f.showInList = true));
    const board = fields.find((f) => f.key === e.boardField && f.type === "select");
    return { ...e, key, fields, boardField: board ? board.key : "" };
  });
  return {
    ...spec,
    color: /^#[0-9a-fA-F]{6}$/.test(spec.color) ? spec.color : "#4f46e5",
    entities,
  };
}

/** Checks a submitted record against an entity and returns cleaned data or errors. */
/** "Yes" in the market languages, for booleans typed as text (CSV import, agents). */
const YES = new Set(["true", "1", "on", "yes", "כן", "sì", "si", "vero"]);

/**
 * Parses an amount typed by a person. Italian writes 1.500,50 (dot for thousands, comma for
 * decimals); Hebrew and English write 1,500.50.
 */
export function parseAmount(raw: string, locale: string = DEFAULT_LOCALE): number {
  let s = raw.replace(/[\s₪$€\u00a0]/g, "");
  if (locale === "it") {
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  } else s = s.replace(/,/g, "");
  return s === "" ? NaN : Number(s);
}

export function validateRecord(
  entity: Entity,
  input: Record<string, unknown>,
  { partial = false, locale = DEFAULT_LOCALE as string } = {}
): { ok: true; data: Record<string, unknown> } | { ok: false; errors: string[] } {
  const data: Record<string, unknown> = {};
  const errors: string[] = [];
  for (const f of entity.fields) {
    const raw = input[f.key];
    const empty = raw === undefined || raw === null || raw === "";
    if (empty) {
      if (f.required && !partial) errors.push(translate(locale, "validate.required", { label: f.label }));
      if (raw !== undefined) data[f.key] = null;
      continue;
    }
    switch (f.type) {
      case "number":
      case "currency": {
        const n = typeof raw === "number" ? raw : parseAmount(String(raw), locale);
        if (Number.isNaN(n)) errors.push(translate(locale, "validate.number", { label: f.label }));
        else data[f.key] = n;
        break;
      }
      case "boolean":
        data[f.key] = raw === true || raw === 1 || YES.has(String(raw).trim().toLowerCase());
        break;
      case "select": {
        const s = String(raw);
        if (!f.options.includes(s)) errors.push(translate(locale, "validate.option", { label: f.label, options: f.options.join(", ") }));
        else data[f.key] = s;
        break;
      }
      case "email": {
        const s = String(raw).trim();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)) errors.push(translate(locale, "validate.email", { label: f.label }));
        else data[f.key] = s;
        break;
      }
      case "phone":
        data[f.key] = normalizePhone(String(raw).slice(0, 200), locale);
        break;
      default:
        data[f.key] = String(raw).slice(0, 20000);
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, data };
}
