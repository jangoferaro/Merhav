/**
 * 7C test set-up: dummy businesses only (he1 Israeli, it1 Italian), the real installers, and a DEMO
 * release (version 2 of a few kinds). The demo versions exist only in tests and the dashboard demo;
 * they are marked demo and are not part of any real release.
 */
import { db, openDb, setDb } from "../../db";
import { ENV } from "../../env";
import { registerVersion, resetCatalog } from "../catalog";
import { resetSharedRules } from "../coreRules";
import type { Release } from "../engine";

export function fresh(plan = "business") {
  Object.assign(ENV, { publicUrl: "https://app.example" });
  resetCatalog();
  resetSharedRules();
  setDb(openDb(":memory:"));
  db()
    .prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','מספרת הדגמה','he',?,0), ('it1','Salone Demo','it',?,0)")
    .run(plan, plan);
}

/**
 * DEMO next version (test-only, marked demo, release id "demo-next"): a professional improvement, a new
 * paid tool (waits for the owner), a free tool, a greeting change. 7D.13-P: each demo version is registered
 * on top of the NEWEST real version of its kind (latestVersion + 1), never as "version 2", so real releases
 * of copywriter, social, frontdesk and seo can ship; tests read the demo's versions from the returned
 * targets (DEMO_TARGETS). The text markers ("[v2 הדגמה]", "(v2 demo)") are only labels of the demo.
 */
export const DEMO_TARGETS: Record<string, number> = {};
export function registerDemoV2(): Release {
  const meta = { date: "2026-12-14", dependsOn: [], compat: { schema: 1, markets: ["he", "it"] as ("he" | "it")[] }, reversible: true, demo: true, promptChanges: ["DEMO"] };
  DEMO_TARGETS.copywriter = registerVersion("copywriter", {
    ...meta,
    kind: "professional",
    summary: "DEMO: headline method, and research on the web",
    capabilitiesAdded: ["headline_method"],
    toolsAdded: ["web_search"],
    toolsRemoved: [],
    risk: "medium",
    patch: (c, l) => ({ ...c, instructions: `${c.instructions}\n${l === "he" ? "[v2 הדגמה] כתבו שלוש כותרות ובחרו את החזקה." : "[v2 demo] Scrivi tre titoli e scegli il più forte."}`, tools: [...c.tools, "web_search"] }),
  });
  DEMO_TARGETS.social = registerVersion("social", {
    ...meta,
    kind: "tool",
    summary: "DEMO: reads the business records",
    capabilitiesAdded: ["reads_records"],
    toolsAdded: ["read_data"],
    toolsRemoved: [],
    risk: "low",
    patch: (c) => ({ ...c, tools: [...c.tools, "read_data"] }),
  });
  DEMO_TARGETS.frontdesk = registerVersion("frontdesk", {
    ...meta,
    kind: "instructions",
    summary: "DEMO: warmer greeting",
    capabilitiesAdded: [],
    toolsAdded: [],
    toolsRemoved: [],
    risk: "low",
    patch: (c, l) => ({ ...c, greeting: l === "he" ? "היי, כאן הקבלה. איך אפשר לעזור? (v2 הדגמה)" : "Ciao, sono l'accoglienza. Come posso aiutarti? (v2 demo)" }),
  });
  DEMO_TARGETS.seo = registerVersion("seo", {
    ...meta,
    kind: "bugfix",
    summary: "DEMO: no longer publishes to the blog by itself",
    capabilitiesAdded: [],
    toolsAdded: [],
    toolsRemoved: ["blog"],
    risk: "low",
    patch: (c) => ({ ...c, tools: c.tools.filter((t) => t !== "blog") }),
  });
  return { id: "demo-next", targets: { ...DEMO_TARGETS } };
}

/** A business made before versioning: its agents carry no key, no version and no base. */
export function makeLegacy(ws: string) {
  db().prepare("UPDATE agents SET catalog_key = '', catalog_version = 0 WHERE workspace_id = ?").run(ws);
  db().prepare("DELETE FROM agent_base WHERE workspace_id = ?").run(ws);
  db().prepare("UPDATE workspaces SET front_desk_agent_id = NULL WHERE id = ?").run(ws);
}

export const agentByKey = (ws: string, key: string) =>
  db().prepare("SELECT * FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as { id: string; name: string; instructions: string; tools: string; greeting: string; catalog_version: number; public_token: string; widget_enabled: number } | undefined;
export const agentNamed = (ws: string, name: string) =>
  db().prepare("SELECT * FROM agents WHERE workspace_id = ? AND name = ?").get(ws, name) as { id: string; name: string; instructions: string; tools: string; greeting: string; public_token: string } | undefined;

/** Everything of one business an upgrade must not touch, or may touch only as recorded. */
export function snapshotBusiness(ws: string) {
  const q = (sql: string) => db().prepare(sql).all(ws);
  return JSON.stringify({
    agents: q("SELECT * FROM agents WHERE workspace_id = ? ORDER BY id"),
    routines: q("SELECT * FROM routines WHERE workspace_id = ? ORDER BY id"),
    memories: q("SELECT * FROM memories WHERE workspace_id = ? ORDER BY id"),
    conversations: q("SELECT * FROM conversations WHERE workspace_id = ? ORDER BY id"),
    messages: q("SELECT m.* FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.workspace_id = ? ORDER BY m.id"),
    workspace: q("SELECT approvals, profile, name, brand_kit, plan, owner_whatsapp, site_slug FROM workspaces WHERE id = ?"),
  });
}
