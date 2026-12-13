import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { saveAgent } from "./modules/agents";
import { companyMapPrompt } from "./modules/companyMap";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('w','עסק','he',0)").run();
saveAgent("w", { name: "מאיה", role: "manager" as const, tools: [], description: "המנכ\"לית", instructions: "", rules: "", widget_enabled: false, greeting: "" });

describe("the CEO knows the whole company", () => {
  it("lists the team, every add-on with its state, what is connected and where things are", () => {
    const p = companyMapPrompt("w");
    expect(p).toContain("מאיה");
    expect(p).toContain("נירית"); // the assistant add-on, even when off
    expect(p).toMatch(/\[(off|coming soon|ON)/);
    expect(p).toContain("/plan");
    expect(p).toContain("WhatsApp line: not set");
  });
});
