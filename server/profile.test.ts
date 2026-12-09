import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb } from "./db";
import { completeness, emptyProfile, findPlaceholders, profilePrompt, ProfileSchema } from "../shared/profile";
import { searchKnowledge } from "./modules/brain";
import { createApp } from "./index";

setDb(openDb(":memory:"));

describe("profile → prompt", () => {
  it("leaves empty fields out and keeps the owner's words", () => {
    const p = ProfileSchema.parse({
      services: [{ name: "לק ג'ל", price: "120 ₪", duration: "45 דק'" }],
      hours: "א'-ה' 9:00-19:00",
      cancellationPolicy: "עד 12 שעות לפני, בלי חיוב",
      faq: [{ q: "יש חניה?", a: "כן, חינם מאחורי הבניין" }],
      tone: "professional",
    });
    const text = profilePrompt(p);
    expect(text).toContain("- לק ג'ל — 120 ₪ (45 דק')");
    expect(text).toContain("Opening hours: א'-ה' 9:00-19:00");
    expect(text).toContain("Q: יש חניה?\nA: כן, חינם מאחורי הבניין");
    expect(text).toContain("Professional and precise");
    expect(text).not.toContain("Address:");
    expect(profilePrompt(emptyProfile())).toMatch(/^Tone of voice:/);
  });

  it("measures completeness on the fields that matter", () => {
    expect(completeness(emptyProfile(), "").percent).toBe(0);
    const p = ProfileSchema.parse({ hours: "x", phone: "1", services: [{ name: "a", price: "1" }] });
    expect(completeness(p, "").done).toBe(3);
  });

  it("finds [placeholders], hints included", () => {
    expect(findPlaceholders("שעות: [שעות_פעילות]\nCaparra: [caparra, es. 30% del totale]")).toEqual(["שעות_פעילות", "caparra, es. 30% del totale"]);
  });
});

describe("profile API", () => {
  let server: Server;
  let base: string;
  let cookie = "";
  const call = async (path: string, opts: { method?: string; body?: unknown } = {}) => {
    const res = await fetch(base + path, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it("saves the profile, shows it in every agent's prompt, and fills template placeholders everywhere", async () => {
    await call("/api/auth/register", { body: { name: "מיכל", email: "m@test.com", password: "tramonto-verde-42", workspaceName: "הציפורניים של מיכל", locale: "he" } });
    await call("/api/templates/he-beauty/install", { body: {} });

    const before = (await call("/api/profile")).json;
    const tokens = before.placeholders.map((p: { token: string }) => p.token);
    expect(tokens).toContain("שעות_פעילות");
    expect(tokens).toContain("קישור_ביקורת_גוגל");

    const saved = await call("/api/profile", {
      method: "PUT",
      body: { about: "סטודיו לציפורניים בחולון", profile: { hours: "א'-ה' 10:00-20:00", services: [{ name: "לק ג'ל", price: "120 ₪" }], tone: "warm" } },
    });
    expect(saved.status).toBe(200);
    expect(saved.json.completeness.done).toBeGreaterThanOrEqual(2);

    const agents = (await call("/api/agents")).json as { id: string; role: string }[];
    const manager = agents.find((a) => a.role === "manager")!;
    const prompt = (await call(`/api/agents/${manager.id}/prompt`)).json.prompt as string;
    expect(prompt).toContain("Opening hours: א'-ה' 10:00-20:00");
    expect(prompt).toContain("- לק ג'ל — 120 ₪");
    expect(prompt).toContain("handoff_to_human");

    const filled = await call("/api/profile/placeholders", { body: { values: { "שעות_פעילות": "א'-ה' 10:00-20:00", "קישור_ביקורת_גוגל": "https://g.page/r/demo" } } });
    expect(filled.json.changed).toBeGreaterThanOrEqual(2);
    const left = filled.json.placeholders.map((p: { token: string }) => p.token);
    expect(left).not.toContain("שעות_פעילות");
    expect(left).not.toContain("קישור_ביקורת_גוגל");

    // The filled document is searchable with the new text.
    const me = (await call("/api/me")).json.workspace.id;
    const hits = searchKnowledge(me, "g.page");
    expect(hits.some((h) => h.text.includes("https://g.page/r/demo"))).toBe(true);
    expect(hits.every((h) => !h.text.includes("[קישור_ביקורת_גוגל]"))).toBe(true);

    // Without an API key the AI rewrite fails cleanly with a message.
    const compile = await call("/api/profile/compile", { body: {} });
    if (!process.env.ANTHROPIC_API_KEY) expect(compile.status).toBeGreaterThanOrEqual(400);
  });
});
