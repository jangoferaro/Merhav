import { describe, expect, it, afterEach } from "vitest";
import { BOOKS, CRAFT_MAX_CHARS, craftPrompt, renderCraft } from "./index";
import { TEAM_HE } from "../../../shared/team/he";
import { TEAM_IT } from "../../../shared/team/it";
import { TEMPLATES } from "../../../shared/templates";

const keysFor = (l: "he" | "it") => [
  ...(l === "he" ? TEAM_HE : TEAM_IT).members.map((m) => m.key),
  ...TEMPLATES.filter((t) => t.locale === l).flatMap((t) => t.agents.map((_, i) => `industry.${t.key}.${i}`)),
];

describe("craft layer", () => {
  afterEach(() => { delete process.env.AGENT_CRAFT; });

  for (const l of ["he", "it"] as const) {
    it(`${l}: every agent of the market has its craft, and nothing else`, () => {
      const want = keysFor(l).sort();
      expect(Object.keys(BOOKS[l].crafts).sort()).toEqual(want);
    });
    it(`${l}: each craft is complete, within size, without em dashes`, () => {
      for (const [k, c] of Object.entries(BOOKS[l].crafts)) {
        const text = renderCraft(BOOKS[l], c);
        expect(text.length, k).toBeLessThanOrEqual(CRAFT_MAX_CHARS);
        expect(text, k).not.toMatch(/—/);
        expect(c.persona.length, k).toBeGreaterThan(30);
        for (const f of ["method", "knowledge", "standard", "pitfalls", "teamwork"] as const) expect(c[f].length, `${k}.${f}`).toBeGreaterThan(0);
      }
    });
    it(`${l}: crafts never tell an agent to send, publish or pay by itself`, () => {
      const risky = l === "he" ? /(שלח|שלחי|פרסם|פרסמי) (מיד|ישירות) (ללקוח|בלי אישור)/ : /(invia|pubblica) (subito|direttamente) senza approvazione/i;
      for (const [k, c] of Object.entries(BOOKS[l].crafts)) expect(renderCraft(BOOKS[l], c), k).not.toMatch(risky);
    });
  }

  it("the prompt section names its place under the owner's words", () => {
    const p = craftPrompt("he", "copywriter");
    expect(p).toMatch(/owner's instructions, the business's own facts and policies, and the rules here always win/);
  });

  it("AGENT_CRAFT=off leaves it out; unknown keys and personal agents get nothing", () => {
    process.env.AGENT_CRAFT = "off";
    expect(craftPrompt("he", "copywriter")).toBe("");
    delete process.env.AGENT_CRAFT;
    expect(craftPrompt("he", "no-such-role")).toBe("");
    expect(craftPrompt("he", null)).toBe("");
  });
});
