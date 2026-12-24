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
  // Close-out (final acceptance: he r-2f2af82c, he r-96ac6879, he r-823789cd, it r-2eef12c1, it r-87c5d9c1, it r-ab7d22c9):
  // intent.covers written as one entry for several layers ({layers|ids: [...], why|reason}) is the same declaration as
  // one {layer, product, why} per layer, when the product it covers has one reading: the entry names it, or the
  // document has exactly one protected picture. Each entry the designer wrote is kept as written otherwise.
  if (isObj(doc.intent) && Array.isArray((doc.intent as Raw).covers)) {
    const prot: string[] = [];
    eachLayer(doc.layers, (l) => { if (l.kind === "image" && l.protected === true && typeof l.id === "string") prot.push(l.id); });
    const covers = (doc.intent as Raw).covers as unknown[];
    const out: unknown[] = [];
    covers.forEach((c, i) => {
      if (!isObj(c)) return void out.push(c);
      const ids = typeof c.layer === "string" ? [c.layer] : Array.isArray(c.layers) ? c.layers : Array.isArray(c.ids) ? c.ids : null;
      const why = typeof c.why === "string" ? c.why : typeof c.reason === "string" ? c.reason : null;
      const product = typeof c.product === "string" ? c.product : prot.length === 1 ? prot[0] : null;
      const plain = typeof c.layer === "string" && typeof c.product === "string" && typeof c.why === "string";
      if (plain || !ids || !ids.length || !ids.every((x) => typeof x === "string") || why == null || !product) return void out.push(c);
      for (const id of ids as string[]) out.push({ layer: id, product, why });
      notes.push(`intent.covers[${i}]: ${JSON.stringify(Object.keys(c))} read as ${ids.length} entr${ids.length === 1 ? "y" : "ies"} {layer, product: "${product}", why}${typeof c.product === "string" ? "" : ` ("${product}" is the only protected picture)`}`);
    });
    (doc.intent as Raw).covers = out;
  }
  // 7D.10: gradient stops are percents (0-100). Stops written as fractions (0, 0.32, 1) end at 1%: the fade is drawn
  // as a hard edge (the 7D.9 Harsit band). Stops that all lie in 0-1 and end at exactly 1 can only mean fractions.
  const stopsAsPercent = (g: unknown, where: string) => {
    if (!isObj(g) || !Array.isArray(g.stops) || g.stops.length < 2) return;
    const at = g.stops.map((x) => (isObj(x) ? x.at : undefined));
    if (!at.every((a) => typeof a === "number" && a >= 0 && a <= 1) || Math.max(...(at as number[])) !== 1) return;
    g.stops.forEach((x) => { if (isObj(x)) x.at = Math.round((x.at as number) * 1000) / 10; });
    notes.push(`${where}: gradient stops ${JSON.stringify(at)} read as fractions → ${JSON.stringify(g.stops.map((x) => (isObj(x) ? x.at : null)))} (percent)`);
  };
  stopsAsPercent(doc.background, "background");
  eachLayer(doc.layers, (l, at) => {
    const id = typeof l.id === "string" ? l.id : at;
    stopsAsPercent(l.gradient, id);
    stopsAsPercent(l.fill, `${id} fill`);
  });
  // 7D.6: a box written as SVG writes it ("0 0 200 220") or with numbers as strings: the same four numbers.
  eachLayer(doc.layers, (l, at) => {
    const nums = numberList(l.box);
    if (nums && nums.length === 4 && !(Array.isArray(l.box) && l.box.every((x) => typeof x === "number"))) {
      notes.push(`${typeof l.id === "string" ? l.id : at}: box ${JSON.stringify(l.box)} → [${nums.join(",")}]`);
      l.box = nums;
    }
  });
  return { doc, notes };
}

/** "0 0 200 220", "0,0,200,220" or ["0","0","200","220"] → [0,0,200,220]; anything else → null. */
function numberList(v: unknown): number[] | null {
  const parts = typeof v === "string" ? v.trim().split(/[\s,]+/) : Array.isArray(v) ? v : null;
  if (!parts || !parts.length) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (typeof p === "number" && Number.isFinite(p)) out.push(p);
    else if (typeof p === "string" && NUM.test(p.trim())) out.push(Number(p.trim().replace(/px$/i, "")));
    else return null;
  }
  return out;
}
const NUM = /^-?(\d+\.?\d*|\.\d+)(e-?\d+)?(px)?$/i;

/** CSS colour keywords (CSS Color 4) that a designer writes as words: one exact value each. */
const NAMED: Record<string, string> = {
  none: "transparent", white: "#ffffff", black: "#000000", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00",
  orange: "#ffa500", gray: "#808080", grey: "#808080", silver: "#c0c0c0", gold: "#ffd700", brown: "#a52a2a", beige: "#f5f5dc",
  ivory: "#fffff0", navy: "#000080", teal: "#008080", purple: "#800080", pink: "#ffc0cb", maroon: "#800000", olive: "#808000",
};

/**
 * 7D.6: repairs led by the checker's own findings, for every layer kind and every depth (a vector path's fill, a
 * gradient stop, an effect's colour, a group's child). Only a value with one right reading is changed:
 *   a list of numbers written as text or as numeric strings → numbers (viewBox "0 0 200 220", box, inset)
 *   a number written as text ("92", "92px") → the number; "true"/"false" → the boolean
 *   a colour written as a CSS keyword ("none" → transparent, "white" → #ffffff)
 *   an option written in another case or with spaces ("Cover" → "cover")
 * Anything that needs a choice (an unknown colour name, a missing field, a value out of range) is left for the designer.
 */
export function repairByIssues(input: unknown, issues: Issue[]): { doc: unknown; notes: string[] } {
  const doc = structuredClone(input);
  const notes: string[] = [];
  for (const { path, issue } of leafIssues(issues, doc)) {
    if (!path.length) continue;
    const parent = at(doc, path.slice(0, -1));
    const key = path[path.length - 1];
    if (!parent || typeof parent !== "object") continue;
    const got = (parent as Record<PropertyKey, unknown>)[key as never];
    const fixed = coerce(issue, got);
    if (fixed === undefined) continue;
    (parent as Record<PropertyKey, unknown>)[key as never] = fixed;
    notes.push(`${fmtPath(path)}: ${JSON.stringify(got)} → ${JSON.stringify(fixed)}`);
  }
  return { doc, notes };
}

function coerce(issue: Issue, got: unknown): unknown {
  const i = issue as Issue & { expected?: string; values?: unknown[]; format?: string };
  if (issue.code === "invalid_type") {
    if ((i.expected === "tuple" || i.expected === "array") && typeof got === "string") return numberList(got) ?? undefined;
    if (i.expected === "number" && typeof got === "string" && NUM.test(got.trim())) return Number(got.trim().replace(/px$/i, ""));
    if (i.expected === "boolean" && (got === "true" || got === "false")) return got === "true";
    return undefined;
  }
  if (issue.code === "invalid_format" && typeof got === "string" && /colour/.test(issue.message)) {
    const v = NAMED[got.trim().toLowerCase()];
    return v || undefined;
  }
  if (issue.code === "invalid_value" && typeof got === "string" && Array.isArray(i.values)) {
    const want = got.trim().toLowerCase().replace(/[\s_]+/g, "-");
    const hit = i.values.filter((v) => typeof v === "string" && v.toLowerCase() === want);
    return hit.length === 1 ? hit[0] : undefined;
  }
  return undefined;
}

/**
 * 7D.6: the one entry point for a layer document: structural repairs, then up to three passes of repairs led by the
 * checker's findings, then the final check. Every change is listed (shown to the designer with the render), and a
 * document that still fails comes back with every field still wrong.
 */
export function repairAndParse<T>(raw: unknown, schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: Issue[] } } }): { ok: true; data: T; doc: unknown; notes: string[] } | { ok: false; issues: Issue[]; doc: unknown; notes: string[] } {
  const first = repairDoc(raw);
  let doc = first.doc;
  const notes = [...first.notes];
  for (let pass = 0; pass < 3; pass++) {
    const r = schema.safeParse(doc);
    if (r.success) return { ok: true, data: r.data, doc, notes };
    const fix = repairByIssues(doc, r.error.issues);
    if (!fix.notes.length) return { ok: false, issues: r.error.issues, doc, notes };
    doc = fix.doc;
    notes.push(...fix.notes);
  }
  const r = schema.safeParse(doc);
  return r.success ? { ok: true, data: r.data, doc, notes } : { ok: false, issues: r.error.issues, doc, notes };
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
export function explainIssues(issues: Issue[], root: unknown, max = 12): string {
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
    let got = at(root, path);
    // Close-out (he r-96ac6879 [10]): x, y, w and h are written in the layer's box; a value checked there is shown as
    // the box gave it ("received 0 (box[3])"), not as missing.
    const owner = at(root, path.slice(0, -1));
    const k = ["x", "y", "w", "h"].indexOf(field);
    let from = "";
    if (got === undefined && k >= 0 && isObj(owner) && Array.isArray(owner.box) && owner.box.length === 4) { got = owner.box[k]; from = ` (box[${k}])`; }
    const what =
      issue.code === "invalid_type" && got === undefined ? `"${field}" is required and missing (${issue.message.replace(/^Invalid input: /, "")})`
      : issue.code === "too_big" || issue.code === "too_small" ? `"${field}" is out of range: ${issue.message}`
      : `"${field}": ${issue.message.replace(/^Invalid input: /, "")}`;
    // How to write it in one step, where the field alone does not say (close-out: each of these cost a round in the run).
    let hint = "";
    if (isObj(owner) && owner.kind === "shape" && owner.shape === "line" && (field === "h" || field === "w")) hint = `. A line is drawn across the middle of its box: give the box a height of at least 1 (e.g. the stroke width) and put its middle where the line goes (a line at y 1236 with stroke 4: box [x, 1234, w, 4])`;
    else if (path.length >= 2 && path[path.length - 1] === "covers" && issue.code === "too_big") hint = `. intent.covers takes at most 10 entries: a cover counts as declared when at least one of the layers over the product is declared, so declare the layers that matter (each see-through shade over the product, and what sits on its centre), not every text on a band`;
    else if (path.length >= 3 && path[path.length - 3] === "covers" && (field === "layer" || field === "product") && isObj(owner) && (Array.isArray(owner.layers) || Array.isArray(owner.ids))) hint = `. One entry per layer: {"layer": "<layer id>", "product": "<the protected layer's id>", "why": "..."}`;
    lines.push(`- ${fmtPath(path)}${layer ? ` (${layer})` : ""}: ${what}; received ${show(got)}${from}${hint}`);
  }
  if (leaves.length > max) lines.push(`- ...and ${leaves.length - max} more`);
  const ex = [...examples].filter((k) => EXAMPLE[k]).slice(0, 2).map((k) => `  ${k}: ${EXAMPLE[k]}`);
  return `${lines.join("\n")}${ex.length ? `\nA valid example:\n${ex.join("\n")}` : ""}`;
}
