import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { isAfterHours, workspaceResults } from "./modules/results";
import { normalizeSpec, type AppSpec } from "../shared/appSpec";

setDb(openDb(":memory:"));

describe("after-hours", () => {
  // 2026-12-07 is a Monday. Israel is UTC+2 in December, Italy UTC+1.
  const at = (iso: string) => Date.parse(iso);
  it("uses the market's time zone and closed days", () => {
    expect(isAfterHours(at("2026-12-07T08:00:00Z"), "he")).toBe(false); // 10:00 Mon in Israel
    expect(isAfterHours(at("2026-12-07T19:30:00Z"), "he")).toBe(true); // 21:30
    expect(isAfterHours(at("2026-12-11T13:00:00Z"), "he")).toBe(true); // Friday 15:00
    expect(isAfterHours(at("2026-12-12T09:00:00Z"), "he")).toBe(true); // Saturday
    expect(isAfterHours(at("2026-12-13T09:00:00Z"), "he")).toBe(false); // Sunday is a work day in Israel
    expect(isAfterHours(at("2026-12-13T09:00:00Z"), "it")).toBe(false); // Sunday 10:00 in Rome: hospitality is open
    expect(isAfterHours(at("2026-12-07T07:30:00Z"), "it")).toBe(true); // 08:30 in Rome
    expect(isAfterHours(at("2026-12-07T19:30:00Z"), "it")).toBe(true); // 20:30 in Rome
  });
});

describe("workspace results", () => {
  it("counts what came in by itself, compares periods and adds up value", () => {
    const d = db();
    const t = Date.parse("2026-12-07T12:00:00Z");
    const day = 864e5;
    d.prepare("INSERT INTO workspaces (id, name, created_at) VALUES ('w','x',0)").run();
    const spec: AppSpec = normalizeSpec({
      name: "CRM", description: "", color: "#123456", publicIntro: "",
      entities: [{ key: "leads", name: "לידים", singular: "ליד", icon: "", boardField: "", publicForm: true, fields: [
        { key: "name", label: "שם", type: "text", required: true, options: [], showInList: true },
        { key: "budget", label: "תקציב", type: "currency", required: false, options: [], showInList: true },
      ] }],
    });
    d.prepare("INSERT INTO apps (id, workspace_id, slug, name, spec, created_at, updated_at) VALUES ('a','w','s','CRM',?,0,0)").run(JSON.stringify(spec));
    const rec = (by: string, when: number, budget?: number) =>
      d.prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)")
        .run(Math.random().toString(36), "a", "w", "leads", JSON.stringify({ name: "x", budget }), by, when, when);
    rec("public_form", t - 2 * day, 1000);
    rec("סוכן נוי", t - 3 * day, 500);
    rec("user", t - 1 * day, 99999); // typed by the owner: not counted
    rec("public_form", t - 40 * day); // previous period
    const conv = (id: string, channel: string, when: number, answered = true) => {
      d.prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, created_at, updated_at) VALUES (?,?,NULL,'agent',?,?,?)").run(id, "w", channel, when, when);
      d.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)").run(id, "user", '"hi"', when);
      if (answered) d.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)").run(id, "assistant", "[]", when);
    };
    conv("c1", "widget", t - 1 * day);
    conv("c2", "whatsapp", Date.parse("2026-12-05T20:00:00Z")); // Saturday night in Israel
    conv("c3", "web", t - 1 * day); // the owner testing: not a customer
    conv("c4", "widget", t - 1 * day, false); // never answered: not counted
    d.prepare("INSERT INTO outbox (workspace_id, channel, recipient, body, status, created_at) VALUES ('w','whatsapp','1','b','sent',?), ('w','email','2','b','pending',?)").run(t - day, t - day);

    const r = workspaceResults("w", 30, t);
    expect(r.current).toMatchObject({
      conversations: 2,
      byChannel: { widget: 1, whatsapp: 1, email: 0 },
      formSubmissions: 1,
      inquiries: 3,
      recordsCreatedAutomatically: 2,
      value: 1500,
      messagesPrepared: 2,
      messagesSent: 1,
      afterHours: 2, // the WhatsApp chat on Saturday night and the form sent on Saturday (Dec 5)
      minutesSaved: 2 * 4 + 2 * 3,
    });
    expect(r.previous.formSubmissions).toBe(1);
    expect(r.daily).toHaveLength(30);
    expect(r.daily.reduce((s, x) => s + x.inquiries, 0)).toBe(3);
  });
});
