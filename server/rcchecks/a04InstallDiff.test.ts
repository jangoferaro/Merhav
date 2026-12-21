/**
 * RC focused check A04/A05/C04: what a NEW business installs (every agent's name, tools and instructions), with every
 * training switch off. Portable: runs on 458c58b and on the candidate; writes $A04_OUT (name -> instructions, rules,
 * tools) so the two installs can be compared. Also asserts that no switch-gated training text is in any installed
 * agent of the candidate (knowledge cards, Prime Brains doctrine, Tamar's profession core). No network, no model.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";

for (const k of ["PROFESSIONAL_GUIDANCE", "TAMAR_GUIDANCE", "CREATIVE_FREEDOM", "CREATIVE_CARDS", "SHOTS_KNOWLEDGE", "DESIGN_TOOLKIT", "AGENT_UPGRADES"]) delete process.env[k];
const { db, openDb, setDb } = await import("../db");
const { installTeam } = await import("../modules/team");
const catalog = await import("../upgrades/catalog").catch(() => null);
const out: Record<string, Record<string, { tools: string; instructions: string; rules: string }>> = {};

beforeAll(() => {
  (catalog as { resetCatalog?: () => void } | null)?.resetCatalog?.();
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','עסק הדגמה','he','business',0), ('it1','Attività Demo','it','business',0)").run();
});
afterAll(() => {
  if (process.env.A04_OUT) fs.writeFileSync(process.env.A04_OUT, JSON.stringify(out, null, 1));
});

describe.each(["he1", "it1"] as const)("A04 new install with all switches off (%s)", (ws) => {
  it("installs the team; no switch-gated training text in any agent", () => {
    installTeam(ws);
    const rows = db().prepare("SELECT name, tools, instructions, rules FROM agents WHERE workspace_id = ? ORDER BY name").all(ws) as { name: string; tools: string; instructions: string; rules: string }[];
    out[ws] = Object.fromEntries(rows.map((r) => [r.name, { tools: r.tools, instructions: r.instructions, rules: r.rules }]));
    const all = rows.map((r) => `${r.instructions}\n${r.rules}`).join("\n");
    // Markers of the training layers (they are added at run time only when their switch is on, never installed).
    for (const marker of [/Prime Brains/i, /doctrine/i, /decision card/i, /knowledge card/i, /workbook/i, /\bC0[1-9]\b.*card/i, /PROFESSIONAL_GUIDANCE|TAMAR_GUIDANCE|CREATIVE_CARDS|CREATIVE_FREEDOM/]) expect(all).not.toMatch(marker);
    expect(rows.length).toBeGreaterThan(25);
  });
});
