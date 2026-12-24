/**
 * 7D.13-D: the upgrade path for industry template agents. A new business installed from a template must get
 * the newest catalog version of each template agent, exactly like the team installer does. On aa2109d the
 * template installer saved the template file's text (version 1) but recorded the newest version and its
 * content as the agent's base: after any template release, a new business would run version 1 while the
 * engine believes it runs version 2, and the difference would look like the owner's own edit.
 * No real template release exists yet, so a DEMO version (tests only) is used. Level: code-proof.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { installTemplate } = await import("../modules/templates");
const { catalogContent, latestVersion, registerVersion, templateKeys } = await import("../upgrades/catalog");
const { planUpgrade } = await import("../upgrades/engine");
const { getTemplate } = await import("../../shared/templates");
const { fresh } = await import("../upgrades/tests/setup");

const DEMO = { he: "[דמו v2] לבדוק שהתור לא בוטל לפני בקשת ביקורת.", it: "[demo v2] Controlla che l'appuntamento non sia annullato prima di chiedere la recensione." };

beforeEach(() => fresh());

describe.each([
  ["he1", "he-beauty", "he"],
  ["it1", "it-beauty", "it"],
] as const)("7D.13-D a template business gets the newest template agent version (%s)", (ws, tpl, loc) => {
  it("installed content = newest catalog content; recorded version and base match; nothing to upgrade", () => {
    const key = templateKeys(getTemplate(tpl)!)[1];
    registerVersion(key, {
      date: "2026-12-16", kind: "instructions", summary: "DEMO", capabilitiesAdded: [], toolsAdded: [], toolsRemoved: [], dependsOn: [], promptChanges: ["instructions"],
      compat: { schema: 1, markets: [loc] }, risk: "low", reversible: true, demo: true,
      patch: (c) => ({ ...c, instructions: `${c.instructions}\n${DEMO[loc]}` }),
    });
    installTemplate(ws, tpl);
    const a = db().prepare("SELECT id, name, instructions, catalog_version FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as { id: string; name: string; instructions: string; catalog_version: number };
    expect(a.catalog_version).toBe(latestVersion(key));
    expect(a.instructions).toBe(catalogContent(key, loc, latestVersion(key))!.instructions);
    expect(a.instructions).toContain(DEMO[loc]);
    const base = JSON.parse((db().prepare("SELECT base FROM agent_base WHERE agent_id = ?").get(a.id) as { base: string }).base);
    expect(base.instructions).toBe(a.instructions);
    // The template's routines still find their agent.
    expect((db().prepare("SELECT count(*) n FROM routines WHERE agent_id = ?").get(a.id) as { n: number }).n).toBeGreaterThan(0);
    // Nothing looks like an owner's edit and nothing waits for an upgrade.
    const plan = planUpgrade(ws, { id: "noop", targets: { [key]: latestVersion(key) } });
    expect(plan.agents.filter((p) => p.from !== p.to)).toEqual([]);
    expect(plan.agents.flatMap((p) => p.conflicts)).toEqual([]);
  });
});
