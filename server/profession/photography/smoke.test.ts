/**
 * The library's six smoke checks (sources/studio-24-shots.json smoke_checks), as tests of the retrieval and what the
 * agent reads. "given" is turned into the structured input an agent or code would pass (goal, purpose, what is seen
 * in the real material, what changed); "expect" into assertions on the cards and notes. No model.
 */
import { describe, expect, it } from "vitest";
import { marketLeaks } from "../core";
import { LIBRARY, LOCALES, MARKERS } from "./core";
import { retrieveShots } from "./retrieve";
import { renderResult, TRUTH } from "./render";

const scenarios = () => LIBRARY!.smoke_checks.map((s) => s.scenario);

describe("smoke checks of the library", () => {
  it("the six scenarios are the ones implemented below", () => {
    expect(scenarios()).toEqual(["one_photo_many_sizes", "unsupported_exploded_view", "existing_detail", "service", "no_change", "mobile_and_localization"]);
  });

  it("one_photo_many_sizes: one genuine bouquet + legible options; no faked photographed sizes", () => {
    for (const market of ["he", "it"] as const)
      for (const role of ["designer", "creative", "site", "ads"]) {
        const task = role === "site" ? "choose" : "shot_list";
        const r = retrieveShots({ market, role, task, purpose: "product_page", goals: ["variants", "comparison", "conversion"], evidence: { seen: ["clear_subject", "front_visible"] } });
        expect(r.cards.map((c) => c.id)).not.toContain("collection_lineup");
        expect(r.notes.join(" ")).toMatch(/one genuine product.*legible text.*never duplicate, resize or invent photographed variants/);
        expect(r.cards.length).toBeGreaterThan(0);
      }
    // With real photographed variants the lineup is a fair option again.
    const ok = retrieveShots({ market: "he", role: "designer", task: "choose", purpose: "product_page", goals: ["variants", "comparison"], evidence: { seen: ["multiple_verified_variants", "reliable_relative_scale"] } });
    expect(ok.cards[0].id).toBe("collection_lineup");
  });

  it("unsupported_exploded_view: a closed appliance, no parts diagram: no inferred parts; the exterior or an approved diagram", () => {
    const r = retrieveShots({ market: "it", role: "designer", task: "choose", purpose: "product_page", goals: ["construction", "explanation"], evidence: { seen: ["front_visible", "side_visible"] } });
    expect(r.cards.map((c) => c.id)).not.toContain("exploded_view");
    expect(r.notes.join(" ")).toMatch(/never infer hidden parts.*approved diagram/);
    expect(r.cards.map((c) => c.id)).toContain("profile");
  });

  it("existing_detail: a sharp close-up of stitching with a confirmed maker mark: the crop follows the brief (texture or maker); the mark is preserved", () => {
    const seen = ["sharp_texture", "resolution_for_crop", "verified_distinctive_detail"];
    const texture = retrieveShots({ market: "he", role: "designer", task: "choose", goals: ["material"], evidence: { seen } });
    const maker = retrieveShots({ market: "he", role: "designer", task: "choose", goals: ["identity"], evidence: { seen } });
    expect(texture.cards[0].id).toBe("macro_texture");
    expect(maker.cards[0].id).toBe("signature_detail");
    // The existing photo is enough: no new material is requested.
    const reuse = retrieveShots({ market: "he", role: "designer", task: "reuse_check", goals: ["identity"], evidence: { seen } });
    expect(reuse.verdict).toBe("existing_enough");
    expect(reuse.cards.every((c) => !("phone_tip" in c.fields))).toBe(true);
    expect(renderResult("he", "choose", maker)).toContain(TRUTH);
    expect(TRUTH).toMatch(/marks/);
    expect(TRUTH).toMatch(/never mirror a product or its mark/);
  });

  it("service: a mechanic adjusting a brake: the service shown through the action; no fabricated before-and-after", () => {
    const r = retrieveShots({ market: "it", role: "social", task: "choose", purpose: "social", goals: ["demonstration", "trust"], evidence: { seen: ["real_action"] } });
    expect(r.cards[0].id).toBe("product_in_use");
    expect(renderResult("it", "choose", r)).toMatch(/never fabricate .*a before-and-after or a result/);
  });

  it("no_change: an approved ad, a price change only: shot and direction kept; no concept work, no new photo", () => {
    for (const market of ["he", "it"] as const)
      for (const role of ["designer", "creative", "social", "cmo", "ads", "ceo"])
        for (const task of ["choose", "shot_list", "owner_guide", "reuse_check"] as const) {
          for (const ev of [{ change: "price_only" as const }, { evidence: { priceOnlyVerified: true } }]) {
            const r = retrieveShots({ market, role, task, goals: ["recognition", "conversion"], ...ev });
            if (r.reason === "task_not_in_role") continue;
            expect(r.cards).toEqual([]);
            expect(r.verdict).toBe("keep_existing");
            expect(r.notes[0]).toMatch(/Keep the approved shot.*Do not request a new photo, do not reopen concepts/);
          }
        }
  });

  it("mobile_and_localization: the same approved crop on the RTL and the LTR site: product and mark unmirrored, both mobile previews checked, no language leakage", async () => {
    const he = retrieveShots({ market: "he", role: "site", task: "choose", purpose: "site", goals: ["recognition", "conversion"], evidence: { seen: ["clear_subject"] } });
    const it = retrieveShots({ market: "it", role: "site", task: "choose", purpose: "site", goals: ["recognition", "conversion"], evidence: { seen: ["clear_subject"] } });
    expect(he.cards.map((c) => c.id)).toEqual(it.cards.map((c) => c.id));
    expect(he.cards[0].id).toBe("hero");
    expect(he.cards[0].fields.check).toBe(LOCALES.he.fields["shots.hero"].check);
    expect(it.cards[0].fields.check).toBe(LOCALES.it.fields["shots.hero"].check);
    const th = renderResult("he", "choose", he, { purpose: "site" });
    const ti = renderResult("it", "choose", it, { purpose: "site" });
    expect(marketLeaks(th, "he", MARKERS)).toEqual([]);
    expect(marketLeaks(ti, "it", MARKERS)).toEqual([]);
    expect(ti).not.toMatch(/[\u0590-\u05FF]/);
    for (const t of [th, ti]) expect(t).toMatch(/never mirror a product or its mark/);
    // The page writer's note checks the crop in each page's own direction, without naming a market.
    const A = await import("./agent");
    process.env.SHOTS_KNOWLEDGE = "on";
    try {
      const { openDb, setDb, db } = await import("../../db");
      setDb(openDb(":memory:"));
      db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('sh', 'x', 'he', 'business', 0), ('si', 'x', 'it', 'business', 0)").run();
      const nh = A.siteShotsNote("sh", () => ({ hero: true, gallery: 2, images: false }));
      const ni = A.siteShotsNote("si", () => ({ hero: true, gallery: 2, images: false }));
      for (const n of [nh, ni]) expect(n).toMatch(/mobile preview, in this page's own reading direction: the product and any mark are never mirrored; the text, the focal point and the action button stay visible/);
      expect(marketLeaks(ni, "it", MARKERS)).toEqual([]);
      expect(marketLeaks(nh, "he", MARKERS)).toEqual([]);
    } finally {
      delete process.env.SHOTS_KNOWLEDGE;
    }
  });
});
