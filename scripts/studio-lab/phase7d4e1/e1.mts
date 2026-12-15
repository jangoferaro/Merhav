/**
 * 7D.4 E1 (staging only, the lab service). Approved: E1 only, hard cap $3.00 for everything.
 *
 * The question: can the designer's work cost less without a worse picture?
 *
 * Baseline (already paid, not run again): 7D.3, the same three briefs, the same frozen designer, claude-opus-5-5
 * at effort medium. Its pictures and ledgers are kept in docs/agents-audit/7d3/outputs/designer.
 *
 * Arm A, "designer on Sonnet": the 7D.3 run exactly (same frozen code, prompts, tools, briefs, render engine,
 *   technical check, quotas, critic, colleagues), with one change: the designer's own turn is answered by
 *   claude-sonnet-5-5 at the same effort. Her colleagues and the critic stay on claude-opus-5-5.
 *
 * Arm B, "hybrid": the advanced model makes only the creative decisions, short; the rest is cheaper or in code.
 *   1. claude-opus-5-5 (effort medium), with the designer's own instructions and the same school knowledge:
 *      three directions, the choice, and a short art spec (concept, palette, type, layout, exact copy).
 *   2. The spec is saved as this brand's decisions (visual language + art-spec.json).
 *   3. Two implementers turn the same spec into the page: claude-sonnet-5-5 and claude-haiku-5-5.
 *   4. Technical faults with one right answer (size, contrast, overflow) are fixed in code (localFix.ts), no model.
 *      Only a blocking fault left after that gets one model round (the product's quota: first round + one fix).
 *   5. The same blind critic (claude-opus-5-5) looks once at each implementer's final picture.
 *   6. Reuse: a story (1080x1920) of the same brand made by claude-haiku-5-5 from the saved spec, no advanced model.
 *
 * Money: every call passes guard.ts: $3.00 for the whole experiment, arm A at most $1.70, arm B at most $1.30,
 * and per brief A $0.60, B $0.50. Ledger on the volume, written after each call (survives a crash; a second run
 * counts what the first spent). Only the Anthropic key reaches this process: no pictures, music or video can be paid.
 *
 *   tsx scripts/studio-lab/phase7d4e1/e1.mts <outDir> [--dry]     (--dry: a fake model, no network, no money)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(process.argv[2] ?? "/data/phase55/7d3/e1");
const DRY = process.argv.includes("--dry");
fs.mkdirSync(out, { recursive: true });
const log = (m: string) => console.log(`${new Date().toISOString()} E1 ${m}`);
const save = (rel: string, v: unknown) => {
  fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
  fs.writeFileSync(path.join(out, rel), typeof v === "string" || Buffer.isBuffer(v) ? v : JSON.stringify(v, null, 2));
};

export const OPUS = "claude-opus-5-5";
export const SONNET = "claude-sonnet-5-5";
export const HAIKU = "claude-haiku-5-5";
const CAP = { total: 3.0, arm: { A: 1.7, B: 1.3 }, unit: { A: 0.6, B: 0.5 } };

// 1. The freeze: arm A is only comparable with 7D.3 if the designer is exactly what ran then.
const { fingerprint } = await import("../phase7d3/fingerprint");
const frozen = JSON.parse(fs.readFileSync(path.join(here, "../phase7d3/freeze.json"), "utf8")) as { sha256: string };
// The designer's system prompt holds today's date ("Today is ..."): the freeze was taken on the 7D.3 day, so it is
// checked with the clock set to that day. Everything else (code, prompts, tools, model, effort) must match exactly;
// the only difference in the run itself is the date line.
const RealDate = Date;
const FROZEN_DAY = new RealDate("2026-12-14T23:21:00Z").getTime();
globalThis.Date = class extends RealDate {
  constructor(...a: unknown[]) {
    if (a.length) super(...(a as [number]));
    else super(FROZEN_DAY);
  }
  static now() {
    return FROZEN_DAY;
  }
} as DateConstructor;
const fp = await fingerprint().finally(() => (globalThis.Date = RealDate));
if (fp.sha256 !== frozen.sha256) {
  save("REFUSED.json", { reason: "the designer is not what was frozen in 7D.3: arm A would not be comparable", frozen: frozen.sha256, now: fp.sha256 });
  log("refused: fingerprint changed");
  process.exit(2);
}
save("freeze-check.json", { ok: true, sha256: fp.sha256, model: fp.model, checkedAt: new Date().toISOString() });

// 2. Its own database and media.
const { ENV } = await import("../../../server/env");
Object.assign(ENV, { dataDir: path.join(out, "data"), market: null });
fs.mkdirSync(ENV.dataDir, { recursive: true });
const { openDb, setDb, db } = await import("../../../server/db");
setDb(openDb(path.join(out, "experiment.db")));
const { installTeam } = await import("../../../server/modules/team");
const { listAgents, getAgent, runAgentTurn, buildSystemPrompt } = await import("../../../server/modules/agents");
const { llm } = await import("../../../server/llm");
const { zodOutputFormat } = await import("@anthropic-ai/sdk/helpers/zod");
const { getMedia, mediaPath } = await import("../../../server/modules/studio");
const { blindCritique } = await import("../../../server/modules/design/blindCritic");
const { renderStill } = await import("../../../server/modules/design/tools");
const { recallSchool } = await import("../../../server/modules/design/school");
const { recallRefs, refText } = await import("../../../server/modules/design/library");
const { DesignDirection, directionProblems, saveDirections, chooseDirection } = await import("../../../server/modules/design/directions");
const { updateVisualLanguage } = await import("../../../server/modules/design/visualLanguage");
const { familiesText } = await import("../../../server/modules/design/fonts");
const { FORMAT_SPECS, blocking } = await import("../../../server/modules/design/techCheck");
const { installGuard, ctx, BudgetStop, readLedger } = await import("./guard");
const { localFix, closeFixer } = await import("./localFix");

if (DRY) (await import("./fake")).installFake(llm());
const ledgerFile = path.join(out, "ledger.jsonl");
const guard = installGuard(llm(), { capUsd: CAP.total, ledgerFile, maxOutputTokens: 12000, armCapUsd: CAP.arm, unitCapUsd: CAP.unit });

type Brief = { id: string; market: "he" | "it"; business: { name: string } & Record<string, unknown>; request: string };
const briefs = JSON.parse(fs.readFileSync(path.join(here, "../phase7d3/briefs.json"), "utf8")) as Brief[];
if (briefs.length !== 3) throw new Error("the three 7D.3 briefs are needed");

function workspace(arm: string, b: Brief) {
  const ws = `e1${arm}-${b.id}`;
  const { name, ...profile } = b.business;
  db().prepare("INSERT OR IGNORE INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'business',?,?)").run(ws, name, b.market, Date.now(), JSON.stringify(profile));
  if (!listAgents(ws).length) installTeam(ws);
  const des = listAgents(ws).find((a) => a.catalog_key === "designer");
  if (!des) throw new Error(`no designer in ${ws}`);
  return { ws, des };
}
const rowsOf = (ws: string, t: string) => db().prepare(`SELECT * FROM ${t} WHERE workspace_id = ? ORDER BY created_at`).all(ws);
const pictureOf = (ws: string, id: string) => {
  const m = getMedia(ws, id);
  return m && fs.existsSync(mediaPath(m)) ? { mime: "image/png" as const, data: fs.readFileSync(mediaPath(m)) } : null;
};
const errText = (e: unknown) => (e instanceof BudgetStop ? "budget: " : "") + String((e as Error)?.message ?? e).slice(0, 400);
const unitRows = (arm: string, unit: string) => readLedger(ledgerFile).filter((r) => r.arm === arm && r.unit === unit);
const totals = (rows: ReturnType<typeof readLedger>) => ({
  usd: Math.round(rows.reduce((s, r) => s + r.usd, 0) * 10000) / 10000,
  calls: rows.length,
  in: rows.reduce((s, r) => s + r.in + r.cacheRead + r.cacheWrite, 0),
  out: rows.reduce((s, r) => s + r.out, 0),
  byRole: Object.fromEntries(
    [...new Set(rows.map((r) => `${r.role}|${r.served || r.asked}`))].map((k) => {
      const rs = rows.filter((r) => `${r.role}|${r.served || r.asked}` === k);
      return [k, { calls: rs.length, usd: Math.round(rs.reduce((s, r) => s + r.usd, 0) * 10000) / 10000, in: rs.reduce((s, r) => s + r.in + r.cacheRead + r.cacheWrite, 0), out: rs.reduce((s, r) => s + r.out, 0), ms: rs.reduce((s, r) => s + r.ms, 0) }];
    })
  ),
});

// ---------------------------------------------------------------- Arm A: the 7D.3 run, designer on Sonnet
async function armA(b: Brief) {
  const unit = `A/${b.id}`;
  if (fs.existsSync(path.join(out, unit, "result.json"))) return JSON.parse(fs.readFileSync(path.join(out, unit, "result.json"), "utf8"));
  Object.assign(ctx, { arm: "A", unit: b.id, role: "", designerModel: SONNET });
  const { ws, des } = workspace("A", b);
  const t0 = Date.now();
  const events: unknown[] = [];
  let reply = "";
  let appended: unknown[] = [];
  let error = "";
  log(`${unit}: owner request to ${des.name} (designer on ${SONNET})`);
  try {
    const res = (await runAgentTurn({
      agent: getAgent(ws, des.id)!,
      channel: "web",
      history: [],
      userText: b.request,
      byOwner: true,
      onEvent: (e: { type: string }) => {
        if (e.type !== "text") events.push({ t: Date.now() - t0, ...e });
      },
    } as never)) as { text: string; appended: unknown[] };
    reply = res.text;
    appended = res.appended;
  } catch (e) {
    error = errText(e);
    log(`${unit}: turn stopped: ${error}`);
  }
  const turnMs = Date.now() - t0;
  ctx.designerModel = "";
  // As in 7D.3: if she never had her picture critiqued, the experiment runs the same blind critic once.
  const crit = () => rowsOf(ws, "design_critiques") as { media_id: string; blind: string | null; subject: string }[];
  const pics = rowsOf(ws, "media") as { id: string; title: string }[];
  let harnessCritique: unknown = null;
  const last = pics.at(-1);
  if (last && !crit().some((r) => r.media_id === last.id && r.blind)) {
    ctx.role = "critic";
    try {
      const c = await blindCritique(ws, { subject: crit().at(-1)?.subject ?? "design", mediaId: last.id, picture: pictureOf(ws, last.id), brief: b.request, rationale: "(not given: run by the experiment on the delivered picture)", tech: [] });
      harnessCritique = { by: "experiment", ...c };
    } catch (e) {
      harnessCritique = { by: "experiment", error: errText(e) };
    }
    ctx.role = "";
  }
  const pictures = pics.map((p, i) => {
    const file = `${String(i + 1).padStart(2, "0")}-${p.id}.png`;
    const pic = pictureOf(ws, p.id);
    if (pic) save(path.join(unit, file), pic.data);
    return { order: i + 1, mediaId: p.id, title: p.title, file };
  });
  save(path.join(unit, "turn.json"), { request: b.request, reply, error, events, appended });
  save(path.join(unit, "records.json"), { directions: rowsOf(ws, "design_directions"), critiques: crit(), productions: rowsOf(ws, "productions"), harnessCritique });
  const result = { arm: "A", id: b.id, designer: des.name, designerModel: SONNET, turnSeconds: Math.round(turnMs / 1000), totalSeconds: Math.round((Date.now() - t0) / 1000), pictures, toolsCalled: events.filter((e) => (e as { type: string }).type === "tool").map((e) => (e as { name: string }).name), error, ...totals(unitRows("A", b.id)) };
  save(path.join(unit, "result.json"), result);
  log(`${unit}: ${pictures.length} pictures, $${result.usd}, ${result.totalSeconds}s`);
  return result;
}

// ---------------------------------------------------------------- Arm B: hybrid
// Structured output carries limits to the model only as hints, so the schemas here are lenient (a long answer must
// not throw away a paid call); the limits are applied after, by trimming, and a short list is recorded, not retried.
const str = (hint: string) => z.string().describe(hint);
export const ArtSpec = z.object({
  concept: str("The one idea of the picture, one or two sentences (at most 400 characters)"),
  palette: z.array(z.object({ role: str("e.g. background, ink, accent"), hex: str("#RRGGBB") })).describe("2 to 6 colours"),
  type: z.array(z.object({ role: str("e.g. headline, body, detail"), family: str("one of the embedded families"), weight: z.number().int(), sizePx: z.number().int(), notes: str("short") })).describe("1 to 5 styles"),
  layout: z.array(z.object({ element: str("what"), where: str("position and size on the canvas, px or %"), notes: str("short") })).describe("2 to 10 elements"),
  copy: z.array(z.object({ role: str("headline, line, call to action..."), text: str("exactly as it appears") })).describe("Every word on the picture, exactly; prices only as the owner gave them"),
  materiality: str("Surface and texture, short"),
  avoid: str("What not to do, short"),
});
const Dir = z.object(Object.fromEntries(["name", "idea", "composition", "typography", "color", "materiality", "imagery", "emotion", "pros", "cons"].map((k) => [k, z.string()])) as Record<string, z.ZodString>).extend({ cost: z.enum(["free", "paid"]) });
const Director = z.object({
  directions: z.array(Dir).describe("exactly three directions that differ in idea and composition, not only colour and type"),
  chosen: z.number().int().describe("index of the chosen direction, 0-2"),
  reason: str("why this one, short"),
  spec: ArtSpec,
});
const Page = z.object({ html: str("the BODY html with one inline <style>"), rationale: str("why it looks like this, short") });
const inkOf = (spec: z.infer<typeof ArtSpec>) => spec.palette.find((p) => /ink|text|type|טקסט|testo|scritt/i.test(p.role) && /^#[0-9a-f]{6}$/i.test(p.hex))?.hex;
const LIM: Record<string, [number, number]> = { name: [2, 60], emotion: [3, 200], pros: [5, 400], cons: [5, 400] };
const toDirection = (d: z.infer<typeof Dir>) =>
  DesignDirection.parse(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, k === "cost" ? v : String(v).trim().padEnd((LIM[k] ?? [12])[0], ".").slice(0, (LIM[k] ?? [0, 600])[1])])));

const IMPL_SYSTEM = (market: "he" | "it", w: number, h: number, minText: number, margin: number) =>
  [
    `You build one Instagram still, ${w}x${h}px, as the BODY of an HTML page (HTML + one inline <style>), from an art director's spec.`,
    "Follow the spec exactly: its concept, palette, type, layout and copy. Decide only what the spec leaves open, in its spirit.",
    "Every word on the picture is in the spec's copy, letter for letter. Never add a price, a date, a claim or a contact that is not there.",
    `The page is already ${market === "he" ? 'lang="he" dir="rtl"' : 'lang="it" dir="ltr"'}, margin 0, ${w}x${h}, overflow hidden. Position with absolute px inside a ${w}x${h} root.`,
    `Fonts: write the family names in CSS; these are embedded: ${familiesText()}. Nothing else loads: the network is off, no images from the web.`,
    `Technical limits measured after rendering: text at least ${minText}px, nothing outside the canvas, text out of the ${margin}px side margins, contrast at least 4.5:1 (3:1 for large type), no two text blocks on each other.`,
    "Shapes, gradients, SVG and CSS effects are fine. Mark a logo or wordmark with data-role=\"logo\" and drawn artwork that contains text with data-role=\"art\".",
    "Return the html and a short rationale.",
  ].join("\n");

async function structured<T extends z.ZodTypeAny>(model: string, role: string, schema: T, system: string, prompt: string, maxTokens: number, image?: Buffer): Promise<z.infer<T>> {
  ctx.role = role;
  try {
    const content = image ? [{ type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data: image.toString("base64") } }, { type: "text" as const, text: prompt }] : prompt;
    const res = await llm().messages.parse({ model, max_tokens: maxTokens, system, messages: [{ role: "user", content }], output_config: { format: zodOutputFormat(schema), effort: "medium" } } as never);
    const r = res as unknown as { stop_reason: string; parsed_output: z.infer<T> | null };
    if (r.stop_reason === "refusal") throw new Error(`${model} refused`);
    if (!r.parsed_output) throw new Error(`${model}: no valid output (${r.stop_reason})`);
    return r.parsed_output;
  } finally {
    ctx.role = "";
  }
}

async function implement(b: Brief, ws: string, maker: string, model: string, tag: string, spec: z.infer<typeof ArtSpec>, format: "portrait" | "story", directionsId?: string) {
  const s = FORMAT_SPECS[format];
  const market = b.market;
  const unit = `B/${b.id}/${tag}`;
  const t0 = Date.now();
  const steps: unknown[] = [];
  const specText = JSON.stringify(spec, null, 1) + (format === "story" ? `\nThis piece is a STORY ${s.w}x${s.h}: keep the same brand decisions, re-place the layout for the tall frame; the app covers the top ${s.safeTop}px and bottom ${s.safeBottom}px.` : "");
  const sys = IMPL_SYSTEM(market, s.w, s.h, s.minText, s.margin);
  const subject = `${tag} ${format}`;
  let modelRounds = 0;
  let localFixes = 0;
  let page = await structured(model, "implementer", Page, sys, `The art director's spec:\n${specText}\n\nThe owner's request (context only):\n${b.request}`, 8000);
  modelRounds++;
  save(path.join(unit, "round1.model.html"), page.html);
  const lf = await localFix(market, format, page.html, { ink: inkOf(spec) });
  localFixes += lf.applied.length;
  steps.push({ round: 1, by: model, localFixes: lf.applied, leftAfterLocal: lf.left });
  let r = await renderStill(ws, maker, { format, html: lf.html, subject, directionsId, rationale: page.rationale, request: b.request });
  save(path.join(unit, "round1.html"), lf.html);
  // One model round only for a blocking fault that code cannot fix (the product's quota: first round + one fix).
  // Code fixes were already applied: whatever still blocks needs a decision.
  const hard = blocking(r.tech);
  if (hard.length) {
    const fix = await structured(model, "implementer", Page, sys, `The art director's spec:\n${specText}\n\nYour page:\n${lf.html}\n\nThe measured check blocks it:\n${hard.map((f) => `- ${f.check}: ${f.detail}`).join("\n")}\nFix only these, keep everything else. If a blocking finding is about a price that is exactly the owner's own, keep the price and say so in the rationale.`, 8000);
    modelRounds++;
    const lf2 = await localFix(market, format, fix.html, { ink: inkOf(spec) });
    localFixes += lf2.applied.length;
    steps.push({ round: 2, by: model, fixing: hard, localFixes: lf2.applied, leftAfterLocal: lf2.left });
    save(path.join(unit, "round2.html"), lf2.html);
    r = await renderStill(ws, maker, { format, html: lf2.html, subject, directionsId, rationale: fix.rationale, request: b.request, parentId: r.row.id });
    page = fix;
  }
  const pic = pictureOf(ws, r.mediaId);
  if (pic) save(path.join(unit, "final.png"), pic.data);
  return { unit, model, format, mediaId: r.mediaId, tech: r.tech, techPassed: blocking(r.tech).length === 0, modelRounds, localFixes, steps, ms: Date.now() - t0, rationale: page.rationale };
}

async function armB(b: Brief) {
  const unit = `B/${b.id}`;
  if (fs.existsSync(path.join(out, unit, "result.json"))) return JSON.parse(fs.readFileSync(path.join(out, unit, "result.json"), "utf8"));
  Object.assign(ctx, { arm: "B", unit: b.id, role: "", designerModel: "" });
  const { ws, des } = workspace("B", b);
  const t0 = Date.now();
  const locale = b.market;
  const result: Record<string, unknown> = { arm: "B", id: b.id, designer: des.name, models: { director: OPUS, implementers: [SONNET, HAIKU], critic: OPUS } };
  try {
    // 1. Director: the designer's own instructions + the same school knowledge; decisions only, short.
    const knowledge = [
      recallSchool(b.request, 6, locale).map((h) => `- [${h.title}, ${h.kind}] ${h.text}`).join("\n"),
      recallRefs(b.request, 3).map(refText).join("\n---\n"),
    ].join("\n\n");
    const system = buildSystemPrompt(getAgent(ws, des.id)!, "web", []) + "\n\n[This task] You are the art director only. Do not write HTML. Give three directions that differ in substance, choose one, and write a SHORT art spec that a production designer can build exactly: concept, palette (hex), type (families from the embedded list), layout (where each element sits on 1080x1350), every word of copy exactly, materiality, and what to avoid. Free directions only: there is no photo and no paid picture.";
    const td = Date.now();
    // After a stop, the art spec already paid for is used again: never bought twice.
    const specFile = path.join(out, unit, "art-spec.json");
    const had = fs.existsSync(specFile) ? (JSON.parse(fs.readFileSync(specFile, "utf8")) as z.infer<typeof Director>) : null;
    const d = had ?? (await structured(OPUS, "director", Director, system, `The owner's request:\n${b.request}\n\nDesign knowledge for this brief:\n${knowledge}`, 8000));
    const directorMs = had ? 0 : Date.now() - td;
    if (had) result.directorReused = true;
    const dirs = d.directions.map(toDirection);
    const chosen = Math.min(Math.max(0, d.chosen), dirs.length - 1);
    const problems = directionProblems(dirs);
    const dirId = saveDirections(ws, b.request, dirs);
    chooseDirection(ws, dirId, chosen, d.reason.slice(0, 600).padEnd(10, "."));
    // 2. The brand keeps the decisions (reused by the story below without the advanced model).
    updateVisualLanguage(ws, { colorRules: d.spec.palette.map((p) => `${p.role} ${p.hex}`).join(", "), typeHierarchy: d.spec.type.map((t) => `${t.role}: ${t.family} ${t.weight}`).join("; "), composition: d.spec.concept.slice(0, 300), materiality: d.spec.materiality.slice(0, 300) } as never, "E1: first proposal by the art director (not approved by the owner)");
    save(path.join(unit, "art-spec.json"), d);
    Object.assign(result, { directionProblems: problems, chosen: dirs[chosen]?.name, directionsGiven: dirs.length, specChars: JSON.stringify(d.spec).length, directorMs });
    // 3-4. Two implementers of the same spec, code fixes first.
    const impl: Record<string, unknown>[] = [];
    for (const [model, tag] of [[SONNET, "sonnet"], [HAIKU, "haiku"]] as const) {
      try {
        impl.push(await implement(b, ws, des.id, model, tag, d.spec, "portrait", dirId));
      } catch (e) {
        impl.push({ model, error: errText(e) });
      }
    }
    // 5. The same blind critic, once on each final picture.
    for (const i of impl) {
      if (!i.mediaId) continue;
      ctx.role = "critic";
      try {
        i.critique = await blindCritique(ws, { subject: `${String(i.unit).split("/").pop()} portrait`, mediaId: String(i.mediaId), picture: pictureOf(ws, String(i.mediaId)), brief: b.request, rationale: String(i.rationale ?? ""), tech: (i.tech as never) ?? [] });
      } catch (e) {
        i.critique = { error: errText(e) };
      }
      ctx.role = "";
    }
    // 6. Reuse: the brand's saved decisions, a new format, no advanced model.
    let reuse: unknown = null;
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(out, unit, "art-spec.json"), "utf8")) as z.infer<typeof Director>;
      reuse = await implement(b, ws, des.id, HAIKU, "reuse-haiku", saved.spec, "story", dirId);
    } catch (e) {
      reuse = { error: errText(e) };
    }
    Object.assign(result, { implementers: impl, reuse });
  } catch (e) {
    result.error = errText(e);
    log(`${unit}: stopped: ${result.error}`);
  }
  Object.assign(result, { totalSeconds: Math.round((Date.now() - t0) / 1000), ...totals(unitRows("B", b.id)) });
  save(path.join(unit, "records.json"), { directions: rowsOf(ws, "design_directions"), critiques: rowsOf(ws, "design_critiques"), productions: rowsOf(ws, "productions"), visualLanguage: rowsOf(ws, "brand_visual_language") });
  save(path.join(unit, "result.json"), result);
  log(`${unit}: $${(result as { usd: number }).usd}, ${result.totalSeconds}s${result.error ? `, ${result.error}` : ""}`);
  return result;
}

// ---------------------------------------------------------------- run: brief by brief, B then A
const results: unknown[] = [];
for (const b of briefs) {
  for (const arm of [armB, armA]) {
    try {
      results.push(await arm(b));
    } catch (e) {
      results.push({ arm: arm.name, id: b.id, error: errText(e) });
      log(`${arm.name} ${b.id}: ${errText(e)}`);
    }
  }
}
await closeFixer();
const all = readLedger(ledgerFile);
save("summary.json", { dry: DRY, cap: CAP, spentUsd: Math.round(all.reduce((s, r) => s + r.usd, 0) * 10000) / 10000, calls: all.length, byArm: { A: totals(all.filter((r) => r.arm === "A")), B: totals(all.filter((r) => r.arm === "B")) }, results });
log(`done: $${guard.spent().toFixed(4)} of $${CAP.total}`);
process.exit(0);
