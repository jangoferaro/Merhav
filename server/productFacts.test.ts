import { describe, expect, it } from "vitest";

const { openDb, setDb, db } = await import("./db");
const { ENV } = await import("./env");
const { productFacts, productFactsPrompt } = await import("./modules/productFacts");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('a','BEESNESS','he',0), ('o','מספרה','he',0)").run();
db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('ua','boss@x.co','טל','x',0,1), ('uo','o@x.co','דני','x',0,1)").run();
db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('a','ua','owner'), ('o','uo','owner')").run();

describe("the product, exactly", () => {
  it("lists the real plans, prices and add-ons, and marks what isn't sold yet", () => {
    const f = productFacts();
    expect(f).toContain("₪399");
    expect(f).toContain("₪49");
    expect(f).toMatch(/פגישת וידאו עם מאיה.*לא למכור/);
  });

  it("goes only to the business that sells the platform (its owner is an admin)", () => {
    Object.assign(ENV, { adminEmails: ["boss@x.co"] });
    expect(productFactsPrompt("a")).toContain("sells the BEESNESS.ai platform");
    expect(productFactsPrompt("o")).toBe("");
  });
});
