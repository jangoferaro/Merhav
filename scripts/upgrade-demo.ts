/**
 * 7C dashboard data. The real engine runs here on DEMO businesses, in memory, with the DEMO release
 * (version 2 of four kinds). It touches no real business, makes no network call, and writes only
 * docs/agents-audit/7c/demo.json. Every business, version and number made up here is marked demo.
 * Usage: npx tsx scripts/upgrade-demo.ts
 */
import fs from "node:fs";
import { db, newId, openDb, setDb } from "../server/db";
import { ENV } from "../server/env";
import { installTeam } from "../server/modules/team";
import { installTemplate } from "../server/modules/templates";
import { saveAgent } from "../server/modules/agents";
import { catalogContent, catalogEntry, catalogKeys, resetCatalog } from "../server/upgrades/catalog";
import { applyUpgrade, planUpgrade, rollbackUpgrade } from "../server/upgrades/engine";
import { createRollout, getRollout, pauseRollout, runStage, advanceRollout } from "../server/upgrades/rollout";
import { makeLegacy, registerDemoV2, snapshotBusiness } from "../server/upgrades/tests/setup";

(ENV as { market?: unknown }).market = undefined;
resetCatalog();
setDb(openDb(":memory:"));

const biz = (id: string, name: string, locale: string, plan = "business") => db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(id, name, locale, plan);
const byKey = (ws: string, key: string) => db().prepare("SELECT * FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as Record<string, unknown> | undefined;
const byDesc = (ws: string, key: string, locale: "he" | "it") =>
  db().prepare("SELECT * FROM agents WHERE workspace_id = ? AND instructions = ?").get(ws, catalogContent(key, locale, 1)!.instructions) as Record<string, unknown>;

// A: an old Israeli salon, set up before versioning in the old order (two front desks), with the owner's changes.
biz("demo-old-he", "מספרה ותיקה (דמה)", "he");
installTeam("demo-old-he");
installTemplate("demo-old-he", "he-beauty");
makeLegacy("demo-old-he");
db().prepare("DELETE FROM agent_conflicts").run();
const cw = byDesc("demo-old-he", "copywriter", "he");
db().prepare("UPDATE agents SET name = 'רותם · הכותבת שלנו', instructions = ? WHERE id = ?").run(`${cw.instructions}\nבעלת העסק: בלי סימני קריאה, ותמיד לחתום בשם המספרה.`, cw.id);
const so = byDesc("demo-old-he", "social", "he");
db().prepare("UPDATE agents SET instructions = ? WHERE id = ?").run(`${so.instructions}\nבעלת העסק: פוסט אחד ביום, אף פעם לא בשבת.`, so.id);
const fd = byDesc("demo-old-he", "frontdesk", "he");
db().prepare("UPDATE agents SET tools = ? WHERE id = ?").run(JSON.stringify(["knowledge", "read_data"]), fd.id);
db().prepare("UPDATE workspaces SET approvals = ? WHERE id = 'demo-old-he'").run(JSON.stringify({ messages: "approve", bookings: "approve" }));
saveAgent("demo-old-he", { name: "הבוט של מאור", role: "specialist", description: "סוכן שבעל העסק יצר בעצמו", instructions: "עונה על שאלות על מוצרי שיער", tools: ["knowledge"], rules: "", widget_enabled: false, greeting: "" });
db().prepare("INSERT INTO memories (workspace_id, text, created_at) VALUES ('demo-old-he', 'הלקוחות מעדיפים תורים בבוקר', 1)").run();
const conv = newId();
db().prepare("INSERT INTO conversations (id, workspace_id, agent_id, channel, created_at, updated_at) VALUES (?, 'demo-old-he', ?, 'widget', 1, 1)").run(conv, fd.id);
db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, 'user', 'שלום, יש תור מחר?', 1)").run(conv);

// B: a new Italian business (installed with versioning). C: an old Italian one whose CEO still has a past name.
biz("demo-new-it", "Salone nuovo (demo)", "it");
installTeam("demo-new-it");
biz("demo-old-it", "Studio storico (demo)", "it");
installTeam("demo-old-it");
makeLegacy("demo-old-it");
db().prepare("UPDATE agents SET name = 'Marco · Direttore' WHERE workspace_id = 'demo-old-it' AND department = 'ceo'").run();
// D: an Israeli business on a small plan, with no industry template.
biz("demo-small-he", "עסק קטן בלי תבנית (דמה)", "he", "pro");
installTeam("demo-small-he");

const rel = registerDemoV2();
const ids = ["demo-old-he", "demo-new-it", "demo-old-it", "demo-small-he"];
const dry = Object.fromEntries(ids.map((w) => [w, planUpgrade(w, rel)]));

// The worked example: business A, before and after.
const FIELDS = ["name", "description", "instructions", "rules", "greeting", "tools", "catalog_version"] as const;
const beforeA = Object.fromEntries((db().prepare("SELECT * FROM agents WHERE workspace_id = 'demo-old-he'").all() as Record<string, unknown>[]).map((a) => [a.id, a]));
const snapA = snapshotBusiness("demo-old-he");
const resA = applyUpgrade("demo-old-he", rel, { runId: "demo-run-A" });
const afterA = Object.fromEntries((db().prepare("SELECT * FROM agents WHERE workspace_id = 'demo-old-he'").all() as Record<string, unknown>[]).map((a) => [a.id, a]));
const short = (v: unknown) => {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > 140 ? `…${s.slice(-140)}` : s;
};
const diff: { agent: string; key: string; field: string; before: string; after: string }[] = [];
for (const id of Object.keys(beforeA)) for (const f of FIELDS) if (JSON.stringify(beforeA[id][f]) !== JSON.stringify(afterA[id][f])) diff.push({ agent: String(afterA[id].name), key: String(afterA[id].catalog_key), field: f, before: short(beforeA[id][f]), after: short(afterA[id][f]) });

const q1 = (sql: string, ...a: unknown[]) => db().prepare(sql).get(...(a as never[])) as Record<string, unknown>;
const preserved = [
  ["שם שבעל העסק נתן לכותבת", beforeA[cw.id as string].name, afterA[cw.id as string].name],
  ["ההנחיות שבעלת העסק הוסיפה לכותבת (גרסה 2 שינתה אותן: נשמרו, ונפתחה התנגשות לבדיקה)", short(beforeA[cw.id as string].instructions), short(afterA[cw.id as string].instructions)],
  ["ההנחיות שבעלת העסק הוסיפה לסושיאל", short(beforeA[so.id as string].instructions), short(afterA[so.id as string].instructions)],
  ["הכלים שהוגבלו לקבלה (בלי יומן ובלי כתיבה)", beforeA[fd.id as string].tools, afterA[fd.id as string].tools],
  ["הגדרות האישור", '{"messages":"approve","bookings":"approve"}', q1("SELECT approvals FROM workspaces WHERE id = 'demo-old-he'").approvals],
  ["הסוכן שבעל העסק יצר", "הבוט של מאור", (q1("SELECT name FROM agents WHERE workspace_id = 'demo-old-he' AND name = 'הבוט של מאור'") ?? {}).name],
  ["זיכרונות", "1", String(q1("SELECT count(*) AS n FROM memories WHERE workspace_id = 'demo-old-he'").n)],
  ["שיחות והודעות", "1 / 1", `${q1("SELECT count(*) AS n FROM conversations WHERE workspace_id = 'demo-old-he'").n} / ${q1("SELECT count(*) AS n FROM messages WHERE conversation_id = ?", conv).n}`],
  ["קישורי הצ'אט הציבוריים (שני סוכני הקבלה)", "2 פעילים", `${q1("SELECT count(*) AS n FROM agents WHERE workspace_id = 'demo-old-he' AND widget_enabled = 1").n} פעילים`],
].map(([what, before, after]) => ({ what, before: String(before), after: String(after), same: String(before) === String(after) }));

const conflicts = db().prepare("SELECT a.name AS agent, c.catalog_key, c.field, c.reason FROM agent_conflicts c LEFT JOIN agents a ON a.id = c.agent_id WHERE c.workspace_id = 'demo-old-he' AND c.status = 'open'").all();
const grants = db().prepare("SELECT a.name AS agent, g.tool, g.status FROM agent_grants g JOIN agents a ON a.id = g.agent_id WHERE g.workspace_id = 'demo-old-he'").all();
const rb = rollbackUpgrade("demo-old-he", "demo-run-A");
const rollback = { ...rb, identical: snapshotBusiness("demo-old-he") === snapA };

// A staged rollout of the demo release over the other demo businesses, stopped at stage 3 (as an operator would).
const ro = createRollout(rel, [
  { name: "עסק בדיקה בודד", filter: { kind: "single", workspaceId: "demo-new-it" } },
  { name: "קבוצת בדיקה פנימית", filter: { kind: "group", workspaceIds: ["demo-small-he"] } },
  { name: "10% מהעסקים", filter: { kind: "percent", percent: 10 } },
  { name: "כל העסקים המתאימים", filter: { kind: "all" } },
]);
await runStage(ro);
advanceRollout(ro);
await runStage(ro);
advanceRollout(ro);
pauseRollout(ro);
const rollout = getRollout(ro)!;
const items = db().prepare("SELECT workspace_id, stage, status FROM rollout_items WHERE rollout_id = ?").all(ro);

const DEPT_HE: Record<string, string> = { ceo: "הנהלה", marketing: "שיווק", sales: "מכירות", service: "שירות", operations: "תפעול וכספים" };
const catalog = catalogKeys().map((k) => {
  const e = catalogEntry(k)!;
  const loc = e.template?.locale ?? "he";
  return {
    key: k,
    layer: e.layer,
    professional: e.professional,
    department: e.department,
    deptHe: DEPT_HE[e.department] ?? e.department,
    template: e.template?.key ?? "",
    name: catalogContent(k, loc, 1)?.name ?? k,
    nameIt: e.layer === "team" ? catalogContent(k, "it", 1)?.name ?? "" : "",
    tools: catalogContent(k, loc, e.versions.length)?.tools ?? [],
    versions: e.versions.map(({ patch: _p, ...v }) => v),
  };
});

const out = {
  demo: true,
  note: "נתוני דמה בלבד. עסקים מדומים, גרסה 2 מדומה. אין חיבור למערכת הלקוחות.",
  generatedAt: new Date().toISOString(),
  release: rel,
  catalog,
  businesses: ids.map((w) => ({
    id: w,
    name: (q1("SELECT name FROM workspaces WHERE id = ?", w).name as string) ?? w,
    locale: dry[w].locale,
    identified: dry[w].identified.length,
    byEvidence: dry[w].identified.reduce((m: Record<string, number>, i) => ((m[i.evidence] = (m[i.evidence] ?? 0) + 1), m), {}),
    unidentified: dry[w].unidentified.map((u) => ({ name: u.name, custom: u.custom, candidates: u.candidates })),
    agents: dry[w].agents.filter((a) => a.to !== a.from).map((a) => ({ name: a.name, key: a.key, from: a.from, to: a.to, adopt: a.adopt, changes: a.changes, kept: a.kept, conflicts: a.conflicts, grantsWaiting: a.grantsWaiting, toolsRemoved: a.toolsRemoved, capabilitiesAdded: a.capabilitiesAdded, risk: a.risk })),
    adopted: dry[w].agents.filter((a) => a.adopt).length,
    frontDesk: dry[w].frontDesk,
    blocked: dry[w].blocked,
    needsHuman: dry[w].needsHuman,
  })),
  example: { business: "demo-old-he", result: { upgraded: resA.upgraded, adopted: resA.adopted, conflicts: resA.conflicts, grantsWaiting: resA.grantsWaiting }, diff, preserved, conflicts, grants, rollback },
  rollout: { ...rollout, items },
};
fs.writeFileSync("docs/agents-audit/7c/demo.json", JSON.stringify(out, null, 2));
console.log(`demo.json: ${catalog.length} kinds, ${diff.length} changed fields in the example, rollback identical: ${rollback.identical}`);
