import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { speakable } from "./routes/public";
import { workspacePlan } from "./plans";

describe("one answer, voice or text", () => {
  it("a short plain answer can be a voice note; a link, a list or a text to copy can't", () => {
    expect(speakable("בטח, נירית תתקשר אליו מחר בבוקר ותעדכן אותך.")).toBe(true);
    expect(speakable("מפעילים כאן: https://beesness.ai/plan")).toBe(false);
    expect(speakable("הצוות:\n• מאיה\n• נירית")).toBe(false);
    expect(speakable("x".repeat(500))).toBe(false);
  });
});

describe("the platform's admins have everything on", () => {
  it("an admin's business runs as Business, with its add-ons", () => {
    setDb(openDb(":memory:"));
    db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('a','א','he',0), ('b','ב','he',0)").run();
    db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('ua','Boss@Example.com','א','x',0,1), ('ub','user@example.com','ב','x',0,1)").run();
    db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('a','ua','owner'), ('b','ub','owner')").run();
    const before = ENV.adminEmails;
    Object.assign(ENV, { adminEmails: ["boss@example.com"] });
    expect(workspacePlan("a")).toMatchObject({ plan: "business", trial: false });
    expect(workspacePlan("b").plan).not.toBe("business");
    Object.assign(ENV, { adminEmails: before });
  });
});
