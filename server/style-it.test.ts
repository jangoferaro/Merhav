import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { STYLE_IT } from "../shared/style/it";
import { TEMPLATES } from "../shared/templates";
import { TEAM_IT } from "../shared/team/it";

/** Text a customer or owner will read, outside the places that quote the banned phrases on purpose. */
const hits = (text: string) => STYLE_IT.banned.filter((b) => text.toLowerCase().includes(b.toLowerCase()));

describe("Italian style guide", () => {
  it("has rules and a banned list without duplicates", () => {
    expect(STYLE_IT.rules.length).toBeGreaterThan(500);
    expect(STYLE_IT.rules).toMatch(/one question/);
    const lower = STYLE_IT.banned.map((b) => b.toLowerCase());
    expect(new Set(lower).size).toBe(lower.length);
  });

  it("Italian templates use none of the banned phrases in what customers read", () => {
    for (const t of TEMPLATES.filter((x) => x.locale === "it")) {
      const read = [t.businessDescription, ...t.docs.map((d) => `${d.title}\n${d.body}`), ...t.agents.map((a) => a.greeting ?? "")].join("\n");
      expect(hits(read), t.key).toEqual([]);
    }
  });

  it("the Italian team's descriptions use none of them", () => {
    expect(hits(TEAM_IT.members.map((m) => `${m.description}\n${m.person} ${m.roleShort}`).join("\n"))).toEqual([]);
  });

  it("the AIUTO landing page uses none of them", () => {
    const page = fs.readFileSync(path.resolve(__dirname, "../client/src/pages/LandingIt.tsx"), "utf8");
    expect(hits(page)).toEqual([]);
  });
});

describe("Italian eval scenarios", () => {
  const scenarios = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../docs/eval/it.json"), "utf8")) as {
    id: string; template: string; channel: string; turns: string[]; must: string[]; mustNot: string[];
  }[];
  const itKeys = new Set(TEMPLATES.filter((t) => t.locale === "it").map((t) => t.key));

  it("has 20 well-formed scenarios on real Italian templates", () => {
    expect(scenarios).toHaveLength(20);
    expect(new Set(scenarios.map((s) => s.id)).size).toBe(20);
    for (const s of scenarios) {
      expect(itKeys.has(s.template), s.id).toBe(true);
      expect(["widget", "owner"]).toContain(s.channel);
      expect(s.turns.length * s.must.length * s.mustNot.length, s.id).toBeGreaterThan(0);
    }
    expect(scenarios.filter((s) => s.channel === "owner").length).toBeGreaterThanOrEqual(5);
  });
});
