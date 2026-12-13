import { describe, expect, it } from "vitest";
import { critique, labDraw, labSources, labText, lint } from "./modules/studio/lab";
import METHODS from "./modules/studio/refs/lab/methods.json";
import DEVICES from "./modules/studio/refs/lab/devices.json";
import HOOKS from "./modules/studio/refs/lab/hooks.json";
import { sources } from "./modules/studio/radar";

const TAILOR = { id: "tailor", brief: "מתפרה מתקנת כיסים ומחליפה בטנות. גרמו לבעלי מעילים אהובים להביא אותם לבדיקה לפני החורף. כרזה אחת בלי הצגת השוואה חצויה של לפני ואחרי.", tags: ["בגד", "חפץ", "תיקון", "סיפור", "כיס", "כרזה"] };

describe("Studio handbook", () => {
  it("holds the handbook's cards, with sources on hosts the first catalogue does not have", () => {
    expect([METHODS.length, DEVICES.length, HOOKS.length, critique.length, labSources.length]).toEqual([50, 200, 100, 10, 100]);
    const host = (u: string) => new URL(u).hostname.replace(/^www\./, "");
    const first = new Set(sources.map((s) => host(s.url)));
    expect(labSources.filter((s) => first.has(host(s.url)))).toEqual([]);
    expect(new Set(labSources.map((s) => host(s.url))).size).toBe(100);
  });

  it("draws exactly what the handbook's own tool draws for the same brief", () => {
    const d = labDraw(TAILOR.id, TAILOR.brief, TAILOR.tags);
    expect(d.questions).toEqual(["מה רואים כשהעסק עושה עבודה טובה?", "איזו החלטה חושפת את ערכי העסק?"]);
    expect(d.actions[3]).toBe("הראה תוצאה שנראית לא הגיונית, ואז חשוף את שרשרת הפעולות הקצרה שהובילה אליה.");
    expect(d.hooks[0]).toBe("מקרבים [כלי שמשנה חומר לצמיתות] אל [חפץ בעל ערך רגשי] ועוצרים.");
    expect(d.crossField).toHaveLength(3);
  });

  it("varies across families and modes, and changes with the edition", () => {
    const a = labDraw("x", TAILOR.brief, TAILOR.tags, 1);
    expect(labDraw("x", TAILOR.brief, TAILOR.tags, 1)).toEqual(a);
    expect(labDraw("x", TAILOR.brief, TAILOR.tags, 2).ids).not.toEqual(a.ids);
    const byId = new Map([...DEVICES, ...HOOKS].map((r) => [r.id, r as Record<string, string>]));
    expect(new Set(a.ids.filter((i) => i.startsWith("D")).map((i) => byId.get(i)!.family)).size).toBe(4);
    expect(new Set(a.ids.filter((i) => i.startsWith("H")).map((i) => byId.get(i)!.mode)).size).toBe(4);
  });

  it("gives the strategist prompts, never the solved examples", () => {
    const t = labText(labDraw(TAILOR.id, TAILOR.brief, TAILOR.tags));
    for (const r of DEVICES.slice(0, 50)) expect(t).not.toContain(r.example);
    expect(t).toContain(critique[0].question);
  });

  it("flags slogans, unproven claims, cheap hooks and generative video", () => {
    expect(lint("פתרון מהפכני, מובטח תוך שניות. עצרו הכול! צולם ב-Sora").map((f) => f.check)).toHaveLength(4);
    expect(lint("תפר חדש סוגר את הכיס.")).toEqual([]);
  });
});
