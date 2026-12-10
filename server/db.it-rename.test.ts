import { describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { openDb } from "./db";

describe("Italian team rename (Chiara is the director)", () => {
  it("renames an existing Italian team on the next start", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "itren-")), "t.db");
    const d1 = openDb(file);
    d1.prepare("INSERT INTO workspaces (id, name, created_at) VALUES ('w', 'Test', 1)").run();
    const ins = d1.prepare("INSERT INTO agents (id, workspace_id, name, department, instructions, public_token, created_at) VALUES (?,?,?,?,?,?,1)");
    ins.run("a1", "w", "Marco · Direttore", "ceo", "Sei il direttore del team di agenti. Se sai rispondere da solo, rispondi.", "t1");
    ins.run("a2", "w", "Chiara · Copywriter", "marketing", "Scrivi i testi.", "t2");
    ins.run("a3", "w", "Giorgia · Promemoria e conferme", "service", "Ricevi dal direttore i compiti.", "t3");
    d1.close();
    const d2 = openDb(file);
    const rows = d2.prepare("SELECT id, name, instructions FROM agents ORDER BY id").all() as { id: string; name: string; instructions: string }[];
    expect(rows.map((r) => r.name)).toEqual(["Chiara · Direttrice", "Noemi · Copywriter", "Ilaria · Promemoria e conferme"]);
    expect(rows[0].instructions).toBe("Sei Chiara, la direttrice del team di agenti. Se sai rispondere da sola, rispondi.");
    expect(rows[2].instructions).toBe("Ricevi dalla direttrice i compiti.");
    d2.close();
  });
});
