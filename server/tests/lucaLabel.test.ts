/**
 * Round 2, owner decision 2: Luca's role label "Luca · Creativo" and its role description, for NEW installs only.
 * No model, no network.
 */
import { describe, expect, it } from "vitest";

process.env.DATA_DIR ||= (await import("node:fs")).mkdtempSync((await import("node:path")).join((await import("node:os")).tmpdir(), "luca-label-"));
const { openDb, setDb, db } = await import("../db");
setDb(openDb(":memory:"));
const R = await import("../upgrades/releases");
const { catalogContent, latestVersion, catalogKeys } = await import("../upgrades/catalog");
const { installTeam } = await import("../modules/team");
const { listAgents } = await import("../modules/agents");
const { STYLE_IT } = await import("../../shared/style/it");

const install = (m: "he" | "it") => {
  const id = `ll_${m}_${Math.random().toString(36).slice(2, 8)}`;
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(id, "Demo", m, "business");
  installTeam(id);
  return listAgents(id);
};

describe("Luca · Creativo (new installs only)", () => {
  it("a new Italian business gets the exact label and role description (typographic apostrophe kept)", () => {
    const luca = install("it").find((a) => a.catalog_key === "creative")!;
    expect(luca.name).toBe("Luca · Creativo");
    expect(luca.description).toBe("Trova l\u2019idea giusta per la tua attività e la sviluppa insieme al team, dal primo spunto alla proposta creativa.");
    expect(STYLE_IT.banned.filter((b) => luca.description.toLowerCase().includes(b.toLowerCase()))).toEqual([]);
  });

  it("no Italian agent a new business installs refers to Luca by the old label (or as 'creatività')", () => {
    const team = install("it");
    for (const a of team) expect(`${a.name}\n${a.description}\n${a.instructions}`, a.catalog_key ?? a.name).not.toMatch(/Grafica e studio|\(creatività\)/);
    const cmo = team.find((a) => a.catalog_key === "cmo")!;
    expect(cmo.instructions).toContain("video e reel vanno al Creativo");
    expect(team.find((a) => a.catalog_key === "social")!.instructions).toContain("e i video il Creativo");
  });

  it("Hebrew: the new versions carry exactly the previous text (label and references already agree)", () => {
    for (const k of ["creative", "cmo", "social"]) {
      const v = latestVersion(k);
      // Round 3 (owner decision): creative v4 changes only the Hebrew opening; every other field is the previous text.
      const prev = catalogContent(k, "he", v - 1)!;
      const want = k === "creative" ? { ...prev, instructions: prev.instructions.replace(R.CREATIVE_IDENTITY.he.from, R.CREATIVE_IDENTITY.he.to) } : prev;
      expect(JSON.stringify(catalogContent(k, "he", v))).toBe(JSON.stringify(want));
    }
    expect(install("he").find((a) => a.catalog_key === "creative")!.name).toBe("אלון · קריאייטיב וסטודיו");
  });

  it("history is kept: versions 1 and 2 are unchanged, and only the three Italian texts move", () => {
    expect(catalogContent("creative", "it", 1)!.name).toBe("Luca · Grafica e studio");
    expect(catalogContent("creative", "it", 2)!.name).toBe("Luca · Grafica e studio");
    expect(catalogContent("cmo", "it", 2)!.instructions).toContain(R.LUCA_CREATIVO.cmo.from);
    for (const k of catalogKeys()) {
      const v = latestVersion(k);
      if (["creative", "cmo", "social"].includes(k) || v < 2) continue;
      // every other kind: its latest content is what it was before this change (no new version added)
      expect(R.RELEASES_LUCA_CREATIVO.some((r) => r.key === k)).toBe(false);
    }
  });

  it("no release carries the new versions to an existing business", () => {
    const rels = Object.values(R).filter((x): x is { id: string; targets: Record<string, number> } => !!x && typeof x === "object" && "id" in x && "targets" in x);
    expect(rels.length).toBeGreaterThan(3);
    for (const r of rels) for (const k of ["creative", "cmo", "social"]) expect(r.targets[k] ?? 0, `${r.id}:${k}`).toBeLessThan(latestVersion(k));
    expect(Object.keys(R)).not.toContain("RELEASE_LUCA_CREATIVO");
  });
});
