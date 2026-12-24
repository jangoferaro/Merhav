import type { Field, FieldType } from "../appSpec";

/** Short field builder for templates: f("phone", "טלפון", "phone", { required: true }). */
export function f(
  key: string,
  label: string,
  type: FieldType = "text",
  opts: { required?: boolean; options?: string[]; list?: boolean } = {}
): Field {
  return { key, label, type, required: opts.required ?? false, options: opts.options ?? [], showInList: opts.list ?? false };
}

export const DAY = 24 * 60;
export const WEEK = 7 * DAY;
