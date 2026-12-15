/**
 * 7D.5: a layer document that does not pass the schema.
 *
 *   repairDoc      fixes, in code and before any model call, structural slips that have one right answer
 *                  (a text with runs but no size, fill "none", a change wrapped as {add:{layer:{...}}}), and
 *                  says what it changed. Nothing that changes the design's meaning is guessed.
 *   explainIssues  turns zod's issues into what the designer needs to fix the field: the layer, the field,
 *                  what is missing or wrong, the value received, and a short valid example. A union error
 *                  (a layer of the wrong shape) is read on the branch of the layer's own kind.
 */
import type { z } from "zod";

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const KINDS = ["text", "image", "shape", "vector", "gradient", "texture", "group"] as const;

const EXAMPLE: Record<string, string> = {
  text: `{"id":"price","kind":"text","box":[80,700,920,160],"text":"420 ₪","lang":"he","family":"Heebo","size":96,"weight":800,"fill":"#141414"}`,
  image: `{"id":"photo","kind":"image","box":[0,0,1080,1080],"assetId":"<asset id from use_photo>","fit":"cover"}`,
  shape: `{"id":"band","kind":"shape","shape":"rect","box":[0,860,1080,220],"fill":"#F4EFE6"}`,
  vector: `{"id":"mark","kind":"vector","box":[60,60,120,120],"viewBox":[0,0,24,24],"paths":[{"d":"M2 12 L22 12","stroke":"#141414","strokeWidth":2}]}`,
  gradient: `{"id":"shade","kind":"gradient","box":[0,600,1080,480],"gradient":{"type":"linear","angle":180,"stops":[{"color":"rgba(0,0,0,0)","at":0},{"color":"rgba(0,0,0,0.6)","at":100}]}}`,
  texture: `{"id":"grain","kind":"texture","box":[0,0,1080,1080],"texture":"noise","amount":0.2}`,
  group: `{"id":"tag","kind":"group","box":[560,28,490,400],"children":[{"id":"card","kind":"shape","shape":"rect","box":[0,0,490,400],"fill":"#8a7350"}]}  (children are placed inside the group: [0,0] is the group's top-left corner)`,
};

function eachLayer(list: unknown, fn: (l: Raw, path: string) => void, path = "layers") {
  if (!Array.isArray(list)) return;
  list.forEach((l, i) => {
    if (!isObj(l)) return;
    fn(l, `${path}[${i}]`);
    if (Array.isArray(l.children)) eachLayer(l.children, fn, `${path}[${i}].children`);
  });
}

/** Structural repairs with one right answer. Works on a copy; returns what it changed. */
export function repairDoc(input: unknown): { doc: unknown; notes: string[] } {
  if (!isObj(input)) return { doc: input, notes: [] };
  const doc = structuredClone(input) as Raw;
  const notes: string[] = [];
  const textDefaults = isObj(doc.defaults) && isObj((doc.defaults as Raw).text) ? ((doc.defaults as Raw).text as Raw) : {};
  eachLayer(doc.layers, (l, at) => {
    const id = typeof l.id === "string" ? l.id : at;
    for (const key of ["fill", "background"] as const) {
      if (l[key] === "none") { l[key] = "transparent"; notes.push(`${id}: ${key} "none" → "transparent"`); }
    }
    if (isObj(l.stroke) && (l.stroke.color === "none" || l.stroke.color === "transparent")) { delete l.stroke; notes.push(`${id}: stroke with colour "none" removed`); }
    if (l.kind === "text" && l.size == null && textDefaults.size == null && Array.isArray(l.runs) && l.runs.length) {
      const sizes = l.runs.map((r) => (isObj(r) && typeof r.size === "number" ? r.size : 0)).filter(Boolean);
      if (sizes.length) { l.size = Math.max(...sizes); notes.push(`${id}: size missing beside runs → ${l.size} (the largest run's size)`); }
    }
  });
  if (doc.background === "none") { doc.background = "transparent"; notes.push(`background "none" → "transparent"`); }
  return { doc, notes };
}

/** A revise_layers change in a near-miss shape: {add:{layer:{...}}} or {add:{...}} wrapped once more. */
export function repairChanges(changes: unknown): { changes: unknown; notes: string[] } {
  if (!Array.isArray(changes)) return { changes, notes: [] };
  const notes: string[] = [];
  const out = changes.map((c, i) => {
    if (!isObj(c)) return c;
    if (isObj(c.add) && !("id" in c.add) && isObj((c.add as Raw).layer)) {
      notes.push(`change ${i}: {add:{layer:{...}}} read as {add:{...}}`);
      return { ...c, add: (c.add as Raw).layer };
    }
    if (isObj(c.set) && !("id" in c.set) && isObj((c.set as Raw).layer)) {
      notes.push(`change ${i}: {set:{layer:{...}}} read as {set:{...}}`);
      return { ...c, set: (c.set as Raw).layer };
    }
    if (isObj(c.layer) && !c.add && !c.set) {
      notes.push(`change ${i}: {layer:{...}} read as {add:{...}}`);
      return { add: c.layer, after: c.after };
    }
    return c;
  });
  return { changes: out, notes };
}

type Issue = z.core.$ZodIssue;
const at = (obj: unknown, path: PropertyKey[]): unknown => path.reduce<unknown>((o, k) => (o == null ? undefined : (o as Record<PropertyKey, unknown>)[k as never]), obj);
const show = (v: unknown) => {
  if (v === undefined) return "nothing (the field is missing)";
  const s = JSON.stringify(v);
  return s.length > 80 ? `${s.slice(0, 77)}...` : s;
};
const fmtPath = (p: PropertyKey[]) => p.map((k, i) => (typeof k === "number" ? `[${k}]` : i ? `.${String(k)}` : String(k))).join("");

function leafIssues(issues: Issue[], root: unknown, prefix: PropertyKey[] = []): { path: PropertyKey[]; issue: Issue }[] {
  const out: { path: PropertyKey[]; issue: Issue }[] = [];
  for (const is of issues) {
    const path = [...prefix, ...is.path];
    if (is.code === "invalid_union" && "errors" in is && Array.isArray(is.errors) && is.errors.length) {
      const v = at(root, path);
      const kind = isObj(v) && typeof v.kind === "string" ? v.kind : null;
      const idx = kind ? KINDS.indexOf(kind as (typeof KINDS)[number]) : -1;
      // The branch of the layer's own kind; else the branch with the fewest problems.
      const branches = is.errors as Issue[][];
      const pick = idx >= 0 && branches.length === KINDS.length ? branches[idx] : [...branches].sort((a, b) => a.length - b.length)[0];
      if (idx < 0 && kind != null && branches.length === KINDS.length) {
        out.push({ path: [...path, "kind"], issue: { code: "custom", path: [], message: `unknown kind "${kind}": one of ${KINDS.join(", ")}`, input: kind } as unknown as Issue });
        continue;
      }
      out.push(...leafIssues(pick, root, path));
    } else out.push({ path, issue: is });
  }
  return out;
}

/** Plain, fixable lines: layer and field, what is wrong, the value received, and a valid example. */
export function explainIssues(issues: Issue[], root: unknown, max = 6): string {
  const leaves = leafIssues(issues, root);
  const lines: string[] = [];
  const examples = new Set<string>();
  for (const { path, issue } of leaves.slice(0, max)) {
    // The layer the field belongs to (the nearest object with a kind and an id).
    let layer = "";
    for (let k = path.length; k > 0; k--) {
      const o = at(root, path.slice(0, k));
      if (isObj(o) && typeof o.kind === "string") { layer = `${o.kind} layer "${String(o.id ?? "?")}"`; examples.add(o.kind); break; }
    }
    const field = String(path[path.length - 1] ?? "");
    const got = at(root, path);
    const what =
      issue.code === "invalid_type" && got === undefined ? `"${field}" is required and missing (${issue.message.replace(/^Invalid input: /, "")})`
      : issue.code === "too_big" || issue.code === "too_small" ? `"${field}" is out of range: ${issue.message}`
      : `"${field}": ${issue.message.replace(/^Invalid input: /, "")}`;
    lines.push(`- ${fmtPath(path)}${layer ? ` (${layer})` : ""}: ${what}; received ${show(got)}`);
  }
  if (leaves.length > max) lines.push(`- ...and ${leaves.length - max} more`);
  const ex = [...examples].filter((k) => EXAMPLE[k]).slice(0, 2).map((k) => `  ${k}: ${EXAMPLE[k]}`);
  return `${lines.join("\n")}${ex.length ? `\nA valid example:\n${ex.join("\n")}` : ""}`;
}
