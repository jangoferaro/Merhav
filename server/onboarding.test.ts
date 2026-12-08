import { describe, expect, it, vi } from "vitest";

vi.mock("./llm", async (orig) => {
  const real = (await orig()) as object;
  return {
    ...real,
    generateStructured: vi.fn(async (o: { feature: string; prompt: string }) =>
      o.prompt.includes("Templates:")
        ? { businessName: "סטודיו גב", about: "סטודיו לפילאטיס בחיפה.", services: [{ name: "שיעור קבוצתי", price: "80 ₪", notes: "" }], address: "הנביאים 12 חיפה", serviceArea: "", hours: "א-ה 8-20", tone: "warm", template: "he-fitness" }
        : o.prompt.includes("A: עסק") ? { clear: false, followup: "מה בדיוק אתם מוכרים? (למשל: תספורות)" } : { clear: true, followup: "ignored" }
    ),
  };
});

const { openDb, setDb, db } = await import("./db");
const { checkAnswer, finishOnboarding } = await import("./modules/onboarding");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at, trial_ends_at) VALUES ('o','העסק של טל','he',0, 9e15)").run();

describe("first questions", () => {
  it("asks one simple follow-up only for a vague answer", async () => {
    expect(await checkAnswer("o", "מה העסק?", "עסק", [])).toEqual({ clear: false, followup: "מה בדיוק אתם מוכרים? (למשל: תספורות)" });
    expect(await checkAnswer("o", "מה העסק?", "סטודיו לפילאטיס", [])).toEqual({ clear: true, followup: "" });
  });

  it("builds the profile, the team and the fitting template from the answers", async () => {
    const r = await finishOnboarding("o", [{ q: "מה העסק?", a: "סטודיו לפילאטיס בחיפה" }], "050-1234567");
    expect(r.name).toBe("סטודיו גב");
    expect(r.team).toBe(true);
    expect(r.template).not.toBe("");
    expect(r.phone).toBe(true);
    expect(r.agents).toBeGreaterThan(5);
    const w = db().prepare("SELECT name, business_description, profile, owner_whatsapp, onboarded_at FROM workspaces WHERE id = 'o'").get() as Record<string, string>;
    expect(w.name).toBe("סטודיו גב");
    expect(w.owner_whatsapp).toBe("+972501234567");
    expect(JSON.parse(w.profile).services[0].name).toBe("שיעור קבוצתי");
    expect(w.onboarded_at).not.toBeNull();
  });
});
