import { describe, expect, it } from "vitest";

const { openDb, setDb, db } = await import("./db");
setDb(openDb(":memory:"));
const radar = await import("./modules/studio/radar");
const refs = await import("./modules/studio/refbank");

const SOURCE = { id: "art", area: "motion", name: "Art", url: "https://example.org/", question: "q", feed: "https://www.example.org/feed/" };
const RSS = `<rss version="2.0"><channel>
<item><title>Local &amp; analog</title><link>http://example.org/work/?utm_source=test&amp;x=2#top</link>
<pubDate>Tue, 15 Nov 2022 15:00:00 GMT</pubDate><description>Do not store me</description>
<media:content url="https://i0.wp.com/a.jpg?fit=700&quality=89" /></item>
<item><title>Duplicate</title><link>https://example.org/work/?x=2</link></item>
<item><title>AI-generated video</title><link>https://example.org/bad</link></item>
<item><title>Ad</title><link>https://different.org/foo</link></item>
</channel></rss>`;
const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom">
<entry><title>יצירה</title><link rel="self" href="/ignore"/><link href="/paper"/>
<published>2026-11-04T01:30:00+02:00</published></entry></feed>`;
const URL = "https://example.org/work/?x=2";

describe("Studio radar", () => {
  it("reads RSS leniently (a bare & in a feed is common), keeps only the source's own links, skips AI video", () => {
    expect(radar.entries(RSS, SOURCE)).toEqual([{ url: URL, title: "Local & analog", source: "art", published: "2022-11-15" }]);
  });

  it("reads Atom: the alternate link, relative to the feed", () => {
    expect(radar.entries(ATOM, SOURCE)).toEqual([{ url: "https://www.example.org/paper", title: "יצירה", source: "art", published: "2026-11-03" }]);
  });

  it("refuses bad links and unsafe or foreign documents", () => {
    for (const a of ["//evil.org", "https://example.org@evil.org/", "http://127.0.0.1/", "https://example.org:8080/", "file:///tmp/p", "javascript:alert(1)", "https://example.org.evil.org", "https://example.org/a\\b", "https://[bad"])
      expect(radar.normalizeUrl(a, SOURCE.feed), a).toBeNull();
    for (const x of ["<html/>", "<!DOCTYPE rss><rss/>", "a".repeat(4 * 1024 * 1024 + 1)]) expect(() => radar.entries(x, SOURCE)).toThrow();
  });

  it("keeps 30 per feed and mixes sites in the review queue", () => {
    const many = "<rss>" + Array.from({ length: 60 }, (_, n) => `<item><title>T</title><link>/${n}</link></item>`).join("") + "</rss>";
    expect(radar.ingest(SOURCE, many)).toBe(30);
    radar.ingest({ ...SOURCE, id: "test" }, ATOM);
    expect(new Set(radar.pendingLeads(2).map((r) => r.source))).toEqual(new Set(["art", "test"]));
    db().exec("DELETE FROM studio_leads");
  });

  it("tries a feed once in 20 hours, also after a failure; nothing but title, link and date is kept", async () => {
    let calls = 0;
    const read = async () => {
      calls++;
      if (calls === 1) throw new Error("timeout");
      return RSS;
    };
    expect(await radar.collect(SOURCE, false, read)).toBe("error: timeout");
    expect(await radar.collect(SOURCE, false, read)).toBe("skipped");
    expect(calls).toBe(1);
    expect(await radar.collect(SOURCE, true, read)).toBe("1 added");
    expect(radar.pendingLeads(5)).toHaveLength(1);
    expect(JSON.stringify(db().prepare("SELECT * FROM studio_leads").all())).not.toContain("Do not store me");
    expect(radar.markLead(URL + "&fbclid=f", "dismissed")).toBe(true);
    expect(radar.pendingLeads(5)).toEqual([]);
    expect(radar.radarStatus().feeds[0]).toMatchObject({ source: "art", result: "1 added" });
  });

  it("the daily round reads only the feeds whose turn has come", async () => {
    const read = async (s: { id: string }) => `<rss><item><title>${s.id}</title><link>/x</link></item></rss>`;
    const asked: string[] = [];
    await radar.dueRadar(async (s) => (asked.push(s.id), read(s)));
    expect(asked.length).toBe(radar.sources.filter((s) => s.feed).length);
    asked.length = 0;
    await radar.dueRadar(async (s) => (asked.push(s.id), read(s)));
    expect(asked).toEqual([]);
  });

  it("every configured source is valid; three manual sites rotate by the day", () => {
    const ids = new Set<string>();
    for (const s of radar.sources) {
      expect(ids.has(s.id)).toBe(false);
      ids.add(s.id);
      expect(refs.AREAS).toContain(s.area);
      expect(radar.normalizeUrl(s.url)).toBeTruthy();
      if (s.feed) expect(radar.normalizeUrl(s.feed, s.url)).toBeTruthy();
    }
    expect(radar.discover(1)).toHaveLength(3);
    expect(radar.discover(1)).not.toEqual(radar.discover(2));
  });
});

describe("Studio reference bank", () => {
  it("the seed is valid, with one card per id and source", () => {
    const b = refs.bank();
    expect(b.length).toBeGreaterThanOrEqual(18);
    expect(new Set(b.map((c) => c.id)).size).toBe(b.length);
  });

  it("draws pins first, then insight, picture, sound and one from far away", () => {
    const picks = refs.select(refs.bank(), refs.tokens("מסעדה הודעה מענה תנועה צלחת הגשה sound"), "r1", new Map(), ["pour", "native", "coo"]);
    expect(picks.slice(0, 3).map((p) => p.id)).toEqual(["pour", "native", "coo"]);
    expect(picks.map((p) => p.area)).toContain("wildcard");
    expect(new Set(picks.map((p) => p.id)).size).toBe(picks.length);
    expect(picks.some((p) => ["strategy", "copy", "brief"].includes(p.area))).toBe(true);
  });

  it("a business meets new cards from run to run", () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('w','Studio','he',0)").run();
    const a = refs.referencesFor("w", "run-a", "מסעדה הודעה").map((p) => p.id);
    const b = refs.referencesFor("w", "run-b", "מסעדה הודעה").map((p) => p.id);
    expect(b.filter((id) => a.includes(id)).length).toBeLessThan(a.length);
  });

  it("learns a new card once, marks its lead reviewed, and refuses a copy", () => {
    radar.ingest({ ...SOURCE, id: "temp", feed: "https://example.org/feed/" }, "<rss><item><title>candidate</title><link>https://example.org/a</link></item></rss>");
    const seed = refs.bank()[0];
    refs.learn({ ...seed, id: "new-one", url: "https://example.org/a?utm_source=x" });
    expect(refs.bank().map((c) => c.id)).toContain("new-one");
    expect(radar.pendingLeads(10).map((l) => l.url)).not.toContain("https://example.org/a");
    expect(() => refs.learn({ ...seed, id: "copy", url: "https://example.org/a" })).toThrow(/already/);
    expect(() => refs.learn({ ...seed, id: "Bad Id" })).toThrow();
    expect(() => refs.learn({ ...seed, id: "x2", url: "javascript:alert(1)" })).toThrow();
  });

  it("the cards go to the strategist as borrowed principles", () => {
    const t = refs.referencesText(refs.search("צלחת", 2) as never);
    expect(t).toMatch(/^- \[\w+\] /);
    expect(t).toContain("Do not:");
  });
});
