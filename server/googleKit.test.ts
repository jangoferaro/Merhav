import { describe, expect, it, vi } from "vitest";

vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async () => ({
    name: "מספרת דני",
    category: "מספרה",
    moreCategories: ["ספר"],
    description: "מספרה שכונתית לגברים ולילדים.",
    services: ["תספורת גברים"],
    firstPost: "פתחנו את הכרטיס בגוגל!",
    photos: ["הכניסה מהרחוב"],
  })),
}));

const { openDb, setDb, db } = await import("./db");
const { ENV } = await import("./env");
const k = await import("./modules/googleKit");
const { ownerTools } = await import("./modules/ownerTools");
const { channelsPrompt } = await import("./modules/social");

Object.assign(ENV, { publicUrl: "https://beesness.ai" });
setDb(openDb(":memory:"));
db()
  .prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, site_slug, site_enabled, profile) VALUES ('w','מספרת דני','he','business',0,'danny',1,?)")
  .run(JSON.stringify({ phone: "052-1234567", hours: "א-ה 9:00-19:00", address: "הרצל 5, חיפה" }));

describe("Google kit", () => {
  it("prepares every field from the business's own details, with its page as the website", async () => {
    expect(k.googleKitNeeded("w")).toBe(true);
    const kit = await k.makeGoogleKit("w");
    expect(kit).toMatchObject({ name: "מספרת דני", category: "מספרה", phone: "052-1234567", hours: "א-ה 9:00-19:00", address: "הרצל 5, חיפה", website: "https://beesness.ai/p/danny" });
    expect(k.getGoogleKit("w")?.name).toBe("מספרת דני");
  });

  it("the CEO offers it when there's no Google profile, and gives the owner the link", async () => {
    expect(await channelsPrompt("w")).toContain("google_kit");
    const tool = ownerTools("w").find((t) => t.name === "google_kit")! as unknown as { run: (a: object) => Promise<string> };
    expect(await tool.run({})).toContain("https://beesness.ai/google-kit");
  });

  it("isn't needed once a Google profile is connected", async () => {
    db().prepare("INSERT INTO gbp_location (workspace_id, account, location, title, updated_at) VALUES ('w','a','l','מספרת דני',0)").run();
    expect(k.googleKitNeeded("w")).toBe(false);
    expect(await channelsPrompt("w")).not.toContain("google_kit");
  });
});
