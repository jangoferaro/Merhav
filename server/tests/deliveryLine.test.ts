import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dline-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../env");
ENV.dataDir = tmp;
const { openDb, setDb, db } = await import("../db");
setDb(openDb(path.join(tmp, "t.db")));
const { deliveryLine } = await import("../modules/design/deliveryLine");

const ws = (loc: string) => {
  const id = `w_${loc}_${Math.random().toString(36).slice(2, 8)}`;
  db().prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(id, "B", "", loc, Date.now(), "{}");
  return id;
};
const piece = (w: string, id: string, format: string, at: number) =>
  db().prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, idem, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)").run(id, w, "a", format, "{}", "draft", id, at, at);
const job = (w: string, id: string, status: string, selected: string, pieces: string[], format: string, at: number) =>
  db().prepare("INSERT INTO ad_jobs (id, workspace_id, kind, status, request, media_id, brief, phases, delivery, selected, pieces, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id, w, "adapt", status, "r", "", "{}", "[]", JSON.stringify({ format }), selected, JSON.stringify(pieces), at, at);

describe("V2 run 3: the owner's line of what this turn delivered is written from the records", () => {
  it("no design work in the turn: no line", () => {
    expect(deliveryLine(ws("he"), Date.now() - 1000)).toBe("");
  });
  it("Italian follow-up of run 3: renders and no job delivered them: nothing is called delivered", () => {
    const w = ws("it");
    const t0 = Date.now() - 1000;
    piece(w, "p1", "portrait", t0 + 10);
    piece(w, "p2", "story", t0 + 20);
    const line = deliveryLine(w, t0);
    expect(line).toContain("Aggiornamento dal sistema:"); // the Italian review's wording, on for everyone (switch separation)
    expect(line).toContain("non consegnato");
    expect(line).toContain("Nessun lavoro è stato consegnato");
  });
  it("a delivered draft and an undelivered other format are told apart (Hebrew)", () => {
    const w = ws("he");
    const t0 = Date.now() - 1000;
    piece(w, "a1", "story", t0 + 10);
    piece(w, "a2", "story", t0 + 20);
    piece(w, "b1", "portrait", t0 + 30);
    job(w, "j1", "not_ready", "a2", ["a1", "a2"], "story", t0 + 40);
    const line = deliveryLine(w, t0);
    expect(line).toContain("סטורי (9:16): נמסר כטיוטה");
    expect(line).toContain("לא נמסר");
    expect(line).not.toContain("שום עבודה לא נמסרה");
  });
});
