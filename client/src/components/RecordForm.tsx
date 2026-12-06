import { useState } from "react";
import type { Entity, Field } from "@shared/appSpec";
import { Button, ErrorText, Input, Label, Select, Textarea } from "./ui";

export function FieldInput({ field, value, onChange }: { field: Field; value: unknown; onChange: (v: unknown) => void }) {
  const v = value == null ? "" : String(value);
  switch (field.type) {
    case "longtext":
      return <Textarea rows={3} value={v} onChange={(e) => onChange(e.target.value)} required={field.required} />;
    case "select":
      return (
        <Select value={v} onChange={(e) => onChange(e.target.value)} required={field.required}>
          <option value="">—</option>
          {field.options.map((o) => <option key={o}>{o}</option>)}
        </Select>
      );
    case "boolean":
      return <input type="checkbox" className="size-5 accent-brand-600" checked={value === true} onChange={(e) => onChange(e.target.checked)} />;
    case "number":
    case "currency":
      return <Input type="number" step="any" dir="ltr" value={v} onChange={(e) => onChange(e.target.value)} required={field.required} />;
    case "date":
      return <Input type="date" value={v.slice(0, 10)} onChange={(e) => onChange(e.target.value)} required={field.required} />;
    case "datetime":
      return <Input type="datetime-local" value={v.slice(0, 16)} onChange={(e) => onChange(e.target.value)} required={field.required} />;
    case "email":
      return <Input type="email" dir="ltr" value={v} onChange={(e) => onChange(e.target.value)} required={field.required} />;
    case "phone":
      return <Input type="tel" dir="ltr" value={v} onChange={(e) => onChange(e.target.value)} required={field.required} />;
    case "url":
      return <Input type="url" dir="ltr" value={v} onChange={(e) => onChange(e.target.value)} required={field.required} />;
    default:
      return <Input value={v} onChange={(e) => onChange(e.target.value)} required={field.required} />;
  }
}

export function RecordForm({
  entity,
  initial = {},
  onSubmit,
  submitLabel = "שמירה",
  accent,
}: {
  entity: Entity;
  initial?: Record<string, unknown>;
  onSubmit: (data: Record<string, unknown>) => Promise<void>;
  submitLabel?: string;
  accent?: string;
}) {
  const [data, setData] = useState<Record<string, unknown>>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await onSubmit(data);
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {entity.fields.map((f) => (
        <div key={f.key}>
          <Label>{f.label}{f.required && <span className="text-red-500"> *</span>}</Label>
          <FieldInput field={f} value={data[f.key]} onChange={(v) => setData((d) => ({ ...d, [f.key]: v }))} />
        </div>
      ))}
      <ErrorText error={error} />
      <Button type="submit" loading={busy} style={accent ? { background: accent } : undefined}>{submitLabel}</Button>
    </form>
  );
}

export function formatValue(field: Field, value: unknown): string {
  if (value == null || value === "") return "";
  if (field.type === "boolean") return value ? "✓" : "";
  if (field.type === "currency") return `₪${Number(value).toLocaleString("he-IL")}`;
  if (field.type === "number") return Number(value).toLocaleString("he-IL");
  if (field.type === "date") return new Date(String(value)).toLocaleDateString("he-IL");
  if (field.type === "datetime") return new Date(String(value)).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" });
  return String(value);
}
