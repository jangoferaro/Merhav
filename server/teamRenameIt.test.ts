/**
 * The old renames (Marco -> Chiara, Chiara -> Noemi, Noa -> Maya, the director's feminine wording) used
 * to run by name on every server start, and so also renamed agents an owner chose to call that.
 * Since 7D.1 the start leaves names alone; the renames run once per business, only on agents identified
 * by content, as a recorded and reversible migration (server/upgrades/migrations.ts "legacy-names",
 * tested in server/upgrades/tests/d1.test.ts).
 */
import { expect, it } from "vitest";
const { openDb } = await import("./db");
it("a server start no longer renames agents by name (owners' own agents keep the names they chose)", () => {
  const f = `/tmp/claude-0/s/753500139127/scratchpad/m${Date.now()}.db`;
  let d = openDb(f);
  d.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','x','it','business',0)").run();
  const ins = d.prepare("INSERT INTO agents (id, workspace_id, name, department, instructions, public_token, created_at) VALUES (?, 'w', ?, ?, ?, ?, 0)");
  ins.run("a1", "Marco · Direttore", "ceo", "Sei il direttore del team di agenti. Se sai rispondere da solo, rispondi.", "t1");
  ins.run("a2", "Chiara · Copywriter", "marketing", "", "t2");
  ins.run("a4", 'נועה · מנכ"לית', "ceo", "", "t4");
  ins.run("a3", "Lucia · Marketing", "marketing", "Ricevi dal direttore i compiti e restituisci al direttore un riepilogo.", "t3");
  const before = d.prepare("SELECT id, name, instructions FROM agents ORDER BY id").all();
  d.close();
  d = openDb(f);
  expect(d.prepare("SELECT id, name, instructions FROM agents ORDER BY id").all()).toEqual(before);
});
