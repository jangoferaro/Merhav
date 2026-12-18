/**
 * Tamar track T7: Giada's review pack. Collects ALL the text that reaches Giada (the Italian designer) from the
 * real code paths, for an external linguistic and professional review. Nothing here writes product wording.
 *
 *   1. capture (scripted model, no key, no network, no money), Italian market, both switch states:
 *        L=chat-owner-direct,chat-ceo-delegated,pipeline-off,pipeline-economy,chat-guidance-apply,pipeline-guidance-apply
 *        CAPTURE_LOCALE=it CAPTURE_SEED=7 TAMAR_GUIDANCE=off   npx tsx scripts/tamar/capture.mts <dir>/off   --only=$L
 *        CAPTURE_LOCALE=it CAPTURE_SEED=7 TAMAR_GUIDANCE=apply npx tsx scripts/tamar/capture.mts <dir>/apply --only=$L
 *   2. npx tsx scripts/tamar/giada-review.mts --captures=<dir> [--out=docs/agents-audit/tamar/T7/giada-review]
 *
 * Output: items.json (every item with source file:line, path, stage, switch, language, flags) and review.html
 * (self-contained, phone-readable, a comment box and a verdict per item, export as JSON).
 * Manual readings (wording: native or literal, notes) come from annotations.json in the output folder.
 *
 * Sources of items:
 *  A. captured designer requests (system prompts, tool definitions, structured-answer schemas, the code-written
 *     parts of each new message). Synthetic test data (the scripted model's placeholders, the owner's test request,
 *     the capture markers) is dropped; product templates filled with synthetic data are kept and marked.
 *  B. the Italian locale layer itself (locales/it.ts), card by card, marked with whether the capture fired it.
 *  C. code that reaches her only in situations the scripted run does not create (owner messages for a draft, the
 *     readability findings, judgement pairs that are logic only): taken from the source file, line by line.
 *  D. retrieval: what the code returns for a few typical stages (school units per stage, recall for typical queries).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const flag = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const CAP = path.resolve(flag("captures") ?? "");
const OUT = path.resolve(flag("out") ?? path.join(ROOT, "docs/agents-audit/tamar/T7/giada-review"));
if (!fs.existsSync(path.join(CAP, "off")) || !fs.existsSync(path.join(CAP, "apply"))) {
  console.error("--captures=<dir> must hold off/ and apply/ (see the header)");
  process.exit(1);
}

// ------------------------------------------------------------------------------------------------ source index
type FileText = { rel: string; text: string };
const FILES: FileText[] = [];
function walk(dir: string) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (["node_modules", ".git", "dist"].includes(e.name)) continue;
      walk(p);
    } else if (/\.(ts|json)$/.test(e.name) && !/\.test\.ts$/.test(e.name)) FILES.push({ rel: path.relative(ROOT, p), text: fs.readFileSync(p, "utf8") });
  }
}
walk(path.join(ROOT, "server"));
walk(path.join(ROOT, "shared"));
const lineAt = (t: string, i: number) => t.slice(0, i).split("\n").length;
const jsonEsc = (s: string) => JSON.stringify(s).slice(1, -1);
/** file:line of the code that holds this text (the longest literal fragment found). */
function sourceOf(text: string): string | null {
  const t = text.replace(/^[-•]\s+/, "").trim();
  const probes: string[] = [];
  for (const len of [60, 40, 26]) for (const f of [0, 0.15, 0.3, 0.5, 0.7, 0.85]) {
    const s = Math.floor((t.length - len) * f);
    if (s < 0) continue;
    const p = t.slice(s, s + len);
    if (/[a-zA-Zà-ÿ\u0590-\u05ff]{4}/.test(p) && !/[0-9a-f]{8}-|aj_|dd_|pr_|Officina di esempio|Tagliando completo|MARKER/.test(p)) probes.push(p);
  }
  if (t.length >= 16) probes.push(t.slice(0, Math.min(22, t.length)));
  // The file that holds the most probes wins; on a tie the Italian file (shared/style/it.ts over he.ts).
  const score = new Map<string, { n: number; at: string }>();
  for (const p of probes)
    for (const f of FILES) {
      let i = f.text.indexOf(p);
      if (i < 0 && f.rel.endsWith(".json")) i = f.text.indexOf(jsonEsc(p));
      if (i < 0) continue;
      const cur = score.get(f.rel) ?? { n: 0, at: `${f.rel}:${lineAt(f.text, i)}` };
      cur.n++;
      score.set(f.rel, cur);
    }
  const best = [...score.entries()].sort((a, b) => b[1].n - a[1].n || Number(/(^|\/)it(\.ts|\/)/.test(b[0])) - Number(/(^|\/)it(\.ts|\/)/.test(a[0])));
  if (best.length) return best[0][1].at;
  return null;
}
function lineOf(rel: string, needle: string): string {
  const t = fs.readFileSync(path.join(ROOT, rel), "utf8");
  const i = t.indexOf(needle);
  return i < 0 ? rel : `${rel}:${lineAt(t, i)}`;
}

// ------------------------------------------------------------------------------------------------ language and flags
const HE = /[\u0590-\u05FF]/;
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
function lang(s: string): "it" | "en" | "mixed" | "he" {
  const it = count(s, /\b(il|lo|la|gli|le|di|che|non|per|una|con|del|della|dei|sono|si|ma|più|anche|nel|nella|ciò|quando|chi|cosa|come|solo|tuo|tua)\b|[àèéìòù]/gi);
  const en = count(s, /\b(the|and|of|to|is|in|with|your|you|for|not|it|this|that|are|on|be|an|or)\b/gi);
  if (HE.test(s) && count(s, /[\u0590-\u05FF]+/g) > (it + en) / 2) return "he";
  if (it >= 3 && en >= 3 && Math.min(it, en) / Math.max(it, en) > 0.25) return "mixed";
  return it > en ? "it" : "en";
}
const FLAG_RULES: [RegExp, string][] = [
  [HE, "Hebrew characters in the text"],
  [/\bRTL\b|right-to-left|right to left|\bbidi\b|dir=rtl|<bdi>|unicode-bidi/i, "RTL / bidi assumption"],
  [/Hebrew|ebraic|\bHeb\b/i, "names Hebrew (check it applies to an Italian piece)"],
  [/₪|shekel|\bILS\b|\bNIS\b/i, "₪ / shekel"],
  [/\bAlon\b|\bAdi\b/, "Hebrew team names (in an Italian business the team is Luca and Noemi)"],
  [/\$\$\{|\$\d|Costo del lavoro finora: \$/, "cost shown in US dollars"],
  [/gematria|ghematria|Hebrew numeral/i, "Hebrew numerals"],
  [/Israel|ישראל|Tel Aviv/i, "Israeli context"],
];
const flagsOf = (s: string) => FLAG_RULES.filter(([re]) => re.test(s)).map(([, f]) => f);

// ------------------------------------------------------------------------------------------------ items
type Reach = { path: string; stage: string; part: string; mode: "off" | "apply" };
type Item = {
  id: string;
  section: string;
  title: string;
  text: string;
  lang: string;
  source: string | null;
  reach: string[];
  switchState: string;
  wording: string;
  flags: string[];
  note: string;
  synthetic?: boolean;
};
const PATHS: Record<string, string> = {
  "chat-owner-direct": "owner chat",
  "chat-ceo-delegated": "owner chat via CEO and CMO",
  "chat-guidance-apply": "owner chat + PROFESSIONAL_GUIDANCE=apply",
  "pipeline-off": "reduced",
  "pipeline-economy": "economy",
  "pipeline-guidance-apply": "reduced + PROFESSIONAL_GUIDANCE=apply",
};
const DEFAULT_PATHS = new Set(["owner chat", "owner chat via CEO and CMO", "reduced", "economy"]);

type Seg = { key: string; text: string; section: string; title: string; reach: Reach[]; synthetic: boolean };
const segs = new Map<string, Seg>();
const norm = (s: string) =>
  s
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>")
    .replace(/\b(aj|dd|pr|toolu)_[\w-]+/g, "<id>")
    .replace(/\b[0-9a-f]{16,}\b/g, "<id>")
    .replace(/\d+(\.\d+)?/g, "#")
    .replace(/\s+/g, " ")
    .trim();
const TESTDATA = /placeholder|dry run|dry ad|MARKER-|xxxxxxxx|ניסוי|\(prova\)|Mi prepari un annuncio|Cambia solo il prezzo a 49/;
function isSynthetic(s: string) {
  const lines = s.split("\n").filter((l) => l.trim());
  const bad = lines.filter((l) => TESTDATA.test(l)).length;
  return lines.length > 0 && (bad === lines.length || (lines.length <= 3 && bad / lines.length >= 0.5));
}
function add(section: string, title: string, text: string, r: Reach) {
  text = text.trim();
  if (text.length < 12) return;
  const key = `${section}|${norm(text)}`;
  const s = segs.get(key) ?? { key, text, section, title, reach: [], synthetic: isSynthetic(text) };
  s.reach.push(r);
  segs.set(key, s);
}
/** Paragraphs; a long list paragraph is split into its heading and one item per bullet. */
const HEADS = /^(Criteri di una designer|Riferimenti di mestiere|Convenzioni locali|Criteri di progettazione|Riferimenti di design|Convenzioni per l’Italia|Families the engine|What your recall returned|Your decisions in this job|Critiques used|Now: |Pieces so far|Last critique)/;
function split(text: string): string[] {
  const out: string[] = [];
  text = text.split("\n").map((l, i) => (i && HEADS.test(l) ? `\n${l}` : l)).join("\n");
  for (const p of text.split(/\n{2,}/)) {
    const lines = p.split("\n");
    if (!/^JOB CARD/.test(p) && p.length > 1400 && lines.filter((l) => /^- /.test(l)).length >= 2) {
      let cur = "";
      for (const l of lines) {
        if (/^- /.test(l)) {
          if (cur.trim()) out.push(cur);
          cur = l;
        } else cur += (cur ? "\n" : "") + l;
      }
      if (cur.trim()) out.push(cur);
    } else out.push(p);
  }
  return out;
}
type Rec = { n: number; who: string; kind: string; stage: string; system: unknown; messages: { role: string; content: unknown }[]; outputSchema?: unknown };
const sysText = (s: unknown) => (typeof s === "string" ? s : Array.isArray(s) ? (s as { text: string }[]).map((b) => b.text).join("\n\n") : "");
function blocks(c: unknown): string[] {
  if (typeof c === "string") return [c];
  const out: string[] = [];
  for (const b of (c as Record<string, unknown>[]) ?? []) {
    if (b.type === "text") out.push(String(b.text));
    else if (b.type === "tool_result") out.push(...blocks(b.content));
  }
  return out;
}
/** Descriptions inside a JSON schema (structured answers and tool inputs), with their property path. */
function schemaDescriptions(v: unknown, at = ""): [string, string][] {
  const out: [string, string][] = [];
  if (Array.isArray(v)) v.forEach((x) => out.push(...schemaDescriptions(x, at)));
  else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (k === "description" && typeof x === "string") out.push([at || "(root)", x]);
      else out.push(...schemaDescriptions(x, k === "properties" || k === "items" || k === "format" || k === "schema" ? at : at ? `${at}.${k}` : k));
    }
  }
  return out;
}

/** The fields of a structured answer, as the model sees them: names, nested names and allowed values. */
function fieldsOf(v: unknown): string {
  const sch = (v as { format?: { schema?: Record<string, unknown> } }).format?.schema ?? {};
  const defs = (sch.$defs ?? {}) as Record<string, Record<string, unknown>>;
  const show = (x: Record<string, unknown> | undefined, ind: string): string[] => {
    if (!x) return [];
    if (typeof x.$ref === "string") return show(defs[x.$ref.split("/").pop()!], ind);
    if (x.type === "array") return show(x.items as Record<string, unknown>, ind);
    const props = x.properties as Record<string, Record<string, unknown>> | undefined;
    if (!props) return [];
    return Object.entries(props).flatMap(([k, p]) => {
      const inner = p.$ref ? defs[String(p.$ref).split("/").pop()!] : p.type === "array" ? (p.items as Record<string, unknown>) : p;
      const en = (inner?.enum ?? p.enum) as string[] | undefined;
      return [`${ind}- ${k}${p.type === "array" ? " (list)" : ""}${en ? `: ${en.join(" | ")}` : ""}`, ...show(inner as Record<string, unknown>, `${ind}  `)];
    });
  };
  return show(sch, "").join("\n");
}
const owners: { mode: string; path: string; text: string }[] = [];
const firedCards = new Set<string>();
for (const mode of ["off", "apply"] as const) {
  for (const [scen, pth] of Object.entries(PATHS)) {
    const f = path.join(CAP, mode, `${scen}.json`);
    if (!fs.existsSync(f)) continue;
    const d = JSON.parse(fs.readFileSync(f, "utf8")) as { requests: Rec[]; notes: string[] };
    for (const n of d.notes) if (n.startsWith("owner_message: ")) owners.push({ mode, path: pth, text: n.slice(15) });
    const tf = path.join(CAP, mode, `${scen}.tools-designer.json`);
    if (fs.existsSync(tf))
      for (const t of JSON.parse(fs.readFileSync(tf, "utf8")) as { name: string; description: string; input_schema?: unknown }[]) {
        add("C. Tool descriptions (owner chat)", `tool ${t.name}`, t.description, { path: pth, stage: "every agent turn", part: "tools", mode });
        for (const [k, dsc] of schemaDescriptions(t.input_schema)) add("C. Tool descriptions (owner chat)", `tool ${t.name}: input ${k}`, dsc, { path: pth, stage: "every agent turn", part: "tools", mode });
      }
    for (const r of d.requests) {
      if (r.who !== "designer") continue;
      const stage = r.kind === "agent_turn" ? `chat ${r.stage}` : `${r.kind} (${r.stage})`;
      const sysSection = r.kind === "agent_turn" ? "A. System prompt and role (owner chat)" : "B. System prompt (reduced and economy paths)";
      for (const p of split(sysText(r.system))) add(sysSection, `system, ${r.kind === "agent_turn" ? "agent turn" : r.kind}`, p, { path: pth, stage, part: "system", mode });
      if (r.outputSchema) add("D. Structured answers: the fields she fills (names and allowed values)", `${r.kind} answer`, fieldsOf(r.outputSchema), { path: pth, stage, part: "answer schema", mode });
      const last = r.messages.at(-1);
      if (!last || last.role !== "user") continue;
      const texts = r.kind === "agent_turn" ? blocks(last.content) : r.messages.filter((m) => m.role === "user").flatMap((m) => blocks(m.content));
      for (const t of texts)
        for (const p of split(t)) {
          for (const m of p.matchAll(/^- (.+)$/gm)) firedCards.add(m[1].slice(0, 60));
          add("E. Stage notes, job cards and tool results (code-written)", `${r.kind === "agent_turn" ? "chat message / tool result" : `${r.kind} request`}`, p, { path: pth, stage, part: "message", mode });
        }
    }
  }
}

// ------------------------------------------------------------------------------------------------ the locale layer, retrieval, source-only items
const { IT } = await import("../../server/profession/design/locales/it.ts");
const { HE: HEL } = await import("../../server/profession/design/locales/he.ts");
const { CARDS } = await import("../../server/profession/design/core.ts");
const { PAIRS } = await import("../../server/profession/design/judgment.ts");
const { schoolUnits } = await import("../../server/profession/design/school.ts");
const { LITERAL } = await import("../../server/profession/design/recall.ts");
const { recallSchool } = await import("../../server/modules/design/school.ts");
const { recallRefs, refText } = await import("../../server/modules/design/library.ts");
const { readabilityLine } = await import("../../server/modules/design/ownerMessage.ts");

const items: Item[] = [];
const IT_FILE = "server/profession/design/locales/it.ts";
let k = 0;
const push = (i: Omit<Item, "id" | "flags" | "lang"> & { flags?: string[]; lang?: string }) => items.push({ id: `G${String(++k).padStart(3, "0")}`, lang: i.lang ?? lang(i.text), ...i, flags: [...new Set([...(i.flags ?? []), ...flagsOf(i.text)])] });

// B. cards
for (const c of CARDS) {
  const text = (IT.cards as Record<string, string>)[c.id];
  if (!text) continue;
  const fired = [...firedCards].some((f) => text.startsWith(f.slice(0, 50)));
  push({
    section: "F. Decision cards (Italian locale, one per core card)",
    title: `${c.id} (stage ${c.stage}, signal ${c.signal}, pairs ${c.pairs.join(" ") || "none"})`,
    text,
    source: lineOf(IT_FILE, `"${c.id}"`),
    reach: [`sent only when signal "${c.signal}" is verified at stage ${c.stage}; at most 2 cards per request`, fired ? "fired in this capture" : "not fired in this capture (its signal did not occur)"],
    switchState: "TAMAR_GUIDANCE=apply only",
    wording: "",
    note: `Hebrew counterpart exists for the same card id (${lineOf("server/profession/design/locales/he.ts", `"${c.id}"`)}).${HEL.cards[c.id] ? "" : " (no Hebrew text)"}`,
  });
}
push({ section: "G. Italian conventions, fonts and headings", title: "Heading over the cards", text: IT.heads.cards, source: lineOf(IT_FILE, "cards: \"Criteri"), reach: ["owner chat: start_ad_job, ask_concept_team notes, make and fix job cards", "reduced and economy: plan, produce, fix"], switchState: "TAMAR_GUIDANCE=apply only", wording: "", note: "" });
push({ section: "G. Italian conventions, fonts and headings", title: "Heading over the school units", text: IT.heads.units, source: lineOf(IT_FILE, "units: \"Riferimenti"), reach: ["same as the cards"], switchState: "TAMAR_GUIDANCE=apply only", wording: "", note: "" });
push({ section: "G. Italian conventions, fonts and headings", title: "Local conventions (sent at compose: chat make card, reduced produce)", text: `${IT.heads.local} ${IT.craft}`, source: lineOf(IT_FILE, "craft: ["), reach: ["owner chat: make job card", "reduced and economy: produce"], switchState: "TAMAR_GUIDANCE=apply only", wording: "", note: "" });
push({ section: "G. Italian conventions, fonts and headings", title: "Font list for Italian, as rendered (sent at compose)", text: IT.fontsText(), source: `${lineOf(IT_FILE, "fontsText: () =>")} (the notes come from ${lineOf("server/modules/design/fonts.ts", "export const FAMILIES")})`, reach: ["owner chat: make job card", "reduced and economy: produce"], switchState: "TAMAR_GUIDANCE=apply only", wording: "", note: "" });

// C. judgement pairs (logic, not sent)
for (const p of PAIRS)
  push({ section: "H. Judgement pairs (logic only: NOT sent as text)", title: `${p.id}: decided by ${p.observable}`, text: `Principle: ${p.principle}. Opposite: ${p.opposite}. Decided by: ${p.decidedBy}.`, source: lineOf("server/profession/design/judgment.ts", `id: "${p.id}"`), reach: ["not sent: it reaches her only through the wording of the cards that carry it"], switchState: "n/a (code)", wording: "English, internal", note: "Shown so the reviewer can check that the Italian cards say what the pair means." });

// D. school units per typical stage (the code-chosen units of stageBlock)
const STAGES: [string, string[], string[]][] = [
  ["brief, owner photo present", ["brief"], ["new_work"]],
  ["brief, no photo", ["brief"], ["no_photo"]],
  ["choose, concepts collapse", ["choose"], ["similar_routes"]],
  ["compose, owner photo, one price", ["compose"], ["owner_photo", "price_fact"]],
  ["compose, story format, many prices", ["compose"], ["vertical_format", "many_prices", "price_fact"]],
  ["revise, critic says it does not stop the scroll", ["revise"], ["no_stop"]],
  ["revise, a blocking typography finding", ["revise"], ["tech_block", "typography"]],
];
for (const [what, st, sig] of STAGES) {
  const us = schoolUnits(st as never, sig, 2, [], "it"); // T9: the Italian market, as advise.ts sends it
  push({ section: "I. Retrieval: school units chosen by code per stage", title: `${what} (signals ${sig.join(", ")})`, text: us.map((u) => `- ${u.text}`).join("\n") || "(none)", source: lineOf("server/profession/design/school.ts", "export const UNIT_FOR"), reach: ["owner chat and reduced/economy, at that stage"], switchState: "TAMAR_GUIDANCE=apply only (TAMAR_GUIDANCE_SCHOOL=off removes them)", wording: "English (the school is written in English; domain titles are English here)", note: `unit keys: ${us.map((u) => u.key).join("; ")}` });
}
// recall for typical Italian queries (the tool body: recallSchool + recallRefs, Italian locale, apply options)
const QUERIES: [string, string][] = [
  ["brief", "officina biciclette tagliando prezzo"],
  ["compose", "gerarchia prezzo offerta tipografia"],
  ["compose, food", "pizzeria forno a legna menù prezzi"],
  ["revise", "leggibilità testo piccolo contrasto feed"],
];
for (const [st, q] of QUERIES) {
  const school = recallSchool(q, 6, "it", { override: LITERAL });
  const refs = recallRefs(q, 3, { tokens: { override: LITERAL }, market: "it" }); // T9: as tools.ts asks
  const text = [
    school.length ? `Design school:\n${school.map((h) => `- [${h.title}, ${h.kind}] ${h.text}`).join("\n")}` : "Design school: nothing matched; try other words.",
    refs.length ? `References (learn the principle, never copy the look):\n${refs.map(refText).join("\n---\n")}` : "References: none matched.",
  ].join("\n\n");
  push({ section: "J. Retrieval: what recall_design_knowledge returns for typical Italian queries", title: `${st}: query "${q}"`, text, source: `${lineOf("server/modules/design/tools.ts", "const school = recallSchool(query")} (units: server/modules/design/school/*.json; references: server/modules/studio/refs and library)`, reach: ["owner chat, whenever she calls recall_design_knowledge"], switchState: "always (apply adds literal brief words and a record; Italian has no stems and no handbook)", wording: "English body with Italian domain titles", note: `school units: ${school.map((h) => `${h.domain}/${h.kind}`).join(", ") || "none"}; refs: ${refs.map((r: { id: string }) => r.id).join(", ") || "none"}` });
}

// E. owner-facing messages (the Italian block of ownerMessage.ts, line by line), and other owner lines
const OM = "server/modules/design/ownerMessage.ts";
const om = fs.readFileSync(path.join(ROOT, OM), "utf8").split("\n");
const itStart = om.findIndex((l) => /^\s{2}it: \{/.test(l));
for (let i = itStart + 1; i < om.length && !/^\s{2}\},?$/.test(om[i]); i++) {
  const m = /^\s+(\w+):\s*(.*)$/.exec(om[i]);
  if (!m) continue;
  push({ section: "K. Owner-facing messages (written by code, in Italian)", title: `closing message: ${m[1]}`, text: m[2].replace(/,$/, ""), source: `${OM}:${i + 1}`, reach: ["the owner's closing message of an ad job: reduced/economy (pipeline end) and the owner chat when a job is closed for budget (adJob.ts)"], switchState: "always", wording: "", note: "Source line shown as written (a template where it has ${...})." });
}
push({ section: "K. Owner-facing messages (written by code, in Italian)", title: "readability gate: draft explanation, as rendered by readabilityLine('it', ...)", text: readabilityLine("it", ["Prenota al banco", "45 €"]), source: lineOf(OM, "export const readabilityLine"), reach: ["closing message when meaningful text failed the readability gate (the piece stays a draft)"], switchState: "always", wording: "", note: "Rendered with two example texts." });
for (const [needle, title, sw] of [
  ["manca l’immagine che hai chiesto di creare con l’AI", "unmet requirement: an AI picture was asked and not made", "always"],
  ["Non è stato creato nessun annuncio.", "pipeline end without a piece", "always"],
] as const)
  push({ section: "K. Owner-facing messages (written by code, in Italian)", title, text: needle, source: lineOf("server/modules/design/pipeline.ts", needle), reach: ["reduced / economy closing message"], switchState: sw, wording: "", note: "" });
push({ section: "K. Owner-facing messages (written by code, in Italian)", title: "unmet requirement: the visual check of the final version did not run", text: "il controllo visivo della versione finale non è stato eseguito", source: lineOf("server/profession/design/pipelineHooks.ts", "il controllo visivo"), reach: ["reduced / economy closing message, after \"Cosa resta:\""], switchState: "TAMAR_GUIDANCE=apply only", wording: "", note: "" });
const ownerByText = new Map<string, { paths: Set<string>; modes: Set<string> }>();
for (const o of owners) {
  const e = ownerByText.get(o.text) ?? { paths: new Set(), modes: new Set() };
  e.paths.add(o.path);
  e.modes.add(o.mode);
  ownerByText.set(o.text, e);
}
for (const [text, e] of ownerByText)
  push({ section: "K. Owner-facing messages (written by code, in Italian)", title: `captured closing message (${[...e.paths].join(", ")})`, text, source: lineOf(OM, "export async function jobStatusMessage"), reach: [...e.paths].map((p) => `${p}: the end of the scripted run`), switchState: e.modes.size === 2 ? "always (switch off and apply)" : `seen with TAMAR_GUIDANCE=${[...e.modes][0]}`, wording: "", note: "The scripted run ends ready, so the draft lines above do not appear here. The line after \"Il revisore:\" is the scripted critic's placeholder (synthetic; since T16 an Italian one in the Italian capture, G285), not product wording: in the product it is the critic's forOwner note, which the critic is asked to write in Italian (blindCritic.ts)." });
// readability findings she reads in tool results (English, shared)
const RD = "server/modules/design/readability.ts";
for (const [i, l] of fs.readFileSync(path.join(ROOT, RD), "utf8").split("\n").entries()) {
  const m = /push\("(legibility|contrast)", "(block|warn)", `(.+)`\);?$/.exec(l.trim()) ?? /detail: `(.+?)`, text/.exec(l);
  if (!m) continue;
  const tmpl = m.length === 4 ? m[3] : m[1];
  push({ section: "L. Readability findings she reads after a render (English, shared)", title: `${m.length === 4 ? `${m[1]} ${m[2]}` : "density warn"}`, text: tmpl, source: `${RD}:${i + 1}`, reach: ["owner chat: compose_layers / revise_layers results", "reduced: the fix request (measured findings)"], switchState: "always", wording: "English template (shared by both markets)", note: "Template as written; ${...} are filled with measured values." });
}

// A. captured segments
const ann = fs.existsSync(path.join(OUT, "annotations.json")) ? (JSON.parse(fs.readFileSync(path.join(OUT, "annotations.json"), "utf8")) as { match: string; wording?: string; note?: string; flags?: string[]; title?: string }[]) : [];
const captured = [...segs.values()].filter((s) => !s.synthetic).sort((a, b) => a.section.localeCompare(b.section));
for (const s of captured) {
  const paths = [...new Set(s.reach.map((r) => r.path))];
  const modes = new Set(s.reach.map((r) => r.mode));
  const stages = [...new Set(s.reach.map((r) => `${r.path}: ${r.stage} (${r.part})`))];
  const onlyGuidance = paths.every((p) => !DEFAULT_PATHS.has(p));
  const sw = `${modes.size === 2 ? "always (switch off and apply)" : modes.has("apply") ? "TAMAR_GUIDANCE=apply only" : "switch off only (replaced in apply)"}${onlyGuidance ? "; only with PROFESSIONAL_GUIDANCE=apply" : ""}`;
  push({ section: s.section, title: s.title, text: s.text, source: sourceOf(s.text), reach: stages.slice(0, 8).concat(stages.length > 8 ? [`… and ${stages.length - 8} more`] : []), switchState: sw, wording: "", note: TESTDATA.test(s.text) ? "Product template shown filled with the capture's synthetic business (a bicycle workshop) and scripted placeholders." : "" });
}

// default wording, then the manual readings
for (const it of items) {
  if (!it.wording) it.wording = it.lang === "en" ? "English (shared procedure text; the same English reaches Tamar): not a translation" : it.lang === "mixed" ? "Mixed English and Italian" : it.lang === "he" ? "Hebrew" : "Italian (not yet read)";
  for (const a of ann)
    if (it.text.includes(a.match) || it.title === a.title) {
      if (a.wording) it.wording = a.wording;
      if (a.note) it.note = [it.note, a.note].filter(Boolean).join(" ");
      if (a.flags) it.flags = [...new Set([...it.flags, ...a.flags])];
    }
}

// section order
const ORDER = "ABCDEFGHIJKL";
items.sort((a, b) => ORDER.indexOf(a.section[0]) - ORDER.indexOf(b.section[0]) || a.id.localeCompare(b.id));
items.forEach((it, i) => (it.id = `G${String(i + 1).padStart(3, "0")}`));

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "items.json"), JSON.stringify({ generated: "scripts/tamar/giada-review.mts (scripted capture, Italian market, TAMAR_GUIDANCE off and apply)", count: items.length, items }, null, 1));

// ------------------------------------------------------------------------------------------------ the HTML
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const sections = [...new Set(items.map((i) => i.section))];
const SECTION_IT: Record<string, string> = {
  A: "Prompt di sistema e ruolo (chat con il titolare)",
  B: "Prompt di sistema (percorso ridotto ed economico)",
  C: "Descrizioni degli strumenti (chat)",
  D: "Risposte strutturate: che cosa chiede ogni campo",
  E: "Note di fase, scheda del lavoro e risultati degli strumenti",
  F: "Schede di decisione (testo italiano)",
  G: "Convenzioni italiane, font e intestazioni",
  H: "Coppie di giudizio (solo logica, non inviate)",
  I: "Recupero: unità della scuola scelte dal codice per fase",
  J: "Recupero: che cosa restituisce recall_design_knowledge",
  K: "Messaggi al titolare (scritti dal codice)",
  L: "Rilievi di leggibilità che legge dopo un render",
};
const html = `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Giada: revisione dei testi (review pack)</title>
<style>
:root{--bg:#fbfaf7;--fg:#1d1d1b;--mut:#6b6a66;--line:#e3e0d8;--acc:#2f5d50;--warn:#9a3b1c}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 -apple-system,system-ui,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--fg)}
header{padding:16px;border-bottom:1px solid var(--line);background:#fff;position:sticky;top:0;z-index:2}
h1{font-size:19px;margin:0 0 4px}header p{margin:2px 0;color:var(--mut);font-size:13px}
.bar{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.bar button,.bar select,.bar input{font:inherit;font-size:14px;padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:#fff}
.bar button{background:var(--acc);color:#fff;border:0}
main{max-width:860px;margin:0 auto;padding:8px 12px 80px}
h2{font-size:17px;margin:28px 0 8px;color:var(--acc)}h2 small{display:block;color:var(--mut);font-weight:400;font-size:13px}
details.item{background:#fff;border:1px solid var(--line);border-radius:10px;margin:10px 0;padding:10px 12px}
details.item summary{cursor:pointer;font-weight:600;font-size:15px}
details.item summary .v{float:right;font-weight:400;font-size:12px;color:var(--mut)}
pre{white-space:pre-wrap;word-wrap:break-word;font:14px/1.5 ui-monospace,Menlo,Consolas,monospace;background:#f4f2ec;padding:10px;border-radius:8px;margin:8px 0}
.meta{font-size:13px;color:var(--mut)}.meta b{color:var(--fg);font-weight:600}
.flag{display:inline-block;background:#fbe9e2;color:var(--warn);border-radius:6px;padding:1px 6px;margin:2px 4px 2px 0;font-size:12px}
.verdict{display:flex;gap:12px;flex-wrap:wrap;margin:8px 0}.verdict label{font-size:14px}
textarea{width:100%;min-height:70px;font:inherit;font-size:15px;padding:8px;border:1px solid var(--line);border-radius:8px}
summary .s{display:block;font-weight:400;font-size:13px;color:var(--mut);margin:2px 0 0 18px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media (max-width:600px){header{position:static}}
.intro{background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px;margin-top:12px;font-size:14px}
</style></head><body>
<header><h1>Giada · revisione dei testi che riceve</h1>
<p>${items.length} voci · catturate dal codice reale con un modello simulato (nessuna chiamata a pagamento) · mercato italiano · interruttore TAMAR_GUIDANCE spento e acceso</p>
<div class="bar"><select id="f"><option value="">Tutte le voci</option><option value="flag">Solo voci segnalate</option><option value="it">Solo testo italiano</option><option value="todo">Senza giudizio</option></select>
<input id="q" placeholder="Cerca…" size="12"><button id="x">Esporta JSON</button></div></header>
<main>
<div class="intro"><b>Come leggere.</b> Ogni voce è un testo che arriva davvero a Giada (o al titolare, sezione K) nel prodotto. Per ognuna: da dove viene (file:riga), in quale fase e percorso arriva, se dipende da un interruttore, se è italiano nativo o una traduzione. Scrivi un commento e scegli un giudizio: <i>ok</i>, <i>da correggere</i> (piccole modifiche), <i>da riscrivere</i>. I commenti restano salvati in questo browser; alla fine premi «Esporta JSON» e invia il file.<br><b>How to read (English).</b> Each item is text that really reaches Giada (or the owner, section K). Comment and choose a verdict; comments are kept in this browser; press "Esporta JSON" at the end and send the file. Text in English is shared procedure text that also reaches Tamar; please judge whether it works for an Italian designer, not its translation. Synthetic test values (a bicycle workshop, "placeholder", "dry run") are not under review.</div>
${sections
  .map(
    (s) => `<h2>${esc(s)}<small>${esc(SECTION_IT[s[0]] ?? "")}</small></h2>
${items
  .filter((i) => i.section === s)
  .map(
    (i) => `<details class="item" data-id="${i.id}" data-lang="${i.lang}" data-flag="${i.flags.length ? 1 : 0}"><summary>${i.id} · ${esc(i.title.slice(0, 110))}<span class="v" id="v-${i.id}"></span><span class="s">${i.flags.length ? "⚑ " : ""}${esc(i.text.replace(/\s+/g, " ").slice(0, 120))}</span></summary>
<pre>${esc(i.text)}</pre>
<div class="meta"><b>Fonte / source:</b> ${esc(i.source ?? "not found in code (assembled at run time)")}<br><b>Dove arriva / reach:</b> ${i.reach.map(esc).join("<br>")}<br><b>Interruttore / switch:</b> ${esc(i.switchState)}<br><b>Lingua / language:</b> ${i.lang} · <b>Scrittura / wording:</b> ${esc(i.wording)}${i.note ? `<br><b>Nota:</b> ${esc(i.note)}` : ""}</div>
${i.flags.length ? `<div>${i.flags.map((f) => `<span class="flag">${esc(f)}</span>`).join("")}</div>` : ""}
<div class="verdict">${["ok", "da correggere", "da riscrivere"].map((v) => `<label><input type="radio" name="r-${i.id}" value="${v}"> ${v}</label>`).join("")}</div>
<textarea placeholder="Commento del revisore…" data-c="${i.id}"></textarea></details>`
  )
  .join("\n")}`
  )
  .join("\n")}
</main>
<script>
const KEY="giada-review-v1";const ITEMS=${JSON.stringify(items.map((i) => ({ id: i.id, title: i.title, source: i.source })))};
const st=JSON.parse(localStorage.getItem(KEY)||"{}");
function save(){localStorage.setItem(KEY,JSON.stringify(st))}
function show(id){const s=st[id]||{};const v=document.getElementById("v-"+id);if(v)v.textContent=s.verdict||(s.comment?"commento":"")}
document.querySelectorAll("details.item").forEach(d=>{const id=d.dataset.id;const s=st[id]||{};
 if(s.verdict){const r=d.querySelector('input[value="'+s.verdict+'"]');if(r)r.checked=true}
 const t=d.querySelector("textarea");t.value=s.comment||"";
 d.querySelectorAll("input[type=radio]").forEach(r=>r.addEventListener("change",()=>{st[id]={...(st[id]||{}),verdict:r.value};save();show(id)}));
 t.addEventListener("input",()=>{st[id]={...(st[id]||{}),comment:t.value};save();show(id)});show(id)});
function filt(){const f=document.getElementById("f").value,q=document.getElementById("q").value.toLowerCase();
 document.querySelectorAll("details.item").forEach(d=>{const id=d.dataset.id;let ok=true;
  if(f==="flag")ok=d.dataset.flag==="1";if(f==="it")ok=d.dataset.lang==="it"||d.dataset.lang==="mixed";if(f==="todo")ok=!(st[id]&&st[id].verdict);
  if(q&&!d.textContent.toLowerCase().includes(q))ok=false;d.style.display=ok?"":"none"})}
document.getElementById("f").onchange=filt;document.getElementById("q").oninput=filt;
document.getElementById("x").onclick=()=>{const out={pack:"giada-review-v1",exported:new Date().toISOString(),items:ITEMS.map(i=>({...i,verdict:(st[i.id]||{}).verdict||null,comment:(st[i.id]||{}).comment||""})).filter(i=>i.verdict||i.comment)};
 const b=new Blob([JSON.stringify(out,null,1)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(b);a.download="giada-review-comments.json";a.click()};
</script></body></html>`;
fs.writeFileSync(path.join(OUT, "review.html"), html);
const by = (k: keyof Item) => items.reduce<Record<string, number>>((m, i) => ((m[String(i[k])] = (m[String(i[k])] ?? 0) + 1), m), {});
console.log(`items ${items.length}`, by("section"), by("lang"), `flagged ${items.filter((i) => i.flags.length).length}`, `no source ${items.filter((i) => !i.source).length}`);
process.exit(0);
