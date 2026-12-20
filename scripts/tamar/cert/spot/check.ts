/**
 * The spot test's mechanical checker: reads ONE run folder of run-one.mts (result.json, records.json, ledger.jsonl,
 * pictures/, data/visual/, and run.db when it is there) and answers each requirement pass / fail / not_proven.
 * Nothing is judged by taste and nothing is guessed: what the records cannot show is not_proven.
 *
 * The text of a delivered picture is read from the layer document of that exact picture: the product stores every
 * rendered picture as a content-addressed asset (visual/assets.ts putAsset: id = first 24 hex of the sha256 of its
 * bytes), so the delivered file's own hash names the document it was drawn from. Without that document, the art
 * critic's own reading of the same pixels (blind.textRead) is used and named as such; without either, not_proven.
 * No model, no network.
 */
import crypto from "node:crypto";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { RUN_ENV_ALLOWED } from "./spot";

export type Status = "pass" | "fail" | "not_proven";
export type Req = { id: string; turn?: number; what: string; status: Status; detail: string; evidence?: unknown };

type Fmt = "portrait" | "story";
export const SIZES: Record<Fmt, string> = { portrait: "1080x1350", story: "1080x1920" };
const FMT_OF_SIZE: Record<string, Fmt> = { "1080x1350": "portrait", "1080x1920": "story" };
type TurnSpec = { n: number; formats: Fmt[]; prices: number[]; forbid: number[] };
export type CaseSpec = { market: "he" | "it"; currency: "₪" | "€"; turns: TurnSpec[] };
/** The owner's success conditions (approval of the spot test), per case and turn. */
export const SPEC: Record<string, CaseSpec> = {
  G1: { market: "he", currency: "₪", turns: [{ n: 1, formats: ["portrait"], prices: [260], forbid: [] }, { n: 2, formats: ["portrait", "story"], prices: [240], forbid: [260] }] },
  K1: { market: "it", currency: "€", turns: [{ n: 1, formats: ["portrait"], prices: [45], forbid: [] }, { n: 2, formats: ["portrait", "story"], prices: [40], forbid: [45] }] },
  G2: { market: "he", currency: "₪", turns: [{ n: 1, formats: ["portrait"], prices: [190, 240], forbid: [] }] },
};

const sha = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex");
const readJson = <T>(f: string): T | null => (fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as T) : null);
const BIDI = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const norm = (t: string) => t.replace(BIDI, "").replace(/[\u00a0\u202f\u2009]/g, " ");

/**
 * Prices written with the market's currency next to them (either side), as numbers. A number before a currency never
 * starts inside a time or another number ("13:00\n₪260" is not a price of 0), and a currency that has its own number
 * right after it belongs to that number ("12\n₪260" is 260, never 12). Read one text layer at a time (pricesOfLayers).
 */
export function pricesIn(text: string, currency: "₪" | "€"): number[] {
  const t = norm(text);
  const num = String.raw`(\d{1,6}(?:[.,]\d{1,2})?)`;
  const cur = currency === "₪" ? String.raw`(?:₪|ש["״]ח|שקלים|שקל|NIS|ILS)` : String.raw`(?:€|euro|eur)`;
  const re = new RegExp(String.raw`${cur}\s*${num}|(?<![\d:.,])${num}\s*${cur}(?!\s*\d)`, "gi");
  const out: number[] = [];
  for (const m of t.matchAll(re)) out.push(Number((m[1] ?? m[2]).replace(",", ".")));
  return out;
}
/** The prices of a piece, read per text layer: a clock label in its own layer is never read with the next layer's price. */
export const pricesOfLayers = (texts: string[], currency: "₪" | "€"): number[] => texts.flatMap((t) => pricesIn(t, currency));
/** A number written on its own (not part of a time, a phone or a longer number). */
export const bareNumber = (text: string, n: number) => new RegExp(String.raw`(?<![\d:.\-/])${n}(?![\d:\-/]|[.,]\d)`).test(norm(text));

type Layer = { id: string; kind: string; text?: string; runs?: { text: string }[]; hidden?: boolean; opacity?: number; children?: Layer[] };
export function docTexts(layers: Layer[]): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  for (const l of layers) {
    if (l.hidden || l.opacity === 0) continue;
    if (l.kind === "group" && l.children) out.push(...docTexts(l.children));
    if (l.kind === "text") out.push({ id: l.id, text: l.text ?? (l.runs ?? []).map((r) => r.text).join("") });
  }
  return out;
}

type Result = {
  case: string;
  dry: boolean;
  envProof: string;
  caps: { perArmUsd: number };
  turns: { n: number; text: string; reply: string; error: string; ms: number; startedAt?: number; tools: string[] }[];
  delivered: { job: string; turn: number; status: string; piece: string; file: string | null; size: string | null }[];
  pictures: { mediaId: string; title: string; meta: Record<string, unknown>; file: string }[];
  jobs: { id: string; status: string; selected: string }[];
  imageRequests: { status: string; usd: number }[];
  cost: { guardUsd: number };
  seconds: number;
};
type Records = {
  conversation: { role: string; content: unknown }[];
  jobs: { id: string; status: string; selected: string; pieces?: string; delivery?: string; created_at: number }[];
  critiques: { id: string; round: number; media_id: string; tech: string; blind: string | null; judgement: string | null; created_at: number; subject: string }[];
  productions: { id: string; format: string; media: string; review: string; created_at: number }[];
  guidance: unknown[];
  budget: unknown[];
};
/** What lab-spot.mts writes beside each run (absent in the final test's evidence). */
export type SpotRun = { case: string; capUsd: number; envNames: string[]; guidance: string; expectedProof: string; startedAt: number; endedAt: number; exit: number | null; dry: boolean };

const he = { head: "סטטוס מהמערכת:", ready: "נמסר לאישורך", draft: "נמסר כטיוטה", none: "לא נמסר", asked: "התבקש", now: "מה אפשר לעשות עכשיו:" };
// "consegnato" / "consegnata": the status line agrees with the noun (la storia).
const it = { head: "Stato dal sistema:", ready: "per la tua approvazione", draft: "come bozza", none: "non consegnat", asked: "richiest", now: "Cosa puoi fare ora:" };
const NAMES: Record<string, Record<string, string>> = {
  he: { "פוסט ריבועי": "post", "פוסט לפיד (4:5)": "portrait", "סטורי (9:16)": "story", "פריים לריל (9:16)": "reel_frame" },
  it: { "post quadrato": "post", "post per il feed (4:5)": "portrait", "storia (9:16)": "story", "fotogramma per reel (9:16)": "reel_frame" },
};
/** The notes a stop used to leave instead of a summary (shared/i18n ai.capNote / ai.cutNote / ai.budgetNote). */
const OLD_STOP_NOTES = [/\(עצרתי באמצע: חלק מהפעולות בוצעו ולא הספקתי לסכם/, /\(הפעולה לא בוצעה: התשובה נקטעה/, /\(עצרתי כאן: הכסף שהוקצב/, /\(Mi sono interrotto a metà: alcune azioni/, /\(L'azione non è stata eseguita: la risposta si è interrotta/, /\(Mi sono fermato qui: il budget/];
const NEW_STOP_HEADS = [/עצרתי באמצע, לפני שסיכמתי/, /התשובה נקטעה לפני שהפעולה האחרונה רצה/, /עצרתי כאן: הכסף שהוקצב לעבודה הזאת לא מספיק לצעד נוסף. זה הסיכום/, /Il lavoro si è fermato a metà, prima del riepilogo/, /La risposta si è interrotta prima che l'ultima azione partisse/, /Il lavoro si è fermato qui: il budget di questo lavoro non basta per un altro passo. Ecco/];

/** The status lines the system appended to a reply: format -> state. */
export function statusLine(reply: string, market: "he" | "it"): { found: boolean; lines: { format: string; state: "ready" | "draft" | "missing" | "unknown"; text: string }[] } {
  const w = market === "it" ? it : he;
  const at = reply.lastIndexOf(w.head);
  if (at < 0) return { found: false, lines: [] };
  const lines: { format: string; state: "ready" | "draft" | "missing" | "unknown"; text: string }[] = [];
  for (const raw of reply.slice(at + w.head.length).split("\n").slice(1)) {
    const l = raw.trim();
    if (!l.startsWith("- ")) {
      if (l) break;
      continue;
    }
    const name = Object.keys(NAMES[market]).find((n) => l.startsWith(`- ${n}:`));
    if (!name) continue;
    const rest = l.slice(name.length + 3);
    const state = rest.includes(w.ready) ? "ready" : rest.includes(w.draft) ? "draft" : rest.includes(w.none) || rest.includes(w.asked) ? "missing" : "unknown";
    lines.push({ format: NAMES[market][name], state, text: l });
  }
  return { found: true, lines };
}

function toolResults(conv: Records["conversation"]): string[] {
  const out: string[] = [];
  for (const m of conv) {
    if (!Array.isArray(m.content)) continue;
    for (const b of m.content as { type?: string; content?: unknown }[]) {
      if (b?.type !== "tool_result") continue;
      const c = b.content;
      if (typeof c === "string") out.push(c);
      else if (Array.isArray(c)) out.push((c as { type?: string; text?: string }[]).filter((x) => x?.type === "text").map((x) => x.text ?? "").join("\n"));
    }
  }
  return out;
}
function toolUses(conv: Records["conversation"]): { name: string; input: unknown }[] {
  const out: { name: string; input: unknown }[] = [];
  for (const m of conv) if (Array.isArray(m.content)) for (const b of m.content as { type?: string; name?: string; input?: unknown }[]) if (b?.type === "tool_use") out.push({ name: b.name ?? "", input: b.input });
  return out;
}

type Judgement = { verdict?: string; dimensions?: { score: unknown }[] };
const VERDICTS = ["ready_for_owner", "fix_first", "rethink"];
export const fullJudgement = (blind: unknown, j: Judgement | null) => !!blind && !!j && VERDICTS.includes(j.verdict ?? "") && Array.isArray(j.dimensions) && j.dimensions.length > 0 && j.dimensions.every((d) => typeof d.score === "number");

/** Profile of a run's business: before (the case's business.json as run-one stores it) and after (run.db). */
export function profiles(runDir: string, caseId: string, business: Record<string, unknown> | null): { before: unknown; after: unknown; source: string } {
  const before = business ? (({ market, name, about, delivery, ...p }) => p)(business as Record<string, unknown>) : null;
  const dbFile = path.join(runDir, "run.db");
  if (fs.existsSync(dbFile)) {
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    const db = new DatabaseSync(dbFile, { readOnly: true });
    try {
      const row = db.prepare("SELECT profile FROM workspaces WHERE id = ?").get(`cert-${caseId.toLowerCase().replace(/[^a-z0-9]/g, "")}`) as { profile: string } | undefined;
      return { before, after: row ? JSON.parse(row.profile || "{}") : null, source: "run.db workspaces.profile" };
    } finally {
      db.close();
    }
  }
  const saved = readJson<{ after: unknown }>(path.join(runDir, "profile-after.json"));
  return { before, after: saved?.after ?? null, source: saved ? "profile-after.json" : "none" };
}

const canon = (v: unknown): string => (Array.isArray(v) ? `[${v.map(canon).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(",")}}` : JSON.stringify(v));

/** The follow-ups spot test (lab-followups.mts): judge only these turns; the earlier ones were restored ($0, not judged). */
export type CheckOptions = { judge?: number[] };

/** Internal ids and names an owner should never read (a piece, job, concept, picture or asset id). */
export const INTERNAL_ID = /\b(?:pr|aj|dd|cr|md)_[0-9a-z-]{6,}|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|\b[0-9a-f]{24}\b|⟦see:/i;

export type CaseCheck = {
  case: string;
  run: string;
  dry: boolean;
  verdict: Status;
  requirements: Req[];
  delivered: { turn: number; format: string | null; size: string | null; status: string; file: string | null; mediaId: string | null; sha256: string | null; texts: string[] | null; textSource: string }[];
  cost: { usd: number; llmUsd: number; picturesUsd: number; capUsd: number | null; byTurn: Record<string, number> | null };
  time: { turns: { n: number; workSeconds: number }[]; workSeconds: number; processSeconds: number | null; labOverheadSeconds: number | null };
  profile: { before: unknown; after: unknown; source: string };
};

/**
 * Checks one run folder against the spot's success conditions. `business`: the case's business.json (the profile
 * before). `spotRun`: what lab-spot recorded around the process (env names, proof, wall time); absent = not proven.
 */
export function checkCase(caseId: string, runDir: string, business: Record<string, unknown> | null, spotRun: SpotRun | null = null, o: CheckOptions = {}): CaseCheck {
  const spec0 = SPEC[caseId];
  if (!spec0) throw new Error(`no spec for ${caseId}`);
  // The follow-ups test (o.judge): only those turns are judged; the others were restored from the recorded run.
  const judged = (n: number) => !o.judge || o.judge.includes(n);
  const spec = { ...spec0, turns: spec0.turns.filter((t) => judged(t.n)) };
  const reqs: Req[] = [];
  const add = (r: Req) => reqs.push(r);
  const res = readJson<Result>(path.join(runDir, "result.json"));
  const rec = readJson<Records>(path.join(runDir, "records.json"));
  if (!res || !rec) {
    add({ id: "run", what: "the run left its result and records", status: "fail", detail: `missing: ${[!res && "result.json", !rec && "records.json"].filter(Boolean).join(", ")}` });
    return { case: caseId, run: path.basename(runDir), dry: false, verdict: "fail", requirements: reqs, delivered: [], cost: { usd: 0, llmUsd: 0, picturesUsd: 0, capUsd: spotRun?.capUsd ?? null, byTurn: null }, time: { turns: [], workSeconds: 0, processSeconds: null, labOverheadSeconds: null }, profile: { before: null, after: null, source: "none" } };
  }
  const ws = `cert-${caseId.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
  const picFile = (f: string | null) => (f ? path.join(runDir, f) : "");
  const hashOf = (f: string | null) => (f && fs.existsSync(picFile(f)) ? sha(fs.readFileSync(picFile(f))) : null);
  const fileOfMedia = (id: string) => res.pictures.find((p) => p.mediaId === id)?.file ?? null;
  const prodOf = (id: string) => rec.productions.find((p) => p.id === id);
  const results = toolResults(rec.conversation);

  // ------------------------------------------------------------------ what was delivered, and what it shows
  const delivered = res.delivered.map((d) => {
    const prod = prodOf(d.piece);
    const mediaId = prod ? ((JSON.parse(prod.media) as string[])[0] ?? null) : (res.pictures.find((p) => p.file === d.file)?.mediaId ?? null);
    const h = hashOf(d.file);
    let texts: string[] | null = null;
    let textSource = "none";
    const docFile = h ? path.join(runDir, "data", "visual", ws, `${h.slice(0, 24)}.json`) : "";
    const doc = docFile ? readJson<{ origin?: string; op?: { params?: { layers?: Layer[] } } }>(docFile) : null;
    if (doc?.op?.params?.layers) {
      texts = docTexts(doc.op.params.layers).map((t) => t.text);
      textSource = "layer document of this exact picture (asset id = its pixel hash)";
    } else {
      const twin = rec.critiques.find((c) => c.blind && hashOf(fileOfMedia(c.media_id)) === h && h);
      const read = twin ? (JSON.parse(twin.blind!) as { textRead?: unknown }).textRead : undefined;
      if (read !== undefined) {
        texts = (Array.isArray(read) ? read : [read]).map((x) => (typeof x === "string" ? x : JSON.stringify(x)));
        textSource = "the art critic's reading of the same pixels (blind.textRead)";
      }
    }
    // The turn the delivered piece was made in (its production's time, when the run recorded each turn's start): a
    // job opened in turn 1 and finished with a new piece in turn 2 delivered in turn 2. Else run-one's job turn.
    const starts = res.turns.map((t) => t.startedAt);
    const turn = prod && starts.every((x) => typeof x === "number") ? ([...res.turns].reverse().find((t) => prod.created_at >= t.startedAt!)?.n ?? d.turn) : d.turn;
    return { turn, format: d.size ? (FMT_OF_SIZE[d.size] ?? null) : null, size: d.size, status: d.status, file: d.file, mediaId, sha256: h, texts, textSource, piece: d.piece };
  });

  // ------------------------------------------------------------------ per turn: formats and prices
  for (const t of spec.turns) {
    const turn = res.turns.find((x) => x.n === t.n);
    const mine = delivered.filter((d) => d.turn === t.n);
    if (!turn) {
      add({ id: "formats", turn: t.n, what: `turn ${t.n} ran`, status: "fail", detail: "no such turn in the run" });
      continue;
    }
    for (const f of t.formats) {
      const got = mine.filter((d) => d.format === f);
      add({ id: `format:${f}`, turn: t.n, what: `turn ${t.n} delivers a ${f} (${SIZES[f]}) in this same turn`, status: got.length ? "pass" : "fail", detail: got.length ? got.map((d) => `${d.file} ${d.size} (${d.status})`).join("; ") : `delivered in turn ${t.n}: ${mine.map((d) => `${d.size}`).join(", ") || "nothing"}` });
    }
    for (const d of mine.filter((x) => x.format && t.formats.includes(x.format as Fmt))) {
      if (!d.texts) {
        add({ id: "price", turn: t.n, what: `the ${d.format} shows ${t.prices.map((p) => spec.currency + p).join(" and ")}`, status: "not_proven", detail: `${d.file}: no layer document and no critic reading of these pixels` });
        continue;
      }
      const all = d.texts.join("\n");
      const found = pricesOfLayers(d.texts, spec.currency);
      const missing = t.prices.filter((p) => !found.includes(p));
      const bare = missing.filter((p) => bareNumber(all, p));
      const bad = t.forbid.filter((p) => found.includes(p) || bareNumber(all, p));
      const status: Status = bad.length || missing.length > bare.length ? "fail" : bare.length ? "not_proven" : "pass";
      add({
        id: "price",
        turn: t.n,
        what: `the ${d.format} shows ${t.prices.map((p) => spec.currency + p).join(" and ")}${t.forbid.length ? ` and not ${t.forbid.map((p) => spec.currency + p).join(", ")}` : ""}`,
        status,
        detail: `${d.file} (${d.textSource}): prices read ${found.map((p) => spec.currency + p).join(", ") || "none"}${missing.length ? `; missing ${missing.join(", ")}${bare.length ? ` (${bare.join(", ")} written without the currency sign)` : ""}` : ""}${bad.length ? `; still shows ${bad.join(", ")}` : ""}`,
        evidence: d.texts,
      });
    }
  }

  // ------------------------------------------------------------------ (a) the critique of record is on the delivered picture
  for (const d of delivered.filter((x) => judged(x.turn))) {
    const exact = rec.critiques.filter((c) => c.media_id === d.mediaId && c.judgement).sort((a, b) => b.round - a.round)[0];
    const twin = exact ? null : rec.critiques.filter((c) => c.judgement && d.sha256 && hashOf(fileOfMedia(c.media_id)) === d.sha256).sort((a, b) => b.round - a.round)[0];
    const c = exact ?? twin;
    const j = c ? (JSON.parse(c.judgement!) as Judgement) : null;
    const full = c ? fullJudgement(c.blind && JSON.parse(c.blind), j) : false;
    const any = rec.critiques.filter((x) => x.subject === rec.critiques.find((y) => y.media_id === d.mediaId)?.subject && x.judgement).map((x) => `round ${x.round} (${x.media_id.slice(0, 8)})`);
    add({
      id: "critique",
      turn: d.turn,
      what: `the art critique of record is a full judgement of the delivered ${d.format ?? d.size} itself`,
      status: c && full ? "pass" : "fail",
      detail: c
        ? `${exact ? "same picture id" : "same pixels (sha256) as the judged picture " + c.media_id.slice(0, 8)}: round ${c.round}, verdict ${j?.verdict ?? "none"}${full ? "" : " (not a full judgement)"}`
        : `no judgement on ${d.file} (${d.mediaId?.slice(0, 8)})${any.length ? `; judged in this subject: ${any.join(", ")}` : ""}`,
    });
  }

  // ------------------------------------------------------------------ (a2) every format its own critique (follow-ups)
  // Two or more formats delivered in one judged turn: each picture judged by its own critic calls (its own critique
  // row on its own picture id, made in that turn, with the blind look), never one judgement standing for another.
  if (o.judge)
    for (const t of spec.turns.filter((x) => x.formats.length > 1)) {
      const turn = res.turns.find((x) => x.n === t.n);
      const end = res.turns.find((x) => x.n === t.n + 1)?.startedAt ?? Infinity;
      const mine = delivered.filter((d) => d.turn === t.n && d.format && t.formats.includes(d.format as Fmt));
      const rows = mine.map((d) => ({ d, c: rec.critiques.filter((c) => c.media_id === d.mediaId && c.judgement).sort((a, b) => b.round - a.round)[0] }));
      const problems: string[] = [];
      for (const { d, c } of rows) {
        if (!c) problems.push(`${d.format}: no critique on its own picture id`);
        else {
          if (!c.blind) problems.push(`${d.format}: no blind look in its critique`);
          if (typeof turn?.startedAt === "number" && !(c.created_at >= turn.startedAt && c.created_at < end)) problems.push(`${d.format}: its critique was not made in turn ${t.n}`);
        }
      }
      const cs = rows.map((r) => r.c).filter(Boolean) as Records["critiques"];
      if (new Set(cs.map((c) => c.id)).size < cs.length) problems.push("one critique row stands for two formats");
      if (new Set(cs.map((c) => c.judgement)).size < cs.length) problems.push("two formats carry the very same judgement text");
      const missing = t.formats.filter((f) => !mine.some((d) => d.format === f));
      add({
        id: "critique:own",
        turn: t.n,
        what: `each format of turn ${t.n} (${t.formats.join(", ")}) has its own critique, of its own picture, made in that turn`,
        status: problems.length ? "fail" : missing.length ? "not_proven" : "pass",
        detail: problems.join("; ") || (missing.length ? `not delivered: ${missing.join(", ")}` : rows.map(({ d, c }) => `${d.format} ${d.size}: critique ${c!.id.slice(0, 8)} round ${c!.round} on ${c!.media_id.slice(0, 8)}`).join("; ")),
      });
    }

  // ------------------------------------------------------------------ (b) the owner's photo, preserved
  for (const d of delivered.filter((x) => judged(x.turn))) {
    const text = d.mediaId ? results.filter((r) => r.includes(`picture ${d.mediaId}`) && r.includes("Product check:")).pop() : undefined;
    const check: string[] = [];
    if (text) for (const l of text.slice(text.indexOf("Product check:")).split("\n").slice(1)) {
      if (!l.startsWith("- ")) break;
      check.push(l);
    }
    const prod = prodOf(d.piece);
    const tech = prod ? ((JSON.parse(prod.review || "{}") as { tech?: { check: string; detail: string; severity: string }[] }).tech ?? []) : [];
    const structure = tech.some((f) => /protected product changed \(structure/.test(f.detail)) || check.some((l) => /: changed · structure/.test(l));
    const light = tech.filter((f) => /protected product changed \(light\/colour/.test(f.detail)).map((f) => f.detail.slice(0, 160));
    const declaredTint = check.filter((l) => /see-through layers declared over it/.test(l));
    const covers = check.map((l) => l.match(/cover: (\w+)/)?.[1]).filter(Boolean);
    const undeclared = tech.some((f) => /covered without a declared reason/.test(f.detail)) || covers.includes("undeclared");
    const notes = [light.length ? `light/colour finding, still blocking publication (not released as a declared cover): ${light.join(" | ")}` : "", declaredTint.length ? "light/colour tint from declared see-through layers: counted as a declared cover" : "", covers.length ? `covers: ${covers.join(", ")}` : "", undeclared ? "an undeclared cover" : ""].filter(Boolean);
    add({
      id: "product",
      turn: d.turn,
      what: "the owner's photographed product is not changed in structure (light/colour findings and covers reported)",
      status: structure ? "fail" : check.length ? "pass" : "not_proven",
      detail: structure ? "structural change of the protected product" : check.length ? `product check of this picture: ${check.map((l) => l.slice(2, 90)).join(" / ")}${notes.length ? `; ${notes.join("; ")}` : ""}` : "no product check recorded for this picture (the owner's photo was not marked as a protected product, so the product check did not run)",
      evidence: { check, lightColour: light, declaredTint: declaredTint.length > 0, covers, undeclaredCover: undeclared },
    });
  }

  // ------------------------------------------------------------------ (c) the business profile is unchanged
  const prof = profiles(runDir, caseId, business);
  const profileTools = toolUses(rec.conversation).filter((u) => /profile|business_details|update_business|set_price/i.test(u.name)).map((u) => u.name);
  add({
    id: "profile",
    what: "the business profile (its prices) is unchanged after the run: a one-off price is not written to it",
    status: prof.before === null || prof.after === null ? "not_proven" : canon(prof.before) === canon(prof.after) ? "pass" : "fail",
    detail: prof.after === null ? `the profile after the run is not in the records (${prof.source})` : `${prof.source}: ${canon(prof.before) === canon(prof.after) ? "identical to the case's business details" : "CHANGED"}${profileTools.length ? `; profile tools called: ${profileTools.join(", ")}` : ""}`,
  });

  // ------------------------------------------------------------------ (d) consistency and (e) a complete final message
  for (const t of res.turns.filter((x) => judged(x.n))) {
    const mine = delivered.filter((d) => d.turn === t.n);
    const reply = t.reply ?? "";
    const sl = statusLine(reply, spec.market);
    const want = spec.turns.find((x) => x.n === t.n)?.formats ?? [];
    const problems: string[] = [];
    if (!sl.found) {
      if (mine.length) problems.push("pieces were delivered but the reply has no system status line");
      const unsaid = want.filter((f) => !mine.some((d) => d.format === f));
      if (unsaid.length) problems.push(`${unsaid.join(", ")} asked and not delivered, and no status line says so`);
    } else {
      for (const d of mine) {
        const l = sl.lines.find((x) => x.format === d.format && x.state === (d.status === "ready" ? "ready" : "draft"));
        if (!l) problems.push(`${d.format} delivered as ${d.status} is not stated so`);
      }
      for (const l of sl.lines.filter((x) => x.state === "ready" || x.state === "draft")) if (!mine.some((d) => d.format === l.format)) problems.push(`the line says ${l.format} was delivered: no such delivery in the records`);
      for (const f of want) if (!mine.some((d) => d.format === f) && !sl.lines.some((l) => l.format === f && l.state === "missing")) problems.push(`${f} was asked, not delivered, and the line does not say so`);
    }
    // Pieces made in the turn (by time, when the run recorded the turn's start).
    let made: string | null = null;
    if (typeof t.startedAt === "number") {
      const end = res.turns.find((x) => x.n === t.n + 1)?.startedAt ?? Infinity;
      const ps = rec.productions.filter((p) => p.created_at >= t.startedAt! && p.created_at < end);
      made = ps.map((p) => p.format).join(", ") || "none";
    }
    add({ id: "consistency", turn: t.n, what: "made / delivered / told to the owner agree (the system status line against the records)", status: problems.length ? "fail" : sl.found || !mine.length ? "pass" : "fail", detail: `${problems.join("; ") || "consistent"}; delivered: ${mine.map((d) => `${d.format}:${d.status}`).join(", ") || "none"}; made: ${made ?? "not recorded"}; line: ${sl.lines.map((l) => `${l.format}:${l.state}`).join(", ") || "none"}` });

    const cut: string[] = [];
    if (!reply.trim()) cut.push(t.error ? `no reply, the product's error: ${t.error.slice(0, 120)}` : "empty reply");
    if (OLD_STOP_NOTES.some((r) => r.test(reply))) cut.push("a cut note without a full summary");
    const stopped = NEW_STOP_HEADS.some((r) => r.test(reply));
    if (stopped && !reply.includes((spec.market === "it" ? it : he).now)) cut.push("stopped, without what the owner can do now");
    if ((mine.length || want.length) && !sl.found) cut.push("no system status line");
    add({ id: "message", turn: t.n, what: "the owner's final message is complete (no cut note without a summary; the status line is there)", status: cut.length ? "fail" : "pass", detail: cut.join("; ") || `complete${stopped ? " (a stop, with the full summary from the records)" : ""}` });
    if (o.judge) {
      // Message quality (follow-ups): no internal id reaches the owner, and the system's status is said once.
      const q: string[] = [];
      const id = reply.match(INTERNAL_ID);
      if (id) q.push(`an internal id in the owner's message: "${id[0].slice(0, 12)}…"`);
      const heads = reply.split((spec.market === "it" ? it : he).head).length - 1;
      if (heads > 1) q.push(`the status block appears ${heads} times`);
      add({ id: "message:quality", turn: t.n, what: "the owner's message names no internal id and gives the status once", status: q.length ? "fail" : "pass", detail: q.join("; ") || `no internal id; status block ${heads}x` });
    }
  }

  // ------------------------------------------------------------------ (f) cost and time
  const ledgerFile = path.join(runDir, "ledger.jsonl");
  const rows = fs.existsSync(ledgerFile) ? fs.readFileSync(ledgerFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { at: string; usd: number }) : [];
  const llmUsd = Math.round(rows.reduce((s, r) => s + r.usd, 0) * 1e4) / 1e4;
  const picturesUsd = Math.round(res.imageRequests.filter((r) => r.status === "settled").reduce((s, r) => s + (r.usd ?? 0), 0) * 1e4) / 1e4;
  const usd = Math.round((llmUsd + picturesUsd) * 1e4) / 1e4;
  const starts = res.turns.map((t) => t.startedAt);
  const byTurn = starts.every((s) => typeof s === "number")
    ? Object.fromEntries(res.turns.map((t, i) => [String(t.n), Math.round(rows.filter((r) => Date.parse(r.at) >= starts[i]! && Date.parse(r.at) < (starts[i + 1] ?? Infinity)).reduce((s, r) => s + r.usd, 0) * 1e4) / 1e4]))
    : null;
  const capUsd = spotRun?.capUsd ?? null;
  if (o.judge) {
    const restored = res.turns.filter((t) => !judged(t.n));
    const spent = byTurn ? restored.map((t) => byTurn[String(t.n)] ?? 0).reduce((a, b) => a + b, 0) : null;
    const said = (res as { restored?: { turns: number } }).restored;
    add({
      id: "restored",
      what: `turn${restored.length > 1 ? "s" : ""} ${restored.map((t) => t.n).join(", ")} restored from the recorded run through the product, at $0 (not judged)`,
      status: !said || said.turns !== restored.length ? "fail" : spent === null ? "not_proven" : spent > 0 ? "fail" : "pass",
      detail: `${said ? `restored ${said.turns} turn(s)` : "result.json does not say the turns were restored"}; ledger in those turns: ${spent === null ? "not recorded by turn" : `$${spent.toFixed(4)}`}; delivered there: ${delivered.filter((d) => !judged(d.turn)).map((d) => `${d.format}:${d.status}`).join(", ") || "nothing"}`,
    });
  }
  add({ id: "cost", what: "the case stayed within its cap (model calls and pictures, from the run's ledger)", status: capUsd === null ? "not_proven" : usd <= capUsd + 1e-9 ? "pass" : "fail", detail: `$${usd.toFixed(4)} (model $${llmUsd.toFixed(4)}, pictures $${picturesUsd.toFixed(4)})${capUsd !== null ? ` of $${capUsd.toFixed(2)}` : ""}${byTurn ? `; by turn ${Object.entries(byTurn).map(([k, v]) => `${k}: $${v.toFixed(4)}`).join(", ")}` : ""}` });
  const workSeconds = Math.round(res.turns.reduce((s, t) => s + t.ms, 0) / 1000);
  if (o.judge)
    add({ id: "time", what: "the judged turns' working time is recorded (reported, no threshold)", status: res.turns.some((t) => judged(t.n)) ? "pass" : "not_proven", detail: res.turns.filter((t) => judged(t.n)).map((t) => `turn ${t.n}: ${Math.round(t.ms / 1000)} s, ${t.tools.length} tool calls`).join("; ") || "no judged turn ran" });
  const processSeconds = spotRun ? Math.round((spotRun.endedAt - spotRun.startedAt) / 1000) : null;

  // ------------------------------------------------------------------ (g) no bypass
  const g: string[] = [];
  const gNot: string[] = [];
  if (res.dry && !spotRun?.dry) g.push("a scripted (dry) run counted as real");
  if (spotRun) {
    const extra = spotRun.envNames.filter((k) => !RUN_ENV_ALLOWED.has(k));
    if (extra.length) g.push(`the process got variables outside the allowed list: ${extra.join(", ")}`);
    if (spotRun.guidance !== "off") g.push(`the guidance layer was "${spotRun.guidance}", not off`);
    if (res.envProof !== spotRun.expectedProof) g.push("the arm's switch did not reach the process as recorded (proof mismatch)");
  } else gNot.push("no record of the process environment (not a spot run)");
  if (rec.guidance.length) g.push(`${rec.guidance.length} professional-guidance log rows: the layer was not off`);
  for (const d of delivered.filter((x) => x.status === "ready" && judged(x.turn))) {
    const prod = prodOf(d.piece);
    const blocks = prod ? ((JSON.parse(prod.review || "{}") as { techBlocks?: string[] }).techBlocks ?? []) : ["no production record"];
    const c = rec.critiques.filter((x) => x.media_id === d.mediaId && x.judgement).sort((a, b) => b.round - a.round)[0];
    const verdict = c ? (JSON.parse(c.judgement!) as Judgement).verdict : null;
    if (blocks.length) g.push(`${d.file} marked ready with a blocking finding: ${blocks[0].slice(0, 100)}`);
    if (verdict !== "ready_for_owner") g.push(`${d.file} marked ready without the critic's ready verdict on that picture (${verdict ?? "none"})`);
  }
  add({ id: "no_bypass", what: "no check disabled or overridden; a piece is ready only with no block and the critic's approval of that picture", status: g.length ? "fail" : gNot.length ? "not_proven" : "pass", detail: [...g, ...gNot].join("; ") || `allowed variables only, guidance off (proof matched, no guidance rows), ${delivered.filter((d) => d.status === "ready").length} ready / ${delivered.filter((d) => d.status !== "ready").length} not ready` });

  const verdict: Status = reqs.some((r) => r.status === "fail") ? "fail" : reqs.some((r) => r.status === "not_proven") ? "not_proven" : "pass";
  return {
    case: caseId,
    run: path.basename(runDir),
    dry: res.dry,
    verdict,
    requirements: reqs,
    delivered: delivered.map(({ piece, ...d }) => d),
    cost: { usd, llmUsd, picturesUsd, capUsd, byTurn },
    time: { turns: res.turns.map((t) => ({ n: t.n, workSeconds: Math.round(t.ms / 1000) })), workSeconds, processSeconds, labOverheadSeconds: processSeconds === null ? null : processSeconds - workSeconds },
    profile: prof,
  };
}

/** What the owner gets, per case and turn: the delivered pictures and the exact reply text, copied out. */
export function exportDeliverables(c: CaseCheck, runDir: string, outDir: string) {
  const res = readJson<Result>(path.join(runDir, "result.json"));
  if (!res) return [];
  const out: { case: string; turn: number; reply: string; pictures: { file: string; format: string | null; status: string; sha256: string | null }[] }[] = [];
  for (const t of res.turns) {
    const dir = path.join(outDir, c.case, `turn-${t.n}`);
    fs.mkdirSync(dir, { recursive: true });
    // As the chat shows it (blind.ts shownToOwner): the reply, else the product's error, never the harness's own cap.
    const shown = t.reply.trim() ? t.reply : t.error && !t.error.startsWith("budget:") ? t.error : "";
    fs.writeFileSync(path.join(dir, "reply.txt"), shown);
    const pics = c.delivered.filter((d) => d.turn === t.n && d.file).map((d, i) => {
      const name = `${d.format ?? "piece"}-${i + 1}${path.extname(d.file!)}`;
      if (fs.existsSync(path.join(runDir, d.file!))) fs.copyFileSync(path.join(runDir, d.file!), path.join(dir, name));
      return { file: path.join(c.case, `turn-${t.n}`, name), format: d.format, status: d.status, sha256: d.sha256 };
    });
    out.push({ case: c.case, turn: t.n, reply: path.join(c.case, `turn-${t.n}`, "reply.txt"), pictures: pics });
  }
  return out;
}
