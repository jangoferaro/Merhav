import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { db, openDb, setDb } from "./db";

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bk-")), "app.db");
setDb(openDb(file));
const { dueBackup, lastBackup, backupHealth, backupDir, verifyCopy } = await import("./modules/backup");

describe("daily backup", () => {
  it("writes a clean copy, opens it as a restore would, and keeps only the newest three", async () => {
    fs.rmSync(backupDir(), { recursive: true, force: true });
    const d = db();
    for (let i = 0; i < 20; i++) d.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,'he','free',1)").run(`w${i}`, `עסק ${i}`);
    expect(backupHealth()).toBe("none");

    const day = Date.UTC(2026, 11, 1, 3);
    await dueBackup(day);
    const l = lastBackup()!;
    expect(l.ok).toBe(true);
    expect(l.file).toBe("platform-2026-12-01.db");
    expect(backupHealth(day + 3600e3)).toBe("ok");
    expect(backupHealth(day + 49 * 3600e3)).toBe("stale");

    // The copy really holds the data.
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    const copy = new DatabaseSync(path.join(backupDir(), l.file), { readOnly: true });
    expect((copy.prepare("SELECT count(*) AS n FROM workspaces").get() as { n: number }).n).toBe(20);
    copy.close();

    // Not again the same day.
    await dueBackup(day + 3600e3);
    expect(lastBackup()!.at).toBe(day);

    for (let k = 1; k <= 4; k++) await dueBackup(day + k * 86400e3);
    expect(fs.readdirSync(backupDir()).sort()).toEqual(["platform-2026-12-03.db", "platform-2026-12-04.db", "platform-2026-12-05.db"]);
  });

  it("refuses a copy that is broken or missing most of the data", () => {
    const bad = path.join(backupDir(), "broken.db");
    fs.writeFileSync(bad, "not a database");
    expect(() => verifyCopy(bad)).toThrow();
    const empty = path.join(backupDir(), "empty.db");
    fs.rmSync(empty, { force: true });
    openDb(empty).close();
    expect(verifyCopy(empty)).toMatch(/workspaces: 0 rows/);
  });
});
