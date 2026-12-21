/**
 * T17: the decision-card reach defects found while walking the reviewer's 23 positive / negative scenarios
 * (docs/agents-audit/tamar/T17/CARDS.md), in both markets. Pure selection and signal code: no model, no network.
 * Each block failed before its fix (recorded in CARDS.md, "fail first").
 *  1. new_work was added to every request, so a price-only adaptation still received the "new work" cards
 *     (G211 brief, G214 choose, G225 compose negatives). Now it is a verified signal: the job's kind (ad_jobs.kind).
 *  2. brand_language (G224) could never be sent: compose always carries a photo card (owner_photo or no_photo) and
 *     a history card (first_piece or series), both ranked above it, and the cap is two.
 *  3. A colour cast never made photo_weak (G216): inspectPhoto names the check "colour", the signal looked for
 *     "color_cast" / "cast".
 *  4. The Italian style words had no plural or feminine forms, so Italian concepts that differ only by style were
 *     not caught by the style-word test (G212, similar_routes), while the Hebrew list carries its inflections.
 */
import { describe, expect, it } from "vitest";
import { selectCards } from "../profession/design/select";
import { briefSignals, photoWeakFrom } from "../profession/design/signals";
import { styleWordTest } from "../profession/design/judgment";

const ids = (locale: string, stages: ("brief" | "choose" | "compose" | "revise")[], signals: string[]) => selectCards({ locale, stages, signals, remaining: 2 }).items.map((c) => c.id);

describe.each(["he", "it"])("T17 reach fixes, market %s", (L) => {
  it("1. the new-work cards follow the job's kind: sent for a new job, not for an adaptation", () => {
    expect(ids(L, ["brief"], briefSignals({ hasPhoto: true, kind: "new" }))).toContain("design.brief.new_work");
    expect(ids(L, ["brief"], briefSignals({ hasPhoto: true, kind: "adapt" }))).not.toContain("design.brief.new_work");
    // The reduced path's plan step runs before the kind is known: it stays a new-work request, as before.
    expect(ids(L, ["brief"], briefSignals({ hasPhoto: true }))).toContain("design.brief.new_work");
    // choose and compose: no implicit default any more; the signal comes from the job (produceSignals).
    expect(ids(L, ["choose"], ["owner_photo"])).not.toContain("design.choose.new_work");
    expect(ids(L, ["choose"], ["owner_photo", "new_work"])).toContain("design.choose.new_work");
    expect(ids(L, ["compose"], ["price_only", "price_fact", "owner_photo", "series"])).not.toContain("design.compose.new_work");
  });

  it("2. brand_language is reachable: a stored visual language outranks the generic history card", () => {
    const got = ids(L, ["compose"], ["owner_photo", "first_piece", "brand_language", "new_work"]);
    expect(got).toEqual(["design.compose.owner_photo", "design.compose.brand_language"]);
    // ...and it still yields to the price fact (cap of two, by priority): an exclusion by the cap, not a gap.
    expect(ids(L, ["compose"], ["price_fact", "owner_photo", "first_piece", "brand_language", "new_work"])).toEqual(["design.compose.price_fact", "design.compose.owner_photo"]);
    // Without a stored language the history card keeps its place.
    expect(ids(L, ["compose"], ["owner_photo", "first_piece", "new_work"])).toEqual(["design.compose.owner_photo", "design.compose.first_piece"]);
  });
});

describe("T17 signal sources", () => {
  it("3. a weak colour cast measured by inspectPhoto is a weak photo", () => {
    expect(photoWeakFrom({ findings: [{ check: "colour", verdict: "weak" }] })).toBe(true);
    expect(photoWeakFrom({ findings: [{ check: "colour", verdict: "good" }, { check: "size", verdict: "weak" }] })).toBe(false);
  });

  it("4. Italian style words are recognised in their plural and feminine forms, as the Hebrew ones are", () => {
    const c = (name: string, idea: string, seen: string) => ({ name, idea, concept: { seen } });
    const it = styleWordTest([
      c("A", "la bici in vetrina, toni caldi e moderni", "la bici in vetrina con luci calde"),
      c("B", "la bici in vetrina, toni freschi ed eleganti", "la bici in vetrina con luci fredde e pulite"),
      c("C", "la bici in vetrina, toni morbidi e raffinati", "la bici in vetrina con luci soffuse e luminose"),
    ]);
    expect(it.fails).toBe(true);
    expect(it.collapsed.length).toBeGreaterThan(0);
    const he = styleWordTest([
      c("A", "האופניים בחלון הראווה, גוונים חמים ומודרניים", "האופניים בחלון הראווה באור חם"),
      c("B", "האופניים בחלון הראווה, גוונים רעננים ואלגנטיים", "האופניים בחלון הראווה באור נקי"),
      c("C", "האופניים בחלון הראווה, גוונים רכים ויוקרתיים", "האופניים בחלון הראווה באור רך"),
    ]);
    expect(he.fails).toBe(true);
    // Distinct ideas still pass in Italian (the forms are style words only, not content).
    const distinct = styleWordTest([
      c("A", "il meccanico regola il cambio davanti al cliente", "le mani sul deragliatore e la chiave"),
      c("B", "una catena pulita accanto a una arrugginita", "due catene sul banco, prima e dopo"),
      c("C", "il ciclista riparte dall'officina all'alba", "la porta aperta e la strada bagnata"),
    ]);
    expect(distinct.fails).toBe(false);
  });
});
