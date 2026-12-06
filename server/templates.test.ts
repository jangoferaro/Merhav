import { describe, expect, it } from "vitest";
import { AppSpecSchema, normalizeSpec, validateRecord } from "../shared/appSpec";
import { TEMPLATES, templatesFor } from "../shared/templates";
import { TEMPLATE_TOOL_KEYS } from "../shared/templates/types";
import { TOOL_CATALOG } from "./modules/tools";

describe("templates", () => {
  it("tool keys match the server catalog", () => {
    expect([...TEMPLATE_TOOL_KEYS].sort()).toEqual(TOOL_CATALOG.map((t) => t.key).sort());
  });

  it("has unique keys and Italian templates", () => {
    expect(new Set(TEMPLATES.map((t) => t.key)).size).toBe(TEMPLATES.length);
    expect(templatesFor("it").map((t) => t.key)).toEqual(["it-bnb", "it-agriturismo"]);
  });

  for (const t of TEMPLATES) {
    describe(t.key, () => {
      it("apps are valid specs that need no repair", () => {
        for (const app of t.apps) {
          const parsed = AppSpecSchema.parse(app);
          expect(normalizeSpec(structuredClone(parsed), t.locale)).toEqual(parsed);
          for (const e of app.entities) {
            if (e.boardField) expect(e.fields.find((f) => f.key === e.boardField)?.type).toBe("select");
            expect(new Set(e.fields.map((f) => f.key)).size).toBe(e.fields.length);
          }
        }
      });

      it("public forms accept a typical submission", () => {
        for (const e of t.apps.flatMap((a) => a.entities).filter((e) => e.publicForm)) {
          const sample: Record<string, unknown> = {};
          for (const f of e.fields.filter((f) => f.required && f.key !== e.boardField)) {
            sample[f.key] = { text: "Giulia Rossi", email: "giulia@example.it", date: "2027-05-10", number: "2", select: f.options[0], phone: "333 123 4567" }[f.type as string] ?? "x";
          }
          // The server sets the board field (status) of a public submission to its first stage.
          if (e.boardField) sample[e.boardField] = e.fields.find((f) => f.key === e.boardField)!.options[0];
          const r = validateRecord(e, sample, { locale: t.locale });
          expect(r.ok ? [] : r.errors).toEqual([]);
          if (r.ok && "phone" in r.data) expect(r.data.phone).toMatch(/^\+?[\d ]+$/);
        }
      });

      it("has one manager, and routines name real agents", () => {
        expect(t.agents.filter((a) => a.role === "manager")).toHaveLength(1);
        const names = new Set(t.agents.map((a) => a.name));
        for (const r of t.routines) expect(names.has(r.agent)).toBe(true);
      });

      it("every placeholder appears in the docs, and greetings have none", () => {
        const docs = t.docs.map((d) => d.body).join("\n") + t.agents.map((a) => a.instructions + a.rules).join("\n");
        for (const p of t.placeholders) expect(docs, p).toContain(`[${p}`);
        for (const a of t.agents) expect(a.greeting).not.toMatch(/\[/);
      });

      it("is written in its language only", () => {
        expect(JSON.stringify(t)).not.toMatch(/[֐-׿]/);
      });
    });
  }
});
