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
const { checkAnswer, finishOnboarding, startFinish, finishStatus, finishDone, resumeFinishes, retryFinish } = await import("./modules/onboarding");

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

  it("builds in the background: leaving the screen doesn't stop it, and asking again finds the result", async () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, created_at, trial_ends_at) VALUES ('bg','x','he',0, 9e15)").run();
    const input = { answers: [{ q: "מה העסק?", a: "סטודיו לפילאטיס" }], phone: "", website: "" };
    const first = startFinish("bg", input);
    expect(first.status).toBe("running");
    // Asking twice (a second tap, or the screen coming back) joins the same building.
    expect(startFinish("bg", input).status).toBe("running");
    await finishDone("bg");
    const s = finishStatus("bg");
    expect(s.status).toBe("done");
    expect(s.result.name).toBe("סטודיו גב");
    expect(startFinish("bg", input).status).toBe("done");
  });

  it("a restart in the middle starts the building again from the kept answers", async () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, created_at, trial_ends_at) VALUES ('rs','x','he',0, 9e15)").run();
    db().prepare("INSERT INTO onboarding_jobs (workspace_id, status, input, started_at) VALUES ('rs','running',?,1)").run(JSON.stringify({ answers: [{ q: "מה העסק?", a: "פילאטיס" }], phone: "", website: "" }));
    expect(resumeFinishes()).toBe(1);
    await finishDone("rs");
    expect(finishStatus("rs").status).toBe("done");
  });

  it("a failed building can be tried again without the answers on the screen", async () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, created_at, trial_ends_at) VALUES ('fl','x','he',0, 9e15)").run();
    db().prepare("INSERT INTO onboarding_jobs (workspace_id, status, input, started_at) VALUES ('fl','failed',?,1)").run(JSON.stringify({ answers: [{ q: "מה העסק?", a: "פילאטיס" }], phone: "", website: "" }));
    expect(retryFinish("fl").status).toBe("running");
    await finishDone("fl");
    expect(finishStatus("fl").status).toBe("done");
  });

  it("Maya's hello is kept as the team's own words: the owner's first answer is acted on, not held back as somebody else's", async () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, created_at, trial_ends_at) VALUES ('hi','x','he',0, 9e15)").run();
    db().prepare("INSERT INTO owner_phone_verified (phone, workspace_id, at) VALUES ('+972501112233','hi',1)").run();
    const { ENV } = await import("./env"), was = { ...ENV }, sent: string[] = [];
    Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+14155238886" });
    vi.stubGlobal("fetch", vi.fn(async (_url: string, o: { body: unknown }) => (sent.push(new URLSearchParams(String(o.body)).get("Body") ?? ""), new Response(JSON.stringify({ sid: "SM1" }), { status: 201 }))));
    try {
      startFinish("hi", { answers: [{ q: "מה העסק?", a: "סטודיו לפילאטיס" }], phone: "050-1112233", website: "" });
      await finishDone("hi");
    } finally {
      vi.unstubAllGlobals();
      Object.assign(ENV, was);
    }
    const { OUTSIDE_NOTICE } = await import("./modules/agents");
    const kept = db().prepare("SELECT m.role, m.author, m.content FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.workspace_id = 'hi' AND c.channel = 'owner_whatsapp' ORDER BY m.id").all() as { role: string; author: string | null; content: string }[];
    expect(sent).toHaveLength(1);
    expect(kept.map((m) => [m.role, m.author === OUTSIDE_NOTICE])).toEqual([["user", false], ["assistant", false]]);
    expect(JSON.parse(kept[1].content)[0].text).toBe(sent[0]);
  });

  it("promises a WhatsApp only to a number this business verified, never to a typed one", async () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, created_at, trial_ends_at) VALUES ('tl','x','he',0, 9e15)").run();
    startFinish("tl", { answers: [{ q: "מה העסק?", a: "פילאטיס" }], phone: "050-7654321", website: "" });
    await finishDone("tl");
    expect(finishStatus("tl").tell).not.toBe("wa");
  });
});
