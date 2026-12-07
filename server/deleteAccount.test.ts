import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { createUserWithWorkspace } from "./auth";
import { saveAgent } from "./modules/agents";
import { deleteWorkspace } from "./modules/deleteAccount";

setDb(openDb(":memory:"));

describe("delete account", () => {
  it("removes the business, its data and the owner's account, and leaves others alone", () => {
    const a = createUserWithWorkspace("a@x.com", "A", "password123", "עסק א");
    const b = createUserWithWorkspace("b@x.com", "B", "password123", "עסק ב");
    saveAgent(a.workspaceId, { name: "x", role: "manager", tools: [], description: "", instructions: "", rules: "", widget_enabled: true, greeting: "" });
    saveAgent(b.workspaceId, { name: "y", role: "manager", tools: [], description: "", instructions: "", rules: "", widget_enabled: true, greeting: "" });
    deleteWorkspace(a.workspaceId, a.userId);
    const n = (sql: string, ...p: string[]) => (db().prepare(sql).get(...p) as { n: number }).n;
    expect(n("SELECT count(*) AS n FROM workspaces WHERE id = ?", a.workspaceId)).toBe(0);
    expect(n("SELECT count(*) AS n FROM agents WHERE workspace_id = ?", a.workspaceId)).toBe(0);
    expect(n("SELECT count(*) AS n FROM users WHERE id = ?", a.userId)).toBe(0);
    expect(n("SELECT count(*) AS n FROM agents WHERE workspace_id = ?", b.workspaceId)).toBe(1);
    expect(n("SELECT count(*) AS n FROM users WHERE id = ?", b.userId)).toBe(1);
  });
});
