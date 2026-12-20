/**
 * Photography knowledge (studio-24-shots): the library, the focused retrieval and the role slices. No model, no network.
 *  - the library is the received file, byte for byte, with its 24 stable ids; the shared drift and market-leak guards
 *    of the profession core pass on it;
 *  - retrieval never sends the library: at most 3 cards (shot list 4, owner request 1), in the business's market
 *    language only, inside the character budget; zero cards is a valid answer;
 *  - each role gets only its slice; roles without one get nothing;
 *  - video: real footage only; truth filters; freedom phrasing.
 */
import fs from "node:fs";
import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { marketLeaks } from "../core";
import { CORE, GOALS, HINTS, LIBRARY, LOCALES, MARKERS, PROBLEMS, SHOT_IDS, SOURCE_FILE, SOURCE_SHA256 } from "./core";
import { CAP, MAX_CHARS, NOT_FOR_VIDEO, PURPOSES, ROLES, SHOT_LIST_CAP, TASKS, fieldsFor, retrieveShots, type Purpose, type Task } from "./retrieve";
import { FREEDOM, TRUTH, VIDEO, renderResult } from "./render";

const IDS = "hero floating_product exploded_view macro_texture billboard reflection straight_on low_angle unboxing three_quarter silhouette in_hand top_down signature_detail color_block profile frame_within_a_frame pov shelf product_in_use ingredient_composition lifestyle_wide podium collection_lineup".split(" ");
const HEB = /[\u0590-\u05FF]/;
const MARKETS = ["he", "it"] as const;

/** Deterministic pseudo-random subsets (a fixed matrix, no flakiness). */
function* matrix() {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = <T,>(xs: readonly T[], n: number) => xs.filter(() => rnd() < n / xs.length);
  for (let i = 0; i < 400; i++)
    yield {
      market: MARKETS[i % 2],
      role: Object.keys(ROLES)[i % Object.keys(ROLES).length],
      task: TASKS[Math.floor(rnd() * TASKS.length)],
      purpose: rnd() < 0.2 ? undefined : PURPOSES[Math.floor(rnd() * PURPOSES.length)],
      goals: pick(GOALS, 3),
      seen: pick(HINTS, 4),
    };
}

describe("the library", () => {
  it("is the received file, sha256 recorded, 24 stable ids in the received order", () => {
    expect(crypto.createHash("sha256").update(fs.readFileSync(SOURCE_FILE)).digest("hex")).toBe(SOURCE_SHA256);
    expect(SOURCE_SHA256.slice(0, 16)).toBe("2c02f26a53c5e6d1");
    expect(SHOT_IDS).toEqual(IDS);
    expect(CORE.cards.map((c) => c.id)).toEqual(IDS.map((i) => `shots.${i}`));
    expect(LIBRARY!.smoke_checks).toHaveLength(6);
  });
  it("passes the shared profession guards: drift (checkProfession) and market leaks (auditKnowledge)", () => {
    expect(PROBLEMS).toEqual([]);
    for (const m of MARKETS) for (const id of IDS) expect(Object.values(LOCALES[m].fields[`shots.${id}`]).every((t) => t.trim().length > 0)).toBe(true);
  });
  it("Hebrew wording reaches only Israel and Italian only Italy (no Hebrew script in any Italian field)", () => {
    for (const id of IDS) {
      expect(Object.values(LOCALES.it.fields[`shots.${id}`]).join(" ")).not.toMatch(HEB);
      expect(Object.values(LOCALES.he.fields[`shots.${id}`]).join(" ")).toMatch(HEB);
    }
  });
});

describe("focused retrieval", () => {
  it("never more than the cap, never the library, in the market's language only, inside the budget (400-case matrix)", () => {
    let nonEmpty = 0;
    for (const q of matrix()) {
      const r = retrieveShots({ market: q.market, role: q.role, task: q.task, purpose: q.purpose as Purpose | undefined, goals: q.goals, evidence: { seen: q.seen }, shots: q.task === "critique" ? IDS.slice(0, 6) : undefined });
      const cap = q.task === "owner_guide" ? 1 : q.task === "reuse_check" ? 2 : q.task === "shot_list" ? SHOT_LIST_CAP : CAP;
      expect(r.cards.length).toBeLessThanOrEqual(cap);
      expect(r.cards.length).toBeLessThanOrEqual(4);
      if (r.cards.length) nonEmpty++;
      const text = renderResult(q.market, q.task, r, { purpose: q.purpose as Purpose | undefined });
      expect(text.length).toBeLessThanOrEqual(MAX_CHARS);
      expect(text).toContain(TRUTH);
      expect(marketLeaks(text, q.market, MARKERS)).toEqual([]);
      if (q.market === "it") expect(text).not.toMatch(HEB);
      // Only cards of this market: every card's text is this market's wording of that card.
      for (const c of r.cards) for (const [k, v] of Object.entries(c.fields)) expect(v).toBe(LOCALES[q.market].fields[`shots.${c.id}`][k as never]);
    }
    expect(nonEmpty).toBeGreaterThan(100);
  });
  it("zero cards is a valid answer (no goal, no purpose, no material) and says so without inventing", () => {
    const r = retrieveShots({ market: "he", role: "designer", task: "choose" });
    expect(r.cards).toEqual([]);
    expect(r.reason).toBe("no_match");
    expect(renderResult("he", "choose", r)).toContain("Nothing in the toolbox fits this");
  });
  it("a role without a slice gets nothing, whatever it asks", () => {
    for (const role of ["frontdesk", "copywriter", "seo", "brand", "cso", "closer", "care", "coo", "collections", "analyst", "kb", "", "unknown"])
      for (const task of TASKS) expect(retrieveShots({ market: "it", role, task, purpose: "site", goals: ["recognition"], evidence: { seen: ["clear_subject"] }, shots: ["hero"] }).cards).toEqual([]);
  });
  it("a task outside the role's slice gets nothing (the critic only critiques, the CEO only guides the owner)", () => {
    expect(retrieveShots({ market: "he", role: "critic", task: "choose", goals: ["recognition"] }).reason).toBe("task_not_in_role");
    expect(retrieveShots({ market: "he", role: "ceo", task: "shot_list", goals: ["recognition"] }).reason).toBe("task_not_in_role");
    expect(retrieveShots({ market: "he", role: "quality", task: "ai_brief", goals: ["recognition"] }).reason).toBe("task_not_in_role");
  });
});

describe("role slices", () => {
  const q = (role: string, task: Task, purpose?: Purpose) => retrieveShots({ market: "it", role, task, purpose, goals: ["recognition", "conversion"], evidence: { seen: ["clear_subject"] }, shots: ["hero", "straight_on"] });
  const keys = (role: string, task: Task, purpose?: Purpose) => [...new Set(q(role, task, purpose).cards.flatMap((c) => Object.keys(c.fields)))].sort();
  it("the critic and quality get only the check; the CEO only the phone tip; the CMO only when to use", () => {
    expect(keys("critic", "critique")).toEqual(["check", "name"]);
    expect(keys("quality", "critique")).toEqual(["check", "name"]);
    expect(keys("ceo", "owner_guide")).toEqual(["name", "phone_tip"]);
    expect(keys("cmo", "choose")).toEqual(["name", "use_when"]);
  });
  it("designers get from-existing and the check (the phone tip only for an owner request); site builders the same with the site cards", () => {
    expect(keys("designer", "choose")).toEqual(["check", "from_existing", "name", "use_when"]);
    expect(keys("designer", "owner_guide")).toEqual(["name", "phone_tip"]);
    expect(keys("site", "choose", "site")).toEqual(["check", "from_existing", "name", "use_when"]);
    expect(q("site", "choose", "site").cards[0].id).toBe("hero");
  });
  it("social gets the phone tip (content the owner shoots); creative video shot lists get it too, for footage the owner films", () => {
    expect(keys("social", "choose")).toEqual(["check", "name", "phone_tip", "use_when"]);
    expect(fieldsFor("creative", "shot_list", "video")).toContain("phone_tip");
    expect(fieldsFor("creative", "shot_list", "campaign")).not.toContain("phone_tip");
  });
});

describe("video: real footage only", () => {
  it("no composite or generated technique is offered for video, and an AI brief for video is refused", () => {
    for (const role of ["creative", "social", "designer"])
      for (const goals of [GOALS, ["attention", "launch"], ["construction", "explanation"], ["distance", "contrast", "variants"]]) {
        const r = retrieveShots({ market: "he", role, task: "shot_list", purpose: "video", goals, evidence: { seen: HINTS } });
        expect(r.cards.some((c) => NOT_FOR_VIDEO.has(c.id))).toBe(false);
        expect(renderResult("he", "shot_list", r, { purpose: "video" })).toContain(VIDEO);
      }
    const ai = retrieveShots({ market: "it", role: "creative", task: "ai_brief", purpose: "video", goals: ["demonstration"] });
    expect(ai.cards).toEqual([]);
    expect(ai.reason).toBe("no_generated_video");
    expect(ai.notes.join(" ")).toMatch(/forbids AI-generated video/);
  });
});

describe("freedom and truth", () => {
  it("the toolbox is optional: the frame says so and never asks to pick one", () => {
    const t = renderResult("he", "choose", retrieveShots({ market: "he", role: "designer", task: "choose", goals: ["recognition"] }));
    expect(t).toContain(FREEDOM);
    expect(t).toMatch(/use none/);
    expect(t).not.toMatch(/you must (choose|pick|select)|choose exactly one/i);
  });
  it("the AI brief states that permission and budget are the product's, not this knowledge's", () => {
    const t = renderResult("he", "ai_brief", retrieveShots({ market: "he", role: "designer", task: "ai_brief", goals: ["recognition"] }));
    expect(t).toMatch(/grants no permission and no budget/);
  });
});
