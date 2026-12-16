import { expect, it } from "vitest";
const { openDb } = await import("./db");
it("renames the team in existing workspaces (Chiara in Italy, Maya in Israel)", () => {
  const f = `/tmp/claude-0/s/753500139127/scratchpad/m${Date.now()}.db`;
  let d = openDb(f);
  d.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','x','it','business',0)").run();
  const ins = d.prepare("INSERT INTO agents (id, workspace_id, name, department, instructions, public_token, created_at) VALUES (?, 'w', ?, ?, ?, ?, 0)");
  ins.run("a1", "Marco · Direttore", "ceo", "Sei il direttore del team di agenti. Se sai rispondere da solo, rispondi.", "t1");
  ins.run("a2", "Chiara · Copywriter", "marketing", "", "t2");
  ins.run("a4", 'נועה · מנכ"לית', "ceo", "", "t4");
  ins.run("a3", "Lucia · Marketing", "marketing", "Ricevi dal direttore i compiti e restituisci al direttore un riepilogo.", "t3");
  d.close();
  d = openDb(f);
  const rows = d.prepare("SELECT id, name, instructions FROM agents ORDER BY id").all() as { name: string; instructions: string }[];
  expect(rows.map((r) => r.name)).toEqual(["Chiara · Direttrice", "Noemi · Copywriter", "Lucia · Marketing", 'מאיה · מנכ"לית']);
  expect(rows[0].instructions).toBe("Sei Chiara, la direttrice del team di agenti. Se sai rispondere da sola, rispondi.");
  expect(rows[2].instructions).toBe("Ricevi dalla direttrice i compiti e restituisci alla direttrice un riepilogo.");
});
