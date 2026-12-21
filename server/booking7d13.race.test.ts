/**
 * 7D.13-B: double booking is impossible across processes too. Six separate Node processes open the same
 * database file and book the same staff member at the same instant; the check-and-insert runs in an
 * IMMEDIATE transaction, so exactly one wins. Then six more for "anyone" with two staff: exactly two win.
 */
import { describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { openDb, setDb, db } from "./db";
import * as booking from "./modules/booking";
import * as sched from "./modules/schedule";

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, "..");

describe("7D.13-B cross-process concurrency", () => {
  it("six processes, one staff member, one instant: exactly one booking; six for anyone with two staff: exactly two", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "race7d13-"));
    const file = path.join(dir, "race.db");
    setDb(openDb(file));
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','Race','he','business',0)").run();
    const all = [0, 1, 2, 3, 4, 5, 6].map(() => [{ start: "08:00", end: "20:00" }]);
    sched.saveStaff("w", { name: "A", weekly: all });
    sched.saveStaff("w", { name: "B", weekly: all });
    sched.saveService("w", { name: "Race", minutes: 60 });
    booking.saveBookingSettings("w", { ...booking.getBookingSettings("w").settings, enabled: true, minNoticeHours: 0, maxDaysAhead: 60, weekly: all });
    const d = new Date(Date.now() + 5 * 864e5);
    const date = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    const race = async (time: string, staff: string) => {
      const startAt = Date.now() + 6000;
      const outs = await Promise.all(
        [...Array(6)].map((_, n) =>
          run(process.execPath, ["--import", "tsx", path.join(root, "server/booking7d13.race.ts"), file, "w", date, time, `P${n}`, `+97252111000${n}`, String(startAt), staff], { cwd: root, env: { ...process.env }, timeout: 60000 }).then((r) => r.stdout.trim())
        )
      );
      return outs;
    };
    const one = await race("10:00", "A");
    expect(one.filter((x) => x.startsWith("BOOKED"))).toHaveLength(1);
    expect(one.filter((x) => x.startsWith("REFUSED"))).toHaveLength(5);
    const two = await race("14:00", "");
    expect(two.filter((x) => x.startsWith("BOOKED"))).toHaveLength(2);
    const rows = db().prepare("SELECT starts_at, staff_id FROM bookings WHERE workspace_id = 'w' AND status IN ('confirmed','pending') ORDER BY starts_at").all() as { staff_id: string }[];
    expect(rows).toHaveLength(3);
    expect(new Set(rows.slice(1).map((r) => r.staff_id)).size).toBe(2);
    if (process.env.FLOWS_EVIDENCE === "1") fs.writeFileSync(path.join(root, "docs/agents-audit/7d13/B/evidence/concurrency-processes.json"), JSON.stringify({ date, sameStaff: one, anyStaff: two, rows }, null, 2));
    fs.rmSync(dir, { recursive: true, force: true });
  }, 120000);
});
