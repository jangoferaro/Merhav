/** Release 2026-12-21: existing Italian businesses move to language rule v2; their own instructions are untouched. */
import { describe, expect, it } from "vitest";

const { openDb, setDb, db } = await import("../db");
const { applyItalianLanguageRule, rollbackItalianLanguageRule } = await import("./releaseItLanguage");
const { languageRuleFor } = await import("./coreTexts");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, core_texts) VALUES ('it1','Salone Anna','it','business',0,'{}'), ('it2','Bar Luca','it','business',0,'{\"languageRule\":2}'), ('he1','מספרת דנה','he','business',0,'{}')").run();
db().prepare("INSERT INTO agents (id, workspace_id, name, role, instructions, created_at, public_token) VALUES ('a1','it1','Giulia','reception','Dai sempre del Lei. Mai sconti al telefono.',0,'tok-a1')").run();
const hebrew = /[\u0590-\u05FF]/;

describe("Italian language rule v2 for existing businesses", () => {
  it("before: the Hebrew clause reaches the Italian business on v1", () => {
    expect(languageRuleFor("it1", "it")).toMatch(hebrew);
  });
  it("after: no Hebrew; the agent's own instructions, a v2 business and a Hebrew business unchanged", () => {
    expect(applyItalianLanguageRule()).toBe(1);
    expect(languageRuleFor("it1", "it")).not.toMatch(hebrew);
    expect(languageRuleFor("it1", "it")).toMatch(/When writing Italian/);
    expect((db().prepare("SELECT instructions FROM agents WHERE id = 'a1'").get() as { instructions: string }).instructions).toBe("Dai sempre del Lei. Mai sconti al telefono.");
    expect((db().prepare("SELECT core_texts FROM workspaces WHERE id = 'he1'").get() as { core_texts: string }).core_texts).toBe("{}");
    expect(applyItalianLanguageRule()).toBe(0); // once
  });
  it("rollback puts it back exactly", () => {
    expect(rollbackItalianLanguageRule()).toEqual({ restored: 1, changedAfter: 0 });
    expect((db().prepare("SELECT core_texts FROM workspaces WHERE id = 'it1'").get() as { core_texts: string }).core_texts).toBe("{}");
    expect(languageRuleFor("it1", "it")).toMatch(hebrew);
  });
});
