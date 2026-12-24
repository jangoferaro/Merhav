/**
 * Who does what, step by step (the user, 24 Dec 2026: "written in the bar who exactly works on the article, who writes,
 * what they do … so that one feels the movement"). Only what is really done is told: said where it is done (atWork.ts),
 * heard by the board (modules/now.ts).
 */
import { describe, expect, it, vi } from "vitest";
import { apart, as, at, fell, heard, part, through, type Heard } from "./atWork";
import { firstThings, moved, onSite, STEP, stepOf, type Hand } from "./modules/steps";
import { hasKey } from "../shared/i18n";
import { TEAM_HE } from "../shared/team/he";
import { TEAM_IT } from "../shared/team/it";

/** What the board shows after all that is said in `work`: job, what they do, how far. */
const after = async (work: () => unknown) => {
  let list: Hand[] = [];
  await heard((h) => void (list = moved(list, h)), async () => work());
  return list.map((x) => `${x.job} ${x.does.replace("now.step.", "")} ${x.state}`);
};

describe("the steps of a piece of work", () => {
  it("everyone has words in both languages for what they do, and a job that is in the team", () => {
    for (const [name, [job, does]] of Object.entries(STEP)) {
      expect(hasKey(does), `${name}: ${does}`).toBe(true);
      for (const team of [TEAM_HE, TEAM_IT]) expect(team.members.map((m) => m.key), `${name}: ${job}`).toContain(job);
    }
    expect(stepOf("blog:edit")).toEqual(["copywriter", "now.step.edit"]);
    expect(stepOf("google-kit:facts")).toEqual(["quality", "now.step.facts"]);
    expect(stepOf("something_new")).toBeUndefined();
  });

  it("an article goes from the writer to the editor to the designer; the editor only when there was something to polish", async () => {
    expect(await after(() => at("blog", "picture"))).toEqual(["seo article working", "designer picture next"]);
    expect(await after(() => (at("blog", "picture"), at("blog:edit")))).toEqual(["seo article done", "copywriter edit working", "designer picture next"]);
    expect(await after(() => (at("blog", "picture"), at("blog:edit"), at("picture")))).toEqual(["seo article done", "copywriter edit done", "designer picture working"]);
    expect(await after(() => (at("blog", "picture"), at("picture"), through()))).toEqual(["seo article done", "designer picture done"]);
  });

  it("what did not work out says so, and the work goes on without it", async () => {
    expect(await after(() => (at("studio", "picture", "page"), at("picture"), fell(), at("page")))).toEqual(["copywriter words done", "designer picture failed", "designer page working"]);
  });

  it("what was expected and never came is left out; the same step again changes nothing; a step nobody shows is not shown", async () => {
    expect(await after(() => (at("studio", "picture", "page"), at("page")))).toEqual(["copywriter words done", "designer page working"]);
    expect(await after(() => (at("studio", "picture", "page"), at("studio"), at("studio")))).toEqual(["copywriter words working", "designer picture next", "designer page next"]);
    // The words that are told once more, with something else to follow.
    expect(await after(() => (at("studio", "picture"), at("studio", "film")))).toEqual(["copywriter words working", "creative film next"]);
    expect(await after(() => (at("studio", "page"), at("something_new")))).toEqual(["copywriter words working", "designer page next"]);
  });

  it("several at once: each has their own line, and is told by their own steps", async () => {
    const seen: Heard[] = [];
    await heard((h) => void seen.push(h), () => Promise.all([as("a", async () => (at("studio"), await null, through())), as("b", async () => (at("picture"), as("inner", () => at("page"))))]));
    expect(seen.map((h) => `${h.who} ${h.step}`).sort()).toEqual(["a ", "a studio", "b picture", "inner page"]);
    let list: Hand[] = [];
    for (const h of seen.filter((x) => x.who !== "inner")) list = moved(list, h);
    expect(list.map((x) => `${x.lane} ${x.job} ${x.state}`).sort()).toEqual(["a copywriter done", "b designer working"]);
  });

  it("what goes on by itself is no part of what it was asked in, and what nobody listens to does no harm", async () => {
    const seen: Heard[] = [];
    await heard((h) => void seen.push(h), async () => (at("site"), await apart(async () => at("picture")), part(2, 3)));
    expect(seen.map((h) => [h.step, h.part])).toEqual([["site", undefined], ["", { n: 2, of: 3 }]]);
    expect(() => at("blog")).not.toThrow();
    expect(as("x", () => 7)).toBe(7);
    // Whoever listens and stumbles never stops the work.
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(heard(() => { throw new Error("no board"); }, () => (at("blog"), 7))).toBe(7);
    expect(err).toHaveBeenCalledWith("at work:", "no board");
    err.mockRestore();
  });

  it("the first things of a new business stand side by side, as far as is written down", () => {
    const list = firstThings({ site: "done", google: "running", customers: "failed" }, [{ ...onSite("")[0], lane: "google", job: "quality", does: "now.step.facts", state: "working" }]);
    expect(list.map((x) => `${x.job} ${x.does} ${x.state}`)).toEqual(["copywriter now.step.site done", "quality now.step.facts working", "cso now.step.plan failed"]);
  });

  it("a whole site is the designer's; the buttons and the first look are someone else's", () => {
    expect(["", "idea", "search", "pictures", "building", "looking", "trying", "eyes", "again"].map((x) => onSite(x)[0].job)).toEqual(["designer", "designer", "designer", "designer", "designer", "designer", "quality", "quality", "designer"]);
    for (const x of ["", "idea", "search", "pictures", "building", "looking", "trying", "eyes", "again"]) expect(hasKey(onSite(x)[0].does), x).toBe(true);
  });
});
