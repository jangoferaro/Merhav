/**
 * 7D.12 (analyst / cso rows: "report 2 conversions out of 10, 20%, with the period and the denominator"):
 * the numbers the agents count come from query_records. With a filter, it returned at most 50 records and
 * a `total` that was the count of ALL records, not of the matching ones: with 60 converted leads out of
 * 120, the analyst saw "returned 50, total 120" and had no way to know 60 (it would report 50, or 50/120).
 * Now the tool says how many records match the filter and whether the list was cut. Dummy data only.
 * Whether the model then writes "2 of 10 = 20%" correctly needs a real model.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db, openDb, setDb, newId } = await import("../db");
const { ENV } = await import("../env");
const { installTemplate } = await import("../modules/templates");
const { buildTools } = await import("../modules/tools");

type Tool = { name: string; run: (x: object) => Promise<string> };
const query = async (ws: string, input: object) =>
  JSON.parse(await (buildTools(ws, ["read_data"], "analyst") as unknown as Tool[]).find((t) => t.name === "query_records")!.run(input)) as { total: number; returned: number; matching?: number; truncated?: boolean; records: Record<string, unknown>[] };

function leads(ws: string, entity: string, rows: Record<string, unknown>[]) {
  const app = db().prepare("SELECT id FROM apps WHERE workspace_id = ?").get(ws) as { id: string };
  rows.forEach((d, i) => db().prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)").run(newId(), app.id, ws, entity, JSON.stringify(d), i, i));
  return app.id;
}

beforeEach(() => {
  Object.assign(ENV, { publicUrl: "https://app.example" });
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','שיפוצים הדגמה','he','business',0), ('it1','Idraulica Demo','it','business',0)").run();
  installTemplate("he1", "he-trades");
  installTemplate("it1", "it-trades");
});

describe("7D.12 counts the agents read are the real counts", () => {
  it("60 of 120 requests are closed: the filtered count is 60, not the 50 shown or the 120 total (he)", async () => {
    const app = leads("he1", "requests", Array.from({ length: 120 }, (_, i) => ({ name: `ליד ${i}`, status: i % 2 ? "נסגר" : "חדש" })));
    const r = await query("he1", { app, entity: "requests", search: "נסגר" });
    expect(r.total).toBe(120);
    expect(r.returned).toBe(50);
    expect(r.matching).toBe(60);
    expect(r.truncated).toBe(true);
  });

  it("other data: 10 leads, 2 converted, nothing cut (it)", async () => {
    const app = leads("it1", "requests", Array.from({ length: 10 }, (_, i) => ({ name: `Contatto ${i}`, status: i < 2 ? "Accettato" : "Nuovo" })));
    const r = await query("it1", { app, entity: "requests", search: "Accettato" });
    expect(r).toMatchObject({ total: 10, returned: 2, matching: 2, truncated: false });
    // Another business's app is not reachable by name or id.
    await expect(query("he1", { app, entity: "requests" })).rejects.toThrow();
  });
});
