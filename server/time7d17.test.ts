/**
 * 7D.17 N3: time in the business's own zone (Israel Asia/Jerusalem, Italy Europe/Rome). Storage stays UTC; what agents
 * read and the calendar arithmetic are local. Summer and winter time, the DST change days (Israel: Friday before the
 * last Sunday of March, last Sunday of October; Italy: last Sunday of March and October), midnight, week and month
 * boundaries, and a server whose own TZ is UTC or something else entirely.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("./db");
const { nowLine, NOW_LINE_RE, localStamp, localDay, utcOffsetLabel, weekStartOf } = await import("../shared/time");
const { fmtDateTime, fmtShortDateTime, fmtDay } = await import("../shared/i18n");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','סטודיו','he','business',0), ('it1','Studio','it','business',0)").run();

const IL = "Asia/Jerusalem";
const IT = "Europe/Rome";
const T = (iso: string) => Date.parse(iso);
const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
  vi.useRealTimers();
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

/** Runs the same check with the server's own clock zone set to each of these. */
const SERVER_ZONES = ["UTC", "America/New_York", "Pacific/Kiritimati", "Asia/Tokyo"];
const inEveryServerZone = (fn: () => void) => {
  for (const z of SERVER_ZONES) {
    process.env.TZ = z;
    fn();
  }
};

describe("shared/time: local calendar and clock, whatever the server's zone", () => {
  it("winter and summer offsets in both markets", () =>
    inEveryServerZone(() => {
      expect(utcOffsetLabel(T("2026-12-18T12:00:00Z"), IL)).toBe("UTC+02:00");
      expect(utcOffsetLabel(T("2026-07-01T12:00:00Z"), IL)).toBe("UTC+03:00");
      expect(utcOffsetLabel(T("2026-12-18T12:00:00Z"), IT)).toBe("UTC+01:00");
      expect(utcOffsetLabel(T("2026-07-01T12:00:00Z"), IT)).toBe("UTC+02:00");
    }));

  it("Israel's summer time starts on Friday 27.3.2026 and ends on Sunday 25.10.2026 (02:00 local)", () =>
    inEveryServerZone(() => {
      expect(localStamp(T("2026-03-26T23:59:00Z"), IL)).toBe("2026-03-27 01:59"); // +2
      expect(localStamp(T("2026-03-27T00:00:00Z"), IL)).toBe("2026-03-27 03:00"); // 02:00 → 03:00
      expect(localStamp(T("2026-10-24T22:59:00Z"), IL)).toBe("2026-10-25 01:59"); // +3
      expect(localStamp(T("2026-10-24T23:00:00Z"), IL)).toBe("2026-10-25 01:00"); // back to +2
      // Italy is still on winter time that Friday and Saturday in March.
      expect(localStamp(T("2026-03-27T12:00:00Z"), IT)).toBe("2026-03-27 13:00");
    }));

  it("Italy's summer time starts and ends on the last Sunday of March / October (29.3, 25.10.2026)", () =>
    inEveryServerZone(() => {
      expect(localStamp(T("2026-03-29T00:59:00Z"), IT)).toBe("2026-03-29 01:59");
      expect(localStamp(T("2026-03-29T01:00:00Z"), IT)).toBe("2026-03-29 03:00");
      expect(localStamp(T("2026-10-25T00:59:00Z"), IT)).toBe("2026-10-25 02:59");
      expect(localStamp(T("2026-10-25T01:00:00Z"), IT)).toBe("2026-10-25 02:00");
    }));

  it("crossing midnight: late evening UTC is already tomorrow in Israel, still today in Italy", () =>
    inEveryServerZone(() => {
      const t = T("2026-12-18T22:30:00Z");
      expect(localDay(t, IL)).toBe("2026-12-19");
      expect(localDay(t, IT)).toBe("2026-12-18");
      expect(new Date(t).toISOString().slice(0, 10)).toBe("2026-12-18"); // what the product used to tell the agents
    }));

  it("month and year boundaries", () =>
    inEveryServerZone(() => {
      expect(localStamp(T("2026-10-31T22:30:00Z"), IL)).toBe("2026-11-01 00:30");
      expect(localStamp(T("2026-10-31T22:30:00Z"), IT)).toBe("2026-10-31 23:30");
      expect(localStamp(T("2026-12-31T23:30:00Z"), IT)).toBe("2027-01-01 00:30");
      expect(localStamp(T("2026-12-31T22:15:00Z"), IL)).toBe("2027-01-01 00:15");
    }));

  it("weeks start on Sunday in Israel and Monday in Italy, across month and year ends", () =>
    inEveryServerZone(() => {
      expect(weekStartOf("2026-12-18", "he")).toBe("2026-12-13");
      expect(weekStartOf("2026-12-18", "it")).toBe("2026-12-14");
      expect(weekStartOf("2026-12-20", "he")).toBe("2026-12-20"); // Sunday starts its own week in Israel
      expect(weekStartOf("2026-12-20", "it")).toBe("2026-12-14"); // and ends the week in Italy
      expect(weekStartOf("2027-01-01", "he")).toBe("2026-12-27");
      expect(weekStartOf("2027-01-01", "it")).toBe("2026-12-28");
      expect(weekStartOf("2026-03-01", "it")).toBe("2026-02-23");
    }));

  it("the agent's sentence: local weekday, date, zone with offset, hour, the market's week start", () =>
    inEveryServerZone(() => {
      const t = T("2026-12-18T22:30:00Z");
      expect(nowLine("he", t)).toBe(
        "Today is Saturday 2026-12-19, local time zone Asia/Jerusalem (UTC+02:00); the local time now is between 00:00 and 01:00. The week here starts on Sunday. Dates and times from your tools are local unless they end in Z (UTC): convert those to local time before you quote them."
      );
      expect(nowLine("it", t)).toMatch(/^Today is Friday 2026-12-18, local time zone Europe\/Rome \(UTC\+01:00\); the local time now is between 23:00 and 00:00\. The week here starts on Monday\./);
      expect(nowLine("he", T("2026-07-01T12:09:00Z"))).toContain("Wednesday 2026-07-01, local time zone Asia/Jerusalem (UTC+03:00); the local time now is between 15:00 and 16:00");
      expect(nowLine("it", T("2026-07-01T12:09:00Z"))).toContain("(UTC+02:00); the local time now is between 14:00 and 15:00");
      expect(NOW_LINE_RE.test(nowLine("he", t))).toBe(true);
      expect(NOW_LINE_RE.test(nowLine("it", t))).toBe(true);
    }));

  it("the owner's screens: date-times and days in the business's zone, not the browser's or the server's", () =>
    inEveryServerZone(() => {
      const t = T("2026-12-18T22:30:00Z");
      expect(fmtDateTime("he", t)).toMatch(/19/);
      expect(fmtDateTime("he", t)).toMatch(/00:30/);
      expect(fmtDateTime("it", t)).toMatch(/18/);
      expect(fmtDateTime("it", t)).toMatch(/23:30/);
      expect(fmtShortDateTime("he", t)).toMatch(/19\.12\.2026, 0?0:30/);
      // A record's own local values (a date field, a datetime-local field) are shown as written.
      expect(fmtDay("he", "2026-12-19")).toBe(new Date(Date.UTC(2026, 11, 19)).toLocaleDateString("he-IL", { timeZone: "UTC" }));
      expect(fmtShortDateTime("it", "2026-12-19T09:30")).toMatch(/09:30/);
      expect(fmtShortDateTime("it", "2026-12-19T09:30")).toMatch(/19/);
    }));
});

describe("what agents are told: local date and time with the zone", () => {
  const setNow = (iso: string) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(iso));
  };

  it("the system prompt says the local weekday, date, zone and hour (not the UTC date)", async () => {
    const { installTeam } = await import("./modules/team");
    installTeam("he1");
    installTeam("it1");
    const { listAgents, buildSystemPrompt, todayLine } = await import("./modules/agents");
    setNow("2026-12-18T22:30:00Z");
    for (const z of SERVER_ZONES) {
      process.env.TZ = z;
      const he = buildSystemPrompt(listAgents("he1")[0], "web", []);
      expect(he).toContain("Today is Saturday 2026-12-19, local time zone Asia/Jerusalem (UTC+02:00)");
      expect(he).not.toContain("Today is 2026-12-18.");
      const it_ = buildSystemPrompt(listAgents("it1")[0], "whatsapp", []);
      expect(it_).toContain("Today is Friday 2026-12-18, local time zone Europe/Rome (UTC+01:00); the local time now is between 23:00 and 00:00.");
      // The split tail (CACHE_SPLIT=1) carries the same sentence, per workspace.
      expect(todayLine("he1")).toBe(nowLine("he", Date.now()));
      // Without the date the prompt has no time in it at all (the cached part).
      expect(buildSystemPrompt(listAgents("he1")[0], "web", [], true)).not.toMatch(/Today is|\d{4}-\d{2}-\d{2}/);
    }
  });

  it("a returning customer's booking is shown at its local time (11:00 in Israel, not 09:00 UTC)", async () => {
    const { customerContext } = await import("./modules/memory");
    db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, status, created_at) VALUES ('rb1','he1','תספורת','רונית','+972521119001',?,?,'confirmed',0)").run(T("2026-12-20T09:00:00Z"), T("2026-12-20T09:45:00Z"));
    db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, status, created_at) VALUES ('rb2','it1','Taglio','Giulia','+393331119001',?,?,'confirmed',0)").run(T("2026-07-20T09:00:00Z"), T("2026-07-20T09:45:00Z"));
    inEveryServerZone(() => {
      expect(customerContext("he1", "whatsapp:+972521119001")).toContain("Booking: 2026-12-20 11:00 תספורת (confirmed)");
      expect(customerContext("it1", "whatsapp:+393331119001")).toContain("Booking: 2026-07-20 11:00 Taglio (confirmed)");
    });
  });

  it("a hand-off is stamped with the local time (15:09, not 13:09 UTC)", async () => {
    const { listServiceCases } = await import("./modules/serviceCases");
    setNow("2026-12-18T14:00:00Z");
    const at = T("2026-12-18T13:09:00Z");
    db().prepare("INSERT INTO conversations (id, workspace_id, kind, channel, external_id, title, created_at, updated_at) VALUES ('hc1','he1','agent','whatsapp','whatsapp:+972521119002','',?,?)").run(at, at);
    db().prepare("UPDATE conversations SET mode = 'human', handoff_summary = 'כועסת', handoff_at = ? WHERE id = 'hc1'").run(at);
    db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES ('hc1','user',?,?)").run(JSON.stringify("איפה התור שלי"), T("2026-12-18T13:05:00Z"));
    for (const z of SERVER_ZONES) {
      process.env.TZ = z;
      const c = listServiceCases("he1", { state: "all" }).find((x) => x.conversation === "hc1")!;
      expect(c.handed_off_at).toBe("2026-12-18 15:09");
      expect(c.last_at).toBe("2026-12-18 15:05");
    }
  });

  it("the CEO's customer cards give local days (a visit at 00:30 Israel time is that day, not the day before)", async () => {
    const { cardForAgent } = await import("./modules/customers");
    const t = T("2026-12-18T22:30:00Z");
    const card = { phone: "+972521119003", name: "x", visits: 1, noShows: 0, firstSeen: t, firstVisit: t, lastVisit: t, nextVisit: T("2026-12-31T22:30:00Z"), lastContact: t, chats: 0, calls: 0, invoices: 0, spent: 0, services: [], onList: null };
    inEveryServerZone(() => {
      const he = cardForAgent(card, t + 864e5, "he1");
      expect(he.lastVisit).toBe("2026-12-19");
      expect(he.nextVisit).toBe("2027-01-01");
      expect(cardForAgent(card, t + 864e5, "it1").lastVisit).toBe("2026-12-18");
    });
  });

  it("the plan's renewal day is the business's local day", async () => {
    // Signed up at 00:30 Israel time on 19.11 (22:30 UTC on 18.11): the month renews on 19.12 local, not 18.12.
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he2','x','he','business',?)").run(T("2026-11-18T22:30:00Z"));
    const { planRenewsDay } = await import("./modules/ownerTools");
    setNow("2026-12-01T10:00:00Z");
    for (const z of SERVER_ZONES) {
      process.env.TZ = z;
      expect(await planRenewsDay("he2")).toBe("2026-12-19");
    }
  });

  it("the routine pre-check counts stays by the business's local dates", async () => {
    const { routineSkip } = await import("./modules/economy/routinePrecheck");
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he3','x','he','business',0)").run();
    db().prepare("INSERT INTO booking_settings (workspace_id, settings, public_token) VALUES ('he3', ?, 'tok-he3')").run(JSON.stringify({ reminders: true }));
    db().prepare("INSERT INTO stays (id, workspace_id, unit_id, guest_name, phone, email, adults, children, check_in, check_out, status, source, conversation_id, notes, created_at, updated_at) VALUES ('s1','he3','u1','g','+972500000000','',2,0,'2026-12-20','2026-12-22','confirmed','owner',NULL,'',0,0)").run();
    // 00:30 on 18.12 in Israel (22:30 UTC on 17.12): the next two local days reach 20.12, where a guest checks in.
    inEveryServerZone(() => expect(routineSkip("he3", "reminders", T("2026-12-17T22:30:00Z"))).toBeNull());
  });

  it("an invoice is dated by the business's own day (Italy is not dated by Israel's clock)", async () => {
    const { invoiceDate } = await import("./modules/invoicing");
    const t = T("2026-12-18T22:30:00Z");
    inEveryServerZone(() => {
      expect(invoiceDate("he1", t)).toBe("2026-12-19");
      expect(invoiceDate("it1", t)).toBe("2026-12-18");
    });
  });
});
