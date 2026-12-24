// Agents upgrade: these baselines are the requests before the craft layer; AGENT_CRAFT=off must keep them byte for byte.
process.env.AGENT_CRAFT = "off";
/**
 * T19 (owner decisions 4, item 5): the Italian grammar clause leaves Hebrew requests where it is irrelevant, as
 * version 3 of the language rule (coreTexts.ts), Hebrew only and NOT RELEASED. It is prepared apart from the freeze:
 *  - OFF (every business today, and every new business): all 244 captured requests (61 keys x he/it x an existing
 *    business and a new one) hash exactly as the code before T19 (docs/agents-audit/tamar/T19/requests-before-t19.json,
 *    captured at 0ab84fc). No other release carries the version; a new Hebrew business starts on version 1.
 *  - ON for one business, only through RELEASE_T19_HE_LANGUAGE_RULE (preview, rollout, re-run, rollback):
 *      a normal Hebrew request loses exactly the Italian clause, once, in `system`;
 *      a Hebrew request with an explicit Italian output (the open ad job's delivery language, set by the
 *      start_ad_job `language` argument; never from free text) keeps the clause, byte-identical to version 1;
 *      an Italian request does not change.
 * T19_EVIDENCE=1 writes docs/agents-audit/tamar/T19/he-language-rule-diff.json.
 */
import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("../db");
const { installFakeModel, sha } = await import("../economy7d14/capture");
const { NOW_LINE_RE } = await import("../../shared/time");
const { asBeforeLucaLabel } = await import("../tests/lucaLabel");
const { GRAMMAR_CLAUSES, answerLanguageRule } = await import("../../shared/locale");
const { CORE_TEXTS, initCoreTexts, latestCoreText, languageRuleFor, readCoreTexts } = await import("../upgrades/coreTexts");
const { MIGRATIONS, pendingMigrations } = await import("../upgrades/migrations");
const { RELEASE_T12_DESIGNER_TRACK, RELEASE_T19_HE_LANGUAGE_RULE } = await import("../upgrades/releases");
const { planUpgrade } = await import("../upgrades/engine");
const { previewUpgrade } = await import("../upgrades/preview");
const { createRollout, runStage, rollbackRollout } = await import("../upgrades/rollout");
const { installTeam } = await import("../modules/team");
const { listAgents, runAgentTurn } = await import("../modules/agents");
const { adTools } = await import("../modules/design/adTools");
const { createUserWithWorkspace } = await import("../auth");

const DOCS = path.resolve(import.meta.dirname, "../tests/fixtures/release");
const BEFORE = JSON.parse(fs.readFileSync(path.join(DOCS, "requests-before-t19.json"), "utf8")) as Record<string, string>;
const IT_CLAUSE = GRAMMAR_CLAUSES.it;
const REL = RELEASE_T19_HE_LANGUAGE_RULE;

let sink: Record<string, unknown>[] = [];
beforeAll(async () => {
  setDb(openDb(":memory:"));
  sink = await installFakeModel();
});

const norm = (req: Record<string, unknown>) => ({ ...req, system: String(req.system).replace(NOW_LINE_RE, "Today is DATE.") });

function business(id: string, market: "he" | "it", fresh: boolean) {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(id, "Studio Demo", market, "business");
  if (fresh) initCoreTexts(id, market);
  installTeam(id);
}

/** The same matrix as server/economy7d14/requests.test.ts: every agent and channel. */
async function captureAll(ws: string, market: string) {
  const out: Record<string, Record<string, unknown>> = {};
  for (const a of listAgents(ws)) {
    const chans = a.widget_enabled ? ["whatsapp", "widget"] : !a.parent_id ? ["web"] : ["web", "routine"];
    for (const ch of chans) {
      sink.length = 0;
      await runAgentTurn({ agent: a, channel: ch, history: [], userText: "שלום / buongiorno", byOwner: ch === "web" && !a.parent_id, conversationId: ch === "whatsapp" || ch === "widget" ? "conv1" : undefined, customerContact: ch === "whatsapp" ? "+972500000001" : undefined });
      out[`${market}:${a.catalog_key}:${ch}`] = norm(sink[0]);
    }
  }
  return out;
}
async function captureOne(ws: string, key: string, text: string) {
  const a = listAgents(ws).find((x) => x.catalog_key === key)!;
  sink.length = 0;
  await runAgentTurn({ agent: a, channel: "web", history: [], userText: text, byOwner: !a.parent_id });
  return norm(sink[0]);
}
const startAdJob = (ws: string, extra: Record<string, string> = {}) =>
  adTools(ws)
    .find((t) => t.name === "start_ad_job")!
    .run({ request: "מודעה לאינסטגרם למבצע החורף", sells: "unknown", audience: "unknown", goal: "unknown", stopper: "unknown", desire: "unknown", unique: "unknown", ...extra }) as Promise<string>;
const rows = (ws: string) =>
  JSON.stringify({
    ws: db().prepare("SELECT * FROM workspaces WHERE id = ?").get(ws),
    agents: db().prepare("SELECT * FROM agents WHERE workspace_id = ? ORDER BY id").all(ws),
    routines: db().prepare("SELECT * FROM routines WHERE workspace_id = ? ORDER BY id").all(ws),
  });
const designerTool = (req: Record<string, unknown>) => (req.tools as { name: string; input_schema?: { properties?: Record<string, unknown> } }[] | undefined)?.find((t) => t.name === "start_ad_job");

describe("T19: the Hebrew language rule v3 is prepared but not released", () => {
  it("the rule text: v3 without a target is v1 minus the Italian clause; with an Italian target it IS v1; Italy is untouched", () => {
    const v1he = answerLanguageRule("he");
    expect(answerLanguageRule("he", "market")).toBe(v1he.replace(IT_CLAUSE, ""));
    expect(answerLanguageRule("he", "market", ["it"])).toBe(v1he);
    expect(answerLanguageRule("he", "market", ["he"])).toBe(v1he.replace(IT_CLAUSE, ""));
    expect(answerLanguageRule("it", "market")).toBe(answerLanguageRule("it").replace(GRAMMAR_CLAUSES.he, ""));
    expect(v1he.split(IT_CLAUSE).length).toBe(2);
  });

  it("the gate: unreleased, Hebrew only, carried by its own release and by no other; a new business does not get it", () => {
    const v3 = CORE_TEXTS.languageRule.find((v) => v.version === 3)!;
    expect(v3.markets).toEqual(["he"]);
    expect(v3.unreleased).toEqual({ release: REL.id });
    expect(latestCoreText("languageRule", "he")).toBe(1);
    expect(latestCoreText("languageRule", "it")).toBe(2);
    expect(MIGRATIONS.find((m) => m.id === "core-text:languageRule@3")!.onlyIn).toBe(REL.id);
    const { workspaceId: newHe } = createUserWithWorkspace("t19-he@example.test", "Owner", "a-long-test-password-1", "עסק חדש", "he");
    expect(readCoreTexts(newHe)).toEqual({ languageRule: 1 });
    expect(pendingMigrations(newHe).map((m) => m.id)).not.toContain("core-text:languageRule@3");
    expect(pendingMigrations(newHe, RELEASE_T12_DESIGNER_TRACK.id).map((m) => m.id)).not.toContain("core-text:languageRule@3");
    expect(pendingMigrations(newHe, REL.id).map((m) => m.id)).toContain("core-text:languageRule@3");
    expect(planUpgrade(newHe, RELEASE_T12_DESIGNER_TRACK).migrations.map((m) => m.id)).not.toContain("core-text:languageRule@3");
    const { workspaceId: newIt } = createUserWithWorkspace("t19-it@example.test", "Owner", "a-long-test-password-1", "Attività nuova", "it");
    expect(pendingMigrations(newIt, REL.id).map((m) => m.id)).not.toContain("core-text:languageRule@3");
  });

  it("OFF: every request of both markets, existing and new businesses, hashes exactly as before T19 (244 keys)", async () => {
    let n = 0;
    const now: Record<string, string> = {};
    for (const fresh of [false, true])
      for (const market of ["he", "it"] as const) {
        const ws = `off_${fresh ? "new" : "old"}_${market}`;
        business(ws, market, fresh);
        const reqs = await captureAll(ws, market);
        for (const [k, r] of Object.entries(reqs)) {
          // Round 2 (owner decision): Luca's new label reaches new Italian installs; mapped back, nothing else changed.
          const key = `${fresh ? "new" : "old"}:${k}`;
          now[key] = sha(JSON.parse(asBeforeLucaLabel(JSON.stringify(r))));
          if (process.env.WRITE_T19 !== "1") expect(now[key], key).toBe(BEFORE[key]);
          n++;
        }
        // the start_ad_job tool has no language argument while the version is off
        expect(designerTool(reqs[`${market}:designer:web`])!.input_schema!.properties).not.toHaveProperty("language");
      }
    expect(n).toBe(244);
    expect(Object.keys(BEFORE).length).toBe(244);
    // A deliberate change of words (the names of the screens, which the CEO is told) is written only on request.
    if (process.env.WRITE_T19 === "1") fs.writeFileSync(path.join(DOCS, "requests-before-t19.json"), JSON.stringify(now, null, 1));
  }, 300_000);

  it("ON through the release only: 61 Hebrew requests, the three scenarios, re-run, rollback", async () => {
    const he = "on_he";
    const it_ = "on_it";
    business(he, "he", false);
    business(it_, "it", true);
    const beforeHe = await captureAll(he, "he");
    const beforeIt = await captureAll(it_, "it");
    const rowsBefore = { he: rows(he), it: rows(it_) };

    // The dry run shows the one stored change and changes nothing.
    const pv = previewUpgrade(he, REL);
    const mig = pv.migrations.find((m) => m.id === "core-text:languageRule@3")!;
    expect(mig.changes).toEqual([{ table: "workspaces", id: he, key: "core-text:languageRule", before: { core_texts: "{}" }, after: { core_texts: JSON.stringify({ languageRule: 3 }) } }]);
    expect(pv.agents.every((a) => !a.changes.length && !a.conflicts.length)).toBe(true);
    expect(pv.code.map((c) => c.id)).toEqual(["t19-output-language-arg"]);
    expect(previewUpgrade(it_, REL).migrations.find((m) => m.id === "core-text:languageRule@3")).toBeUndefined();
    expect(rows(he)).toBe(rowsBefore.he);

    // The rollout: a person runs it for named businesses.
    const ro = createRollout(REL, [{ name: "t19-fixtures", filter: { kind: "group", workspaceIds: [he, it_] } }]);
    const res = await runStage(ro);
    expect(res.failed).toBe(0);
    expect(readCoreTexts(he)).toEqual({ languageRule: 3 });
    expect(readCoreTexts(it_)).toEqual({ languageRule: 2 });
    expect(JSON.parse(rows(it_)).ws).toEqual(JSON.parse(rowsBefore.it).ws);

    // Scenario 1: a normal Hebrew request, all 61 keys.
    const afterHe = await captureAll(he, "he");
    expect(Object.keys(afterHe)).toEqual(Object.keys(beforeHe));
    const diff: Record<string, unknown> = {};
    let toolDelta = 0;
    for (const k of Object.keys(beforeHe)) {
      const a = beforeHe[k];
      const b = afterHe[k];
      expect(String(a.system).split(IT_CLAUSE).length, k).toBe(2);
      expect(b.system, k).toBe(String(a.system).replace(IT_CLAUSE, ""));
      expect(String(b.system), k).not.toContain("When writing Italian");
      expect(String(b.system), k).toContain(GRAMMAR_CLAUSES.he);
      expect(JSON.stringify(b.messages), k).toBe(JSON.stringify(a.messages));
      const toolsSame = JSON.stringify(b.tools) === JSON.stringify(a.tools);
      const entry: Record<string, unknown> = { system: { before: String(a.system).length, after: String(b.system).length, removed: IT_CLAUSE.trim() } };
      if (!toolsSame) {
        // only the designer: start_ad_job gains the optional `language` argument, nothing else in the tools
        expect(k.split(":")[1], k).toBe("designer");
        const ta = designerTool(a)!;
        const tb = designerTool(b)!;
        const { language, ...rest } = tb.input_schema!.properties as Record<string, unknown>;
        expect(language).toBeDefined();
        expect(JSON.stringify({ ...tb, input_schema: { ...tb.input_schema, properties: rest } })).toBe(JSON.stringify(ta));
        const d = JSON.stringify(b.tools).length - JSON.stringify(a.tools).length;
        entry.tools = { added: "start_ad_job.language (optional)", chars: d };
        toolDelta += d;
      }
      entry.sha = [sha(a), sha(b)];
      diff[k] = entry;
    }
    expect(Object.keys(diff).length).toBe(61);

    // Scenario 2: a Hebrew request for an Italian output. Free text alone never adds the clause...
    const freeText = await captureOne(he, "designer", "תכיני לי מודעה באיטלקית לאינסטגרם");
    expect(String(freeText.system)).not.toContain(IT_CLAUSE);
    // ...a target that is the market's own language is ignored...
    await startAdJob(he, { language: "he" });
    expect(JSON.parse((db().prepare("SELECT delivery FROM ad_jobs WHERE workspace_id = ? AND status = 'open'").get(he) as { delivery: string }).delivery).language).toBe("he");
    expect(String((await captureOne(he, "designer", "המשיכי")).system)).not.toContain(IT_CLAUSE);
    db().prepare("UPDATE ad_jobs SET status = 'closed' WHERE workspace_id = ?").run(he);
    // ...the structured target (the start_ad_job argument, stored on the job) does.
    const started = await startAdJob(he, { language: "it" });
    expect(started).toContain(`The owner asked for this ad in Italian: write its words in Italian.${IT_CLAUSE}`);
    const delivery = JSON.parse((db().prepare("SELECT delivery FROM ad_jobs WHERE workspace_id = ? AND status = 'open'").get(he) as { delivery: string }).delivery);
    expect([delivery.language, delivery.direction]).toEqual(["it", "ltr"]);
    expect(started).toContain("· it (ltr)");
    const scenario2: Record<string, unknown> = {};
    for (const key of ["designer", "ceo", "copywriter", "creative"]) {
      const r = await captureOne(he, key, "שלום / buongiorno");
      const v1 = beforeHe[`he:${key}:web`];
      // the system prompt is byte-identical to version 1 (the Italian clause back, in the same place)
      expect(r.system, key).toBe(v1.system);
      scenario2[`he:${key}:web`] = { system: "identical to version 1", italianClause: true, sha: sha({ system: r.system }) };
    }
    expect(languageRuleFor(he, "he")).toBe(answerLanguageRule("he"));
    // the brain (routes/brain.ts) uses the same function
    db().prepare("UPDATE ad_jobs SET status = 'closed' WHERE workspace_id = ?").run(he);
    expect(languageRuleFor(he, "he")).toBe(answerLanguageRule("he").replace(IT_CLAUSE, ""));
    expect(String((await captureOne(he, "designer", "שלום")).system)).not.toContain(IT_CLAUSE);

    // Scenario 3: a normal Italian request is unchanged (the release does nothing to an Italian business).
    const afterIt = await captureAll(it_, "it");
    for (const k of Object.keys(beforeIt)) expect(sha(afterIt[k]), k).toBe(sha(beforeIt[k]));
    expect(Object.keys(afterIt).length).toBe(61);

    // Re-run: nothing to do.
    const ro2 = createRollout(REL, [{ name: "again", filter: { kind: "group", workspaceIds: [he, it_] } }]);
    const again = await runStage(ro2);
    expect(again.applied).toBe(0);
    expect(readCoreTexts(he)).toEqual({ languageRule: 3 });

    // Rollback: the business row and every request are as before.
    db().prepare("DELETE FROM ad_jobs WHERE workspace_id = ?").run(he);
    const rb = rollbackRollout(ro);
    expect(rb).toBeTruthy();
    expect(rows(he)).toBe(rowsBefore.he);
    expect(rows(it_)).toBe(rowsBefore.it);
    const backHe = await captureAll(he, "he");
    for (const k of Object.keys(beforeHe)) expect(sha(backHe[k]), k).toBe(sha(beforeHe[k]));
    expect(pendingMigrations(he, REL.id).map((m) => m.id)).toContain("core-text:languageRule@3");

    if (process.env.T19_EVIDENCE === "1") {
      const chars = Object.values(diff).map((d) => (d as { system: { before: number; after: number } }).system.before - (d as { system: { before: number; after: number } }).system.after);
      fs.writeFileSync(
        path.join(DOCS, "he-language-rule-diff.json"),
        JSON.stringify(
          {
            version: "languageRule v1 -> v3 (Hebrew, unreleased; release t19-he-language-rule)",
            clauseChars: IT_CLAUSE.length,
            removedClause: IT_CLAUSE.trim(),
            hebrewKeys: Object.keys(diff).length,
            hebrewKeysChanged: Object.keys(diff).length,
            systemCharsSavedPerRequest: [...new Set(chars)],
            designerToolCharsAdded: toolDelta,
            italianKeysChanged: 0,
            keys: diff,
            scenario2_hebrewWithItalianTarget: scenario2,
            scenario3_italian: { keys: Object.keys(afterIt).length, changed: 0 },
            off: { keys: 244, identicalToBeforeT19: 244 },
          },
          null,
          1
        )
      );
    }
  }, 300_000);
});
