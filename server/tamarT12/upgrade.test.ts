/**
 * T12: the designer track for existing businesses (owner decisions 3, items 1-2), simulated on fixture databases only.
 * One release, RELEASE_T12_DESIGNER_TRACK, through the existing 7C/7D.1 machinery (catalog versions, three-way merge,
 * platform migrations, staged rollout with its cross-process lease, rollback):
 *   cmo v2 and social v2 (T5 hand-off), designer v2 (profession-core wiring), the designer added where missing, and
 *   for Italy the language rule without the Hebrew grammar clause (coreTexts.ts, Giada review I-10).
 *
 * Per market (he, it), three businesses plus a bystander that no stage selects:
 *   custom  existing, customised: renamed designer with her own lines in a 7D.2-era text, the CMO's instructions
 *           edited, a permission taken away, the CEO's greeting, memories, a learning, the visual language, an
 *           approval grant, a granted tool, a routine switched on at its own schedule, business settings
 *   plain   existing, untouched: pre-T5 routing, no designer yet (from before 7D.2)
 *   new     a brand-new business through the real sign-up path and team install
 * For each: preview, before/after, re-run does nothing, rollback restores the business byte for byte (every row of
 * every business table, and every captured model request), conflicts are reported in the business's language and
 * never overwritten, and the bystander is never touched. A scripted model only: no network, no money.
 * T12_EVIDENCE=1 writes the evidence to docs/agents-audit/tamar/T12/evidence/.
 */
import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("../db");
const { installFakeModel, sha } = await import("../economy7d14/capture");
const { NOW_LINE_RE } = await import("../../shared/time");
const { GRAMMAR_CLAUSES } = await import("../../shared/locale");
const { catalogContent, latestVersion } = await import("../upgrades/catalog");
const { pick } = await import("../upgrades/merge");
const { PAST_TEXTS } = await import("../upgrades/pastTexts");
const { RELEASE_T12_DESIGNER_TRACK, T5_HANDOFF_TEXT } = await import("../upgrades/releases");
const { applyUpgrade } = await import("../upgrades/engine");
const { createRollout, runStage, rollbackRollout, acquireLease, getRollout } = await import("../upgrades/rollout");
const { previewUpgrade, renderPreview } = await import("../upgrades/preview");
const { MIGRATIONS } = await import("../upgrades/migrations");
const { installTeam } = await import("../modules/team");
const { listAgents, runAgentTurn } = await import("../modules/agents");
const { addMemory } = await import("../modules/memory");
const { learn } = await import("../modules/design/learnings");
const { updateVisualLanguage } = await import("../modules/design/visualLanguage");
const { noteOwnerPermissionChange } = await import("../precedence");
const { createUserWithWorkspace } = await import("../auth");
const { listDecisions, decide } = await import("../decisions");

type M = "he" | "it";
const MARKETS: M[] = ["he", "it"];
const REL = RELEASE_T12_DESIGNER_TRACK;
const OUT = path.resolve(import.meta.dirname, "../../docs/agents-audit/tamar/T12/evidence");
const EVIDENCE = process.env.T12_EVIDENCE === "1";
const ev: Record<string, unknown> = {};

let sink: Record<string, unknown>[] = [];
const ids: Record<string, string> = {};
const OWNER_LINE = { he: "תמיד לשלב את הלוגו של הסדנה בפינה השמאלית התחתונה.", it: "Metti sempre il logo dell'officina in basso a sinistra." };
const CMO_LINE = { he: "בכל תוכנית חודשית לפתוח בסיכום של שלוש שורות.", it: "Ogni piano mensile si apre con un riassunto di tre righe." };

const agent = (ws: string, key: string) => listAgents(ws).find((a) => a.catalog_key === key);
const AUDIT = new Set(["agent_upgrades", "agent_conflicts", "activity", "rollout_items"]);

/** Every row of every table that holds this business's data (and the business row itself), as one string per table. */
function dump(ws: string, opts: { audit?: boolean } = {}) {
  const tables = (db().prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
  const out: Record<string, string> = {};
  for (const t of tables) {
    if (!opts.audit && AUDIT.has(t)) continue;
    const cols = (db().prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
    const where = t === "workspaces" ? "id" : cols.includes("workspace_id") ? "workspace_id" : null;
    if (!where) continue;
    const rows = db().prepare(`SELECT * FROM ${t} WHERE ${where} = ?`).all(ws) as Record<string, unknown>[];
    if (rows.length) out[t] = JSON.stringify(rows.map((r) => JSON.stringify(r)).sort());
  }
  return out;
}

/** One captured request per agent (scripted model): the CEO on the web, the front desk on the site chat, every other on a routine. */
async function capture(ws: string) {
  // A turn writes usage and conversation rows: capture on a copy of the database, so the business itself is untouched.
  const live = db();
  const file = path.join(os.tmpdir(), `t12-${process.pid}-${++copies}.db`);
  live.exec(`VACUUM INTO '${file}'`);
  setDb(openDb(file));
  try {
    return await captureOn(ws);
  } finally {
    db().close();
    setDb(live);
    fs.rmSync(file, { force: true });
  }
}
let copies = 0;
async function captureOn(ws: string) {
  const out: Record<string, { sha: string; system: string; tools: string }> = {};
  for (const a of listAgents(ws)) {
    const ch = a.widget_enabled ? "widget" : !a.parent_id ? "web" : "routine";
    sink.length = 0;
    await runAgentTurn({ agent: a, channel: ch, history: [], userText: "שלום / buongiorno", byOwner: ch === "web", conversationId: ch === "widget" ? `c_${ws}` : undefined });
    const req = sink[0];
    const system = String(req.system).replace(NOW_LINE_RE, "Today is DATE.");
    out[`${a.catalog_key || a.id}:${ch}`] = { sha: sha({ ...req, system }), system, tools: JSON.stringify(req.tools ?? []) };
  }
  return out;
}

function business(id: string, m: M) {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, business_description, profile) VALUES (?,?,?,?,0,?,?)").run(id, m === "he" ? "סדנת דוגמה" : "Bottega di esempio", m, "business", "", "{}");
  installTeam(id);
}

/** As a business from before T5 and T12: cmo and social on version 1; the designer from 7D.2 (her text then) or none. */
function makeExisting(ws: string, m: M, designer: "7d2" | "none") {
  for (const key of ["cmo", "social"]) {
    const a = agent(ws, key)!;
    const v1 = catalogContent(key, m, 1)!;
    db().prepare("UPDATE agents SET instructions = ?, catalog_version = 1 WHERE id = ?").run(v1.instructions, a.id);
    db().prepare("UPDATE agent_base SET base = ?, version = 1 WHERE agent_id = ?").run(JSON.stringify(pick(v1)), a.id);
  }
  const d = agent(ws, "designer")!;
  if (designer === "none") {
    db().prepare("DELETE FROM routines WHERE agent_id = ?").run(d.id);
    db().prepare("DELETE FROM agent_base WHERE agent_id = ?").run(d.id);
    db().prepare("DELETE FROM agents WHERE id = ?").run(d.id);
  } else {
    const old = PAST_TEXTS.designer[m]!.instructions![0];
    db().prepare("UPDATE agents SET instructions = ?, catalog_version = 1 WHERE id = ?").run(old, d.id);
    db().prepare("UPDATE agent_base SET base = ?, version = 1 WHERE agent_id = ?").run(JSON.stringify({ ...pick(catalogContent("designer", m, 1)!), instructions: old }), d.id);
  }
  // It went through the 7D.1 platform migrations already.
  for (const id of ["shared-rules-runtime", "legacy-names", "routines-adopt"]) db().prepare("INSERT INTO platform_migrations (workspace_id, id, run_id, at) VALUES (?,?,?,0)").run(ws, id, "7d1");
}

/** The owner's own changes, everywhere an owner can make them. */
function customise(ws: string, m: M) {
  const d = agent(ws, "designer")!;
  db().prepare("UPDATE agents SET name = ?, instructions = instructions || ? , rules = rules || ? WHERE id = ?").run(m === "he" ? "נגה · מעצבת" : "Sofia · Designer", `\n${OWNER_LINE[m]}`, m === "he" ? "\nבלי ורוד." : "\nNiente rosa.", d.id);
  const cmo = agent(ws, "cmo")!;
  db().prepare("UPDATE agents SET instructions = instructions || ? WHERE id = ?").run(`\n${CMO_LINE[m]}`, cmo.id);
  const social = agent(ws, "social")!;
  const before = social.tools;
  const after = before.filter((t) => t !== "knowledge");
  db().prepare("UPDATE agents SET tools = ? WHERE id = ?").run(JSON.stringify(after), social.id);
  noteOwnerPermissionChange(social.id, before, after);
  const ceo = agent(ws, "ceo")!;
  db().prepare("UPDATE agents SET greeting = ? WHERE id = ?").run(m === "he" ? "בוקר טוב, כאן מאיה." : "Buongiorno, sono Chiara.", ceo.id);
  addMemory(ws, m === "he" ? "הבעלים לא עובד בימי שישי" : "Il titolare non lavora il lunedì");
  learn({ workspaceId: ws, layer: "owner_pref", statement: m === "he" ? "הבעלים מעדיף צילום אמיתי על איור" : "Il titolare preferisce la foto vera all'illustrazione", source: "owner_feedback", confidence: 0.6, retest: "next ad" });
  updateVisualLanguage(ws, { materiality: m === "he" ? "חימר ועץ" : "metallo e cuoio" }, "owner");
  db().prepare("INSERT INTO approval_grants (workspace_id, user_id, kind, granted_by, granted_at) VALUES (?,?,?,?,0)").run(ws, "staff1", "messages", "owner1");
  db().prepare("INSERT INTO agent_grants (workspace_id, agent_id, tool, to_version, created_at, status) VALUES (?,?,?,?,0,'granted')").run(ws, d.id, "studio", 1);
  const r = db().prepare("SELECT id FROM routines WHERE workspace_id = ? ORDER BY id LIMIT 1").get(ws) as { id: string };
  db().prepare("UPDATE routines SET enabled = 1, every_minutes = 2880 WHERE id = ?").run(r.id);
  db().prepare("UPDATE workspaces SET business_description = ?, profile = ? WHERE id = ?").run(m === "he" ? "סדנת קרמיקה קטנה" : "Piccola officina di biciclette", JSON.stringify({ services: [{ name: m === "he" ? "סדנה" : "Tagliando", price: m === "he" ? "380 ₪" : "45 €" }] }), ws);
}

const changedKeys = (a: Record<string, { sha: string }>, b: Record<string, { sha: string }>) => Object.keys(a).filter((k) => a[k].sha !== b[k]?.sha);

beforeAll(async () => {
  setDb(openDb(":memory:"));
  sink = await installFakeModel();
  for (const m of MARKETS) {
    for (const kind of ["custom", "plain", "other"]) {
      const id = `${m}-${kind}`;
      business(id, m);
      makeExisting(id, m, kind === "custom" ? "7d2" : "none");
      if (kind === "custom") customise(id, m);
      ids[`${m}-${kind}`] = id;
    }
    const { workspaceId } = createUserWithWorkspace(`owner-${m}@example.test`, "Owner", "a-long-test-password-1", m === "he" ? "עסק חדש" : "Attività nuova", m);
    db().prepare("UPDATE workspaces SET plan = 'business' WHERE id = ?").run(workspaceId); // a paying new business, like the others
    installTeam(workspaceId);
    ids[`${m}-new`] = workspaceId;
  }
}, 120_000);

describe("T12 upgrade of the designer track, in both markets", () => {
  it("the dry run lists exactly what would change per business, and changes nothing", async () => {
    for (const m of MARKETS) {
      for (const kind of ["custom", "plain", "new"]) {
        const ws = ids[`${m}-${kind}`];
        const before = dump(ws, { audit: true });
        const p = previewUpgrade(ws, REL);
        expect(dump(ws, { audit: true })).toEqual(before);
        ev[`preview.${m}-${kind}`] = renderPreview(p);
        const by = (k: string) => p.agents.find((a) => a.key === k);
        const lang = p.migrations.find((x) => x.id === "core-text:languageRule@2");
        if (kind === "new") {
          expect(p.nothing).toBe(true);
          expect(p.owner).toEqual([]);
          continue;
        }
        expect(p.nothing).toBe(false);
        // Italy: the language rule moves to v2; Hebrew has no such migration at all.
        if (m === "it") expect(lang?.changes).toEqual([{ table: "workspaces", id: ws, key: "core-text:languageRule", before: { core_texts: "{}" }, after: { core_texts: '{"languageRule":2}' } }]);
        else expect(lang).toBeUndefined();
        // Social's instructions were not edited (the owner took a permission away): it takes the routing.
        expect(by("social")!.changes.map((c) => c.field)).toEqual(["instructions"]);
        expect(by("social")!.kept).toEqual(kind === "custom" ? ["tools:knowledge"] : []);
        if (kind === "plain") {
          expect(by("cmo")!.changes.map((c) => c.field)).toEqual(["instructions"]);
          expect(by("cmo")!.changes[0].after).toContain(T5_HANDOFF_TEXT.cmo[m].to);
          expect(p.adds).toEqual([expect.objectContaining({ key: "designer", status: "add", grantsWaiting: ["studio"] })]);
          expect(p.owner).toEqual([]);
        } else {
          expect(by("cmo")!.conflicts).toEqual(["instructions"]);
          expect(by("cmo")!.changes).toEqual([]);
          expect(by("designer")!.conflicts).toEqual(["instructions"]);
          expect(by("designer")!.kept).toEqual(expect.arrayContaining(["name", "rules"]));
          expect(p.adds).toEqual([expect.objectContaining({ key: "designer", status: "exists" })]);
          // The owner reads the conflicts in the business's language.
          expect(p.owner).toHaveLength(2);
          for (const l of p.owner) expect(l).toMatch(m === "he" ? /[א-ת]/ : /^[^א-ת]*$/);
          expect(p.owner.join(" ")).toContain(m === "he" ? "נגה" : "Sofia");
        }
        // T16 added its code line (both markets) to the same release.
        expect(p.code.map((c) => c.id)).toEqual(m === "he" ? ["t5-ceo-routes", "t5-readability", "t16-giada-review"] : ["t5-ceo-routes", "t5-readability", "t9-italian", "t16-giada-review"]);
      }
    }
  });

  it("apply through a staged rollout; the owner's work is kept; conflicts are opened, never overwritten; re-run does nothing; rollback is byte for byte; the bystander is never touched", async () => {
    const targets = MARKETS.flatMap((m) => ["custom", "plain", "new"].map((k) => ids[`${m}-${k}`]));
    const bystanders = MARKETS.map((m) => ids[`${m}-other`]);
    const state = async (ws: string) => ({ rows: dump(ws), all: dump(ws, { audit: true }), req: await capture(ws) });
    const before: Record<string, Awaited<ReturnType<typeof state>>> = {};
    for (const ws of [...targets, ...bystanders]) before[ws] = await state(ws);

    // The cross-process lease is kept: another holder blocks the stage, and nothing happens.
    const ro = createRollout(REL, [{ name: "fixtures", filter: { kind: "group", workspaceIds: targets } }]);
    expect(acquireLease(ro, "other-server:1")).toBe(true);
    expect((await runStage(ro)).busy).toBe(true);
    for (const ws of targets) expect(dump(ws, { audit: true })).toEqual(before[ws].all);
    db().prepare("DELETE FROM rollout_leases WHERE rollout_id = ?").run(ro);

    const res = await runStage(ro);
    expect(res).toMatchObject({ applied: 4, failed: 0 });
    const items = Object.fromEntries((db().prepare("SELECT workspace_id, status, note FROM rollout_items WHERE rollout_id = ?").all(ro) as { workspace_id: string; status: string; note: string }[]).map((r) => [r.workspace_id, r]));
    for (const m of MARKETS) {
      expect(items[ids[`${m}-new`]].status).toBe("nothing");
      expect(items[ids[`${m}-plain`]].status).toBe("applied");
      expect(items[ids[`${m}-custom`]].status).toBe("applied");
    }

    const after: Record<string, Awaited<ReturnType<typeof state>>> = {};
    for (const ws of [...targets, ...bystanders]) after[ws] = await state(ws);
    const report: Record<string, unknown> = {};
    for (const m of MARKETS) {
      const custom = ids[`${m}-custom`];
      const plain = ids[`${m}-plain`];
      const nw = ids[`${m}-new`];

      // New: nothing changed, not even a request. The engine only notes (platform_migrations) that the platform
      // migrations it checked had nothing to do here, so they are not checked again; no business row moves.
      const { platform_migrations: pm, rollout_items: _ri, ...restAfter } = after[nw].all;
      expect(restAfter).toEqual(before[nw].all);
      expect((JSON.parse(pm) as string[]).map((r) => JSON.parse(r).id).sort()).toEqual(MIGRATIONS.filter((x) => (!x.markets || x.markets.includes(m)) && !x.onlyIn).map((x) => x.id).sort()); // T19: a version not yet released rides only its own release
      expect(changedKeys(before[nw].req, after[nw].req)).toEqual([]);

      // Plain: the routing, the designer joined (studio waits), Italy's language rule.
      expect(agent(plain, "cmo")!.instructions).toContain(T5_HANDOFF_TEXT.cmo[m].to);
      expect(agent(plain, "social")!.instructions).toContain(T5_HANDOFF_TEXT.social[m].to);
      const dz = agent(plain, "designer")!;
      expect(dz.instructions).toBe(catalogContent("designer", m, latestVersion("designer"))!.instructions);
      expect(dz.tools).not.toContain("studio");
      expect(db().prepare("SELECT status FROM agent_grants WHERE agent_id = ? AND tool = 'studio'").get(dz.id)).toEqual({ status: "waiting" });

      // Custom: what the owner did is all still there.
      const d = agent(custom, "designer")!;
      expect(d.name).toBe(m === "he" ? "נגה · מעצבת" : "Sofia · Designer");
      expect(d.instructions).toBe(`${PAST_TEXTS.designer[m]!.instructions![0]}\n${OWNER_LINE[m]}`);
      expect(d.rules.endsWith(m === "he" ? "\nבלי ורוד." : "\nNiente rosa.")).toBe(true);
      expect(agent(custom, "cmo")!.instructions.endsWith(CMO_LINE[m])).toBe(true);
      expect(agent(custom, "cmo")!.instructions).not.toContain(T5_HANDOFF_TEXT.cmo[m].to);
      expect(agent(custom, "social")!.tools).not.toContain("knowledge");
      expect(agent(custom, "social")!.instructions).toContain(T5_HANDOFF_TEXT.social[m].to);
      for (const t of ["memories", "design_learnings", "brand_visual_language", "approval_grants", "agent_grants", "routines", "members", "users"])
        expect(after[custom].rows[t], t).toEqual(before[custom].rows[t]);
      // Business settings: only core_texts moved, and only in Italy.
      const wsRow = (x: Record<string, string>) => JSON.parse(JSON.parse(x.workspaces)[0]) as Record<string, unknown>;
      const { core_texts: c0, ...w0 } = wsRow(before[custom].rows);
      const { core_texts: c1, ...w1 } = wsRow(after[custom].rows);
      expect(w1).toEqual(w0);
      expect([c0, c1]).toEqual(m === "it" ? ["{}", '{"languageRule":2}'] : ["{}", "{}"]);
      // The conflicts are open, for the owner, in the owner's language.
      const conflicts = db().prepare("SELECT catalog_key, field, status FROM agent_conflicts WHERE workspace_id = ? ORDER BY catalog_key").all(custom);
      expect(conflicts).toEqual([
        { catalog_key: "cmo", field: "instructions", status: "open" },
        { catalog_key: "designer", field: "instructions", status: "open" },
      ]);
      const asked = listDecisions(custom).filter((x) => x.key.startsWith("conflict:"));
      expect(asked).toHaveLength(2);
      for (const q of asked) expect(q.title).toMatch(m === "he" ? /[א-ת]/ : /istruzioni personali/);

      // Which requests changed: only cmo, social and the designer in Hebrew; in Italy every agent's system loses
      // exactly the Hebrew grammar clause, and nothing else changes outside cmo, social and the designer.
      for (const [ws, kind] of [[custom, "custom"], [plain, "plain"]] as const) {
        const ch = changedKeys(before[ws].req, after[ws].req);
        const routed = ch.filter((k) => /^(cmo|social|designer):/.test(k));
        report[`${m}-${kind}`] = { changed: ch.length, of: Object.keys(after[ws].req).length, routed, keys: ch };
        for (const k of Object.keys(after[ws].req)) {
          if (!before[ws].req[k]) continue; // the designer added to plain
          const b = before[ws].req[k];
          const a = after[ws].req[k];
          const strip = (s: string) => (m === "it" ? s.replace(GRAMMAR_CLAUSES.he, "") : s);
          if (!/^(cmo|social|designer):/.test(k)) {
            if (kind === "plain" && a.system !== strip(b.system)) {
              // The designer joined: a manager that lists its team gains exactly the line naming her, nothing else.
              const bl = new Set(strip(b.system).split("\n"));
              const added = a.system.split("\n").filter((x) => !bl.has(x));
              const dn = agent(ws, "designer")!.name;
              expect(added.length, k).toBe(1);
              expect(added[0], k).toContain(dn);
              expect(a.system.split("\n").filter((x) => x !== added[0]).join("\n"), k).toBe(strip(b.system));
              (report.joined ??= {} as Record<string, string[]>) && ((report.joined as Record<string, string[]>)[`${m}-${kind}`] ??= []).push(k);
            } else expect(a.system, k).toBe(strip(b.system));
            if (kind !== "plain") expect(a.tools, k).toBe(b.tools);
            else if (a.tools !== b.tools) {
              // The designer joined as a peer: the only tool change is her name added to ask_teammate's choices.
              const dn = agent(ws, "designer")!.name;
              const tb = JSON.parse(b.tools) as { name: string }[];
              const ta = JSON.parse(a.tools) as { name: string }[];
              expect(ta.map((t) => t.name), k).toEqual(tb.map((t) => t.name));
              const differ = ta.filter((t, i) => JSON.stringify(t) !== JSON.stringify(tb[i]));
              expect(differ.map((t) => t.name), k).toEqual(["ask_teammate"]);
              expect(JSON.stringify(differ[0]), k).toContain(dn);
              ((report.peer ??= {} as Record<string, string[]>) as Record<string, string[]>)[`${m}-${kind}`] = [...(((report.peer as Record<string, string[]>)[`${m}-${kind}`]) ?? []), k];
            }
          }
          if (m === "it") expect(a.system).not.toContain("When writing Hebrew");
          else expect(a.system).toContain(GRAMMAR_CLAUSES.he);
        }
        if (m === "he" && kind === "custom") expect(ch.every((k) => /^(cmo|social|designer):/.test(k))).toBe(true);
      }
    }
    ev.applyReport = report;

    // Re-run: a second rollout of the same release, and the same run id again: nothing, no duplicate.
    const counts = (ws: string) => (db().prepare("SELECT (SELECT count(*) FROM agents WHERE workspace_id = ?) a, (SELECT count(*) FROM routines WHERE workspace_id = ?) r, (SELECT count(*) FROM agent_grants WHERE workspace_id = ?) g, (SELECT count(*) FROM agent_conflicts WHERE workspace_id = ?) c, (SELECT count(*) FROM agent_upgrades WHERE workspace_id = ?) u").get(ws, ws, ws, ws, ws));
    const c0 = Object.fromEntries(targets.map((ws) => [ws, counts(ws)]));
    const ro2 = createRollout(REL, [{ name: "again", filter: { kind: "group", workspaceIds: targets } }]);
    const again = await runStage(ro2);
    expect(again.applied).toBe(0);
    expect(again.failed).toBe(0);
    for (const ws of targets) {
      expect(dump(ws)).toEqual(after[ws].rows);
      expect(counts(ws)).toEqual(c0[ws]);
      const isNew = MARKETS.some((m) => ids[`${m}-new`] === ws);
      expect(applyUpgrade(ws, REL, { runId: `${ro}:${ws}` }).status).toBe(isNew ? "nothing_to_do" : "already_applied");
      expect(counts(ws)).toEqual(c0[ws]);
    }
    for (const ws of targets) for (const p of [previewUpgrade(ws, REL)]) expect(p.agents.every((a) => !a.changes.length && a.from === a.to)).toBe(true);

    // Rollback: every business table and every captured request exactly as before.
    const rb = rollbackRollout(ro);
    expect(rb.blocked).toEqual([]);
    expect(getRollout(ro)!.status).toBe("rolled_back");
    const rbReport: Record<string, unknown> = {};
    for (const ws of targets) {
      const now = await state(ws);
      // A new business: its rollout item was "nothing", so there is nothing to roll back; only the note above stays.
      const isNew = MARKETS.some((m) => ids[`${m}-new`] === ws);
      const { platform_migrations: _p, ...nowRows } = now.rows;
      expect(isNew ? nowRows : now.rows).toEqual(before[ws].rows);
      expect(Object.fromEntries(Object.entries(now.req).map(([k, v]) => [k, v.sha]))).toEqual(Object.fromEntries(Object.entries(before[ws].req).map(([k, v]) => [k, v.sha])));
      rbReport[ws] = { tables: Object.keys(now.rows).length, requests: Object.keys(now.req).length, identical: true, audit: Object.fromEntries([...AUDIT].map((t) => [t, (db().prepare(`SELECT count(*) n FROM ${t} WHERE workspace_id = ?`).get(ws) as { n: number }).n])) };
    }
    ev.rollback = rbReport;

    // The bystanders: not one row, not one request, at any step.
    for (const ws of bystanders) {
      expect(dump(ws, { audit: true })).toEqual(before[ws].all);
      expect(await capture(ws)).toEqual(before[ws].req);
    }
    ev.requestsBefore = Object.fromEntries(targets.map((ws) => [ws, Object.fromEntries(Object.entries(before[ws].req).map(([k, v]) => [k, v.sha]))]));
    ev.requestsAfter = Object.fromEntries(targets.map((ws) => [ws, Object.fromEntries(Object.entries(after[ws].req).map(([k, v]) => [k, v.sha]))]));
  }, 300_000);

  it("the owner's 'keep both' gives the designer the new method plus only the owner's own line, not the old 7D.2 text", async () => {
    for (const m of MARKETS) {
      const ws = `${m}-keep`;
      business(ws, m);
      makeExisting(ws, m, "7d2");
      customise(ws, m);
      applyUpgrade(ws, REL, { runId: `keep-${m}` });
      const q = listDecisions(ws).find((x) => x.key.startsWith("conflict:") && x.agent.startsWith(m === "he" ? "נגה" : "Sofia"))!;
      expect(decide(ws, q.key, "approve").ok).toBe(true);
      const d = agent(ws, "designer")!;
      expect(d.instructions).toBe(`${catalogContent("designer", m, latestVersion("designer"))!.instructions}\n${OWNER_LINE[m]}`);
      ev[`keepBoth.${m}`] = d.instructions.slice(-200);
    }
  });

  it("a designer from before versioning, still on a shipped 7D.4 text, is adopted and takes the method; an edited one is not touched", () => {
    for (const m of MARKETS) {
      const ws = `${m}-legacy`;
      business(ws, m);
      const d = agent(ws, "designer")!;
      const t = PAST_TEXTS.designer[m]!.instructions![1];
      db().prepare("UPDATE agents SET instructions = ?, catalog_key = '', catalog_version = 0 WHERE id = ?").run(t, d.id);
      db().prepare("DELETE FROM agent_base WHERE agent_id = ?").run(d.id);
      const p = previewUpgrade(ws, REL).agents.find((a) => a.agentId === d.id)!;
      expect(p).toMatchObject({ key: "designer", adopt: true, conflicts: [] });
      expect(p.changes.map((c) => c.field)).toEqual(["instructions"]);
      applyUpgrade(ws, REL, { runId: `legacy-${m}` });
      expect(agent(ws, "designer")!.instructions).toBe(catalogContent("designer", m, latestVersion("designer"))!.instructions);

      const ws2 = `${m}-legacy-edited`;
      business(ws2, m);
      const d2 = agent(ws2, "designer")!;
      db().prepare("UPDATE agents SET instructions = ?, catalog_key = '', catalog_version = 0 WHERE id = ?").run(`${t}\n${OWNER_LINE[m]}`, d2.id);
      db().prepare("DELETE FROM agent_base WHERE agent_id = ?").run(d2.id);
      applyUpgrade(ws2, REL, { runId: `legacy2-${m}` });
      expect(agent(ws2, "designer")!.instructions).toBe(`${t}\n${OWNER_LINE[m]}`);
    }
  });

  it("the core-text migration exists only in Italy; a new Italian business starts on v2, a new Hebrew one on v1 (byte-identical rule)", () => {
    const lang = MIGRATIONS.find((x) => x.id === "core-text:languageRule@2")!;
    expect(lang.markets).toEqual(["it"]);
    const row = (ws: string) => (db().prepare("SELECT core_texts FROM workspaces WHERE id = ?").get(ws) as { core_texts: string }).core_texts;
    expect(row(ids["it-new"])).toBe('{"languageRule":2}');
    expect(row(ids["he-new"])).toBe('{"languageRule":1}');
  });
});

describe("evidence", () => {
  it("writes the evidence files when asked", () => {
    if (!EVIDENCE) return;
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, "previews.txt"), Object.entries(ev).filter(([k]) => k.startsWith("preview.")).map(([k, v]) => `== ${k}\n${v}`).join("\n\n") + "\n");
    fs.writeFileSync(path.join(OUT, "simulation.json"), JSON.stringify({ ids, ...Object.fromEntries(Object.entries(ev).filter(([k]) => !k.startsWith("preview."))) }, null, 1));
  });
});
